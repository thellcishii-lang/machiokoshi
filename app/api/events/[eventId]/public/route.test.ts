// app/api/events/[eventId]/public/route.test.ts
// 公開情報 API が特設サイトの表示内容（アイコン含む）を event の中に
// そのまま出すことを検証する。読み取り側（event-store）の正規化済みの
// 値が素通りすること、未設定は null になることが契約。
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getEvent: vi.fn(),
  findOrganizerByOwnerUid: vi.fn(),
  listSitePages: vi.fn(),
  listOpenChatMessages: vi.fn(),
  resolvePreviewDraft: vi.fn(),
}));

vi.mock('@/lib/event-store', () => ({
  getEvent: mocks.getEvent,
}));
vi.mock('@/lib/event-site-pages', () => ({
  listSitePages: mocks.listSitePages,
}));
vi.mock('@/lib/event-chat-store', () => ({
  listOpenChatMessages: mocks.listOpenChatMessages,
}));
vi.mock('@/lib/firebase-admin', () => ({
  authAdmin: { verifyIdToken: vi.fn() },
  db: {},
}));
vi.mock('@/lib/organizers', () => ({
  findOrganizerByOwnerUid: mocks.findOrganizerByOwnerUid,
}));
vi.mock('@/lib/site-preview', () => ({
  resolvePreviewDraft: mocks.resolvePreviewDraft,
  // 重ね合わせ自体は lib/site-preview.test.ts で検証する。ここでは
  // ルートが下書きの値を公開ペイロードへ流すことだけを見る。
  mergeDraftOverEvent: (
    event: Record<string, unknown>,
    draft: {
      settings: Record<string, unknown>;
      bandDisplayName: string | null;
      seo: { title: string | null };
    },
  ) => ({
    ...event,
    ...draft.settings,
    bandDisplayName: draft.bandDisplayName,
    siteSeoTitle: draft.seo.title,
  }),
}));

import { GET } from './route';
import { emptySiteChatSettings } from '@/lib/event-site';

const EVENT_ID = 'event-1';

function eventWith(partial: Record<string, unknown>) {
  return {
    name: 'テストカレー',
    startDate: '2026-01-01',
    endDate: '9999-12-31',
    status: 'live',
    resetMode: 'full-daily',
    defaultLocale: 'ja',
    admissionQrEnabled: false,
    links: [],
    siteDescription: '紹介文',
    gourmetDefinition: '',
    organizerName: '',
    organizerProfile: '',
    organizerContact: '',
    heroImageUrl: null,
    siteIconUrl: null,
    themeColor: null,
    siteNotes: [],
    topBlocks: [],
    siteLegalTermsText: null,
    siteLegalPrivacyText: null,
    siteLegalFaqItems: null,
    siteLegalTokusho: null,
    siteSeoTitle: null,
    siteSeoDescription: null,
    siteSeoKeywords: null,
    topPlacementEnabled: false,
    topPlacementPrice: null,
    stampRewardType: 'free-dish',
    stampBenefitText: '',
    gachaEnabled: false,
    gachaPrizes: [],
    chat: emptySiteChatSettings(),
    ...partial,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  // 契約レコードが引けない既定では端末認証（smsAuthEnabled: false）
  mocks.findOrganizerByOwnerUid.mockResolvedValue(null);
  mocks.listSitePages.mockResolvedValue([]);
  mocks.listOpenChatMessages.mockResolvedValue([]);
  mocks.resolvePreviewDraft.mockResolvedValue(null);
});

