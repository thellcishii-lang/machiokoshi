// app/api/ai/v1/events/[eventId]/coupons/route.test.ts
// AI編集のクーポン取得・作成:
// - 一覧には imageUrl がそのまま入る
// - 作成では imageUrl を createCoupon に渡す（省略時は undefined）
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireAiEditKey: vi.fn(),
  createCoupon: vi.fn(),
  listCoupons: vi.fn(),
  recordAiEditLog: vi.fn(),
}));

vi.mock('@/lib/firebase-admin', () => ({ db: { __db: true } }));
vi.mock('@/lib/event-auth', () => ({
  requireAiEditKey: mocks.requireAiEditKey,
}));
vi.mock('@/lib/event-coupon', () => ({
  createCoupon: mocks.createCoupon,
  listCoupons: mocks.listCoupons,
}));
vi.mock('@/lib/event-ai-edit', () => ({
  recordAiEditLog: mocks.recordAiEditLog,
}));

import { GET, POST } from './route';

const EVENT_ID = 'event-1';

const COUPON = {
  id: 'coupon-1',
  exhibitorId: 'shop-1',
  exhibitorName: '店A',
  title: 'りんご飴',
  description: '',
  keywords: [],
  active: true,
  imageUrl: 'https://example.com/apple.jpg',
};

function callPost(body: Record<string, unknown>) {
  return POST(
    new Request(`http://localhost/api/ai/v1/events/${EVENT_ID}/coupons`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
    }),
    { params: Promise.resolve({ eventId: EVENT_ID }) },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAiEditKey.mockResolvedValue({
    keyId: 'key-1',
    keyLabel: 'テストキー',
    event: { id: EVENT_ID },
  });
  mocks.listCoupons.mockResolvedValue([{ ...COUPON }]);
  mocks.createCoupon.mockImplementation(
    async (_eventId: string, input: { imageUrl?: string | null }) => ({
      ...COUPON,
      imageUrl: input.imageUrl ?? null,
    }),
  );
  mocks.recordAiEditLog.mockResolvedValue(undefined);
});

describe('GET（一覧）', () => {
  it('一覧に imageUrl が入る', async () => {
    const res = await GET(
      new Request(`http://localhost/api/ai/v1/events/${EVENT_ID}/coupons`),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.coupons[0].imageUrl).toBe('https://example.com/apple.jpg');
  });
});

describe('POST（作成）', () => {
  it('imageUrl を付けて作成できる', async () => {
    const res = await callPost({
      exhibitorId: 'shop-1',
      title: 'りんご飴',
      imageUrl: 'https://example.com/apple.jpg',
    });
    expect(res.status).toBe(201);
    expect(mocks.createCoupon).toHaveBeenCalledWith(
      EVENT_ID,
      expect.objectContaining({ imageUrl: 'https://example.com/apple.jpg' }),
    );
    const body = await res.json();
    expect(body.coupon.imageUrl).toBe('https://example.com/apple.jpg');
  });

  it('imageUrl を省略したら undefined で委譲する（画像なし）', async () => {
    const res = await callPost({ exhibitorId: 'shop-1', title: 'りんご飴' });
    expect(res.status).toBe(201);
    expect(mocks.createCoupon).toHaveBeenCalledWith(
      EVENT_ID,
      expect.objectContaining({ imageUrl: undefined }),
    );
  });
});
