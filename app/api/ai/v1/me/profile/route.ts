// app/api/ai/v1/me/profile/route.ts
// 参加店・協賛の自分専用キー: 自分のプロフィールの取得・変更。
// 対象は自分のレコードだけ（キーから特定した本人）。
// - 参加店: 店舗プロフィール（lib/event-shop.ts の ShopProfile）。
//   変更は送った項目だけを現在値に重ね、店舗専用ページの保存と
//   同じ検証（validateShopProfileInput）・同じ保存
//   （updateShopProfile、住所からの座標解決つき）を通す。
// - 協賛: 広告主ページ（advertiserPage: 説明・画像・リンク）と
//   ページの形（pageStyle）。検証・保存は協賛画面と同じ
//   validateAdvertiserPageInput / saveAdvertiserPage を通す。
// - 参加店・協賛とも: ページの形（pageStyle）とLP風ページの
//   スロット（lpPage）。管理人のAI編集（exhibitors / advertisers）と
//   同じ normalizeLpPageInput / missingLpSlots の判定を通し、
//   結果として 'lp' になるときは必須スロット不足で 400（lpMissing）。
// 名前・メールアドレス（ログインID）・種類は管理人が管理するため
// ここでは変えられない。クーポンは /api/ai/v1/me/coupons 側で扱う。
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase-admin';
import { requireExhibitorAiKey } from '@/lib/event-auth';
import {
  getShopProfile,
  updateShopProfile,
  validateShopProfileInput,
  type ShopProfile,
} from '@/lib/event-shop';
import {
  getAdvertiserPageState,
  saveAdvertiserPage,
} from '@/lib/event-ads';
import { validateAdvertiserPageInput } from '@/lib/event-advertiser';
import { updateExhibitorLpPage } from '@/lib/event-coupon';
import {
  missingLpSlots,
  normalizeLpPageInput,
  type ExhibitorLpPage,
} from '@/lib/event-lp-page';
import { recordAiEditLog } from '@/lib/event-ai-edit';

export const dynamic = 'force-dynamic';

/** 参加店プロフィールで送れる項目（ShopProfile のキー。location は除く）。 */
const SHOP_PROFILE_FIELDS = [
  'displayName',
  'address',
  'phone',
  'hoursText',
  'menuName',
  'menuDescription',
  'description',
  'coverImageUrl',
  'photoUrls',
  'instagramUrl',
  'links',
  'freeDish',
  'loginReward',
  'published',
] as const;

export async function GET(request: Request) {
  const guard = await requireExhibitorAiKey(request);
  if ('error' in guard) return guard.error;
  const { eventId, exhibitor } = guard;
  if (exhibitor.kind === 'advertiser') {
    const state = await getAdvertiserPageState(db, eventId, exhibitor.id);
    return NextResponse.json({
      profile: {
        id: exhibitor.id,
        kind: exhibitor.kind,
        name: exhibitor.name,
        advertiserPage: state.page,
        pageStyle: state.pageStyle,
        lpPage: state.lpPage,
        lpMissing:
          state.pageStyle === 'lp'
            ? missingLpSlots(state.lpPage, 'advertiser', {
                url: state.page.linkUrl,
              })
            : [],
      },
    });
  }
  const shopProfile = await getShopProfile(db, eventId, exhibitor.id);
  return NextResponse.json({
    profile: {
      id: exhibitor.id,
      kind: exhibitor.kind,
      name: exhibitor.name,
      shopProfile,
      pageStyle: exhibitor.pageStyle,
      lpPage: exhibitor.lpPage,
      lpMissing:
        exhibitor.pageStyle === 'lp'
          ? missingLpSlots(exhibitor.lpPage, 'shop')
          : [],
    },
  });
}

export async function PATCH(request: Request) {
  const guard = await requireExhibitorAiKey(request);
  if ('error' in guard) return guard.error;
  const { eventId, exhibitor } = guard;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: 'リクエスト形式が不正です。JSONで送ってください。' },
      { status: 400 },
    );
  }
  if (!body || typeof body !== 'object') {
    return NextResponse.json(
      { error: 'リクエスト形式が不正です。JSONで送ってください。' },
      { status: 400 },
    );
  }

  if (exhibitor.kind === 'advertiser') {
    return patchAdvertiserProfile(guard, body);
  }
  return patchShopProfile(guard, body);
}

