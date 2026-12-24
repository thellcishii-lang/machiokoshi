// app/api/events/[eventId]/site-preview/route.test.ts
// 管理人向けプレビュー下書き API: 本人確認を通し、開く（トークン付き
// URL）・色変更・本番反映・破棄・状態取得が下書き層へ正しく渡ること、
// 不正な操作は断ることを検証する。
import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireEventOwner: vi.fn(),
  getSitePreviewRecord: vi.fn(),
  openSitePreview: vi.fn(),
  ensureSitePreviewDraft: vi.fn(),
  saveSitePreviewDraft: vi.fn(),
  publishSitePreview: vi.fn(),
  discardSitePreview: vi.fn(),
}));

vi.mock('@/lib/event-auth', () => ({
  requireEventOwner: mocks.requireEventOwner,
}));
vi.mock('@/lib/site-preview', () => ({
  getSitePreviewRecord: mocks.getSitePreviewRecord,
  openSitePreview: mocks.openSitePreview,
  ensureSitePreviewDraft: mocks.ensureSitePreviewDraft,
  saveSitePreviewDraft: mocks.saveSitePreviewDraft,
  publishSitePreview: mocks.publishSitePreview,
  discardSitePreview: mocks.discardSitePreview,
}));

import { GET, PATCH, POST } from './route';

const EVENT_ID = 'event-1';
const EVENT = { id: EVENT_ID, ownerUid: 'owner-1' };

function request(method: string, body?: unknown) {
  return new Request(`http://localhost/api/events/${EVENT_ID}/site-preview`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const params = { params: Promise.resolve({ eventId: EVENT_ID }) };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireEventOwner.mockResolvedValue({ uid: 'owner-1', event: EVENT });
  mocks.getSitePreviewRecord.mockResolvedValue(null);
  mocks.discardSitePreview.mockResolvedValue(undefined);
});

describe('/api/events/[eventId]/site-preview', () => {
  it('本人でなければガードのエラーをそのまま返す', async () => {
    mocks.requireEventOwner.mockResolvedValue({
      error: NextResponse.json({ error: '権限がありません' }, { status: 403 }),
    });
    const response = await POST(request('POST', { action: 'open' }), params);
    expect(response.status).toBe(403);
    expect(mocks.openSitePreview).not.toHaveBeenCalled();
  });

  it('GET は下書きの有無・更新日時・色を返す', async () => {
    const empty = await GET(request('GET'), params);
    expect(await empty.json()).toEqual({
      hasDraft: false,
      updatedAt: null,
      themeColor: null,
    });

    mocks.getSitePreviewRecord.mockResolvedValue({
      draft: { settings: { themeColor: '#c73e2c' } },
      updatedAt: '2026-12-24T10:00:00.000Z',
    });
    const withDraft = await GET(request('GET'), params);
    expect(await withDraft.json()).toEqual({
      hasDraft: true,
      updatedAt: '2026-12-24T10:00:00.000Z',
      themeColor: '#c73e2c',
    });
  });

  it('open はトークン付きプレビューURLを返す', async () => {
    mocks.openSitePreview.mockResolvedValue({
      token: 'token-abc',
      record: {
        draft: { settings: { themeColor: '#8b5e34' } },
        updatedAt: '2026-12-24T10:00:00.000Z',
      },
    });
    const response = await POST(request('POST', { action: 'open' }), params);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.previewUrl).toBe(
      `https://push-taro.com/machiokoshi/site/${EVENT_ID}?preview=token-abc`,
    );
    expect(body.themeColor).toBe('#8b5e34');
    expect(body.hasDraft).toBe(true);
    expect(mocks.openSitePreview).toHaveBeenCalledWith(EVENT);
  });

  it('publish は下書きを反映し、下書きが無ければ 409', async () => {
    mocks.publishSitePreview.mockResolvedValue(true);
    const ok = await POST(request('POST', { action: 'publish' }), params);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ published: true, hasDraft: false });

    mocks.publishSitePreview.mockResolvedValue(false);
    const missing = await POST(request('POST', { action: 'publish' }), params);
    expect(missing.status).toBe(409);
  });

  it('discard は下書きを破棄する', async () => {
    const response = await POST(request('POST', { action: 'discard' }), params);
    expect(response.status).toBe(200);
    expect(mocks.discardSitePreview).toHaveBeenCalledWith(EVENT_ID);
  });

  it('不正な action は 400', async () => {
    const response = await POST(request('POST', { action: 'nope' }), params);
    expect(response.status).toBe(400);
  });

  it('PATCH は下書きのテーマカラーだけを更新する', async () => {
    mocks.ensureSitePreviewDraft.mockResolvedValue({
      draft: {
        settings: { themeColor: '#8b5e34', siteDescription: '紹介文' },
        bandDisplayName: null,
        seo: { title: null, description: null, keywords: null },
      },
      updatedAt: '2026-12-24T10:00:00.000Z',
    });
    mocks.saveSitePreviewDraft.mockResolvedValue({
      updatedAt: '2026-12-24T10:01:00.000Z',
    });
    const response = await PATCH(
      request('PATCH', { themeColor: '#C73E2C' }),
      params,
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      themeColor: '#c73e2c',
      updatedAt: '2026-12-24T10:01:00.000Z',
      hasDraft: true,
    });
    const saved = mocks.saveSitePreviewDraft.mock.calls[0][1] as {
      settings: Record<string, unknown>;
    };
    expect(saved.settings.themeColor).toBe('#c73e2c');
    expect(saved.settings.siteDescription).toBe('紹介文');
  });

  it('PATCH は色の形式違いと指定漏れを 400 で断る', async () => {
    const invalid = await PATCH(request('PATCH', { themeColor: 'red' }), params);
    expect(invalid.status).toBe(400);
    const missing = await PATCH(request('PATCH', {}), params);
    expect(missing.status).toBe(400);
    expect(mocks.saveSitePreviewDraft).not.toHaveBeenCalled();
  });
});
