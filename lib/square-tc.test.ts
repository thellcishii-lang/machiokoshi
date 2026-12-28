import { describe, expect, it, vi } from 'vitest';
import {
  chargeTcProration,
  prorateTcPurchase,
  squareTcConfig,
  updateSubscriptionCombinedPrice,
} from './square-tc';

describe('square-tc 日割り', () => {
  it('20日目（残り10日/30日）追加は価格1/3、次回は本体+TC合算', () => {
    const r = prorateTcPurchase({
      packs: 1,
      now: new Date('2026-12-20T12:00:00+09:00'),
      cycleStartDate: '2026-12-01',
      nextBillingDate: '2026-12-31',
    });
    expect(r.cycleDays).toBe(30);
    expect(r.remainingDays).toBe(11);
    // 残り11日分（当日含む切り上げ）。枠は別途満額+1,000,000 TC
    expect(r.immediateChargeYen).toBe(Math.ceil((2_500 * 11) / 30));
    expect(r.nextMonthlyPriceYen).toBe(42_300);
  });

  it('残り1/3ちょうどなら ¥834（切り上げ）', () => {
    const r = prorateTcPurchase({
      packs: 1,
      now: new Date('2026-12-21T00:00:00+09:00'),
      cycleStartDate: '2026-12-01',
      nextBillingDate: '2026-12-31',
    });
    expect(r.remainingDays).toBe(10);
    expect(r.immediateChargeYen).toBe(834);
  });

  it('日割りが最低金額未満なら即時課金しない', () => {
    const r = prorateTcPurchase({
      packs: 1,
      now: new Date('2026-12-30T12:00:00+09:00'),
      cycleStartDate: '2026-12-01',
      nextBillingDate: '2026-12-31',
    });
    expect(r.proratedYen).toBeLessThan(100);
    expect(r.immediateChargeYen).toBe(0);
  });

  it('設定は環境変数だけ（未設定は null）', () => {
    expect(squareTcConfig({})).toBeNull();
    expect(squareTcConfig({ SQUARE_ACCESS_TOKEN: 'test-token' })?.baseUrl).toBe(
      'https://connect.squareup.com',
    );
  });

  it('Payments API で日割り課金、Subscriptions API で次回合算', async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = [];
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({
        url: String(url),
        method: init?.method ?? 'GET',
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      const payload = String(url).includes('/v2/payments')
        ? { payment: { id: 'pay1', status: 'COMPLETED' } }
        : init?.method === 'GET'
          ? { subscription: { version: 3 } }
          : { subscription: {} };
      return new Response(JSON.stringify(payload), { status: 200 });
    }) as unknown as typeof fetch;
    const config = squareTcConfig({ SQUARE_ACCESS_TOKEN: 'test-token' })!;
    const charge = await chargeTcProration(
      config,
      {
        amountYen: 834,
        customerId: 'cust1',
        cardId: 'card1',
        idempotencyKey: 'key1',
      },
      fetchFn,
    );
    expect(charge.paymentId).toBe('pay1');
    const combined = await updateSubscriptionCombinedPrice(
      config,
      { subscriptionId: 'sub1', purchasedTcPacks: 1 },
      fetchFn,
    );
    expect(combined.monthlyPriceYen).toBe(42_300);
    expect(calls[0].body).toMatchObject({
      source_id: 'card1',
      amount_money: { amount: 834, currency: 'JPY' },
    });
    expect(calls[2].body).toMatchObject({
      subscription: {
        version: 3,
        price_override_money: { amount: 42_300, currency: 'JPY' },
      },
    });
  });
});
