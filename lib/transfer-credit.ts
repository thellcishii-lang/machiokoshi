// lib/transfer-credit.ts
// 転送クレジット（TC）の単位・料金・判定（純粋関数のみ）。
// 石井さん決定（2026-12-28）:
// - 原価 ¥1,000 分 = 1,000,000 TC（1 TC = 原価 ¥0.001）
// - 1,000,000 TC を ¥2,500 のサブスクで売る
// - 使用率 50%超で黄色、75%超で赤、100%でお客さんは開けても転送できない
// 2026-12-29 決定:
// - 基本枠は契約（3プロジェクトでプール）ごとに月1パック含む
// - 100%時のお客さん文言は「ただいま混み合っています」
// - 途中購入は価格だけ日割り、枠はその月も満額（+1,000,000 TC/パック）
// - リセットは暦月ではなく請求サイクル（次回引き落とし日にリセットし、
//   基本1パック+購入パックから開始。繰り越しなし）
//
// 単位の根拠（2026-12-28 時点の試算単価、為替 ¥162/$）:
// - 帯域 $0.20/GiB → 0.4MB の表示で約 ¥0.0127 = 約13 TC
//   （ページを毎回転送すると 1回開くごとに十数 TC かかる）
// - Firestore 読み取り $0.038/10万件・書き込み $0.115/10万件、
//   リクエスト $0.40/100万件 → 小さい API 1回は約 ¥0.001 = 約1 TC
// つまり効くのは「開く回数 × 転送量」。画面・公開データを端末側
// キャッシュに置き、毎日ログインは小さい API だけにすると、
// 5万人が毎日ログインしても月約150万 TC（原価約 ¥1,500、
// キャッシュが効く分を引くと約 ¥1,150 目標）に収まる。

export const TC_PER_PACK = 1_000_000;
export const TC_COST_YEN_PER_PACK = 1_000;
export const TC_PRICE_YEN_PER_PACK = 2_500;
export const TC_YEN_PER_CREDIT = TC_COST_YEN_PER_PACK / TC_PER_PACK;
/** 基本枠（契約ごとに月1パック含む。3プロジェクトでプール） */
export const TC_INCLUDED_PACKS = 1;
/** TC をプールするプロジェクト数（契約あたり） */
export const TC_POOLED_PROJECT_LIMIT = 3;
/** 100%到達時にお客さんへ出す文言 */
export const TC_CUSTOMER_BLOCKED_MESSAGE = 'ただいま混み合っています';

const FX_YEN_PER_USD = 162;
const BANDWIDTH_USD_PER_GIB = 0.2;
const FIRESTORE_READ_USD_PER_100K = 0.038;
const FIRESTORE_WRITE_USD_PER_100K = 0.115;
const REQUEST_USD_PER_MILLION = 0.4;

/** 実転送バイト数から TC を出す（帯域原価 ÷ ¥0.001、切り上げ）。 */
export function tcForBytes(bytes: number): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0;
  const yen = (bytes / 1024 ** 3) * BANDWIDTH_USD_PER_GIB * FX_YEN_PER_USD;
  return Math.ceil(yen / TC_YEN_PER_CREDIT);
}

/** Firestore 読み書き件数から TC を出す。 */
export function tcForFirestore(reads: number, writes: number): number {
  const yen =
    ((Math.max(0, reads) * FIRESTORE_READ_USD_PER_100K) / 100_000 +
      (Math.max(0, writes) * FIRESTORE_WRITE_USD_PER_100K) / 100_000) *
    FX_YEN_PER_USD;
  return Math.ceil(yen / TC_YEN_PER_CREDIT);
}

/** API リクエスト1回分の TC（リクエスト課金分）。 */
export function tcForRequest(): number {
  const yen = (REQUEST_USD_PER_MILLION / 1_000_000) * FX_YEN_PER_USD;
  return Math.max(1, Math.ceil(yen / TC_YEN_PER_CREDIT));
}

export type TransferCreditLevel = 'ok' | 'yellow' | 'red' | 'blocked';

