import { describe, expect, it } from 'vitest';
import {
  combinedMonthlyPriceYen,
  MACHIOKOSHI_PRICING,
} from './pricing';

describe('pricing（2026-12-29決定）', () => {
  it('¥39,800で購読者・配信無制限、¥78,000段階は無い', () => {
    expect(MACHIOKOSHI_PRICING.monthlyPriceYen).toBe(39_800);
    expect(MACHIOKOSHI_PRICING.subscriberCap).toBeNull();
    expect(MACHIOKOSHI_PRICING.deliveryCap).toBeNull();
    expect(MACHIOKOSHI_PRICING.maxProjectsPerContract).toBe(3);
    expect(JSON.stringify(MACHIOKOSHI_PRICING)).not.toContain('78000');
  });

  it('基本枠は契約ごとに月1パック、追加は¥2,500/パック・月', () => {
    expect(MACHIOKOSHI_PRICING.tcIncludedPacksPerMonth).toBe(1);
    expect(MACHIOKOSHI_PRICING.tcPerPack).toBe(1_000_000);
    expect(MACHIOKOSHI_PRICING.tcPriceYenPerPackPerMonth).toBe(2_500);
  });

  it('次回請求は本体+TC合算', () => {
    expect(combinedMonthlyPriceYen(0)).toBe(39_800);
    expect(combinedMonthlyPriceYen(1)).toBe(42_300);
    expect(combinedMonthlyPriceYen(3)).toBe(47_300);
  });
});
