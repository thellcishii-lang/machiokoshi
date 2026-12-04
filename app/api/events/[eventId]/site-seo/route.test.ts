// app/api/events/[eventId]/site-seo/route.test.ts
// SEO 設定 API: 現在値（未設定は null）と自動生成文面を返すこと、
// 項目ごとに保存できること、null・空は自動に戻ること、上限超えは
// 400 で保存されないことを検証する。検証・正規化の実体は
// lib/event-site-seo.ts。
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireEventOwner: vi.fn(),
  updateEvent: vi.fn(),
}));

vi.mock('@/lib/event-auth', () => ({
  requireEventOwner: mocks.requireEventOwner,
}));
vi.mock('@/lib/event-store', () => ({
  updateEvent: mocks.updateEvent,
}));

import { GET, PUT } from './route';

const EVENT_ID = 'event-1';

const EVENT = {
  name: '飯能カレープロジェクト',
  siteDescription: '飯能のカレーを巡るプロジェクトです。',
  gourmetDefinition: '',
  siteSeoTitle: null,
  siteSeoDescription: null,
  siteSeoKeywords: null,
};

function callGet() {
  return GET(new Request(`http://localhost/api/events/${EVENT_ID}/site-seo`), {
    params: Promise.resolve({ eventId: EVENT_ID }),
  });
}

function callPut(body: unknown) {
  return PUT(
    new Request(`http://localhost/api/events/${EVENT_ID}/site-seo`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ eventId: EVENT_ID }) },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireEventOwner.mockResolvedValue({ uid: 'owner-1', event: EVENT });
  mocks.updateEvent.mockResolvedValue(undefined);
});

describe('GET /api/events/[eventId]/site-seo', () => {
  it('未設定は null で返し、自動生成文面を添える', async () => {
    const response = await callGet();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.seo).toEqual({ title: null, description: null, keywords: null });
    expect(body.auto.title).toBe('飯能カレープロジェクト｜町おこし特設サイト');
    expect(body.auto.description).toBe('飯能のカレーを巡るプロジェクトです。');
    expect(body.auto.keywords).toContain('飯能カレープロジェクト');
  });
});

describe('PUT /api/events/[eventId]/site-seo', () => {
  it('タイトルだけを保存できる（他の項目には触れない）', async () => {
    const response = await callPut({ title: ' 独自のタイトル ' });
    expect(response.status).toBe(200);
    expect(mocks.updateEvent).toHaveBeenCalledWith(EVENT_ID, {
      siteSeoTitle: '独自のタイトル',
    });
    const body = await response.json();
    expect(body.seo.title).toBe('独自のタイトル');
    expect(body.seo.description).toBeNull();
  });

  it('明示的な null と空文字は自動に戻す（未設定化）', async () => {
    const response = await callPut({ description: null, keywords: '  ' });
    expect(response.status).toBe(200);
    expect(mocks.updateEvent).toHaveBeenCalledWith(EVENT_ID, {
      siteSeoDescription: null,
      siteSeoKeywords: null,
    });
  });

  it('上限を超える文面は 400 で、保存されない', async () => {
    const response = await callPut({ title: 'あ'.repeat(61) });
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toContain('ページタイトルは60文字までです');
    expect(mocks.updateEvent).not.toHaveBeenCalled();
  });

  it('項目が無いリクエストは 400', async () => {
    const response = await callPut({});
    expect(response.status).toBe(400);
    expect(mocks.updateEvent).not.toHaveBeenCalled();
  });
});