export interface TransferCreditStatus {
  /** 請求サイクルの期間キー（サイクル開始日 'YYYY-MM-DD'。未設定時は暦月） */
  month: string;
  periodStart: string | null;
  /** 次回引き落とし日（この日にリセット）。未設定なら null */
  periodEnd: string | null;
  resetType: 'billing-cycle' | 'calendar-month';
  /** 'contract' = 3プロジェクトでプール */
  scope: 'contract' | 'project';
  pooledProjectLimit: number;
  usedTc: number;
  allowanceTc: number;
  includedPacks: number;
  purchasedPacks: number;
  /** 0〜100（100超は100に丸める表示用） */
  percent: number;
  level: TransferCreditLevel;
  blocked: boolean;
  priceYenPerPack: number;
  tcPerPack: number;
}

export function transferCreditLevel(usedTc: number, allowanceTc: number): TransferCreditLevel {
  if (allowanceTc <= 0) return usedTc > 0 ? 'blocked' : 'ok';
  const ratio = usedTc / allowanceTc;
  if (ratio >= 1) return 'blocked';
  if (ratio > 0.75) return 'red';
  if (ratio > 0.5) return 'yellow';
  return 'ok';
}

export function buildTransferCreditStatus(input: {
  month: string;
  usedTc: number;
  includedPacks?: number;
  purchasedPacks?: number;
  periodStart?: string | null;
  periodEnd?: string | null;
  resetType?: 'billing-cycle' | 'calendar-month';
  scope?: 'contract' | 'project';
}): TransferCreditStatus {
  const includedPacks = Math.max(0, Math.floor(input.includedPacks ?? TC_INCLUDED_PACKS));
  const purchasedPacks = Math.max(0, Math.floor(input.purchasedPacks ?? 0));
  const allowanceTc = (includedPacks + purchasedPacks) * TC_PER_PACK;
  const usedTc = Math.max(0, Math.floor(input.usedTc));
  const level = transferCreditLevel(usedTc, allowanceTc);
  return {
    month: input.month,
    periodStart: input.periodStart ?? null,
    periodEnd: input.periodEnd ?? null,
    resetType: input.resetType ?? 'calendar-month',
    scope: input.scope ?? 'project',
    pooledProjectLimit: TC_POOLED_PROJECT_LIMIT,
    usedTc,
    allowanceTc,
    includedPacks,
    purchasedPacks,
    percent: allowanceTc > 0 ? Math.min(100, Math.floor((usedTc / allowanceTc) * 100)) : 100,
    level,
    blocked: level === 'blocked',
    priceYenPerPack: TC_PRICE_YEN_PER_PACK,
    tcPerPack: TC_PER_PACK,
  };
}

/** JST の月キー（'YYYY-MM'）。請求日が未設定の契約だけの暫定リセット用。 */
export function tcMonthKey(now: Date = new Date()): string {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return `${jst.getUTCFullYear()}-${String(jst.getUTCMonth() + 1).padStart(2, '0')}`;
}

export interface CustomerTransferAction {
  eventId: string;
  action: string;
  /** 見積 TC（実バイト計測する入口は 0 にして二重計上しない） */
  tc: number;
}

export type TransferKind = 'customer' | 'operator' | 'page' | 'asset';

export interface TransferClassification extends CustomerTransferAction {
  kind: TransferKind;
  /** 100%到達時に止めるか。購入・ログイン導線だけ止めない */
  blockAtLimit: boolean;
  /** 本文サイズから翻訳料を見積もる入口（チャット投稿・翻訳・配信/クーポン作成） */
  translationEstimate: boolean;
}

