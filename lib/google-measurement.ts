// lib/google-measurement.ts
// Google OAuth による GSC・GA4 連携（石井さん 2027-01-01:
// 「Google OAuthにしたら？ それの方が、お客さんは簡単だよね」）。
//
// 管理人の仕事は Google の承認画面で「許可」を押すことだけ。
// 承認後はシステムが管理人の Google アカウントで次を行う:
//   GSC: 所有権確認トークン取得 → googleSiteVerification 保存 →
//        所有権確認 → プロパティ追加 → サイトマップ送信（試行）
//   GA4: プロパティ作成 → ウェブデータストリーム作成 →
//        測定IDを gaMeasurementId に保存 → キーイベント登録
// 連携後は AI が measurement-report で数字を読める（トークンは
// サーバー側だけが持ち、AI・画面には一切出さない）。
//
// 運営側の設定（実値は環境変数のみ。コードに資格情報を置かない）:
//   GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET
//   GOOGLE_OAUTH_TOKEN_SECRET（refresh token 暗号化と state 署名用）
//   GOOGLE_OAUTH_REDIRECT_URI（任意。未設定は公開 origin から組み立て）
// 未設定の環境では連携機能は 503 で静かに無効（手入力の経路は従来どおり）。
// 手順の詳細は docs/google-measurement-oauth.md。
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { MEASUREMENT_EVENTS } from './measurement-guide';
import { normalizeGoogleSiteVerification } from './google-search-console';

export const GOOGLE_MEASUREMENT_SCOPES = [
  'openid',
  'email',
  // GSC: プロパティ追加・サイトマップ送信・検索アナリティクス読み取り
  'https://www.googleapis.com/auth/webmasters',
  // 所有権確認（META タグ方式）
  'https://www.googleapis.com/auth/siteverification',
  // GA4: プロパティ／データストリーム／キーイベントの作成
  'https://www.googleapis.com/auth/analytics.edit',
  // GA4: レポート読み取り
  'https://www.googleapis.com/auth/analytics.readonly',
] as const;

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  tokenSecret: string;
  redirectUri: string | null;
}

export function googleOAuthConfig(
  env: Record<string, string | undefined> = process.env,
): GoogleOAuthConfig | null {
  const clientId = env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  const tokenSecret = env.GOOGLE_OAUTH_TOKEN_SECRET?.trim();
  if (!clientId || !clientSecret || !tokenSecret) return null;
  return {
    clientId,
    clientSecret,
    tokenSecret,
    redirectUri: env.GOOGLE_OAUTH_REDIRECT_URI?.trim() || null,
  };
}

export function googleMeasurementRedirectUri(
  config: GoogleOAuthConfig,
  publicOrigin: string,
): string {
  return (
    config.redirectUri ??
    `${publicOrigin.replace(/\/+$/, '')}/api/google-measurement/callback`
  );
}

// ---- state（CSRF 対策。eventId と uid を署名して 10 分だけ有効） ----

interface OAuthStatePayload {
  eventId: string;
  uid: string;
  exp: number;
  nonce: string;
}

function b64url(buf: Buffer): string {
  return buf.toString('base64url');
}

export function signOAuthState(
  config: GoogleOAuthConfig,
  input: { eventId: string; uid: string },
  now = Date.now(),
): string {
  const payload: OAuthStatePayload = {
    eventId: input.eventId,
    uid: input.uid,
    exp: now + 10 * 60 * 1000,
    nonce: randomBytes(12).toString('hex'),
  };
  const body = b64url(Buffer.from(JSON.stringify(payload), 'utf8'));
  const sig = b64url(
    createHmac('sha256', config.tokenSecret).update(body).digest(),
  );
  return `${body}.${sig}`;
}

export function verifyOAuthState(
  config: GoogleOAuthConfig,
  state: string,
  now = Date.now(),
): { eventId: string; uid: string } | null {
  const [body, sig] = state.split('.');
  if (!body || !sig) return null;
  const expected = createHmac('sha256', config.tokenSecret)
    .update(body)
    .digest();
  let given: Buffer;
  try {
    given = Buffer.from(sig, 'base64url');
  } catch {
    return null;
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null;
  }
  try {
    const payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as OAuthStatePayload;
    if (
      typeof payload.eventId !== 'string' ||
      typeof payload.uid !== 'string' ||
      typeof payload.exp !== 'number' ||
      payload.exp < now
    ) {
      return null;
    }
    return { eventId: payload.eventId, uid: payload.uid };
  } catch {
    return null;
  }
}

