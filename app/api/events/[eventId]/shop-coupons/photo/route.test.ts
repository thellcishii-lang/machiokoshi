// app/api/events/[eventId]/shop-coupons/photo/route.test.ts
// クーポン画像アップロード API（参加店本人）: 参加店ガードと画像検証を
// 通して Storage 保存につながること、協賛アカウントは 403 になることを
// 検証する。Storage はモックする。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const mocks = vi.hoisted(() => ({
  requireEventExhibitor: vi.fn(),
  save: vi.fn(),
  makePublic: vi.fn(),
  file: vi.fn(),
}));

vi.mock('@/lib/event-auth', () => ({
  requireEventExhibitor: mocks.requireEventExhibitor,
}));
vi.mock('firebase-admin/storage', () => ({
  getStorage: () => ({
    bucket: () => ({ name: 'test-bucket', file: mocks.file }),
  }),
}));

import { POST } from './route';

const EVENT_ID = 'event-1';

function callPost(file: File | null) {
  const form = new FormData();
  if (file) form.append('file', file);
  return POST(
    new Request(
      `http://localhost/api/events/${EVENT_ID}/shop-coupons/photo`,
      { method: 'POST', body: form },
    ),
    { params: Promise.resolve({ eventId: EVENT_ID }) },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireEventExhibitor.mockResolvedValue({
    event: { id: EVENT_ID },
    exhibitor: { id: 'shop-1', kind: 'shop' },
  });
  mocks.file.mockReturnValue({
    save: mocks.save,
    makePublic: mocks.makePublic,
  });
  mocks.save.mockResolvedValue(undefined);
  mocks.makePublic.mockResolvedValue(undefined);
});

describe('POST /api/events/[eventId]/shop-coupons/photo', () => {
  it('正常アップロードで url と storagePath を返す', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'a.png', {
      type: 'image/png',
    });
    const response = await callPost(file);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.storagePath).toMatch(
      /^events\/event-1\/coupon-photos\/.+\.png$/,
    );
    expect(body.url).toBe(
      `https://storage.googleapis.com/test-bucket/${body.storagePath}`,
    );
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.makePublic).toHaveBeenCalledTimes(1);
  });

  it('協賛アカウントは 403 で、保存しない', async () => {
    mocks.requireEventExhibitor.mockResolvedValue({
      event: { id: EVENT_ID },
      exhibitor: { id: 'ad-1', kind: 'advertiser' },
    });
    const file = new File([new Uint8Array([1])], 'a.jpg', {
      type: 'image/jpeg',
    });
    const response = await callPost(file);
    expect(response.status).toBe(403);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('対応外の形式は 400 で、保存しない', async () => {
    const file = new File([new Uint8Array([1])], 'a.gif', {
      type: 'image/gif',
    });
    const response = await callPost(file);
    expect(response.status).toBe(400);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('参加店でなければガードのエラーをそのまま返し、保存しない', async () => {
    mocks.requireEventExhibitor.mockResolvedValue({
      error: NextResponse.json({ error: '認証が必要です' }, { status: 401 }),
    });
    const file = new File([new Uint8Array([1])], 'a.jpg', {
      type: 'image/jpeg',
    });
    const response = await callPost(file);
    expect(response.status).toBe(401);
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
