// app/api/ai/v1/me/setup-status/route.test.ts
// 参加店・協賛のセットアップ状況／現状まとめ:
// - 自分の所属・進み具合・次に進める項目が返る（他店は出ない）
// - summary も同じ応答
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireExhibitorAiKey: vi.fn(),
  getShopProfile: vi.fn(),
  listCoupons: vi.fn(),
  getAdvertiserPageState: vi.fn(),
  getShopAd: vi.fn(),
}));

vi.mock('@/lib/firebase-admin', () => ({ db: {} }));
vi.mock('@/lib/event-auth', () => ({
  requireExhibitorAiKey: mocks.requireExhibitorAiKey,
}));
vi.mock('@/lib/event-shop', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/event-shop')>();
  return { ...actual, getShopProfile: mocks.getShopProfile };
});
vi.mock('@/lib/event-coupon', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/event-coupon')>();
  return { ...actual, listCoupons: mocks.listCoupons };
});
vi.mock('@/lib/event-ads', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/event-ads')>();
  return {
    ...actual,
    getAdvertiserPageState: mocks.getAdvertiserPageState,
    getShopAd: mocks.getShopAd,
  };
});

import { GET as setupStatus } from './route';
import { GET as summary } from '../summary/route';

function request(path: string) {
  return new Request(`http://localhost${path}`, {
    headers: { 'X-AI-Key': 'secret' },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireExhibitorAiKey.mockResolvedValue({
    keyId: 'exkey_1',
    keyLabel: '自分のAI',
    eventId: 'event-1',
    event: { id: 'event-1', name: '森里村カレー' },
    exhibitor: {
      id: 'shop-1',
      kind: 'shop',
      name: 'たこ焼き八福',
      pageStyle: 'basic',
      lpPage: null,
    },
  });
  mocks.getShopProfile.mockResolvedValue({
    displayName: '',
    address: '森里駅から徒歩5分',
    phone: '',
    hoursText: '11:00〜21:00',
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
  mocks.listCoupons.mockResolvedValue([
    { id: 'c1', exhibitorId: 'shop-1', active: true },
    { id: 'c2', exhibitorId: 'other-shop', active: true },
  ]);
});

describe('GET /api/ai/v1/me/setup-status・summary', () => {
  it('参加店の所属・進み具合・次が返り、他店クーポンは数えない', async () => {
    const res = await setupStatus(request('/api/ai/v1/me/setup-status'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.event.name).toBe('森里村カレー');
    expect(data.exhibitor.name).toBe('たこ焼き八福');
    expect(data.next.key).toBe('description');
    expect(data.coupons.count).toBe(1);
    expect(data.summary).toContain('お店の紹介文');
    expect(data.scope).toContain('setupStatus');
  });

  it('summary も同じ応答を返す', async () => {
    const res = await summary(request('/api/ai/v1/me/summary'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.next.key).toBe('description');
    expect(data.progress.requiredTotal).toBe(5);
  });
});