export function buildGoogleAuthorizeUrl(
  config: GoogleOAuthConfig,
  input: { redirectUri: string; state: string },
): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: GOOGLE_MEASUREMENT_SCOPES.join(' '),
    access_type: 'offline',
    // refresh token を確実に受け取るため毎回同意画面を出す
    prompt: 'consent',
    include_granted_scopes: 'true',
    state: input.state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

// ---- refresh token の暗号化保管（AES-256-GCM） ----

function tokenKey(secret: string): Buffer {
  return createHash('sha256').update(secret).digest();
}

export function encryptRefreshToken(
  config: GoogleOAuthConfig,
  refreshToken: string,
): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', tokenKey(config.tokenSecret), iv);
  const encrypted = Buffer.concat([
    cipher.update(refreshToken, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return ['v1', b64url(iv), b64url(tag), b64url(encrypted)].join('.');
}

export function decryptRefreshToken(
  config: GoogleOAuthConfig,
  stored: string,
): string | null {
  const [version, ivPart, tagPart, dataPart] = stored.split('.');
  if (version !== 'v1' || !ivPart || !tagPart || !dataPart) return null;
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      tokenKey(config.tokenSecret),
      Buffer.from(ivPart, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(dataPart, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
}

// ---- Google API 呼び出し（fetch は差し替え可能にしてテストする） ----

export type FetchFn = typeof fetch;

export class GoogleApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function googleFetch(
  fetchFn: FetchFn,
  url: string,
  init: RequestInit & { accessToken?: string },
): Promise<unknown> {
  const { accessToken, headers, ...rest } = init;
  const response = await fetchFn(url, {
    ...rest,
    headers: {
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
  });
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!response.ok) {
    const detail =
      data && typeof data === 'object'
        ? JSON.stringify(data).slice(0, 400)
        : String(data ?? '').slice(0, 400);
    throw new GoogleApiError(
      response.status,
      `Google API ${response.status}: ${detail}`,
    );
  }
  return data;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : {};
}

export interface GoogleTokenResult {
  accessToken: string;
  refreshToken: string | null;
  scope: string | null;
}

export async function exchangeGoogleCode(
  config: GoogleOAuthConfig,
  input: { code: string; redirectUri: string },
  fetchFn: FetchFn = fetch,
): Promise<GoogleTokenResult> {
  const data = asRecord(
    await googleFetch(fetchFn, 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: input.code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: input.redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    }),
  );
  if (typeof data.access_token !== 'string') {
    throw new GoogleApiError(502, 'Google からアクセストークンを受け取れませんでした');
  }
  return {
    accessToken: data.access_token,
    refreshToken:
      typeof data.refresh_token === 'string' ? data.refresh_token : null,
    scope: typeof data.scope === 'string' ? data.scope : null,
  };
}

export async function refreshGoogleAccessToken(
  config: GoogleOAuthConfig,
  refreshToken: string,
  fetchFn: FetchFn = fetch,
): Promise<string> {
  const data = asRecord(
    await googleFetch(fetchFn, 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        refresh_token: refreshToken,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        grant_type: 'refresh_token',
      }).toString(),
    }),
  );
  if (typeof data.access_token !== 'string') {
    throw new GoogleApiError(502, 'Google のアクセストークンを更新できませんでした');
  }
  return data.access_token;
}

export async function revokeGoogleToken(
  token: string,
  fetchFn: FetchFn = fetch,
): Promise<void> {
  await googleFetch(fetchFn, 'https://oauth2.googleapis.com/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }).toString(),
  });
}

export async function fetchGoogleEmail(
  accessToken: string,
  fetchFn: FetchFn = fetch,
): Promise<string | null> {
  try {
    const data = asRecord(
      await googleFetch(
        fetchFn,
        'https://openidconnect.googleapis.com/v1/userinfo',
        { method: 'GET', accessToken },
      ),
    );
    return typeof data.email === 'string' ? data.email : null;
  } catch {
    return null;
  }
}

// ---- 自動設定 ----

