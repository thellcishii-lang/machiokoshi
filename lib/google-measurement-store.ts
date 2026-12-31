// lib/google-measurement-store.ts
// Google OAuth 連携の保管と実行（サーバー専用）。
// refresh token は暗号化して events/{eventId}/googleMeasurement/connection
// に置く。Firestore ルールは admin クレーム以外全拒否のため、
// 管理人本人でもクライアントから直接は読めない。画面・AI へ返すのは
// トークンを除いた状態だけ。
import { db } from './firebase-admin';
import { getEvent, updateEvent } from './event-store';
import { specialSiteUrl } from './special-site';
import {
  decryptRefreshToken,
  encryptRefreshToken,
  fetchGoogleEmail,
  fetchMeasurementReport,
  googleOAuthConfig,
  refreshGoogleAccessToken,
  revokeGoogleToken,
  runGoogleMeasurementSetup,
  type GoogleOAuthConfig,
  type MeasurementReport,
  type MeasurementSetupResult,
  type MeasurementSetupStep,
} from './google-measurement';

export interface GoogleMeasurementConnection {
  /** 承認した Google アカウント（表示用） */
  email: string | null;
  gaAccountId: string | null;
  gaPropertyId: string | null;
  gaMeasurementId: string | null;
  gscSiteUrl: string;
  gscVerified: boolean;
  needsGaAccount: boolean;
  steps: MeasurementSetupStep[];
  connectedAt: string;
  updatedAt: string;
}

interface StoredConnection extends GoogleMeasurementConnection {
  refreshTokenCipher: string;
  scope: string | null;
}

function connectionRef(eventId: string) {
  return db
    .collection('events')
    .doc(eventId)
    .collection('googleMeasurement')
    .doc('connection');
}

export async function getGoogleMeasurementConnection(
  eventId: string,
): Promise<GoogleMeasurementConnection | null> {
  const snap = await connectionRef(eventId).get();
  if (!snap.exists) return null;
  const data = snap.data() as Partial<StoredConnection>;
  return {
    email: data.email ?? null,
    gaAccountId: data.gaAccountId ?? null,
    gaPropertyId: data.gaPropertyId ?? null,
    gaMeasurementId: data.gaMeasurementId ?? null,
    gscSiteUrl: data.gscSiteUrl ?? specialSiteUrl(eventId),
    gscVerified: data.gscVerified === true,
    needsGaAccount: data.needsGaAccount === true,
    steps: Array.isArray(data.steps) ? data.steps : [],
    connectedAt: data.connectedAt ?? '',
    updatedAt: data.updatedAt ?? '',
  };
}

async function getStoredConnection(
  eventId: string,
): Promise<StoredConnection | null> {
  const snap = await connectionRef(eventId).get();
  if (!snap.exists) return null;
  return snap.data() as StoredConnection;
}

/**
 * 承認直後: refresh token を保管し、自動設定まで一気に実行する。
 * 既存の連携がある場合はトークンを差し替えて設定を再実行する。
 */
export async function saveGoogleMeasurementConnection(input: {
  config: GoogleOAuthConfig;
  eventId: string;
  accessToken: string;
  refreshToken: string;
  scope: string | null;
}): Promise<GoogleMeasurementConnection> {
  const email = await fetchGoogleEmail(input.accessToken);
  const existing = await getStoredConnection(input.eventId);
  const now = new Date().toISOString();
  const stored: StoredConnection = {
    refreshTokenCipher: encryptRefreshToken(input.config, input.refreshToken),
    scope: input.scope,
    email,
    gaAccountId: existing?.gaAccountId ?? null,
    gaPropertyId: existing?.gaPropertyId ?? null,
    gaMeasurementId: existing?.gaMeasurementId ?? null,
    gscSiteUrl: specialSiteUrl(input.eventId),
    gscVerified: existing?.gscVerified ?? false,
    needsGaAccount: existing?.needsGaAccount ?? false,
    steps: existing?.steps ?? [],
    connectedAt: existing?.connectedAt ?? now,
    updatedAt: now,
  };
  await connectionRef(input.eventId).set(stored);
  return runGoogleMeasurementSetupForEvent(input.eventId, input.accessToken);
}

