// lib/pricing.ts
// 町おこしの料金（石井さん決定 2026-12-29）。
// - 月額 ¥39,800 で購読者無制限・配信無制限（プロジェクトは契約あたり3つまで）
// - ¥78,000 の料金段階は廃止（従量は TC で隠さずもらう）
// - TC 基本枠は契約（3プロジェクトでプール）ごとに月1パック含む
// - 追加 TC は 1パック = 1,000,000 TC / ¥2,500・月のサブスク
// 公開LPの文言は石井さんが直す（ここはシステム側の正）。
import { TC_INCLUDED_PACKS, TC_PER_PACK, TC_PRICE_YEN_PER_PACK } from './transfer-credit';

export const MACHIOKOSHI_MONTHLY_PRICE_YEN = 39_800;
export const MACHIOKOSHI_MAX_PROJECTS_PER_CONTRACT = 3;

export interface MachiokoshiPricing {
  monthlyPriceYen: number;
  maxProjectsPerContract: number;
  /** null = 無制限 */
  subscriberCap: null;
  /** null = 無制限 */
  deliveryCap: null;
  tcIncludedPacksPerMonth: number;
  tcPerPack: number;
  tcPriceYenPerPackPerMonth: number;
}

/** 料金段階は ¥39,800 の1本だけ（¥78,000 段階は無い）。 */
export const MACHIOKOSHI_PRICING: MachiokoshiPricing = {
  monthlyPriceYen: MACHIOKOSHI_MONTHLY_PRICE_YEN,
  maxProjectsPerContract: MACHIOKOSHI_MAX_PROJECTS_PER_CONTRACT,
  subscriberCap: null,
  deliveryCap: null,
  tcIncludedPacksPerMonth: TC_INCLUDED_PACKS,
  tcPerPack: TC_PER_PACK,
  tcPriceYenPerPackPerMonth: TC_PRICE_YEN_PER_PACK,
};

/** 本体サブスクの次回請求額（本体 + 購入TCパック分を合算）。 */
export function combinedMonthlyPriceYen(purchasedTcPacks: number): number {
  const packs = Math.max(0, Math.floor(purchasedTcPacks));
  return MACHIOKOSHI_MONTHLY_PRICE_YEN + packs * TC_PRICE_YEN_PER_PACK;
}