export interface MeasurementSetupStep {
  key: string;
  label: string;
  status: 'done' | 'pending' | 'failed' | 'skipped';
  detail: string;
}

export interface MeasurementSetupResult {
  steps: MeasurementSetupStep[];
  /** GA4 測定ID（作成・既存確認できた場合） */
  gaMeasurementId: string | null;
  gaPropertyId: string | null;
  gaAccountId: string | null;
  /** GSC 所有権確認コード（取得できた場合） */
  googleSiteVerification: string | null;
  gscVerified: boolean;
  /** GA アカウント自体が無く、管理人の一度きりの作成が要る */
  needsGaAccount: boolean;
}

/** キーイベントとして登録するイベント（行動＋完了）。 */
export const MEASUREMENT_KEY_EVENTS = [
  MEASUREMENT_EVENTS.inquiryOpen,
  MEASUREMENT_EVENTS.applyOpen,
  MEASUREMENT_EVENTS.inquirySubmit,
  MEASUREMENT_EVENTS.signupSubmit,
  MEASUREMENT_EVENTS.couponClaim,
] as const;

export interface MeasurementSetupInput {
  accessToken: string;
  /** 特設サイトURL（GSC プロパティ・GA4 データストリームの対象） */
  siteUrl: string;
  /** GA4 プロパティ名（プロジェクト名） */
  displayName: string;
  /** 既に作った GA4 プロパティ（あれば再作成しない） */
  existingGaPropertyId: string | null;
  /** サイトマップURL（送信を試みる。対象外なら失敗として記録） */
  sitemapUrl: string;
}

/**
 * 承認後にシステムが行う設定一式。各手順は独立に成否を記録し、
 * 1つ失敗しても残りは進める（再実行で続きから直せる）。
 */