describe('GET /api/events/[eventId]/public', () => {
  it('siteIconUrl を event の中に含めて返す', async () => {
    mocks.getEvent.mockResolvedValue(
      eventWith({ siteIconUrl: 'https://example.com/icon.png' }),
    );
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.event.siteIconUrl).toBe('https://example.com/icon.png');
    expect(data.event.siteDescription).toBe('紹介文');
  });

  it('topVisual を event の中に含めて返す（スクラブ用）', async () => {
    mocks.getEvent.mockResolvedValue(
      eventWith({
        topVisual: {
          mode: 'scrub',
          images: ['https://example.com/top-1.jpg', 'https://example.com/top-2.jpg'],
        },
      }),
    );
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.event.topVisual).toEqual({
      mode: 'scrub',
      images: ['https://example.com/top-1.jpg', 'https://example.com/top-2.jpg'],
    });
  });

  it('topBlocks を event の中に含めて返す（未設定は空配列）', async () => {
    mocks.getEvent.mockResolvedValue(
      eventWith({
        topBlocks: [
          { type: 'text', text: '説明文' },
          { type: 'link', label: 'ルールを見る', pageId: 'page-1' },
        ],
      }),
    );
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const data = await response.json();
    expect(data.event.topBlocks).toEqual([
      { type: 'text', text: '説明文' },
      { type: 'link', label: 'ルールを見る', pageId: 'page-1' },
    ]);

    mocks.getEvent.mockResolvedValue(eventWith({}));
    const unset = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const unsetData = await unset.json();
    expect(unsetData.event.topBlocks).toEqual([]);
  });

  it('sitePages は公開済みの id/title/showTag だけを返す', async () => {
    mocks.listSitePages.mockResolvedValue([
      {
        id: 'page-1',
        title: 'ルール',
        topImageUrl: null,
        blocks: [],
        published: true,
        showTag: true,
        sortOrder: 0,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'page-2',
        title: 'アクセス',
        topImageUrl: null,
        blocks: [],
        published: true,
        showTag: false,
        sortOrder: 1,
        createdAt: '',
        updatedAt: '',
      },
    ]);
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const data = await response.json();
    expect(mocks.listSitePages).toHaveBeenCalledWith(EVENT_ID, {
      publishedOnly: true,
    });
    expect(data.event.sitePages).toEqual([
      { id: 'page-1', title: 'ルール', showTag: true },
      { id: 'page-2', title: 'アクセス', showTag: false },
    ]);
  });

  it('gourmetDefinition を event の中に含めて返す（未設定は空文字）', async () => {
    mocks.getEvent.mockResolvedValue(
      eventWith({ gourmetDefinition: '地元産野菜を使うこと。' }),
    );
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const data = await response.json();
    expect(data.event.gourmetDefinition).toBe('地元産野菜を使うこと。');

    mocks.getEvent.mockResolvedValue(eventWith({}));
    const unset = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const unsetData = await unset.json();
    expect(unsetData.event.gourmetDefinition).toBe('');
  });

  it('organizer をトップレベルと event の中に含めて返す（主催者ページ）', async () => {
    mocks.getEvent.mockResolvedValue(
      eventWith({
        organizerName: '森里商店会',
        organizerProfile: '地元のお店と一緒に活動しています。',
        organizerContact: 'お問い合わせは各参加店まで',
        chat: {
          ...emptySiteChatSettings(),
          organizerComment: 'よろしくお願いします',
          organizerIconUrl: 'https://example.com/organizer.png',
        },
      }),
    );
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const data = await response.json();
    const expected = {
      name: '森里商店会',
      profile: '地元のお店と一緒に活動しています。',
      contact: 'お問い合わせは各参加店まで',
      comment: 'よろしくお願いします',
      iconUrl: 'https://example.com/organizer.png',
    };
    expect(data.organizer).toEqual(expected);
    expect(data.event.organizer).toEqual(expected);

    mocks.getEvent.mockResolvedValue(eventWith({}));
    const unset = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const unsetData = await unset.json();
    expect(unsetData.organizer).toEqual({
      name: '',
      profile: '',
      contact: '',
      comment: '',
      iconUrl: null,
    });
  });

  it('themeColor を event の中に含めて返す（未設定は null）', async () => {
    mocks.getEvent.mockResolvedValue(
      eventWith({ themeColor: '#dd5e22' }),
    );
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const data = await response.json();
    expect(data.event.themeColor).toBe('#dd5e22');

    mocks.getEvent.mockResolvedValue(eventWith({}));
    const unset = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const unsetData = await unset.json();
    expect(unsetData.event.themeColor).toBeNull();
  });

  it('colors を event の中に含めて返し、colorRequest は公開しない', async () => {
    const colors = {
      registerButton: '#dd5e22',
      pageBackground: '#fff8ee',
      themeBox: null,
      chatBox: null,
      couponButton: null,
    };
    mocks.getEvent.mockResolvedValue(
      eventWith({
        colors,
        colorRequest: {
          hex: '#dd5e22',
          area: 'theme',
          updatedAt: '2026-12-23T00:00:00.000Z',
        },
      }),
    );
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const data = await response.json();
    expect(data.event.colors).toEqual(colors);
    expect(data.event.colorRequest).toBeUndefined();
  });

  it('stampRewardType と stampBenefitText を event の中に含めて返す', async () => {
    mocks.getEvent.mockResolvedValue(
      eventWith({
        stampRewardType: 'benefit',
        stampBenefitText: '特製グッズをプレゼント',
      }),
    );
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const data = await response.json();
    expect(data.event.stampRewardType).toBe('benefit');
    expect(data.event.stampBenefitText).toBe('特製グッズをプレゼント');

    mocks.getEvent.mockResolvedValue(eventWith({}));
    const unset = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const unsetData = await unset.json();
    expect(unsetData.event.stampRewardType).toBe('free-dish');
    expect(unsetData.event.stampBenefitText).toBe('');
  });

  it('未設定のプロジェクトでは siteIconUrl は null', async () => {
    mocks.getEvent.mockResolvedValue(eventWith({}));
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const data = await response.json();
    expect(data.event.siteIconUrl).toBeNull();
  });

  it('siteLegal を event の中に含めて返す（未設定は全て null）', async () => {
    mocks.getEvent.mockResolvedValue(eventWith({}));
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.event.siteLegal).toEqual({
      termsText: null,
      privacyText: null,
      faqItems: null,
      tokusho: null,
    });
  });

  it('siteLegal は管理人が保存した値をそのまま返す', async () => {
    const tokusho = {
      businessName: '森里村町おこし実行委員会',
      representativeName: '山田太郎',
      address: '埼玉県飯能市森里1-1',
      phone: '042-000-0000',
      email: 'info@example.com',
      additionalNote: null,
    };
    mocks.getEvent.mockResolvedValue(
      eventWith({
        siteLegalTermsText: '独自の規約',
        siteLegalPrivacyText: '独自のポリシー',
        siteLegalFaqItems: [{ q: '質問', a: '回答' }],
        siteLegalTokusho: tokusho,
      }),
    );
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const data = await response.json();
    expect(data.event.siteLegal).toEqual({
      termsText: '独自の規約',
      privacyText: '独自のポリシー',
      faqItems: [{ q: '質問', a: '回答' }],
      tokusho,
    });
  });

  it('siteSeo を event の中に含めて返す（未設定は全て null）', async () => {
    mocks.getEvent.mockResolvedValue(eventWith({}));
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.event.siteSeo).toEqual({
      title: null,
      description: null,
      keywords: null,
    });
  });

  it('siteSeo は管理人が保存した生の値をそのまま返す（自動生成には倒さない）', async () => {
    mocks.getEvent.mockResolvedValue(
      eventWith({
        siteSeoTitle: '独自のタイトル',
        siteSeoDescription: null,
        siteSeoKeywords: 'カレー,飯能',
      }),
    );
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const data = await response.json();
    expect(data.event.siteSeo).toEqual({
      title: '独自のタイトル',
      description: null,
      keywords: 'カレー,飯能',
    });
  });

  it('プロジェクトが無ければ 404', async () => {
    mocks.getEvent.mockResolvedValue(null);
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    expect(response.status).toBe(404);
  });

  it('smsAuthEnabled は契約のスイッチを反映する（既定は false = 端末認証）', async () => {
    mocks.getEvent.mockResolvedValue(eventWith({ ownerUid: 'owner-1' }));
    const off = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    expect((await off.json()).event.smsAuthEnabled).toBe(false);

    mocks.findOrganizerByOwnerUid.mockResolvedValue({ smsAuthEnabled: true });
    const on = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    expect((await on.json()).event.smsAuthEnabled).toBe(true);
  });
  it('chat は表示判定とトグルを event の中に含めて返す', async () => {
    mocks.getEvent.mockResolvedValue(
      eventWith({
        chat: {
          ...emptySiteChatSettings(),
          enabled: true,
          displayApp: true,
          displaySite: true,
          inquiryEnabled: true,
          openEnabled: true,
          shopMode: 'free',
          shopOpenEnabled: true,
          organizerShopEnabled: true,
        },
      }),
    );
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const data = await response.json();
    expect(data.event.chat).toEqual({
      visible: true,
      siteVisible: true,
      enabled: true,
      displayApp: true,
      displaySite: true,
      inquiryEnabled: true,
      openEnabled: true,
      shopMode: 'free',
      shopOpenEnabled: true,
      organizerShopEnabled: true,
    });
  });

  it('openChat: 全体のオープンチャットが有効ならサイト全体ルームの発言を返す', async () => {
    mocks.listOpenChatMessages.mockResolvedValue([
      {
        id: 'msg-1',
        roomId: 'site',
        memberId: 'member-1',
        name: 'たろう',
        posterIconUrl: 'https://example.com/icon.png',
        text: 'こんにちは',
        imageUrl: 'https://example.com/photo.jpg',
        translations: { en: 'Hello' },
        hidden: false,
        createdAt: '2026-12-13T00:00:00.000Z',
      },
    ]);
    mocks.getEvent.mockResolvedValue(
      eventWith({
        chat: {
          ...emptySiteChatSettings(),
          enabled: true,
          displaySite: true,
          openEnabled: true,
        },
      }),
    );
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const data = await response.json();
    expect(mocks.listOpenChatMessages).toHaveBeenCalledWith(EVENT_ID, 'site', {
      limit: 50,
    });
    expect(data.event.openChat).toEqual({
      enabled: true,
      messages: [
        {
          id: 'msg-1',
          name: 'たろう',
          posterIconUrl: 'https://example.com/icon.png',
          text: 'こんにちは',
          translations: { en: 'Hello' },
          photoUrls: ['https://example.com/photo.jpg'],
          createdAt: '2026-12-13T00:00:00.000Z',
        },
      ],
    });
  });

  it.each([
    ['オープンチャット機能がオフ', { enabled: true, displaySite: true, openEnabled: false }],
    ['チャットのマスターがオフ', { enabled: false, displaySite: true, openEnabled: true }],
    ['特設サイト表示がオフ', { enabled: true, displaySite: false, openEnabled: true }],
  ])('openChat: %sなら enabled=false で発言を取得しない', async (_label, chat) => {
    mocks.getEvent.mockResolvedValue(
      eventWith({ chat: { ...emptySiteChatSettings(), ...chat } }),
    );
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const data = await response.json();
    expect(data.event.openChat).toEqual({ enabled: false, messages: [] });
    expect(mocks.listOpenChatMessages).not.toHaveBeenCalled();
  });

  it('ガチャの実施有無だけを出し、景品設定は公開しない', async () => {
    mocks.getEvent.mockResolvedValue(
      eventWith({
        gachaEnabled: true,
        gachaPrizes: [
          { rank: 1, name: '500円引きクーポン', probability: 10, stock: 5 },
        ],
      }),
    );
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const data = await response.json();
    expect(data.event.gachaEnabled).toBe(true);
    expect(data.event.gachaPrizes).toBeUndefined();
  });

  it('ガチャ未設定のプロジェクトは gachaEnabled が false になる', async () => {
    mocks.getEvent.mockResolvedValue(eventWith({}));
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    const data = await response.json();
    expect(data.event.gachaEnabled).toBe(false);
  });

  it('プレビュートークンが有効なら下書きを重ねて preview=true を返す', async () => {
    mocks.getEvent.mockResolvedValue(
      eventWith({ themeColor: '#8b5e34', siteDescription: '本番の紹介文' }),
    );
    mocks.resolvePreviewDraft.mockResolvedValue({
      settings: {
        ...eventWith({}),
        themeColor: '#c73e2c',
        siteDescription: '下書きの紹介文',
      },
      bandDisplayName: '下書きの帯',
      seo: { title: '下書きタイトル', description: null, keywords: null },
    });
    const response = await GET(
      new Request('http://localhost/api?preview=token-1'),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(mocks.resolvePreviewDraft).toHaveBeenCalledWith(EVENT_ID, 'token-1');
    expect(data.event.preview).toBe(true);
    expect(data.event.themeColor).toBe('#c73e2c');
    expect(data.event.siteDescription).toBe('下書きの紹介文');
    expect(data.event.bandDisplayName).toBe('下書きの帯');
    expect(data.event.siteSeo.title).toBe('下書きタイトル');
  });

  it('プレビュートークンが無効なら本番をそのまま返し preview を出さない', async () => {
    mocks.getEvent.mockResolvedValue(
      eventWith({ themeColor: '#8b5e34', siteDescription: '本番の紹介文' }),
    );
    mocks.resolvePreviewDraft.mockResolvedValue(null);
    const response = await GET(
      new Request('http://localhost/api?preview=expired-token'),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.event.preview).toBeUndefined();
    expect(data.event.themeColor).toBe('#8b5e34');
    expect(data.event.siteDescription).toBe('本番の紹介文');
  });

  it('トークンが無ければ下書きを見に行かない', async () => {
    mocks.getEvent.mockResolvedValue(eventWith({}));
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    expect(response.status).toBe(200);
    expect(mocks.resolvePreviewDraft).not.toHaveBeenCalled();
  });

});
