// app/api/ai/v1/me/profile/route.test.ts
// 参加店・協賛の自分専用キーによるプロフィールAPI（LP風まわり）:
// - 参加店も pageStyle / lpPage を変更できる（管理人のAI編集と同じ判定）
// - 結果として 'lp' になるときは必須スロット不足で 400（lpMissing）
// - 協賛も lpPage を変更でき、不足では保存されない
// - GET には pageStyle / lpPage / lpMissing が入る
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireExhibitorAiKey: vi.fn(),
  getShopProfile: vi.fn(),
  updateShopProfile: vi.fn(),
  getAdvertiserPageState: vi.fn(),
  saveAdvertiserPage: vi.fn(),
  updateExhibitorLpPage: vi.fn(),
  recordAiEditLog: vi.fn(),
}));

vi.mock('@/lib/firebase-admin', () => ({ db: {} }));
vi.mock('@/lib/event-auth', () => ({
  requireExhibitorAiKey: mocks.requireExhibitorAiKey,
}));
vi.mock('@/lib/event-shop', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/event-shop')>();
  return {
    ...actual,
    getShopProfile: mocks.getShopProfile,
    updateShopProfile: mocks.updateShopProfile,
  };
});
vi.mock('@/lib/event-ads', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/event-ads')>();
  return {
    ...actual,
    getAdvertiserPageState: mocks.getAdvertiserPageState,
    saveAdvertiserPage: mocks.saveAdvertiserPage,
  };
});
vi.mock('@/lib/event-coupon', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/event-coupon')>();
  return { ...actual, updateExhibitorLpPage: mocks.updateExhibitorLpPage };
});
vi.mock('@/lib/event-ai-edit', () => ({
  recordAiEditLog: mocks.recordAiEditLog,
}));

import { GET, PATCH } from './route';

const SHOP_LP_PAGE = {
  catchCopy: '焼きたて熱々、外はカリッと中はとろとろ',
  shop: {
    menuItems: [
      {
        name: 'たこ焼き8個',
        description: '人気No.1',
        price: 600,
        couponPrice: 500,
        imageUrl: 'https://example.com/menu.jpg',
        badge: '人気No.1',
      },
    ],
    shopInfo: { hours: '11:00〜21:00', location: '森里駅から徒歩5分' },
  },
};

function guard(kind: 'shop' | 'advertiser') {
  return {
    keyId: 'exkey_1',
    keyLabel: '自分のAI',
    eventId: 'event-1',
    event: { id: 'event-1', name: '森里村カレー' },
    exhibitor: {
      id: 'exhibitor-1',
      kind,
      name: kind === 'shop' ? 'たこ焼き八福' : '協賛社A',
      pageStyle: 'basic',
      lpPage: null,
    },
  };
}

function patchRequest(body: unknown) {
  return new Request('http://localhost/api/ai/v1/me/profile', {
    method: 'PATCH',
    headers: { 'X-AI-Key': 'secret', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getShopProfile.mockResolvedValue({
    displayName: '',
    address: '',
    phone: '',
    hoursText: '',
    menuName: '',
    menuDescription: '',
    description: '',
    coverImageUrl: null,
    photoUrls: [],
    instagramUrl: '',
    links: [],
    location: null,
    freeDish: null,
    loginReward: null,
    published: true,
  });
  mocks.getAdvertiserPageState.mockResolvedValue({
    page: { description: '', imageUrl: null, linkUrl: null },
    pageStyle: 'basic',
    lpPage: null,
  });
  mocks.saveAdvertiserPage.mockImplementation(
    async (
      _db: unknown,
      _eventId: string,
      _id: string,
      page: unknown,
      pageStyle: string,
      lpPage?: unknown,
    ) => ({
      ok: true,
      state: { page, pageStyle, lpPage: lpPage ?? null },
    }),
  );
  mocks.updateExhibitorLpPage.mockResolvedValue(undefined);
  mocks.recordAiEditLog.mockResolvedValue(undefined);
});

describe('PATCH /api/ai/v1/me/profile（LP風）', () => {
  it('参加店は lpPage と pageStyle を同じ送信でLP風にできる', async () => {
    mocks.requireExhibitorAiKey.mockResolvedValue(guard('shop'));
    const res = await PATCH(
      patchRequest({ lpPage: SHOP_LP_PAGE, pageStyle: 'lp' }),
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.profile.pageStyle).toBe('lp');
    expect(data.profile.lpMissing).toEqual([]);
    expect(mocks.updateExhibitorLpPage).toHaveBeenCalledTimes(1);
    const [, , savedLpPage, savedStyle] =
      mocks.updateExhibitorLpPage.mock.calls[0];
    expect(savedStyle).toBe('lp');
    expect(savedLpPage.catchCopy).toContain('焼きたて');
  });

  it('参加店が必須不足のままLP風にしようとすると400で保存されない', async () => {
    mocks.requireExhibitorAiKey.mockResolvedValue(guard('shop'));
    const res = await PATCH(patchRequest({ pageStyle: 'lp' }));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.lpMissing).toContain('キャッチコピー');
    expect(mocks.updateExhibitorLpPage).not.toHaveBeenCalled();
  });

  it('協賛が必須不足のままLP風にしようとすると400で保存されない', async () => {
    mocks.requireExhibitorAiKey.mockResolvedValue(guard('advertiser'));
    const res = await PATCH(patchRequest({ pageStyle: 'lp' }));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.lpMissing.length).toBeGreaterThan(0);
    expect(mocks.saveAdvertiserPage).not.toHaveBeenCalled();
  });

  it('参加店のGETには pageStyle / lpPage / lpMissing が入る', async () => {
    mocks.requireExhibitorAiKey.mockResolvedValue(guard('shop'));
    const res = await GET(
      new Request('http://localhost/api/ai/v1/me/profile', {
        headers: { 'X-AI-Key': 'secret' },
      }),
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.profile.pageStyle).toBe('basic');
    expect(data.profile.lpPage).toBeNull();
    expect(data.profile.lpMissing).toEqual([]);
  });
});