export async function runGoogleMeasurementSetup(
  input: MeasurementSetupInput,
  fetchFn: FetchFn = fetch,
): Promise<MeasurementSetupResult> {
  const steps: MeasurementSetupStep[] = [];
  const result: MeasurementSetupResult = {
    steps,
    gaMeasurementId: null,
    gaPropertyId: input.existingGaPropertyId,
    gaAccountId: null,
    googleSiteVerification: null,
    gscVerified: false,
    needsGaAccount: false,
  };
  const step = (
    key: string,
    label: string,
    status: MeasurementSetupStep['status'],
    detail: string,
  ) => steps.push({ key, label, status, detail });
  const siteUrl = input.siteUrl.endsWith('/')
    ? input.siteUrl
    : `${input.siteUrl}/`;

  // --- GSC: 所有権確認トークン ---
  try {
    const data = asRecord(
      await googleFetch(
        fetchFn,
        'https://www.googleapis.com/siteVerification/v1/token',
        {
          method: 'POST',
          accessToken: input.accessToken,
          body: JSON.stringify({
            site: { identifier: siteUrl, type: 'SITE' },
            verificationMethod: 'META',
          }),
        },
      ),
    );
    const token =
      typeof data.token === 'string'
        ? normalizeGoogleSiteVerification(data.token)
        : null;
    if (token) {
      result.googleSiteVerification = token;
      step('gsc-token', 'GSC所有権確認コードの取得', 'done', '確認コードを保存しました');
    } else {
      step('gsc-token', 'GSC所有権確認コードの取得', 'failed', '確認コードを受け取れませんでした');
    }
  } catch (error) {
    step(
      'gsc-token',
      'GSC所有権確認コードの取得',
      'failed',
      error instanceof Error ? error.message : '失敗しました',
    );
  }

  // --- GSC: 所有権確認（確認タグが特設サイトに出てから通る） ---
  if (result.googleSiteVerification) {
    try {
      await googleFetch(
        fetchFn,
        'https://www.googleapis.com/siteVerification/v1/webResource?verificationMethod=META',
        {
          method: 'POST',
          accessToken: input.accessToken,
          body: JSON.stringify({
            site: { identifier: siteUrl, type: 'SITE' },
          }),
        },
      );
      result.gscVerified = true;
      step('gsc-verify', 'GSC所有権の確認', 'done', '所有権を確認しました');
    } catch (error) {
      step(
        'gsc-verify',
        'GSC所有権の確認',
        'pending',
        '確認タグが特設サイトに反映されたら、もう一度「設定を実行」で確認できます',
      );
      void error;
    }
  }

  // --- GSC: プロパティ追加 ---
  try {
    await googleFetch(
      fetchFn,
      `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}`,
      { method: 'PUT', accessToken: input.accessToken },
    );
    step('gsc-property', 'GSCプロパティの追加', 'done', siteUrl);
  } catch (error) {
    step(
      'gsc-property',
      'GSCプロパティの追加',
      'failed',
      error instanceof Error ? error.message : '失敗しました',
    );
  }

  // --- GSC: サイトマップ送信（プロパティ範囲外なら失敗として記録） ---
  try {
    await googleFetch(
      fetchFn,
      `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps/${encodeURIComponent(input.sitemapUrl)}`,
      { method: 'PUT', accessToken: input.accessToken },
    );
    step('gsc-sitemap', 'サイトマップの送信', 'done', input.sitemapUrl);
  } catch (error) {
    step(
      'gsc-sitemap',
      'サイトマップの送信',
      result.gscVerified ? 'failed' : 'pending',
      '所有権確認後に再実行すると送信できます',
    );
    void error;
  }

  // --- GA4: アカウント確認（アカウント自体は API で作れない） ---
  let accountName: string | null = null;
  try {
    const data = asRecord(
      await googleFetch(
        fetchFn,
        'https://analyticsadmin.googleapis.com/v1beta/accounts',
        { method: 'GET', accessToken: input.accessToken },
      ),
    );
    const accounts = Array.isArray(data.accounts) ? data.accounts : [];
    const first = asRecord(accounts[0]);
    accountName = typeof first.name === 'string' ? first.name : null;
    result.gaAccountId = accountName;
    if (!accountName) {
      result.needsGaAccount = true;
      step(
        'ga-account',
        'GA4アカウントの確認',
        'pending',
        'Googleアナリティクスのアカウントがまだありません。analytics.google.com でアカウントを1つ作ってから、もう一度「設定を実行」してください（プロパティ以降は自動で作ります）',
      );
    } else {
      step('ga-account', 'GA4アカウントの確認', 'done', accountName);
    }
  } catch (error) {
    step(
      'ga-account',
      'GA4アカウントの確認',
      'failed',
      error instanceof Error ? error.message : '失敗しました',
    );
  }

  // --- GA4: プロパティ作成（既存があれば再利用） ---
  if (accountName && !result.gaPropertyId) {
    try {
      const data = asRecord(
        await googleFetch(
          fetchFn,
          'https://analyticsadmin.googleapis.com/v1beta/properties',
          {
            method: 'POST',
            accessToken: input.accessToken,
            body: JSON.stringify({
              parent: accountName,
              displayName: input.displayName.slice(0, 100),
              timeZone: 'Asia/Tokyo',
              currencyCode: 'JPY',
            }),
          },
        ),
      );
      result.gaPropertyId =
        typeof data.name === 'string' ? data.name : null;
      step(
        'ga-property',
        'GA4プロパティの作成',
        result.gaPropertyId ? 'done' : 'failed',
        result.gaPropertyId ?? 'プロパティIDを受け取れませんでした',
      );
    } catch (error) {
      step(
        'ga-property',
        'GA4プロパティの作成',
        'failed',
        error instanceof Error ? error.message : '失敗しました',
      );
    }
  } else if (result.gaPropertyId) {
    step('ga-property', 'GA4プロパティの作成', 'done', `既存 ${result.gaPropertyId}`);
  }

  // --- GA4: ウェブデータストリーム＋測定ID ---
  if (result.gaPropertyId) {
    try {
      const list = asRecord(
        await googleFetch(
          fetchFn,
          `https://analyticsadmin.googleapis.com/v1beta/${result.gaPropertyId}/dataStreams`,
          { method: 'GET', accessToken: input.accessToken },
        ),
      );
      const streams = Array.isArray(list.dataStreams) ? list.dataStreams : [];
      const webStream = streams
        .map(asRecord)
        .find((s) => s.type === 'WEB_DATA_STREAM');
      let stream = webStream;
      if (!stream) {
        stream = asRecord(
          await googleFetch(
            fetchFn,
            `https://analyticsadmin.googleapis.com/v1beta/${result.gaPropertyId}/dataStreams`,
            {
              method: 'POST',
              accessToken: input.accessToken,
              body: JSON.stringify({
                type: 'WEB_DATA_STREAM',
                displayName: input.displayName.slice(0, 100),
                webStreamData: { defaultUri: siteUrl },
              }),
            },
          ),
        );
      }
      const web = asRecord(stream.webStreamData);
      result.gaMeasurementId =
        typeof web.measurementId === 'string' ? web.measurementId : null;
      step(
        'ga-stream',
        'GA4データストリームと測定ID',
        result.gaMeasurementId ? 'done' : 'failed',
        result.gaMeasurementId ?? '測定IDを受け取れませんでした',
      );
    } catch (error) {
      step(
        'ga-stream',
        'GA4データストリームと測定ID',
        'failed',
        error instanceof Error ? error.message : '失敗しました',
      );
    }
  }

  // --- GA4: キーイベント登録（行動・完了の印付け） ---
  if (result.gaPropertyId) {
    try {
      const list = asRecord(
        await googleFetch(
          fetchFn,
          `https://analyticsadmin.googleapis.com/v1beta/${result.gaPropertyId}/keyEvents`,
          { method: 'GET', accessToken: input.accessToken },
        ),
      );
      const existing = new Set(
        (Array.isArray(list.keyEvents) ? list.keyEvents : [])
          .map(asRecord)
          .map((k) => k.eventName)
          .filter((v): v is string => typeof v === 'string'),
      );
      const created: string[] = [];
      for (const eventName of MEASUREMENT_KEY_EVENTS) {
        if (existing.has(eventName)) continue;
        await googleFetch(
          fetchFn,
          `https://analyticsadmin.googleapis.com/v1beta/${result.gaPropertyId}/keyEvents`,
          {
            method: 'POST',
            accessToken: input.accessToken,
            body: JSON.stringify({
              eventName,
              countingMethod: 'ONCE_PER_EVENT',
            }),
          },
        );
        created.push(eventName);
      }
      step(
        'ga-key-events',
        'GA4キーイベントの登録',
        'done',
        created.length > 0
          ? `登録: ${created.join(', ')}`
          : '登録済みです',
      );
    } catch (error) {
      step(
        'ga-key-events',
        'GA4キーイベントの登録',
        'failed',
        error instanceof Error ? error.message : '失敗しました',
      );
    }
  }

  return result;
}

