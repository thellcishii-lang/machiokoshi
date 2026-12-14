// app/api/ai/v1/events/[eventId]/exhibitors/route.test.ts
// AI編集の参加店 API:
// - 一覧は参加店（shop）だけを返す（協賛は advertisers 側）
// - 登録は管理画面と同じ経路（住所必須の強制を含む）
// - kind='advertiser' の登録は断る
import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireAiEditKey: vi.fn(),
  listExhibitors: vi.fn(),
  registerExhibitor: vi.fn(),
  parseRegistrationAddress: vi.fn(),
  findOrganizerByOwnerUid: vi.fn(),
  recordAiEditLog: vi.fn(),
}));

vi.mock('@/lib/firebase-admin', () => ({ db: {} }));
vi.mock('@/lib/event-auth', () => ({
  requireAiEditKey: mocks.requireAiEditKey,
}));
vi.mock('@/lib/event-coupon', () => ({
  listExhibitors: mocks.listExhibitors,
}));
vi.mock('@/lib/exhibitor-access', () => ({
  ExhibitorAccessError: class ExhibitorAccessError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
  parseRegistrationAddress: mocks.parseRegistrationAddress,
  registerExhibitor: mocks.registerExhibitor,
}));
vi.mock('@/lib/organizers', () => ({
  findOrganizerByOwnerUid: mocks.findOrganizerByOwnerUid,
}));
vi.mock('@/lib/event-ai-edit', () => ({
  recordAiEditLog: mocks.recordAiEditLog,
}));

import { GET, POST } from './route';

const EVENT_ID = 'event-1';

function request(method: string, body?: unknown) {
  return new Request(`http://localhost/api/ai/v1/events/${EVENT_ID}/exhibitors`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-AI-Key': 'secret' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const params = { params: Promise.resolve({ eventId: EVENT_ID }) };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAiEditKey.mockResolvedValue({
    keyId: 'aikey_1',
    keyLabel: '自宅のClaude',
    event: { id: EVENT_ID, ownerUid: 'owner-1', name: 'テスト商店街' },
  });
  mocks.listExhibitors.mockResolvedValue([
    {
      id: 'shop-1',
      name: '八百屋',
      email: 'shop@example.com',
      kind: 'shop',
      source: 'admin',
      delistedAt: null,
      closedAt: null,
    },
    {
      id: 'ad-1',
      name: '協賛社',
      email: 'ad@example.com',
      kind: 'advertiser',
      source: 'admin',
      delistedAt: null,
      closedAt: null,
    },
  ]);
  mocks.findOrganizerByOwnerUid.mockResolvedValue({
    billingOptionEnabled: false,
  });
  mocks.parseRegistrationAddress.mockReturnValue({ ok: true, value: null });
  mocks.registerExhibitor.mockResolvedValue({
    exhibitorId: 'shop-2',
    email: 'new@example.com',
    mailSent: true,
  });
  mocks.recordAiEditLog.mockResolvedValue(undefined);
});

describe('GET /api/ai/v1/events/[eventId]/exhibitors', () => {
  it('参加店だけを返す（協賛は含めない）', async () => {
    const response = await GET(request('GET'), params);
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.exhibitors).toHaveLength(1);
    expect(data.exhibitors[0].id).toBe('shop-1');
  });
});

describe('POST /api/ai/v1/events/[eventId]/exhibitors', () => {
  it('認証で弾かれたら登録しない', async () => {
    mocks.requireAiEditKey.mockResolvedValue({
      error: NextResponse.json({ error: 'キー不一致' }, { status: 401 }),
    });
    const response = await POST(
      request('POST', { name: '新店', email: 'new@example.com' }),
      params,
    );
    expect(response.status).toBe(401);
    expect(mocks.registerExhibitor).not.toHaveBeenCalled();
  });

  it('kind=advertiser の登録は 400 で断る', async () => {
    const response = await POST(
      request('POST', {
        name: '協賛社',
        email: 'ad@example.com',
        kind: 'advertiser',
      }),
      params,
    );
    expect(response.status).toBe(400);
    expect(mocks.registerExhibitor).not.toHaveBeenCalled();
  });

  it('課金オプション有効時は住所必須を強制する', async () => {
    mocks.findOrganizerByOwnerUid.mockResolvedValue({
      billingOptionEnabled: true,
    });
    mocks.parseRegistrationAddress.mockReturnValue({
      ok: false,
      error: '住所が必要です',
    });
    const response = await POST(
      request('POST', { name: '新店', email: 'new@example.com' }),
      params,
    );
    expect(response.status).toBe(400);
    expect(mocks.parseRegistrationAddress).toHaveBeenCalledWith(undefined, true);
    expect(mocks.registerExhibitor).not.toHaveBeenCalled();
  });

  it('参加店を登録し、履歴に残す（コードは返さない）', async () => {
    const response = await POST(
      request('POST', { name: '新店', email: 'new@example.com' }),
      params,
    );
    expect(response.status).toBe(201);
    expect(mocks.registerExhibitor).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'shop', name: '新店' }),
    );
    const data = await response.json();
    expect(data.mailSent).toBe(true);
    expect(JSON.stringify(data)).not.toContain('accessCode');
    expect(mocks.recordAiEditLog).toHaveBeenCalledWith(
      expect.anything(),
      EVENT_ID,
      expect.objectContaining({ action: 'create', target: 'exhibitors' }),
    );
  });
});