type Guard = Extract<
  Awaited<ReturnType<typeof requireExhibitorAiKey>>,
  { exhibitor: unknown }
>;

async function patchShopProfile(
  guard: Guard,
  body: Record<string, unknown>,
): Promise<NextResponse> {
  const { eventId, exhibitor } = guard;
  if (body.advertiserPage !== undefined) {
    return NextResponse.json(
      {
        error:
          '広告主ページ（advertiserPage）は協賛だけが持つ項目です。参加店は店舗プロフィールの項目と pageStyle・lpPage を使ってください。',
      },
      { status: 400 },
    );
  }
  const touches = SHOP_PROFILE_FIELDS.filter(
    (field) => body[field] !== undefined,
  );
  const touchesLp = body.lpPage !== undefined || body.pageStyle !== undefined;
  if (touches.length === 0 && !touchesLp) {
    return NextResponse.json(
      {
        error: `変更する項目がありません。${SHOP_PROFILE_FIELDS.join('・')}・pageStyle・lpPage のいずれかを送ってください。`,
      },
      { status: 400 },
    );
  }

  // LP風ページ（pageStyle / lpPage）: 管理人のAI編集と同じ判定。
  // 結果として 'lp' になるときは必須スロット不足で断る。
  let nextLpPage: ExhibitorLpPage | null = exhibitor.lpPage;
  let nextPageStyle: 'basic' | 'lp' = exhibitor.pageStyle;
  if (touchesLp) {
    if (
      body.pageStyle !== undefined &&
      body.pageStyle !== 'basic' &&
      body.pageStyle !== 'lp'
    ) {
      return NextResponse.json(
        { error: 'pageStyle は basic か lp のどちらかで送ってください。' },
        { status: 400 },
      );
    }
    try {
      if (body.lpPage !== undefined) {
        nextLpPage = normalizeLpPageInput(body.lpPage, 'shop');
      }
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error ? error.message : 'LPページの形式が不正です',
        },
        { status: 400 },
      );
    }
    if (body.pageStyle !== undefined) {
      nextPageStyle = body.pageStyle as 'basic' | 'lp';
    }
    if (nextPageStyle === 'lp') {
      const missing = missingLpSlots(nextLpPage, 'shop');
      if (missing.length > 0) {
        return NextResponse.json(
          {
            error: `LP風ページの必須項目が不足しています: ${missing.join('、')}。不足分をお店の人に確認してから、そろえて送り直してください。`,
            lpMissing: missing,
          },
          { status: 400 },
        );
      }
    }
  }

  let profile: ShopProfile | null = null;
  if (touches.length > 0) {
    const current = await getShopProfile(db, eventId, exhibitor.id);
    const merged: Record<string, unknown> = { ...current };
    for (const field of touches) {
      merged[field] = body[field];
    }
    const validated = validateShopProfileInput(merged);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }
    const result = await updateShopProfile(
      db,
      eventId,
      exhibitor.id,
      validated.value,
    );
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status },
      );
    }
    profile = result.profile;
  } else {
    profile = await getShopProfile(db, eventId, exhibitor.id);
  }
  if (touchesLp) {
    await updateExhibitorLpPage(eventId, exhibitor.id, nextLpPage, nextPageStyle);
  }
  const changed = [
    ...touches,
    ...(body.pageStyle !== undefined ? ['pageStyle'] : []),
    ...(body.lpPage !== undefined ? ['lpPage'] : []),
  ];
  const summary = `自分の店舗プロフィールを変更しました（「${exhibitor.name}」・${changed.join('・')}）`;
  await recordAiEditLog(db, eventId, {
    keyId: guard.keyId,
    keyLabel: guard.keyLabel,
    action: 'update',
    target: `exhibitors/${exhibitor.id}`,
    summary,
  });
  return NextResponse.json({
    profile: {
      id: exhibitor.id,
      kind: exhibitor.kind,
      name: exhibitor.name,
      shopProfile: profile,
      pageStyle: nextPageStyle,
      lpPage: nextLpPage,
      lpMissing:
        nextPageStyle === 'lp' ? missingLpSlots(nextLpPage, 'shop') : [],
    },
    summary,
  });
}

