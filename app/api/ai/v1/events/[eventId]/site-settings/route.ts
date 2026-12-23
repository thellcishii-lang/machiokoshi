// app/api/ai/v1/events/[eventId]/site-settings/route.ts
// AI編集: 特設サイトの表示設定の取得・更新。
// 検証・保存は管理画面の API とまったく同じ経路
// （lib/event-site.ts の normalize 群 → updateEvent）を通す。
// 対象は表示設定だけ（紹介文・グルメ定義・主催者ページの名前／紹介文／
 // 連絡先・ヒーロー画像・トップ画像・
// アイコン・テーマカラー・エリア別の色・色リクエスト・追加事項・
// トップ説明ブロック）。
// 広告・トップ掲載・料金などの設定は AI編集の対象外（管理画面だけ）。
// AI が送る設定は「一式の置き換え」。部分だけ変えたい場合は、
// 先に GET で現在値を取得し、変える項目以外はそのまま含めて送ること
// （接続ガイドにも明記）。
// お客さんトップの表示名（bandDisplayName）もこのルートで読み書きする
// （帯に出る名前。SEO と同じく、PUT で省略した場合は現在値を維持し、
// null を送ると未設定＝プロジェクト名表示に戻る）。
// チャット設定も読み書きできる（PUT に chat を含めた場合だけ、
// 現在値への部分マージで更新。有料（shopMode='paid'）は課金
// オプション契約が前提で、無い場合は code='billing_option_required'
// で断る。契約そのものは管理画面だけ）。
// あわせて SEO 設定（タイトル・説明文・キーワード）も読み書きできる。
// SEO は表示設定とは別項目で、応答に seo（保存値。null = 自動生成）と
// seoAuto（自動生成の文面）を付け足す。PUT は seo を含めた場合だけ
// SEO 設定を更新し、項目ごとに（文字列＝その文面に変更、null＝自動に
// 戻す）独立して扱う（seo を知らない AI が SEO 設定を消してしまわない
// ための扱い。検証・保存は管理画面の /site-seo と同じ経路）。
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase-admin';
import { requireAiEditKey } from '@/lib/event-auth';
import { normalizeBandDisplayName } from '@/lib/event';
import { findOrganizerByOwnerUid } from '@/lib/organizers';
import { updateEvent, type UpdateEventInput } from '@/lib/event-store';
import {
  normalizeGourmetDefinition,
  normalizeOrganizerContact,
  normalizeOrganizerName,
  normalizeOrganizerProfile,
  normalizeHeroImageUrl,
  normalizeSiteBlocks,
  normalizeSiteChatSettings,
  normalizeSiteColorRequest,
  normalizeSiteColors,
  normalizeSiteDescription,
  normalizeSiteIconUrl,
  normalizeSiteNotes,
  normalizeThemeColor,
  normalizeTopVisual,
  type SiteSettings,
} from '@/lib/event-site';
import {
  pickAiSiteSettings,
  recordAiEditLog,
  summarizeSiteSettingsDiff,
  summarizeSiteSeoDiff,
} from '@/lib/event-ai-edit';
import {
  buildSiteSeo,
  generateAutoSiteSeo,
  normalizeSeoDescription,
  normalizeSeoKeywords,
  normalizeSeoTitle,
  type SiteSeo,
} from '@/lib/event-site-seo';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireAiEditKey(request, eventId);
  if ('error' in guard) return guard.error;
  return NextResponse.json({
    ...pickAiSiteSettings(guard.event),
    // お客さんトップの表示名（null = 未設定で、帯にはプロジェクト名が出る）
    bandDisplayName: guard.event.bandDisplayName,
    // SEO 設定の保存値（null の項目は自動生成の文面が使われる）と、
    // 自動生成の文面そのもの（未設定の項目に何が出るかの確認用）
    seo: buildSiteSeo(guard.event),
    seoAuto: generateAutoSiteSeo(guard.event),
  });
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireAiEditKey(request, eventId);
  if ('error' in guard) return guard.error;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: 'リクエスト形式が不正です。JSONで送ってください。' },
      { status: 400 },
    );
  }

  let next: SiteSettings;
  // 表示名は省略で現在値を維持する（SEO と同じ扱い。表示名を知らない
  // AI が一式置き換えで消してしまわないため）。
  let bandDisplayName: string | null = guard.event.bandDisplayName;
  // SEO 設定は seo を含めた場合だけ更新する（項目ごとに独立保存。
  // 明示的な null・空文字は「自動生成に戻す」）。
  const seoPatch: UpdateEventInput = {};
  let seoAfter: SiteSeo | null = null;
  try {
    next = {
      siteDescription: normalizeSiteDescription(body.siteDescription),
      gourmetDefinition: normalizeGourmetDefinition(body.gourmetDefinition),
      // 主催者ページの項目は省略時に現在値を保持する（この項目を
      // 知らない AI の一式置き換えで消してしまわないため。表示名・
      // チャット・SEO と同じ扱い）。空文字を送れば未設定に戻る。
      organizerName:
        body.organizerName === undefined
          ? guard.event.organizerName
          : normalizeOrganizerName(body.organizerName),
      organizerProfile:
        body.organizerProfile === undefined
          ? guard.event.organizerProfile
          : normalizeOrganizerProfile(body.organizerProfile),
      organizerContact:
        body.organizerContact === undefined
          ? guard.event.organizerContact
          : normalizeOrganizerContact(body.organizerContact),
      heroImageUrl: normalizeHeroImageUrl(body.heroImageUrl),
      topVisual: normalizeTopVisual(body.topVisual),
      siteIconUrl: normalizeSiteIconUrl(body.siteIconUrl),
      themeColor: normalizeThemeColor(body.themeColor),
      // エリア別の色と色リクエストは省略時に現在値を保持する
      // （この項目を知らない AI の一式置き換えで消してしまわないため。
      // 明示的な null で既定・未送信に戻る）。
      colors:
        body.colors === undefined
          ? guard.event.colors
          : normalizeSiteColors(body.colors),
      colorRequest:
        body.colorRequest === undefined
          ? guard.event.colorRequest
          : normalizeSiteColorRequest(body.colorRequest),
      siteNotes: normalizeSiteNotes(body.siteNotes),
      topBlocks: normalizeSiteBlocks(body.topBlocks),
      // チャット設定は chat を含めた場合だけ更新する（現在値への
      // 部分マージ。chat を知らない AI が一式置き換えで消して
      // しまわないための扱い）。検証は管理画面のチャット設定と
      // 同じ normalizeSiteChatSettings を通す。
      chat:
        body.chat === undefined
          ? guard.event.chat
          : normalizeSiteChatSettings({
              ...guard.event.chat,
              ...(typeof body.chat === 'object' &&
              body.chat !== null &&
              !Array.isArray(body.chat)
                ? (body.chat as Record<string, unknown>)
                : (() => {
                    throw new Error('チャット設定の形式が不正です');
                  })()),
            }),
    };
    if (body.bandDisplayName !== undefined) {
      bandDisplayName = normalizeBandDisplayName(body.bandDisplayName);
    }
    if (body.seo !== undefined) {
      if (
        typeof body.seo !== 'object' ||
        body.seo === null ||
        Array.isArray(body.seo)
      ) {
        throw new Error('seo の形式が不正です');
      }
      const seoBody = body.seo as Record<string, unknown>;
      const merged: SiteSeo = { ...buildSiteSeo(guard.event) };
      if ('title' in seoBody) {
        const value = normalizeSeoTitle(seoBody.title);
        seoPatch.siteSeoTitle = value;
        merged.title = value;
      }
      if ('description' in seoBody) {
        const value = normalizeSeoDescription(seoBody.description);
        seoPatch.siteSeoDescription = value;
        merged.description = value;
      }
      if ('keywords' in seoBody) {
        const value = normalizeSeoKeywords(seoBody.keywords);
        seoPatch.siteSeoKeywords = value;
        merged.keywords = value;
      }
      seoAfter = merged;
    }
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : '入力内容が不正です。内容を直して再送してください。',
      },
      { status: 400 },
    );
  }

  // 参加店チャットを有料にする場合は課金オプション契約が前提
  // （管理画面のチャット設定と同じゲート）。
  if (next.chat.shopMode === 'paid') {
    const organizer = await findOrganizerByOwnerUid(guard.event.ownerUid);
    if (!organizer?.billingOptionEnabled) {
      return NextResponse.json(
        {
          error:
            '参加店チャットを有料にするには、課金オプションの契約が必要です。契約は管理人が管理画面から行います。',
          code: 'billing_option_required',
        },
        { status: 400 },
      );
    }
  }

  const before = pickAiSiteSettings(guard.event);
  const changes = summarizeSiteSettingsDiff(before, next);
  if (JSON.stringify(before.chat) !== JSON.stringify(next.chat)) {
    changes.push('チャット設定を変更しました');
  }
  if (guard.event.bandDisplayName !== bandDisplayName) {
    changes.push(
      bandDisplayName
        ? `お客さんトップの表示名を「${bandDisplayName}」に変更しました`
        : 'お客さんトップの表示名を未設定（プロジェクト名表示）に戻しました',
    );
  }
  if (seoAfter) {
    changes.push(...summarizeSiteSeoDiff(buildSiteSeo(guard.event), seoAfter));
  }

  try {
    await updateEvent(eventId, { ...next, ...seoPatch, bandDisplayName });
  } catch (error) {
    console.error('[ai/site-settings] 保存に失敗:', error);
    return NextResponse.json(
      { error: '特設サイト設定の保存に失敗しました。時間をおいて再試行してください。' },
      { status: 500 },
    );
  }

  const summary =
    changes.length > 0
      ? changes.join('／')
      : 'サイト設定に変更はありませんでした';
  await recordAiEditLog(db, eventId, {
    keyId: guard.keyId,
    keyLabel: guard.keyLabel,
    action: 'update',
    target: 'site-settings',
    summary,
  });
  return NextResponse.json({
    ...next,
    bandDisplayName,
    seo: seoAfter ?? buildSiteSeo(guard.event),
    summary,
  });
}