/**
 * 自動設定の実行（承認直後・再実行ボタン・AI からの実行で共通）。
 * 測定IDと確認コードはプロジェクト本体にも保存し、計測を始める。
 */
export async function runGoogleMeasurementSetupForEvent(
  eventId: string,
  accessToken?: string,
): Promise<GoogleMeasurementConnection> {
  const config = googleOAuthConfig();
  if (!config) {
    throw new Error('Google連携は未設定です（運営の設定待ち）');
  }
  const stored = await getStoredConnection(eventId);
  if (!stored) {
    throw new Error('Googleと連携されていません');
  }
  const event = await getEvent(eventId);
  if (!event) throw new Error('プロジェクトが見つかりません');

  const token =
    accessToken ??
    (await refreshGoogleAccessToken(
      config,
      decryptRefreshToken(config, stored.refreshTokenCipher) ??
        (() => {
          throw new Error('連携情報が読めません。再度Googleと連携してください');
        })(),
    ));

  const siteUrl = specialSiteUrl(eventId);
  const result: MeasurementSetupResult = await runGoogleMeasurementSetup({
    accessToken: token,
    siteUrl,
    displayName: event.name,
    existingGaPropertyId: stored.gaPropertyId,
    sitemapUrl: 'https://push-taro.com/sitemap-index.xml',
  });

  const patch: {
    gaMeasurementId?: string;
    googleSiteVerification?: string;
  } = {};
  if (result.gaMeasurementId) patch.gaMeasurementId = result.gaMeasurementId;
  if (result.googleSiteVerification) {
    patch.googleSiteVerification = result.googleSiteVerification;
  }
  if (Object.keys(patch).length > 0) {
    await updateEvent(eventId, patch);
  }

  const updated: StoredConnection = {
    ...stored,
    gaAccountId: result.gaAccountId ?? stored.gaAccountId,
    gaPropertyId: result.gaPropertyId ?? stored.gaPropertyId,
    gaMeasurementId: result.gaMeasurementId ?? stored.gaMeasurementId,
    gscSiteUrl: siteUrl,
    gscVerified: result.gscVerified || stored.gscVerified,
    needsGaAccount: result.needsGaAccount,
    steps: result.steps,
    updatedAt: new Date().toISOString(),
  };
  await connectionRef(eventId).set(updated);
  const { refreshTokenCipher: _cipher, scope: _scope, ...publicStatus } =
    updated;
  void _cipher;
  void _scope;
  return publicStatus;
}

/** AI が読むレポート。トークンはサーバー内だけで使う。 */
export async function getGoogleMeasurementReport(
  eventId: string,
  days: number,
): Promise<MeasurementReport> {
  const config = googleOAuthConfig();
  if (!config) {
    throw new Error('Google連携は未設定です（運営の設定待ち）');
  }
  const stored = await getStoredConnection(eventId);
  if (!stored) {
    throw new Error(
      'Googleと連携されていません。管理画面の「Googleと連携する」で承認してもらってください',
    );
  }
  const refreshToken = decryptRefreshToken(config, stored.refreshTokenCipher);
  if (!refreshToken) {
    throw new Error('連携情報が読めません。再度Googleと連携してください');
  }
  const accessToken = await refreshGoogleAccessToken(config, refreshToken);
  return fetchMeasurementReport({
    accessToken,
    siteUrl: stored.gscSiteUrl || specialSiteUrl(eventId),
    gaPropertyId: stored.gaPropertyId,
    days,
  });
}

/** 連携解除: Google 側の許可を取り消し、保管を消す。 */
export async function disconnectGoogleMeasurement(
  eventId: string,
): Promise<void> {
  const config = googleOAuthConfig();
  const stored = await getStoredConnection(eventId);
  if (config && stored) {
    const refreshToken = decryptRefreshToken(
      config,
      stored.refreshTokenCipher,
    );
    if (refreshToken) {
      try {
        await revokeGoogleToken(refreshToken);
      } catch {
        // 既に取り消されている場合などは保管の削除だけ進める
      }
    }
  }
  await connectionRef(eventId).delete();
}
