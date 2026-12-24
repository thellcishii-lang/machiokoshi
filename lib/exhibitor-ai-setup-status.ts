// lib/exhibitor-ai-setup-status.ts
// 参加店・協賛の自分専用キー向けセットアップ状況／現状まとめの
// 共通ハンドラ。GET /api/ai/v1/me/setup-status と
// GET /api/ai/v1/me/summary が同じ応答を返す（管理人の
// setup-status / summary と同じ入口の形を、店舗・協賛でも使える
// ようにする。連携URLの続きパス /setup-status・/summary も
// 中継でここへ届く）。
import { NextResponse } from 'next/server';
import { db } from './firebase-admin';
import { requireExhibitorAiKey } from './event-auth';
import { listCoupons } from './event-coupon';
import { getShopProfile } from './event-shop';
import { adStatusOf, getAdvertiserPageState, getShopAd } from './event-ads';
import { missingLpSlots } from './event-lp-page';
import {
  deriveAdvertiserSetupStatus,
  deriveShopSetupStatus,
} from './exhibitor-setup-status';

export async function exhibitorSetupStatusResponse(
  request: Request,
): Promise<NextResponse> {
  const guard = await requireExhibitorAiKey(request);
  if ('error' in guard) return guard.error;
  const { eventId, event, exhibitor } = guard;

  const base = {
    event: { id: eventId, name: event.name },
    exhibitor: {
      id: exhibitor.id,
      kind: exhibitor.kind,
      name: exhibitor.name,
      pageStyle: exhibitor.pageStyle,
    },
    scope:
      exhibitor.kind === 'advertiser'
        ? ['setupStatus', 'advertiserPage', 'pageStyle', 'lpPage', 'adDraft']
        : ['setupStatus', 'shopProfile', 'pageStyle', 'lpPage', 'coupons'],
  };

  if (exhibitor.kind === 'advertiser') {
    const [state, ad] = await Promise.all([
      getAdvertiserPageState(db, eventId, exhibitor.id),
      getShopAd(db, eventId, exhibitor.id),
    ]);
    const status = deriveAdvertiserSetupStatus({
      advertiserPage: state.page,
      pageStyle: state.pageStyle,
      lpPage: state.lpPage,
      hasAd: ad.live !== null || ad.pending !== null,
      adStatus: adStatusOf(ad),
    });
    return NextResponse.json({
      ...base,
      exhibitor: { ...base.exhibitor, pageStyle: state.pageStyle },
      advertiserPage: state.page,
      lpPage: state.lpPage,
      lpMissing:
        state.pageStyle === 'lp'
          ? missingLpSlots(state.lpPage, 'advertiser', {
              url: state.page.linkUrl,
            })
          : [],
      ad: { status: adStatusOf(ad), hasDraft: ad.pending !== null },
      ...status,
    });
  }

  const [profile, coupons] = await Promise.all([
    getShopProfile(db, eventId, exhibitor.id),
    listCoupons(eventId),
  ]);
  const ownCoupons = coupons.filter(
    (coupon) => coupon.exhibitorId === exhibitor.id,
  );
  const status = deriveShopSetupStatus({
    profile,
    pageStyle: exhibitor.pageStyle,
    lpPage: exhibitor.lpPage,
    couponCount: ownCoupons.length,
    activeCouponCount: ownCoupons.filter((coupon) => coupon.active).length,
  });
  return NextResponse.json({
    ...base,
    shopProfile: profile,
    lpPage: exhibitor.lpPage,
    lpMissing:
      exhibitor.pageStyle === 'lp'
        ? missingLpSlots(exhibitor.lpPage, 'shop')
        : [],
    coupons: {
      count: ownCoupons.length,
      active: ownCoupons.filter((coupon) => coupon.active).length,
    },
    ...status,
  });
}
