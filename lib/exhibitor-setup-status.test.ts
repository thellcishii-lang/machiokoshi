// lib/exhibitor-setup-status.test.ts
// 参加店・協賛のセットアップ状況の導出（純粋関数）。
import { describe, expect, it } from 'vitest';
import {
  deriveAdvertiserSetupStatus,
  deriveShopSetupStatus,
} from './exhibitor-setup-status';
import type { ShopProfile } from './event-shop';

const EMPTY_PROFILE: ShopProfile = {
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
};

describe('deriveShopSetupStatus', () => {
  it('空のプロフィールでは紹介文が次で、必須の進み具合が出る', () => {
    const status = deriveShopSetupStatus({
      profile: EMPTY_PROFILE,
      pageStyle: 'basic',
      lpPage: null,
      couponCount: 0,
      activeCouponCount: 0,
    });
    expect(status.next?.key).toBe('description');
    expect(status.progress.requiredTotal).toBe(5);
    expect(status.progress.requiredDone).toBe(1); // published のみ
    expect(status.summary).toContain('必須5項目中1項目');
    expect(status.summary).toContain('お店の紹介文');
  });

  it('必須がそろうと next は null で完了の要約になる', () => {
    const status = deriveShopSetupStatus({
      profile: {
        ...EMPTY_PROFILE,
        description: '森里のカレー屋です',
        hoursText: '11:00〜21:00',
        address: '森里駅から徒歩5分',
        coverImageUrl: 'https://example.com/cover.jpg',
      },
      pageStyle: 'basic',
      lpPage: null,
      couponCount: 1,
      activeCouponCount: 1,
    });
    expect(status.next).toBeNull();
    expect(status.summary).toContain('すべて完了');
  });

  it('LP風では必須スロット不足が項目として出る', () => {
    const status = deriveShopSetupStatus({
      profile: {
        ...EMPTY_PROFILE,
        description: '紹介',
        hoursText: '11:00〜21:00',
        address: '森里',
        coverImageUrl: 'https://example.com/cover.jpg',
      },
      pageStyle: 'lp',
      lpPage: null,
      couponCount: 0,
      activeCouponCount: 0,
    });
    const lpItem = status.items.find((item) => item.key === 'lpPage');
    expect(lpItem?.done).toBe(false);
    expect(lpItem?.hint).toContain('キャッチコピー');
    expect(status.next?.key).toBe('lpPage');
  });
});

describe('deriveAdvertiserSetupStatus', () => {
  it('空では紹介文が次、広告の下書きも必須項目になる', () => {
    const status = deriveAdvertiserSetupStatus({
      advertiserPage: { description: '', imageUrl: null, linkUrl: null },
      pageStyle: 'basic',
      lpPage: null,
      hasAd: false,
      adStatus: 'none',
    });
    expect(status.next?.key).toBe('description');
    expect(
      status.items.find((item) => item.key === 'ad')?.required,
    ).toBe(true);
  });

  it('紹介文・画像・広告がそろうと完了になる', () => {
    const status = deriveAdvertiserSetupStatus({
      advertiserPage: {
        description: '協賛の紹介',
        imageUrl: 'https://example.com/ad.jpg',
        linkUrl: 'https://example.com',
      },
      pageStyle: 'basic',
      lpPage: null,
      hasAd: true,
      adStatus: 'pending',
    });
    expect(status.next).toBeNull();
  });
});
