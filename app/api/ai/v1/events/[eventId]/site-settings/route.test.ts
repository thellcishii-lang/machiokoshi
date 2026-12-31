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
  findOrganizerByOwnerUid: vi.fn(),
  getSitePreviewRecord: vi.fn(),
  saveSitePreviewDraft: vi.fn(),
}));

vi.mock('@/lib/firebase-admin', () => ({ db: {} }));
vi.mock('@/lib/event-auth', () => ({
  requireAiEditKey: mocks.requireAiEditKey,
}));
vi.mock('@/lib/event-store', () => ({
  updateEvent: mocks.updateEvent,
}));
vi.mock('@/lib/organizers', () => ({
  findOrganizerByOwnerUid: mocks.findOrganizerByOwnerUid,
}));
vi.mock('@/lib/event-ai-edit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/event-ai-edit')>()),
  recordAiEditLog: mocks.recordAiEditLog,
}));

vi.mock('@/lib/site-preview', () => ({
  getSitePreviewRecord: mocks.getSitePreviewRecord,
  saveSitePreviewDraft: mocks.saveSitePreviewDraft,
  mergeDraftOverEvent: (
    event: Record<string, unknown>,
    draft: {
      settings: Record<string, unknown>;
      bandDisplayName: string | null;
      seo: { title: string | null; description: string | null; keywords: string | null };
    },
  ) => ({
    ...event,
    ...draft.settings,
    bandDisplayName: draft.bandDisplayName,
    siteSeoTitle: draft.seo.title,
    siteSeoDescription: draft.seo.description,
    siteSeoKeywords: draft.seo.keywords,
  }),
}));

import { GET, PUT } from './route';
import { emptySiteChatSettings, type SiteSettings } from '@/lib/event-site';

const EVENT_ID = 'event-1';

const BASE_SETTINGS: SiteSettings = {
  siteDescription: '',
  gourmetDefinition: '',
  organizerName: '森里商店会',
  organizerProfile: '',
  organizerContact: '',
  heroImageUrl: null,
  topVisual: { mode: 'single', images: [] },
  siteIconUrl: null,
  themeColor: null,
  colors: null,
  colorRequest: null,
  siteNotes: [],
  topBlocks: [],
  chat: emptySiteChatSettings(),
};

