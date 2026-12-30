import { describe, expect, it } from 'vitest';
import {
  buildTransferCreditStatus,
  classifyCustomerTransfer,
  classifyTransfer,
  rewriteStorageUrl,
  tcForTranslation,
  tcForTranslationEstimate,
  tcForBytes,
  tcMonthKey,
  tcPeriodFor,
  TC_CUSTOMER_BLOCKED_MESSAGE,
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

  it('全経路を分類する（未分類・運営・AI・画面・素材も数える）', () => {
    expect(classifyCustomerTransfer('/api/events/e1/login-bonus')?.tc).toBe(2);
    expect(classifyCustomerTransfer('/api/events/e1/public')?.tc).toBe(0);
    expect(classifyCustomerTransfer('/api/events/e1/coupons/c1/claim')?.action).toBe(
      'coupon-claim',
    );
    // 以前は穴だった経路
    expect(classifyTransfer('/api/events/e1/reviews/public')?.kind).toBe('customer');
    expect(classifyTransfer('/api/events/e1/site/pages/p1')?.kind).toBe('customer');
    expect(classifyTransfer('/api/events/e1/apply/shop')?.kind).toBe('customer');
    expect(classifyTransfer('/api/events/e1/sms-gate')?.kind).toBe('customer');
    expect(classifyTransfer('/api/events/e1/unknown-new-api')?.tc).toBe(5);
    expect(classifyTransfer('/api/manifest/event/e1')?.action).toBe('manifest');
    // 運営・AI も数えて止める。購入とログインだけ止めない
    expect(classifyTransfer('/api/events/e1/site-settings')?.kind).toBe('operator');
    expect(classifyTransfer('/api/events/e1/site-settings')?.blockAtLimit).toBe(true);
    expect(classifyTransfer('/api/events/e1/transfer-credit/purchase')?.blockAtLimit).toBe(false);
    expect(classifyTransfer('/api/events/e1/exhibitor-login')?.blockAtLimit).toBe(false);
    expect(classifyTransfer('/api/ai/v1/events/e1/summary')?.kind).toBe('operator');
    expect(classifyTransfer('/api/events/e1/shop-billings/export')?.tc).toBe(100);
    // 画面の殻と静的素材
    expect(classifyTransfer('/e/e1')?.kind).toBe('page');
    expect(classifyTransfer('/event-admin/e1')?.blockAtLimit).toBe(false);
    expect(classifyTransfer('/event-admin/e1/coupons')?.blockAtLimit).toBe(true);
    expect(
      classifyTransfer('/_next/static/chunks/a.js', '/e/e1')?.action,
    ).toBe('static-asset');
    expect(classifyTransfer('/api/member-chat/threads')).toBeNull();
  });

  it('翻訳料は文字数×言語数で数える', () => {
    // 100文字×3言語 = $0.006 = 約¥0.97 = 約972 TC
    expect(tcForTranslation(100, 3)).toBeGreaterThan(900);
    expect(tcForTranslation(100, 3)).toBeLessThan(1050);
    expect(tcForTranslationEstimate(300)).toBe(tcForTranslation(100, 3));
  });

  it('Storage URL は media 経由へ書き換える', () => {
    expect(
      rewriteStorageUrl(
        'https://storage.googleapis.com/b/events/e1/site-images/a.png',
        'https://example.app',
        'e1',
      ),
    ).toBe('https://example.app/api/events/e1/media/events/e1/site-images/a.png');
    expect(
      rewriteStorageUrl(
        'https://storage.googleapis.com/b/events/other/a.png',
        'https://example.app',
        'e1',
      ),
    ).toBe('https://storage.googleapis.com/b/events/other/a.png');
    // getDownloadURL のトークン付き旧 URL も media 経由へ寄せる
    expect(
      rewriteStorageUrl(
        'https://firebasestorage.googleapis.com/v0/b/b/o/organizers%2Fu1%2Fevents%2Fe1%2Finfo-pdfs%2Fa.pdf?alt=media&token=xxx',
        'https://example.app',
        'e1',
      ),
    ).toBe(
      'https://example.app/api/events/e1/media/organizers/u1/events/e1/info-pdfs/a.pdf',
    );
  });

  it('100%時のお客さん文言', () => {
    expect(TC_CUSTOMER_BLOCKED_MESSAGE).toBe('ただいま混み合っています');
  });

  it('リセットは請求サイクル基準（次回引き落とし日で切替、繰り越しなし）', () => {
    const cycle = { cycleStartDate: '2026-12-01', nextBillingDate: '2026-12-31' };
    const mid = tcPeriodFor(cycle, new Date('2026-12-20T00:00:00+09:00'));
    expect(mid.periodKey).toBe('2026-12-01');
    expect(mid.periodEnd).toBe('2026-12-31');
    expect(mid.resetType).toBe('billing-cycle');
    // 引き落とし日当日は新サイクル（基本+購入で再開する期間）
    const reset = tcPeriodFor(cycle, new Date('2026-12-31T00:00:00+09:00'));
    expect(reset.periodKey).toBe('2026-12-31');
    expect(reset.periodEnd).toBe('2027-01-31');
    expect(reset.rolledCycle).toEqual({
      cycleStartDate: '2026-12-31',
      nextBillingDate: '2027-01-31',
    });
    // 月末丸め
    const jan = tcPeriodFor(
      { cycleStartDate: '2027-01-31', nextBillingDate: '2027-02-28' },
      new Date('2027-02-28T00:00:00+09:00'),
    );
    expect(jan.periodEnd).toBe('2027-03-28');
  });

  it('請求日未設定は暫定で暦月', () => {
    const p = tcPeriodFor(null, new Date('2026-12-20T00:00:00+09:00'));
    expect(p.periodKey).toBe('2026-12');
    expect(p.resetType).toBe('calendar-month');
  });

  it('月キーは JST', () => {
    expect(tcMonthKey(new Date('2026-12-31T15:30:00Z'))).toBe('2027-01');
    expect(tcMonthKey(new Date('2026-12-31T14:30:00Z'))).toBe('2026-12');
  });
});
