// app/api/ai/v1/events/[eventId]/coupons/[couponId]/route.test.ts
// AI編集のクーポン削除と編集: 取得記録があるクーポンは 409、無ければ
// 削除できて変更ログが残ること、編集で imageUrl を updateCoupon に
// 渡すこと（null で取り外し・省略で変更なし）を検証する。
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireAiEditKey: vi.fn(),
  deleteCoupon: vi.fn(),
  getCoupon: vi.fn(),
  updateCoupon: vi.fn(),
  recordAiEditLog: vi.fn(),
}));

vi.mock('@/lib/firebase-admin', () => ({ db: { __db: true } }));
vi.mock('@/lib/event-auth', () => ({
  requireAiEditKey: mocks.requireAiEditKey,
}));
vi.mock('@/lib/event-coupon', () => ({
  deleteCoupon: mocks.deleteCoupon,
  getCoupon: mocks.getCoupon,
  updateCoupon: mocks.updateCoupon,
}));
vi.mock('@/lib/event-ai-edit', () => ({
  recordAiEditLog: mocks.recordAiEditLog,
}));

import { DELETE, PUT } from './route';

const EVENT_ID = 'event-1';
const COUPON_ID = 'coupon-1';

function callPut(body: Record<string, unknown>) {
  return PUT(
    new Request(
      `http://localhost/api/ai/v1/events/${EVENT_ID}/coupons/${COUPON_ID}`,
      {
        method: 'PUT',
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json' },
      },
    ),
    { params: Promise.resolve({ eventId: EVENT_ID, couponId: COUPON_ID }) },
  );
}

function callDelete() {
  return DELETE(
    new Request(
      `http://localhost/api/ai/v1/events/${EVENT_ID}/coupons/${COUPON_ID}`,
      { method: 'DELETE' },
    ),
    { params: Promise.resolve({ eventId: EVENT_ID, couponId: COUPON_ID }) },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAiEditKey.mockResolvedValue({
    keyId: 'key-1',
    keyLabel: 'テストキー',
    event: { id: EVENT_ID },
  });
  mocks.deleteCoupon.mockResolvedValue({
    ok: true,
    coupon: { id: COUPON_ID, exhibitorName: '店A', title: 'クーポン1' },
  });
  mocks.recordAiEditLog.mockResolvedValue(undefined);
});

describe('DELETE（クーポン削除）', () => {
  it('取得記録が無ければ削除できてログが残る', async () => {
    const res = await callDelete();
    expect(res.status).toBe(200);
    expect(mocks.deleteCoupon).toHaveBeenCalledWith(EVENT_ID, COUPON_ID);
    expect(mocks.recordAiEditLog).toHaveBeenCalledWith(
      expect.anything(),
      EVENT_ID,
      expect.objectContaining({ action: 'delete', target: `coupons/${COUPON_ID}` }),
    );
  });

  it('取得記録があるクーポンは 409 で削除できない', async () => {
    mocks.deleteCoupon.mockResolvedValue({
      ok: false,
      reason: 'has-claims',
      coupon: { id: COUPON_ID },
      claimedCount: 2,
      redeemedCount: 0,
    });
    const res = await callDelete();
    expect(res.status).toBe(409);
    expect(mocks.recordAiEditLog).not.toHaveBeenCalled();
  });

  it('クーポンが無ければ 404', async () => {
    mocks.deleteCoupon.mockResolvedValue({ ok: false, reason: 'not-found' });
    const res = await callDelete();
    expect(res.status).toBe(404);
  });
});

describe('PUT（クーポン編集）', () => {
  beforeEach(() => {
    mocks.getCoupon.mockResolvedValue({
      id: COUPON_ID,
      exhibitorName: '店A',
      title: 'クーポン1',
      imageUrl: null,
    });
    mocks.updateCoupon.mockImplementation(
      async (
        _eventId: string,
        _couponId: string,
        input: { imageUrl?: string | null },
      ) => ({
        id: COUPON_ID,
        exhibitorName: '店A',
        title: 'クーポン1',
        active: true,
        imageUrl: input.imageUrl !== undefined ? input.imageUrl : null,
      }),
    );
  });

  it('imageUrl を updateCoupon に渡し、変更後のクーポンを返す', async () => {
    const res = await callPut({ imageUrl: 'https://example.com/new.jpg' });
    expect(res.status).toBe(200);
    expect(mocks.updateCoupon).toHaveBeenCalledWith(
      EVENT_ID,
      COUPON_ID,
      expect.objectContaining({ imageUrl: 'https://example.com/new.jpg' }),
    );
    const body = await res.json();
    expect(body.coupon.imageUrl).toBe('https://example.com/new.jpg');
  });

  it('imageUrl: null で画像を外し、省略したら変更しない', async () => {
    const cleared = await callPut({ imageUrl: null });
    expect(cleared.status).toBe(200);
    expect(mocks.updateCoupon).toHaveBeenLastCalledWith(
      EVENT_ID,
      COUPON_ID,
      expect.objectContaining({ imageUrl: null }),
    );
    const omitted = await callPut({ title: '新しい題' });
    expect(omitted.status).toBe(200);
    expect(mocks.updateCoupon).toHaveBeenLastCalledWith(
      EVENT_ID,
      COUPON_ID,
      expect.objectContaining({ imageUrl: undefined }),
    );
  });
});