function guardOk() {
  mocks.requireAiEditKey.mockResolvedValue({
    keyId: 'aikey_1',
    keyLabel: '自宅のClaude',
    event: {
      id: EVENT_ID,
      ownerUid: 'owner-1',
      name: 'テストプロジェクト',
      siteSeoTitle: null,
      siteSeoDescription: null,
      siteSeoKeywords: null,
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
  mocks.getSitePreviewRecord.mockResolvedValue(null);
  mocks.saveSitePreviewDraft.mockResolvedValue(undefined);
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

  it('主催者ページの項目を保存でき、省略時は現在値を保持する', async () => {
    const { organizerName, organizerProfile, organizerContact, ...rest } =
      BASE_SETTINGS;
    void organizerName;
    void organizerProfile;
    void organizerContact;
    const omitted = await PUT(putRequest({ ...rest }), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    expect(omitted.status).toBe(200);
    const omittedBody = await omitted.json();
    expect(omittedBody.organizerName).toBe('森里商店会');

    const response = await PUT(
      putRequest({
        ...BASE_SETTINGS,
        organizerProfile: '地元のお店と一緒に活動しています。',
        organizerContact: 'お問い合わせは各参加店まで',
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.organizerProfile).toBe('地元のお店と一緒に活動しています。');
    expect(body.summary).toContain('主催者ページの内容を変更しました');
    expect(mocks.updateEvent).toHaveBeenCalledWith(
      EVENT_ID,
      expect.objectContaining({
        organizerName: '森里商店会',
        organizerContact: 'お問い合わせは各参加店まで',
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
  it('現在の表示設定と SEO 設定（保存値＋自動生成文面）を返す', async () => {
    const response = await GET(
      new Request(`http://localhost/api/ai/v1/events/${EVENT_ID}/site-settings`, {
        headers: { 'X-AI-Key': 'secret' },
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      ...BASE_SETTINGS,
      seo: { title: null, description: null, keywords: null },
      gaMeasurementId: null,
      googleSiteVerification: null,
      seoAuto: {
        title: 'テストプロジェクト｜町おこし特設サイト',
        description:
          'テストプロジェクトの特設サイトです。参加店の情報やクーポン、スタンプ集め、レビューなどをご覧いただけます。',
        keywords:
          'テストプロジェクト,町おこし,ご当地グルメ,特設サイト,クーポン,スタンプラリー',
      },
    });
  });
});

describe('PUT の SEO 設定（seo）', () => {
  it('seo を含めると項目ごとに保存され、要約にも入る', async () => {
    const response = await PUT(
      putRequest({
        ...BASE_SETTINGS,
        seo: { title: '独自タイトル', keywords: 'カレー,飯能' },
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.seo).toEqual({
      title: '独自タイトル',
      description: null,
      keywords: 'カレー,飯能',
    });
    expect(body.summary).toContain(
      'SEOのページタイトルを「独自タイトル」に変更しました',
    );
    expect(body.summary).toContain('SEOのキーワードを変更しました');
    expect(mocks.updateEvent).toHaveBeenCalledWith(
      EVENT_ID,
      expect.objectContaining({
        siteSeoTitle: '独自タイトル',
        siteSeoKeywords: 'カレー,飯能',
      }),
    );
    // 触れていない説明文は保存対象に含まれない
    const saved = mocks.updateEvent.mock.calls[0][1] as Record<string, unknown>;
    expect(saved).not.toHaveProperty('siteSeoDescription');
  });

  it('seo の null は自動生成に戻す', async () => {
    mocks.requireAiEditKey.mockResolvedValue({
      keyId: 'aikey_1',
      keyLabel: '自宅のClaude',
      event: {
        id: EVENT_ID,
        ownerUid: 'owner-1',
        name: 'テストプロジェクト',
        siteSeoTitle: '旧タイトル',
        siteSeoDescription: null,
        siteSeoKeywords: null,
        ...BASE_SETTINGS,
      },
    });
    const response = await PUT(
      putRequest({ ...BASE_SETTINGS, seo: { title: null } }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.seo.title).toBeNull();
    expect(body.summary).toContain('SEOのページタイトルを自動生成に戻しました');
    expect(mocks.updateEvent).toHaveBeenCalledWith(
      EVENT_ID,
      expect.objectContaining({ siteSeoTitle: null }),
    );
  });

  it('seo を含めなければ SEO 設定は保存対象に含まれない', async () => {
    const response = await PUT(putRequest({ ...BASE_SETTINGS }), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    expect(response.status).toBe(200);
    const saved = mocks.updateEvent.mock.calls[0][1] as Record<string, unknown>;
    expect(saved).not.toHaveProperty('siteSeoTitle');
    expect(saved).not.toHaveProperty('siteSeoDescription');
    expect(saved).not.toHaveProperty('siteSeoKeywords');
  });

  it('seo の上限超えは 400 で理由を返し、保存しない', async () => {
    const response = await PUT(
      putRequest({ ...BASE_SETTINGS, seo: { title: 'あ'.repeat(61) } }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toContain('ページタイトルは60文字までです');
    expect(mocks.updateEvent).not.toHaveBeenCalled();
  });

  it('chat を含めれば部分マージでチャット設定を更新する', async () => {
    const response = await PUT(
      putRequest({
        ...BASE_SETTINGS,
        chat: { enabled: true, inquiryEnabled: true, aiAutoReply: true },
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(200);
    const saved = mocks.updateEvent.mock.calls[0][1] as {
      chat: Record<string, unknown>;
    };
    expect(saved.chat).toMatchObject({
      enabled: true,
      inquiryEnabled: true,
      aiAutoReply: true,
      // 送っていない項目は現在値（オフ）のまま
      openEnabled: false,
      shopMode: 'off',
    });
    const body = await response.json();
    expect(body.summary).toContain('チャット設定を変更しました');
  });

  it('chat を含めなければ現在値を維持する', async () => {
    const response = await PUT(putRequest({ ...BASE_SETTINGS }), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    expect(response.status).toBe(200);
    const saved = mocks.updateEvent.mock.calls[0][1] as {
      chat: Record<string, unknown>;
    };
    expect(saved.chat).toEqual(emptySiteChatSettings());
  });

  it('有料チャットは課金オプション契約が無ければ 400 で断る', async () => {
    mocks.findOrganizerByOwnerUid.mockResolvedValue({
      billingOptionEnabled: false,
    });
    const response = await PUT(
      putRequest({
        ...BASE_SETTINGS,
        chat: { enabled: true, shopMode: 'paid', shopChatPrice: 1000 },
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.code).toBe('billing_option_required');
    expect(mocks.updateEvent).not.toHaveBeenCalled();
  });

  it('有料チャットは課金オプション契約があれば保存できる', async () => {
    mocks.findOrganizerByOwnerUid.mockResolvedValue({
      billingOptionEnabled: true,
    });
    const response = await PUT(
      putRequest({
        ...BASE_SETTINGS,
        chat: { enabled: true, shopMode: 'paid', shopChatPrice: 1000 },
      }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(200);
    const saved = mocks.updateEvent.mock.calls[0][1] as {
      chat: Record<string, unknown>;
    };
    expect(saved.chat).toMatchObject({
      shopMode: 'paid',
      shopChatPrice: 1000,
    });
  });
});

describe('site-settings?target=preview（プレビュー下書き）', () => {
  function previewPutRequest(body: unknown) {
    return new Request(
      `http://localhost/api/ai/v1/events/${EVENT_ID}/site-settings?target=preview`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-AI-Key': 'secret' },
        body: JSON.stringify(body),
      },
    );
  }

  it('PUT は本番ではなく下書きへ保存し、target=preview を返す', async () => {
    const response = await PUT(
      previewPutRequest({ ...BASE_SETTINGS, themeColor: '#c73e2c' }),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.target).toBe('preview');
    expect(body.summary).toContain('プレビュー下書き:');
    expect(mocks.updateEvent).not.toHaveBeenCalled();
    expect(mocks.saveSitePreviewDraft).toHaveBeenCalledWith(
      EVENT_ID,
      expect.objectContaining({
        settings: expect.objectContaining({ themeColor: '#c73e2c' }),
      }),
    );
  });

  it('GET は下書きの現在値を返す（下書きが無ければ本番の現在値）', async () => {
    mocks.getSitePreviewRecord.mockResolvedValue({
      draft: {
        settings: { ...BASE_SETTINGS, themeColor: '#c73e2c' },
        bandDisplayName: '下書きの帯',
        seo: { title: '下書きタイトル', description: null, keywords: null },
      },
      updatedAt: '2026-12-24T10:00:00.000Z',
      tokenHash: null,
      tokenExpiresAt: null,
    });
    const response = await GET(
      new Request(
        `http://localhost/api/ai/v1/events/${EVENT_ID}/site-settings?target=preview`,
        { headers: { 'X-AI-Key': 'secret' } },
      ),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.target).toBe('preview');
    expect(body.hasDraft).toBe(true);
    expect(body.themeColor).toBe('#c73e2c');
    expect(body.bandDisplayName).toBe('下書きの帯');
    expect(body.seo.title).toBe('下書きタイトル');
  });

  it('target が不正なら 400 で断り、本番にも下書きにも書かない', async () => {
    const response = await PUT(
      new Request(
        `http://localhost/api/ai/v1/events/${EVENT_ID}/site-settings?target=staging`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-AI-Key': 'secret' },
          body: JSON.stringify({ ...BASE_SETTINGS }),
        },
      ),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(400);
    expect(mocks.updateEvent).not.toHaveBeenCalled();
    expect(mocks.saveSitePreviewDraft).not.toHaveBeenCalled();
  });
});
