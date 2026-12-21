// app/api/ai/v1/events/[eventId]/exhibitors/[exhibitorId]/route.test.ts
// AI編集の参加店1件 API:
// - 協賛（advertiser）は対象外（404）
// - 種類変更は断る
// - 削除は confirmed 必須で、履歴ガードの 409 をそのまま返す
import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireAiEditKey: vi.fn(),
  getExhibitor: vi.fn(),
  updateExhibitorLpPage: vi.fn(),
  updateExhibitorByOrganizer: vi.fn(),
  deleteExhibitorByOrganizer: vi.fn(),
  recordAiEditLog: vi.fn(),
}));

vi.mock('@/lib/firebase-admin', () => ({ db: {} }));
vi.mock('@/lib/event-auth', () => ({
  requireAiEditKey: mocks.requireAiEditKey,
}));
vi.mock('@/lib/event-coupon', () => ({
  getExhibitor: mocks.getExhibitor,
  updateExhibitorLpPage: mocks.updateExhibitorLpPage,
}));
vi.mock('@/lib/exhibitor-access', () => ({
  ExhibitorAccessError: class ExhibitorAccessError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
  updateExhibitorByOrganizer: mocks.updateExhibitorByOrganizer,
  deleteExhibitorByOrganizer: mocks.deleteExhibitorByOrganizer,
}));
vi.mock('@/lib/event-ai-edit', () => ({
  recordAiEditLog: mocks.recordAiEditLog,
}));

import { ExhibitorAccessError } from '@/lib/exhibitor-access';
import { DELETE, GET, PATCH } from './route';

const EVENT_ID = 'event-1';
const SHOP_ID = 'shop-1';

function request(method: string, body?: unknown) {
  return new Request(
    `http://localhost/api/ai/v1/events/${EVENT_ID}/exhibitors/${SHOP_ID}`,
    {
      method,
      headers: { 'Content-Type': 'application/json', 'X-AI-Key': 'secret' },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );
}

const params = {
  params: Promise.resolve({ eventId: EVENT_ID, exhibitorId: SHOP_ID }),
};

const SHOP = {
  id: SHOP_ID,
  name: '八百屋',
  email: 'shop@example.com',
  kind: 'shop',
  source: 'admin',
  delistedAt: null,
  closedAt: null,
  lpPage: null,
  pageStyle: 'basic',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAiEditKey.mockResolvedValue({
    keyId: 'aikey_1',
    keyLabel: '自宅のClaude',
    event: { id: EVENT_ID, ownerUid: 'owner-1' },
  });
  mocks.getExhibitor.mockResolvedValue(SHOP);
  mocks.updateExhibitorByOrganizer.mockResolvedValue(undefined);
  mocks.updateExhibitorLpPage.mockResolvedValue(undefined);
  mocks.deleteExhibitorByOrganizer.mockResolvedValue(undefined);
  mocks.recordAiEditLog.mockResolvedValue(undefined);
});

describe('exhibitors/[exhibitorId]', () => {
  it('協賛は 404（この入口の対象外）', async () => {
    mocks.getExhibitor.mockResolvedValue({ ...SHOP, kind: 'advertiser' });
    const response = await GET(request('GET'), params);
    expect(response.status).toBe(404);
  });

  it('PATCH で名前を変更する', async () => {
    const response = await PATCH(request('PATCH', { name: '新八百屋' }), params);
    expect(response.status).toBe(200);
    expect(mocks.updateExhibitorByOrganizer).toHaveBeenCalledWith(
      expect.objectContaining({ name: '新八百屋' }),
    );
  });

  it('LP必須スロットが不足したまま pageStyle=lp は 400 + lpMissing で断る', async () => {
    const response = await PATCH(
      request('PATCH', {
        pageStyle: 'lp',
        lpPage: { catchCopy: '新鮮な野菜を毎日' },
      }),
      params,
    );
    expect(response.status).toBe(400);
    const data = await response.json();
    expect(data.lpMissing).toEqual(
      expect.arrayContaining(['メニュー・価格', '営業時間', 'お店の場所']),
    );
    expect(mocks.updateExhibitorLpPage).not.toHaveBeenCalled();
  });

  it('LP必須スロットがそろえば pageStyle=lp で保存できる（主写真は必須でない）', async () => {
    const response = await PATCH(
      request('PATCH', {
        pageStyle: 'lp',
        lpPage: {
          catchCopy: '新鮮な野菜を毎日',
          shop: {
            menuItems: [{ name: '飯能カレー', price: 900, couponPrice: 800 }],
            shopInfo: { hours: '9:00〜18:00', location: '飯能駅から徒歩5分' },
          },
        },
      }),
      params,
    );
    expect(response.status).toBe(200);
    expect(mocks.updateExhibitorLpPage).toHaveBeenCalledWith(
      EVENT_ID,
      SHOP_ID,
      expect.objectContaining({ catchCopy: '新鮮な野菜を毎日' }),
      'lp',
    );
  });

  it('PATCH の種類変更は 400 で断る', async () => {
    const response = await PATCH(
      request('PATCH', { kind: 'advertiser' }),
      params,
    );
    expect(response.status).toBe(400);
    expect(mocks.updateExhibitorByOrganizer).not.toHaveBeenCalled();
  });

  it('DELETE は confirmed が無ければ 409 で削除しない', async () => {
    const response = await DELETE(request('DELETE', {}), params);
    expect(response.status).toBe(409);
    const data = await response.json();
    expect(data.confirmationRequired).toBe(true);
    expect(mocks.deleteExhibitorByOrganizer).not.toHaveBeenCalled();
  });

  it('DELETE は confirmed で削除する', async () => {
    const response = await DELETE(request('DELETE', { confirmed: true }), params);
    expect(response.status).toBe(200);
    expect(mocks.deleteExhibitorByOrganizer).toHaveBeenCalledWith({
      eventId: EVENT_ID,
      exhibitorId: SHOP_ID,
    });
  });

  it('履歴がある参加店の削除は 409 の理由をそのまま返す', async () => {
    mocks.deleteExhibitorByOrganizer.mockRejectedValue(
      new ExhibitorAccessError('クーポンの履歴があるため削除できません', 409),
    );
    const response = await DELETE(request('DELETE', { confirmed: true }), params);
    expect(response.status).toBe(409);
    const data = await response.json();
    expect(data.error).toContain('クーポン');
  });

  it('認証で弾かれたらそのエラーを返す', async () => {
    mocks.requireAiEditKey.mockResolvedValue({
      error: NextResponse.json({ error: 'キー不一致' }, { status: 401 }),
    });
    const response = await DELETE(request('DELETE', { confirmed: true }), params);
    expect(response.status).toBe(401);
  });
});