async function patchAdvertiserProfile(
  guard: Guard,
  body: Record<string, unknown>,
): Promise<NextResponse> {
  const { eventId, exhibitor } = guard;
  const shopField = SHOP_PROFILE_FIELDS.find(
    (field) => body[field] !== undefined,
  );
  if (shopField) {
    return NextResponse.json(
      {
        error: `店舗プロフィールの項目（${shopField}）は参加店だけが持つ項目です。協賛は advertiserPage・pageStyle・lpPage を使ってください。`,
      },
      { status: 400 },
    );
  }
  const touchesPage = body.advertiserPage !== undefined;
  const touchesStyle = body.pageStyle !== undefined;
  const touchesLpPage = body.lpPage !== undefined;
  if (!touchesPage && !touchesStyle && !touchesLpPage) {
    return NextResponse.json(
      {
        error:
          '変更する項目がありません。advertiserPage・pageStyle・lpPage のいずれかを送ってください。',
      },
      { status: 400 },
    );
  }
  if (
    touchesPage &&
    (typeof body.advertiserPage !== 'object' || body.advertiserPage === null)
  ) {
    return NextResponse.json(
      { error: 'advertiserPage の形式が不正です' },
      { status: 400 },
    );
  }

  const current = await getAdvertiserPageState(db, eventId, exhibitor.id);
  const mergedPage = touchesPage
    ? { ...current.page, ...(body.advertiserPage as Record<string, unknown>) }
    : current.page;
  const validated = validateAdvertiserPageInput({
    ...mergedPage,
    pageStyle: touchesStyle ? body.pageStyle : current.pageStyle,
  });
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }
  // LP風ページ: 結果として 'lp' になるときは必須スロット不足で断る
  // （管理人のAI編集 advertisers と同じ判定）。
  let nextLpPage: ExhibitorLpPage | null = current.lpPage;
  if (touchesLpPage) {
    try {
      nextLpPage = normalizeLpPageInput(body.lpPage, 'advertiser');
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error ? error.message : 'LPページの形式が不正です',
        },
        { status: 400 },
      );
    }
  }
  if (validated.pageStyle === 'lp') {
    const missing = missingLpSlots(nextLpPage, 'advertiser', {
      url: validated.value.linkUrl,
    });
    if (missing.length > 0) {
      return NextResponse.json(
        {
          error: `LP風ページの必須項目が不足しています: ${missing.join('、')}。不足分を協賛の人に確認してから、そろえて送り直してください。`,
          lpMissing: missing,
        },
        { status: 400 },
      );
    }
  }
  const result = await saveAdvertiserPage(
    db,
    eventId,
    exhibitor.id,
    validated.value,
    validated.pageStyle,
    touchesLpPage ? nextLpPage : undefined,
  );
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status },
    );
  }
  const changed: string[] = [];
  if (touchesPage) changed.push('広告主ページ');
  if (touchesStyle) changed.push('ページの形');
  if (touchesLpPage) changed.push('LP風ページ');
  const summary = `自分の広告主ページを変更しました（「${exhibitor.name}」・${changed.join('・')}）`;
  await recordAiEditLog(db, eventId, {
    keyId: guard.keyId,
    keyLabel: guard.keyLabel,
    action: 'update',
    target: `exhibitors/${exhibitor.id}`,
    summary,
  });
  return NextResponse.json({
    profile: {
      id: exhibitor.id,
      kind: exhibitor.kind,
      name: exhibitor.name,
      advertiserPage: result.state.page,
      pageStyle: result.state.pageStyle,
      lpPage: result.state.lpPage,
      lpMissing:
        result.state.pageStyle === 'lp'
          ? missingLpSlots(result.state.lpPage, 'advertiser', {
              url: result.state.page.linkUrl,
            })
          : [],
    },
    summary,
  });
}