// ─── 全経路の分類（2026-12-30 穴塞ぎ）───
// 原則: プロジェクトに紐づく転送・処理は「分類に無いもの」も含め
// 全部数える（既定で計測）。数えていない経路があると、人数が
// 増えたときにその分がそのまま赤字になるため。
// - お客さん向け API: 見積単価（裏の Firestore 読み書き＋応答サイズ分を
//   含む保守的な値）。公開一覧系は実バイト計測（tc=0）
// - 運営向け API（管理人・参加店・協賛・AI）: 数えて、100%で止める。
//   ただし購入・残高確認・ログインだけは止めない（買えないと詰むため）
// - 画面の殻（HTML/JS/CSS）: ページ表示ごとに見積計上。100%では
//   小さい「混み合っています」画面に差し替え、殻の転送自体を止める
// - 静的素材: Referer のプロジェクトへ見積計上（止めるのは画面側）
const CUSTOMER_ACTIONS: Array<{ pattern: RegExp; action: string; tc: number }> = [
  { pattern: /^public$/, action: 'public', tc: 0 }, // 実バイトで計測
  { pattern: /^coupons\/public$/, action: 'coupons-public', tc: 0 },
  { pattern: /^shops\/public$/, action: 'shops-public', tc: 0 },
  { pattern: /^ads\/public$/, action: 'ads-public', tc: 0 },
  { pattern: /^advertisers\/public$/, action: 'advertisers-public', tc: 0 },
  { pattern: /^info-pdfs\/public$/, action: 'info-pdfs-public', tc: 0 },
  { pattern: /^reviews\/(public|recent)$/, action: 'reviews-public', tc: 0 },
  { pattern: /^site\/pages\/[^/]+$/, action: 'site-page', tc: 0 },
  { pattern: /^media\//, action: 'media', tc: 0 }, // 実バイトで計測（media route）
  { pattern: /^coupons\/[^/]+\/claim$/, action: 'coupon-claim', tc: 3 },
  { pattern: /^notices$/, action: 'notices', tc: 3 },
  { pattern: /^my-(claims|stamps|reviews)$/, action: 'my', tc: 3 },
  { pattern: /^login-bonus$/, action: 'login-bonus', tc: 2 },
  { pattern: /^gacha(\/draw)?$/, action: 'gacha', tc: 3 },
  { pattern: /^register$/, action: 'register', tc: 5 },
  { pattern: /^registration-status$/, action: 'registration-status', tc: 2 },
  { pattern: /^chat\/translate$/, action: 'chat-translate', tc: 2 },
  { pattern: /^chat(\/.*)?$/, action: 'chat', tc: 5 },
  { pattern: /^reviews(\/photo)?$/, action: 'reviews', tc: 5 },
  { pattern: /^ranking$/, action: 'ranking', tc: 5 },
  { pattern: /^language$/, action: 'language', tc: 2 },
  { pattern: /^admission-qr$/, action: 'admission-qr', tc: 3 },
  { pattern: /^free-coupons\/redeem$/, action: 'free-coupon-redeem', tc: 3 },
  { pattern: /^notifications\/off$/, action: 'notifications-off', tc: 2 },
  { pattern: /^apply(\/.*)?$/, action: 'apply', tc: 10 },
  { pattern: /^options\/apply$/, action: 'options-apply', tc: 10 },
  { pattern: /^sms-gate$/, action: 'sms-gate', tc: 2 },
  { pattern: /^redeem$/, action: 'redeem', tc: 5 },
];

// 運営向け（数える・100%で止める。購入とログインだけ例外）
const OPERATOR_PATTERNS: Array<{ pattern: RegExp; action: string; tc: number }> = [
  { pattern: /^transfer-credit(\/.*)?$/, action: 'transfer-credit', tc: 2 },
  { pattern: /^exhibitor-login$/, action: 'exhibitor-login', tc: 2 },
  { pattern: /export/, action: 'export', tc: 100 },
  { pattern: /^ranking\/recompute$/, action: 'ranking-recompute', tc: 100 },
  { pattern: /^campaigns(\/.*)?$/, action: 'campaigns', tc: 20 },
  { pattern: /^info-pdfs(\/.*)?$/, action: 'info-pdfs', tc: 50 },
  { pattern: /^site-image$/, action: 'site-image', tc: 5 },
  { pattern: /^social-posts(\/.*)?$/, action: 'social-posts', tc: 10 },
  { pattern: /^chat\/(exhibitor|inbox|moderation|settings)(\/.*)?$/, action: 'chat-operator', tc: 5 },
];

const OPERATOR_PREFIXES = [
  'site-settings', 'site-pages', 'site-legal', 'site-seo', 'exhibitors',
  'exhibitor-me', 'exhibitor-password', 'exhibitor-coupons',
  'exhibitor-ai-keys', 'ai-edit-keys', 'ai-edit-logs', 'shop-ad',
  'shop-billings', 'shop-charges', 'shop-coupons', 'shop-profile',
  'shop-push-requests', 'ads', 'coupons', 'stamps', 'push-requests', 'google-measurement',
  'social-queue', 'social-queue-keys', 'top-placement', 'custom-domain',
  'end',
];

function isOperatorRest(rest: string): boolean {
  if (OPERATOR_PATTERNS.some((e) => e.pattern.test(rest))) return true;
  const head = rest.split('/')[0];
  if (head === 'ads' && rest === 'ads/public') return false;
  if (head === 'coupons' && (rest === 'coupons/public' || /^coupons\/[^/]+\/claim$/.test(rest))) return false;
  if (head === 'reviews' && rest.endsWith('/visibility')) return true;
  return OPERATOR_PREFIXES.includes(head);
}

function operatorTc(rest: string): { action: string; tc: number } {
  for (const entry of OPERATOR_PATTERNS) {
    if (entry.pattern.test(rest)) return { action: entry.action, tc: entry.tc };
  }
  return { action: 'operator', tc: 5 };
}

/** 翻訳料を見積もる入口か（本文の文字数×言語数で課金されるため） */
function needsTranslationEstimate(rest: string): boolean {
  return (
    /^chat(\/threads(\/[^/]+)?|\/open\/[^/]+|\/translate)?$/.test(rest) ||
    /^campaigns$/.test(rest) ||
    /^coupons$/.test(rest) ||
    /^coupons\/[^/]+$/.test(rest) ||
    /^push-requests$/.test(rest) ||
    /^shop-push-requests$/.test(rest)
  );
}

const EXEMPT_RESTS = [/^transfer-credit(\/.*)?$/, /^exhibitor-login$/];

/**
 * プロジェクトに紐づく全経路の分類。対象外（プロジェクト無し）は null。
 * 未知の /api/events/{id}/* も既定でお客さん向けとして数える。
 */
export function classifyTransfer(
  pathname: string,
  refererPathname?: string | null,
): TransferClassification | null {
  // AI 連携（プロジェクト単位）: 暴走ループも含め数えて止める
  const ai = pathname.match(/^\/api\/ai\/v1\/events\/([^/]+)\/(.+)$/);
  if (ai) {
    return {
      eventId: ai[1],
      action: 'ai',
      tc: ai[2].startsWith('images') ? 5 : 10,
      kind: 'operator',
      blockAtLimit: true,
      translationEstimate: /^(push|coupons)/.test(ai[2]),
    };
  }
  // manifest（ホーム画面アイコン等）
  const manifest = pathname.match(/^\/api\/manifest\/event\/([^/]+)$/);
  if (manifest) {
    return { eventId: manifest[1], action: 'manifest', tc: 2, kind: 'customer', blockAtLimit: true, translationEstimate: false };
  }
  const api = pathname.match(/^\/api\/events\/([^/]+)\/(.+)$/);
  if (api) {
    const [, eventId, rest] = api;
    if (isOperatorRest(rest)) {
      const { action, tc } = operatorTc(rest);
      return {
        eventId, action, tc, kind: 'operator',
        blockAtLimit: !EXEMPT_RESTS.some((p) => p.test(rest)),
        translationEstimate: needsTranslationEstimate(rest),
      };
    }
    for (const entry of CUSTOMER_ACTIONS) {
      if (entry.pattern.test(rest)) {
        return {
          eventId, action: entry.action, tc: entry.tc, kind: 'customer',
          blockAtLimit: true,
          translationEstimate: needsTranslationEstimate(rest),
        };
      }
    }
    // 未分類は既定で数える（保守的な見積）
    return { eventId, action: 'customer-other', tc: 5, kind: 'customer', blockAtLimit: true, translationEstimate: needsTranslationEstimate(rest) };
  }
  // 画面の殻
  const customerPage = pathname.match(/^\/e\/([^/]+)(\/.*)?$/);
  if (customerPage) {
    const rest = customerPage[2] ?? '';
    const operatorPage = /^\/(shop|redeem|advertiser|advertiser-login)(\/|$)/.test(rest);
    return {
      eventId: customerPage[1],
      action: operatorPage ? 'operator-page' : 'customer-page',
      tc: 5,
      kind: 'page',
      blockAtLimit: true,
      translationEstimate: false,
    };
  }
  const adminPage = pathname.match(/^\/event-admin\/([^/]+)(\/.*)?$/);
  if (adminPage) {
    const rest = adminPage[2] ?? '';
    // ダッシュボード（ゲージ・追加購入）と課金画面は止めない
    const exempt = rest === '' || rest === '/' || rest.startsWith('/billing');
    return {
      eventId: adminPage[1],
      action: 'admin-page',
      tc: 5,
      kind: 'page',
      blockAtLimit: !exempt,
      translationEstimate: false,
    };
  }
  // 静的素材（JS/CSS/アイコン）: Referer のプロジェクトへ計上
  if (
    (pathname.startsWith('/_next/static/') ||
      pathname.startsWith('/icon-') ||
      pathname === '/firebase-messaging-sw.js') &&
    refererPathname
  ) {
    const ref = refererPathname.match(/^\/(?:e|event-admin)\/([^/]+)/);
    if (ref) {
      return {
        eventId: ref[1],
        action: 'static-asset',
        tc: pathname.endsWith('.js') ? 4 : 1,
        kind: 'asset',
        blockAtLimit: false,
        translationEstimate: false,
      };
    }
  }
  return null;
}

/**
 * 旧 API（互換用）。お客さん向け API の分類だけ返す。
 */
export function classifyCustomerTransfer(
  pathname: string,
): CustomerTransferAction | null {
  const c = classifyTransfer(pathname);
  if (!c || c.kind !== 'customer') return null;
  return { eventId: c.eventId, action: c.action, tc: c.tc };
}

/**
 * 公開 GET のキャッシュ方針。CDN（s-maxage）に載せると配信回数を
 * 数えられず帯域だけ発生するため、端末キャッシュ（private）に寄せる。
 * 端末キャッシュに当たった分は転送自体が発生しない。
 */
export const TC_PUBLIC_CACHE_CONTROL = 'private, max-age=300';

/** 翻訳料の TC（Cloud Translation $20/100万文字・言語ごと） */
export function tcForTranslation(chars: number, languages: number): number {
  if (chars <= 0 || languages <= 0) return 0;
  const yen = (chars * languages * 20 * FX_YEN_PER_USD) / 1_000_000;
  return Math.ceil(yen / TC_YEN_PER_CREDIT);
}

/**
 * 本文バイト数から翻訳料を見積もる（保守的）。
 * 日本語は約3バイト/文字、翻訳は最大3言語（原文以外）へ行くため
 * 1バイトあたり約3.3 TC。JSON のキー等も含めて切り上げる。
 */
export function tcForTranslationEstimate(bodyBytes: number, singleLanguage = false): number {
  if (!Number.isFinite(bodyBytes) || bodyBytes <= 0) return 0;
  const chars = Math.ceil(bodyBytes / 3);
  return tcForTranslation(chars, singleLanguage ? 1 : 3);
}

/** Storage の公開 URL を計測付き media 経由 URL に書き換える */
export function rewriteStorageUrl(
  url: string,
  origin: string,
  eventId: string,
): string {
  // 旧形式2種: storage.googleapis.com/<bucket>/<path> と
  // firebasestorage.googleapis.com/v0/b/<bucket>/o/<path%2F...>?alt=media&token=...
  // （getDownloadURL のトークン付き。Storage 非公開化後は直読み不可のため
  // 保存済み URL もここで media 経由へ寄せる）
  const match =
    url.match(
      /^https:\/\/storage\.googleapis\.com\/[^/]+\/((?:events|organizers)\/[^?#]+)/,
    ) ??
    url.match(
      /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[^/]+\/o\/([^?#]+)/,
    );
  if (!match) return url;
  let path = match[1];
  try {
    path = decodeURIComponent(path);
  } catch {
    return url;
  }
  const inEvent =
    path.startsWith(`events/${eventId}/`) ||
    new RegExp(`^organizers/[^/]+/events/${eventId}/`).test(path);
  if (!inEvent) return url;
  return `${origin}/api/events/${eventId}/media/${path}`;
}

/** ポータルアイコンの旧 Storage URL を計測・制限付き配信口へ書き換える */
export function rewritePortalIconUrl(url: string, origin: string): string {
  const match =
    url.match(
      /^https:\/\/storage\.googleapis\.com\/[^/]+\/(portalIcons\/[^?#]+)/,
    ) ??
    url.match(
      /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[^/]+\/o\/([^?#]+)/,
    );
  if (!match) return url;
  let path = match[1];
  try {
    path = decodeURIComponent(path);
  } catch {
    return url;
  }
  if (!path.startsWith('portalIcons/')) return url;
  return `${origin}/api/portal/media/${path}`;
}

/** JSON 内の Storage URL を再帰的に media 経由へ書き換える */
export function rewriteStorageUrls<T>(value: T, origin: string, eventId: string): T {
  if (typeof value === 'string') {
    return rewriteStorageUrl(value, origin, eventId) as T;
  }
  if (Array.isArray(value)) {
    return value.map((v) => rewriteStorageUrls(v, origin, eventId)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = rewriteStorageUrls(v, origin, eventId);
    }
    return out as T;
  }
  return value;
}

// ─── 請求サイクル期間 ───
// 例: サイクル20日目に1パック追加 → 価格は残り1/3の日割りだが
// 枠は即 +1,000,000 TC。次回引き落とし日にリセットし、
// 基本1,000,000 + 購入1,000,000 = 2,000,000 TC から開始する。

export interface TcBillingCycle {
  /** サイクル開始日 'YYYY-MM-DD'（JST） */
  cycleStartDate: string;
  /** 次回引き落とし日 'YYYY-MM-DD'（JST）。この日にリセット */
  nextBillingDate: string;
}

export interface TcPeriod {
  /** 台帳ドキュメントキー（サイクル開始日。未設定時は暦月 'YYYY-MM'） */
  periodKey: string;
  periodStart: string | null;
  periodEnd: string | null;
  resetType: 'billing-cycle' | 'calendar-month';
  /** 期間が進んでいた場合の新しいサイクル（保存し直す）。変化なしは null */
  rolledCycle: TcBillingCycle | null;
}

function isDateKey(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** 'YYYY-MM-DD' に1か月足す（月末は翌月末日に丸める）。 */
export function addOneMonthDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const nextMonth = m === 12 ? 1 : m + 1;
  const nextYear = m === 12 ? y + 1 : y;
  const lastDay = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function jstDateKey(now: Date): string {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10);
}

/**
 * 今の TC 期間を求める（純粋関数）。
 * 請求サイクルが設定されていれば次回引き落とし日でリセットし、
 * 過ぎていればサイクルを月単位で進める（繰り越しなし）。
 * 未設定の契約は請求日が分かるまで暦月で暫定リセットする。
 */
export function tcPeriodFor(
  cycle: Partial<TcBillingCycle> | null | undefined,
  now: Date = new Date(),
): TcPeriod {
  if (!cycle || !isDateKey(cycle.cycleStartDate) || !isDateKey(cycle.nextBillingDate)) {
    return {
      periodKey: tcMonthKey(now),
      periodStart: null,
      periodEnd: null,
      resetType: 'calendar-month',
      rolledCycle: null,
    };
  }
  let start = cycle.cycleStartDate;
  let end = cycle.nextBillingDate;
  const today = jstDateKey(now);
  let rolled = false;
  // 引き落とし日当日は新しいサイクルの開始（リセット済み）として扱う
  while (today >= end) {
    start = end;
    end = addOneMonthDateKey(end);
    rolled = true;
  }
  return {
    periodKey: start,
    periodStart: start,
    periodEnd: end,
    resetType: 'billing-cycle',
    rolledCycle: rolled ? { cycleStartDate: start, nextBillingDate: end } : null,
  };
}
