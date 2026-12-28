import { describe, expect, it } from 'vitest';
import {
  buildTransferCreditStatus,
  classifyCustomerTransfer,
  tcForBytes,
  tcMonthKey,
  transferCreditLevel,
} from './transfer-credit';

describe('transfer-credit', () => {
  it('0.4MB の転送は十数 TC、小さい API は約1 TC の世界', () => {
    expect(tcForBytes(400_000)).toBeGreaterThanOrEqual(10);
    expect(tcForBytes(400_000)).toBeLessThanOrEqual(16);
    expect(tcForBytes(500)).toBe(1);
    expect(tcForBytes(0)).toBe(0);
  });

  it('50%超で黄色、75%超で赤、100%でブロック', () => {
    expect(transferCreditLevel(500_000, 1_000_000)).toBe('ok');
    expect(transferCreditLevel(500_001, 1_000_000)).toBe('yellow');
    expect(transferCreditLevel(750_000, 1_000_000)).toBe('yellow');
    expect(transferCreditLevel(750_001, 1_000_000)).toBe('red');
    expect(transferCreditLevel(1_000_000, 1_000_000)).toBe('blocked');
  });

  it('基本1パック＋購入パックが枠になる', () => {
    const status = buildTransferCreditStatus({
      month: '2026-12',
      usedTc: 1_500_000,
      purchasedPacks: 1,
    });
    expect(status.allowanceTc).toBe(2_000_000);
    expect(status.percent).toBe(75);
    expect(status.level).toBe('yellow');
    expect(status.priceYenPerPack).toBe(2_500);
  });

  it('お客さん向けだけを分類し、管理・店舗系は対象外', () => {
    expect(classifyCustomerTransfer('/api/events/e1/login-bonus')?.tc).toBe(1);
    expect(classifyCustomerTransfer('/api/events/e1/public')?.tc).toBe(0);
    expect(classifyCustomerTransfer('/api/events/e1/coupons/c1/claim')?.action).toBe(
      'coupon-claim',
    );
    expect(classifyCustomerTransfer('/api/events/e1/site-settings')).toBeNull();
    expect(classifyCustomerTransfer('/api/events/e1/exhibitors')).toBeNull();
    expect(classifyCustomerTransfer('/api/events/e1/shop-billings')).toBeNull();
    expect(classifyCustomerTransfer('/event-admin/e1')).toBeNull();
  });

  it('月キーは JST', () => {
    expect(tcMonthKey(new Date('2026-12-31T15:30:00Z'))).toBe('2027-01');
    expect(tcMonthKey(new Date('2026-12-31T14:30:00Z'))).toBe('2026-12');
  });
});
