// lib/transfer-credit.ts
// 転送クレジット（TC）の単位・料金・判定（純粋関数のみ）。
// 石井さん決定（2026-12-28）:
// - 原価 ¥1,000 分 = 1,000,000 TC（1 TC = 原価 ¥0.001）
// - 1,000,000 TC を ¥2,500 のサブスクで売る
// - 使用率 50%超で黄色、75%超で赤、100%でお客さんは開けても転送できない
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
/** 基本枠（プロジェクトごとに月1パック含む想定。要確認） */
export const TC_INCLUDED_PACKS = 1;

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
  month: string;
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
}): TransferCreditStatus {
  const includedPacks = Math.max(0, Math.floor(input.includedPacks ?? TC_INCLUDED_PACKS));
  const purchasedPacks = Math.max(0, Math.floor(input.purchasedPacks ?? 0));
  const allowanceTc = (includedPacks + purchasedPacks) * TC_PER_PACK;
  const usedTc = Math.max(0, Math.floor(input.usedTc));
  const level = transferCreditLevel(usedTc, allowanceTc);
  return {
    month: input.month,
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

/** JST の月キー（'YYYY-MM'）。TC は暦月でリセットする。 */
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

// お客さん向けデータ転送 API の分類。管理人・参加店・協賛・AI・
// 課金まわりは対象外（止めると運営が止まるため）。
const CUSTOMER_ACTIONS: Array<{ pattern: RegExp; action: string; tc: number }> = [
  { pattern: /^public$/, action: 'public', tc: 0 }, // 実バイトで計測
  { pattern: /^coupons\/public$/, action: 'coupons-public', tc: 2 },
  { pattern: /^coupons\/[^/]+\/claim$/, action: 'coupon-claim', tc: 2 },
  { pattern: /^shops\/public$/, action: 'shops-public', tc: 2 },
  { pattern: /^ads\/public$/, action: 'ads-public', tc: 1 },
  { pattern: /^advertisers\/public$/, action: 'advertisers-public', tc: 1 },
  { pattern: /^info-pdfs\/public$/, action: 'info-pdfs-public', tc: 1 },
  { pattern: /^notices$/, action: 'notices', tc: 1 },
  { pattern: /^my-claims$/, action: 'my-claims', tc: 1 },
  { pattern: /^my-stamps$/, action: 'my-stamps', tc: 1 },
  { pattern: /^my-reviews$/, action: 'my-reviews', tc: 1 },
  { pattern: /^login-bonus$/, action: 'login-bonus', tc: 1 },
  { pattern: /^gacha(\/draw)?$/, action: 'gacha', tc: 1 },
  { pattern: /^register$/, action: 'register', tc: 2 },
  { pattern: /^registration-status$/, action: 'registration-status', tc: 1 },
  { pattern: /^chat(\/.*)?$/, action: 'chat', tc: 2 },
  { pattern: /^reviews(\/photo)?$/, action: 'reviews', tc: 2 },
  { pattern: /^ranking$/, action: 'ranking', tc: 1 },
  { pattern: /^language$/, action: 'language', tc: 1 },
  { pattern: /^admission-qr$/, action: 'admission-qr', tc: 1 },
  { pattern: /^free-coupons\/redeem$/, action: 'free-coupon-redeem', tc: 2 },
  { pattern: /^notifications\/off$/, action: 'notifications-off', tc: 1 },
];

/**
 * パスがお客さん向け転送 API なら分類を返す。対象外は null。
 * 例: /api/events/{eventId}/login-bonus
 */
export function classifyCustomerTransfer(
  pathname: string,
): CustomerTransferAction | null {
  const match = pathname.match(/^\/api\/events\/([^/]+)\/(.+)$/);
  if (!match) return null;
  const [, eventId, rest] = match;
  for (const entry of CUSTOMER_ACTIONS) {
    if (entry.pattern.test(rest)) {
      return { eventId, action: entry.action, tc: entry.tc };
    }
  }
  return null;
}

/** 公開 GET のキャッシュ方針（CDN＋端末。プレビューは対象外）。 */
export const TC_PUBLIC_CACHE_CONTROL =
  'public, s-maxage=300, stale-while-revalidate=3600';
