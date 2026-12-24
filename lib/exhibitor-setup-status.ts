// lib/exhibitor-setup-status.ts
// 参加店・協賛の自分専用キー向けセットアップ状況（純粋関数）。
// 管理人の lib/event-setup-status.ts と同じ形（items / next / progress /
// summary）で、実データから「自分のページのどこまで出来ていて、
// 次に何を聞くか」を導く。連携URL本文の頭と GET /api/ai/v1/me/
// setup-status（/summary も同じ）で使う。
import { missingLpSlots, type ExhibitorLpPage } from './event-lp-page';
import type { ShopProfile } from './event-shop';

export interface ExhibitorSetupItem {
  key: string;
  label: string;
  done: boolean;
  required: boolean;
  /** ai = 自分専用キーで書ける / image = 画像の受け渡し / console = 本人の画面 */
  via: 'ai' | 'image' | 'console';
  hint: string;
}

export interface ExhibitorSetupStatus {
  items: ExhibitorSetupItem[];
  next: ExhibitorSetupItem | null;
  progress: {
    requiredDone: number;
    requiredTotal: number;
    done: number;
    total: number;
  };
  summary: string;
}

function finish(items: ExhibitorSetupItem[]): ExhibitorSetupStatus {
  const required = items.filter((item) => item.required);
  const next = items.find((item) => item.required && !item.done) ?? null;
  const progress = {
    requiredDone: required.filter((item) => item.done).length,
    requiredTotal: required.length,
    done: items.filter((item) => item.done).length,
    total: items.length,
  };
  return {
    items,
    next,
    progress,
    summary: next
      ? `セットアップは必須${progress.requiredTotal}項目中${progress.requiredDone}項目まで進んでいます。次は「${next.label}」です。`
      : 'セットアップの必須項目はすべて完了しています。',
  };
}

const hasText = (value: string | null | undefined): boolean =>
  typeof value === 'string' && value.trim().length > 0;

export function deriveShopSetupStatus(input: {
  profile: ShopProfile;
  pageStyle: 'basic' | 'lp';
  lpPage: ExhibitorLpPage | null;
  couponCount: number;
  activeCouponCount: number;
}): ExhibitorSetupStatus {
  const { profile } = input;
  const lpMissing =
    input.pageStyle === 'lp' ? missingLpSlots(input.lpPage, 'shop') : [];
  return finish([
    {
      key: 'description',
      label: 'お店の紹介文',
      done: hasText(profile.description),
      required: true,
      via: 'ai',
      hint: 'PATCH /me/profile の description。お店の人の言葉をもとに下書きを作って確認してもらう',
    },
    {
      key: 'hours',
      label: '営業時間',
      done: hasText(profile.hoursText),
      required: true,
      via: 'ai',
      hint: 'PATCH /me/profile の hoursText。事実なので推測せず聞き取る',
    },
    {
      key: 'address',
      label: 'お店の場所（住所）',
      done: hasText(profile.address),
      required: true,
      via: 'ai',
      hint: 'PATCH /me/profile の address。事実なので推測せず聞き取る',
    },
    {
      key: 'photo',
      label: 'お店の写真',
      done: hasText(profile.coverImageUrl) || profile.photoUrls.length > 0,
      required: true,
      via: 'image',
      hint: '画像をこのチャットで受け取り POST /me/images でアップロードし、coverImageUrl / photoUrls に設定する',
    },
    {
      key: 'menu',
      label: '対象メニュー',
      done: hasText(profile.menuName),
      required: false,
      via: 'ai',
      hint: 'PATCH /me/profile の menuName / menuDescription',
    },
    {
      key: 'published',
      label: '掲載オン',
      done: profile.published === true,
      required: true,
      via: 'ai',
      hint: 'PATCH /me/profile の published。オフの間はお客さん画面に出ない',
    },
    ...(input.pageStyle === 'lp'
      ? [
          {
            key: 'lpPage',
            label: 'LP風ページの必須項目',
            done: lpMissing.length === 0,
            required: true,
            via: 'ai' as const,
            hint:
              lpMissing.length > 0
                ? `不足: ${lpMissing.join('、')}。PATCH /me/profile の lpPage で埋める（価格・時間・場所は聞き取る）`
                : 'PATCH /me/profile の lpPage',
          },
        ]
      : []),
    {
      key: 'coupon',
      label: 'クーポン',
      done: input.couponCount > 0,
      required: false,
      via: 'ai',
      hint: 'POST /me/coupons。内容（タイトル・説明）を提示して確認を取ってから作成する',
    },
  ]);
}

export function deriveAdvertiserSetupStatus(input: {
  advertiserPage: {
    description: string;
    imageUrl: string | null;
    linkUrl: string | null;
  };
  pageStyle: 'basic' | 'lp';
  lpPage: ExhibitorLpPage | null;
  /** 広告の下書き／掲載版があるか */
  hasAd: boolean;
  adStatus: string;
}): ExhibitorSetupStatus {
  const { advertiserPage } = input;
  const lpMissing =
    input.pageStyle === 'lp'
      ? missingLpSlots(input.lpPage, 'advertiser', {
          url: advertiserPage.linkUrl,
        })
      : [];
  return finish([
    {
      key: 'description',
      label: '協賛の紹介文',
      done: hasText(advertiserPage.description),
      required: true,
      via: 'ai',
      hint: 'PATCH /me/profile の advertiserPage.description',
    },
    {
      key: 'image',
      label: '協賛ページの画像',
      done: hasText(advertiserPage.imageUrl),
      required: true,
      via: 'image',
      hint: '画像をこのチャットで受け取り POST /me/images でアップロードし、advertiserPage.imageUrl に設定する',
    },
    {
      key: 'link',
      label: '公式リンク',
      done: hasText(advertiserPage.linkUrl),
      required: false,
      via: 'ai',
      hint: 'PATCH /me/profile の advertiserPage.linkUrl（https のみ）',
    },
    ...(input.pageStyle === 'lp'
      ? [
          {
            key: 'lpPage',
            label: 'LP風ページの必須項目',
            done: lpMissing.length === 0,
            required: true,
            via: 'ai' as const,
            hint:
              lpMissing.length > 0
                ? `不足: ${lpMissing.join('、')}。PATCH /me/profile の lpPage で埋める（価格・アクセス・問い合わせ先は聞き取る）`
                : 'PATCH /me/profile の lpPage',
          },
        ]
      : []),
    {
      key: 'ad',
      label: '広告の下書き',
      done: input.hasAd,
      required: true,
      via: 'ai',
      hint: 'PUT /me/ad で申請中の版を保存する。掲載は管理人の承認後',
    },
  ]);
}