// ---- レポート（AI が読む数字） ----

export interface MeasurementReport {
  days: number;
  ga: {
    propertyId: string;
    totals: Record<string, number>;
    events: Record<string, number>;
    topPages: Array<{ page: string; views: number }>;
  } | null;
  gaError: string | null;
  gsc: {
    siteUrl: string;
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
    topQueries: Array<{ query: string; clicks: number; impressions: number }>;
    topPages: Array<{ page: string; clicks: number; impressions: number }>;
  } | null;
  gscError: string | null;
}

function dateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export async function fetchMeasurementReport(
  input: {
    accessToken: string;
    siteUrl: string;
    gaPropertyId: string | null;
    days: number;
    now?: Date;
  },
  fetchFn: FetchFn = fetch,
): Promise<MeasurementReport> {
  const days = [1, 7, 28, 90].includes(input.days) ? input.days : 28;
  const now = input.now ?? new Date();
  const end = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const start = new Date(end.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
  const report: MeasurementReport = {
    days,
    ga: null,
    gaError: null,
    gsc: null,
    gscError: null,
  };

  if (input.gaPropertyId) {
    try {
      const run = async (body: Record<string, unknown>) =>
        asRecord(
          await googleFetch(
            fetchFn,
            `https://analyticsdata.googleapis.com/v1beta/${input.gaPropertyId}:runReport`,
            {
              method: 'POST',
              accessToken: input.accessToken,
              body: JSON.stringify(body),
            },
          ),
        );
      const dateRanges = [
        { startDate: dateString(start), endDate: dateString(end) },
      ];
      const totalsData = await run({
        dateRanges,
        metrics: [
          { name: 'totalUsers' },
          { name: 'sessions' },
          { name: 'screenPageViews' },
        ],
      });
      const totalsRow = asRecord(
        (Array.isArray(totalsData.rows) ? totalsData.rows : [])[0],
      );
      const metricValues = Array.isArray(totalsRow.metricValues)
        ? totalsRow.metricValues.map(asRecord)
        : [];
      const num = (v: unknown) => {
        const n = Number(asRecord(v).value);
        return Number.isFinite(n) ? n : 0;
      };
      const eventsData = await run({
        dateRanges,
        dimensions: [{ name: 'eventName' }],
        metrics: [{ name: 'eventCount' }],
      });
      const events: Record<string, number> = {};
      for (const row of Array.isArray(eventsData.rows)
        ? eventsData.rows
        : []) {
        const r = asRecord(row);
        const dims = Array.isArray(r.dimensionValues)
          ? r.dimensionValues.map(asRecord)
          : [];
        const mets = Array.isArray(r.metricValues) ? r.metricValues : [];
        if (typeof dims[0]?.value === 'string') {
          events[dims[0].value] = num(mets[0]);
        }
      }
      const pagesData = await run({
        dateRanges,
        dimensions: [{ name: 'pagePath' }],
        metrics: [{ name: 'screenPageViews' }],
        orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
        limit: 10,
      });
      const topPages = (Array.isArray(pagesData.rows) ? pagesData.rows : [])
        .map(asRecord)
        .map((r) => {
          const dims = Array.isArray(r.dimensionValues)
            ? r.dimensionValues.map(asRecord)
            : [];
          const mets = Array.isArray(r.metricValues) ? r.metricValues : [];
          return {
            page: typeof dims[0]?.value === 'string' ? dims[0].value : '',
            views: num(mets[0]),
          };
        })
        .filter((p) => p.page);
      report.ga = {
        propertyId: input.gaPropertyId,
        totals: {
          totalUsers: num(metricValues[0]),
          sessions: num(metricValues[1]),
          screenPageViews: num(metricValues[2]),
        },
        events,
        topPages,
      };
    } catch (error) {
      report.gaError =
        error instanceof Error ? error.message : 'GA4の取得に失敗しました';
    }
  } else {
    report.gaError = 'GA4プロパティがまだ作られていません';
  }

  try {
    const siteUrl = input.siteUrl.endsWith('/')
      ? input.siteUrl
      : `${input.siteUrl}/`;
    const query = async (body: Record<string, unknown>) =>
      asRecord(
        await googleFetch(
          fetchFn,
          `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
          {
            method: 'POST',
            accessToken: input.accessToken,
            body: JSON.stringify(body),
          },
        ),
      );
    const range = { startDate: dateString(start), endDate: dateString(end) };
    const totals = await query({ ...range });
    const totalRow = asRecord(
      (Array.isArray(totals.rows) ? totals.rows : [])[0],
    );
    const byQuery = await query({
      ...range,
      dimensions: ['query'],
      rowLimit: 10,
    });
    const byPage = await query({
      ...range,
      dimensions: ['page'],
      rowLimit: 10,
    });
    const rows = (data: Record<string, unknown>, key: string) =>
      (Array.isArray(data.rows) ? data.rows : []).map(asRecord).map((r) => ({
        [key]:
          Array.isArray(r.keys) && typeof r.keys[0] === 'string'
            ? r.keys[0]
            : '',
        clicks: typeof r.clicks === 'number' ? r.clicks : 0,
        impressions: typeof r.impressions === 'number' ? r.impressions : 0,
      }));
    report.gsc = {
      siteUrl,
      clicks: typeof totalRow.clicks === 'number' ? totalRow.clicks : 0,
      impressions:
        typeof totalRow.impressions === 'number' ? totalRow.impressions : 0,
      ctr: typeof totalRow.ctr === 'number' ? totalRow.ctr : 0,
      position:
        typeof totalRow.position === 'number' ? totalRow.position : 0,
      topQueries: rows(byQuery, 'query') as MeasurementReport['gsc'] extends infer T
        ? T extends { topQueries: infer Q }
          ? Q
          : never
        : never,
      topPages: rows(byPage, 'page') as MeasurementReport['gsc'] extends infer T
        ? T extends { topPages: infer P }
          ? P
          : never
        : never,
    };
  } catch (error) {
    report.gscError =
      error instanceof Error ? error.message : 'GSCの取得に失敗しました';
  }

  return report;
}
