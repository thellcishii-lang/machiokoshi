// app/api/ai/v1/events/[eventId]/site-settings/route.test.ts
// AI編集のサイト表示設定 API:
// - 認証ガードで弾かれたらそのまま返し、保存しない
// - 正常時は管理画面と同じ検証を通して保存し、要約と履歴が残る
// - 検証エラーは 400 で文章の理由を返す
// - 対象は表示設定だけ（広告・料金などの項目は保存対象に含まれない）
import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireAiEditKey: vi.fn(),
  updateEvent: vi.fn(),
  recordAiEditLog: vi.fn(),
}));

vi.mock('@/lib/firebase-admin', () => ({ db: {} }));
vi.mock('@/lib/event-auth', () => ({
  requireAiEditKey: mocks.requireAiEditKey,
}));
vi.mock('@/lib/event-store', () => ({
  updateEvent: mocks.updateEvent,
}));
vi.mock('@/lib/event-ai-edit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/event-ai-edit')>()),
  recordAiEditLog: mocks.recordAiEditLog,
}));

import { GET, PUT } from './route';
import type { SiteSettings } from '@/lib/event-site';

const EVENT_ID = 'event-1';

const BASE_SETTINGS: SiteSettings = {
  siteDescription: '',
  gourmetDefinition: '',
  heroImageUrl: null,
  topVisual: { mode: 'single', images: [] },
  siteIconUrl: null,
  themeColor: null,
  siteNotes: [],
  topBlocks: [],
};

function guardOk() {
  mocks.requireAiEditKey.mockResolvedValue({
    keyId: 'aikey_1',
    keyLabel: '自宅のClaude',
    event: {
      id: EVENT_ID,
      ownerUid: 'owner-1',
      ...BASE_SETTINGS,
    },
  });
}

function putRequest(body: unknown) {
  return new Request(
    `http://localhost/api/ai/v1/events/${EVENT_ID}/site-settings`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-AI-Key': 'secret' },
      body: JSON.stringify(body),
    },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateEvent.mockResolvedValue(undefined);
  mocks.recordAiEditLog.mockResolvedValue(undefined);
  guardOk();
});

describe('PUT /api/ai/v1/events/[eventId]/site-settings', () => {
  it('認証で弾かれたらそのエラーを返し、保存しない', async () => {
    mocks.requireAiEditKey.mockResolvedValue({
      error: NextResponse.json({ error: 'キー不一致' }, { status: 401 }),
    });
    const response = await PUT(putRequest({ ...BASE_SETTINGS }), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    expect(response.status).toBe(401);
    expect(mocks.updateEvent).not.toHaveBeenCalled();
    expect(mocks.recordAiEditLog).not.toHaveBeenCalled();
  });

  it('正常時は保存し、要約を返して履歴を残す', async () => {
    const response = await PUT(
      putRequest({
        ...BASE_SETTINGS,
        themeColor: '#123abc',
        siteNotes: [{ title: '開催日', body: '毎月第2日曜日です' }],
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.themeColor).toBe('#123abc');
    expect(body.summary).toContain('テーマカラーを #123abc に変更しました');
    expect(body.summary).toContain('追加事項を 1 件に変更しました');
    expect(mocks.updateEvent).toHaveBeenCalledWith(
      EVENT_ID,
      expect.objectContaining({ themeColor: '#123abc' }),
    );
    // 表示設定だけが保存対象（広告・料金の項目は含まれない）
    const saved = mocks.updateEvent.mock.calls[0][1] as Record<string, unknown>;
    expect(saved).not.toHaveProperty('adsEnabled');
    expect(saved).not.toHaveProperty('couponIssuePrice');
    expect(mocks.recordAiEditLog).toHaveBeenCalledWith(
      {},
      EVENT_ID,
      expect.objectContaining({
        keyId: 'aikey_1',
        target: 'site-settings',
        summary: body.summary,
      }),
    );
  });

  it('不正な設定は 400 で理由を返し、保存しない', async () => {
    const response = await PUT(
      putRequest({ ...BASE_SETTINGS, themeColor: 'red' }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toContain('テーマカラー');
    expect(mocks.updateEvent).not.toHaveBeenCalled();
  });
});

describe('GET /api/ai/v1/events/[eventId]/site-settings', () => {
  it('現在の表示設定を返す', async () => {
    const response = await GET(
      new Request(`http://localhost/api/ai/v1/events/${EVENT_ID}/site-settings`, {
        headers: { 'X-AI-Key': 'secret' },
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual(BASE_SETTINGS);
  });
});
