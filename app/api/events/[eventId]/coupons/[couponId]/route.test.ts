// app/api/events/[eventId]/coupons/[couponId]/route.test.ts
// 管理人のクーポン変更 API: 一覧カードでの画像差し替え・取り外しの
// 受け口として、imageUrl を updateCoupon に委譲することを検証する。
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireEventOwner: vi.fn(),
  getCoupon: vi.fn(),
  updateCoupon: vi.fn(),
}));

vi.mock('@/lib/event-auth', () => ({
  requireEventOwner: mocks.requireEventOwner,
}));
vi.mock('@/lib/event-coupon', () => ({
  getCoupon: mocks.getCoupon,
  updateCoupon: mocks.updateCoupon,
}));

import { PUT } from './route';

const EVENT_ID = 'event-1';
const COUPON_ID = 'coupon-1';

const COUPON = {
  id: COUPON_ID,
  exhibitorId: 'shop-1',
  exhibitorName: '店A',
  title: 'クーポン1',
  description: '',
  keywords: [],
  active: true,
  imageUrl: null,
  issuedBy: 'shop',
  paymentPending: false,
  feeAmount: null,
  approvalStatus: 'approved',
};

function callPut(body: Record<string, unknown>) {
  return PUT(
    new Request(
      `http://localhost/api/events/${EVENT_ID}/coupons/${COUPON_ID}`,
      {
        method: 'PUT',
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json' },
      },
    ),
    { params: Promise.resolve({ eventId: EVENT_ID, couponId: COUPON_ID }) },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireEventOwner.mockResolvedValue({
    uid: 'owner-1',
    event: { id: EVENT_ID },
  });
  mocks.getCoupon.mockResolvedValue({ ...COUPON });
  mocks.updateCoupon.mockImplementation(
    async (
      _eventId: string,
      _couponId: string,
      input: { imageUrl?: string | null },
    ) => ({
      ...COUPON,
      imageUrl: input.imageUrl !== undefined ? input.imageUrl : COUPON.imageUrl,
    }),
  );
});

describe('PUT /api/events/[eventId]/coupons/[couponId]', () => {
  it('imageUrl を設定できる', async () => {
    const response = await callPut({ imageUrl: 'https://example.com/new.jpg' });
    expect(response.status).toBe(200);
    expect(mocks.updateCoupon).toHaveBeenCalledWith(
      EVENT_ID,
      COUPON_ID,
      expect.objectContaining({ imageUrl: 'https://example.com/new.jpg' }),
    );
    const body = await response.json();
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

  it('クーポンが無ければ 404', async () => {
    mocks.getCoupon.mockResolvedValue(null);
    const response = await callPut({ imageUrl: 'https://example.com/new.jpg' });
    expect(response.status).toBe(404);
    expect(mocks.updateCoupon).not.toHaveBeenCalled();
  });
});
