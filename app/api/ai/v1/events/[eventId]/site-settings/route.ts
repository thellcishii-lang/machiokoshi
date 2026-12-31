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
// ?target=preview を付けると本番ではなくプレビュー下書き
// （lib/site-preview.ts）を読み書きする。管理人がプレビュー画面を
// 開いている間、下書きの変更はその場でプレビューに反映される。
// 本番への反映は POST ../site-preview/publish（confirmed: true 必須）で、
// 管理人の明示の指示があるときだけ行う。target 省略時は従来どおり本番。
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
import { normalizeGaMeasurementId } from '@/lib/google-analytics';
import { normalizeGoogleSiteVerification } from '@/lib/google-search-console';
import {
  getSitePreviewRecord,
  mergeDraftOverEvent,
  saveSitePreviewDraft,
} from '@/lib/site-preview';
import type { EventConfig } from '@/lib/event';

export const dynamic = 'force-dynamic';

/**
 * ?target= の解釈。省略 = 本番、preview = プレビュー下書き。
 * それ以外は null（呼び出し側が 400 で断る。AI の打ち間違いで
 * 本番を書き換えてしまわないため、黙って本番に倒さない）。
 */
function parseTarget(request: Request): 'production' | 'preview' | null {
  const target = new URL(request.url).searchParams.get('target');
  if (target === null || target === '') return 'production';
  if (target === 'preview') return 'preview';
  return null;
}

const TARGET_ERROR =
  'target は省略（本番）か preview（プレビュー下書き）のどちらかです。';

/**
 * 読み書きの基準になるイベント。プレビュー指定で下書きがある場合は
 * 下書きを重ねた姿、無い場合は本番の現在値（最初のプレビュー書き込みで
 * 本番の現在値を土台に下書きが作られる）。
 */
async function resolveBase(
  event: EventConfig,
  target: 'production' | 'preview',
): Promise<{ base: EventConfig; hasDraft: boolean }> {
  if (target !== 'preview') return { base: event, hasDraft: false };
  const record = await getSitePreviewRecord(event.id);
  if (!record) return { base: event, hasDraft: false };
  return { base: mergeDraftOverEvent(event, record.draft), hasDraft: true };
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireAiEditKey(request, eventId);
  if ('error' in guard) return guard.error;
  const target = parseTarget(request);
  if (!target) {
    return NextResponse.json({ error: TARGET_ERROR }, { status: 400 });
  }
  const { base, hasDraft } = await resolveBase(guard.event, target);
  return NextResponse.json({
    ...pickAiSiteSettings(base),
    // お客さんトップの表示名（null = 未設定で、帯にはプロジェクト名が出る）
    bandDisplayName: base.bandDisplayName,
    // SEO 設定の保存値（null の項目は自動生成の文面が使われる）と、
    // 自動生成の文面そのもの（未設定の項目に何が出るかの確認用）
    seo: buildSiteSeo(base),
    seoAuto: generateAutoSiteSeo(guard.event),
    // GA4 測定 ID（未設定は null = 計測しない。本番だけの設定で、
    // プレビュー下書きには入らない）
    gaMeasurementId: guard.event.gaMeasurementId ?? null,
    googleSiteVerification: guard.event.googleSiteVerification ?? null,
    ...(target === 'preview' ? { target: 'preview', hasDraft } : {}),
  });
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireAiEditKey(request, eventId);
  if ('error' in guard) return guard.error;
  const target = parseTarget(request);
  if (!target) {
    return NextResponse.json({ error: TARGET_ERROR }, { status: 400 });
  }
  // 省略項目の保持・差分の基準は、書き込み先（本番／下書き）の現在値。
  const { base } = await resolveBase(guard.event, target);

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
  let bandDisplayName: string | null = base.bandDisplayName;
  // SEO 設定は seo を含めた場合だけ更新する（項目ごとに独立保存。
  // 明示的な null・空文字は「自動生成に戻す」）。
  const seoPatch: UpdateEventInput = {};
  let seoAfter: SiteSeo | null = null;
  // GA 測定 ID は gaMeasurementId を含めた場合だけ更新する（本番だけ。
  // プレビュー下書きの対象外なので、preview 指定で送られたら断る）。
  let gaAfter: string | null | undefined;
  let gscAfter: string | null | undefined;
  try {
    next = {
      siteDescription: normalizeSiteDescription(body.siteDescription),
      gourmetDefinition: normalizeGourmetDefinition(body.gourmetDefinition),
      // 主催者ページの項目は省略時に現在値を保持する（この項目を
      // 知らない AI の一式置き換えで消してしまわないため。表示名・
      // チャット・SEO と同じ扱い）。空文字を送れば未設定に戻る。
      organizerName:
        body.organizerName === undefined
          ? base.organizerName
          : normalizeOrganizerName(body.organizerName),
      organizerProfile:
        body.organizerProfile === undefined
          ? base.organizerProfile
          : normalizeOrganizerProfile(body.organizerProfile),
      organizerContact:
        body.organizerContact === undefined
          ? base.organizerContact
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
          ? base.colors
          : normalizeSiteColors(body.colors),
      colorRequest:
        body.colorRequest === undefined
          ? base.colorRequest
          : normalizeSiteColorRequest(body.colorRequest),
      siteNotes: normalizeSiteNotes(body.siteNotes),
      topBlocks: normalizeSiteBlocks(body.topBlocks),
      // チャット設定は chat を含めた場合だけ更新する（現在値への
      // 部分マージ。chat を知らない AI が一式置き換えで消して
      // しまわないための扱い）。検証は管理画面のチャット設定と
      // 同じ normalizeSiteChatSettings を通す。
      chat:
        body.chat === undefined
          ? base.chat
          : normalizeSiteChatSettings({
              ...base.chat,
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
      const merged: SiteSeo = { ...buildSiteSeo(base) };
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
    if (body.gaMeasurementId !== undefined) {
      if (target === 'preview') {
        throw new Error(
          'gaMeasurementId は本番だけの設定です。target を省略して送ってください。',
        );
      }
      gaAfter = normalizeGaMeasurementId(body.gaMeasurementId);
      seoPatch.gaMeasurementId = gaAfter;
    }
    if (body.googleSiteVerification !== undefined) {
      if (target === 'preview') {
        throw new Error(
          'googleSiteVerification は本番だけの設定です。target を省略して送ってください。',
        );
      }
      gscAfter = normalizeGoogleSiteVerification(
        body.googleSiteVerification,
      );
      seoPatch.googleSiteVerification = gscAfter;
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

  const before = pickAiSiteSettings(base);
  const changes = summarizeSiteSettingsDiff(before, next);
  if (JSON.stringify(before.chat) !== JSON.stringify(next.chat)) {
    changes.push('チャット設定を変更しました');
  }
  if (base.bandDisplayName !== bandDisplayName) {
    changes.push(
      bandDisplayName
        ? `お客さんトップの表示名を「${bandDisplayName}」に変更しました`
        : 'お客さんトップの表示名を未設定（プロジェクト名表示）に戻しました',
    );
  }
  if (seoAfter) {
    changes.push(...summarizeSiteSeoDiff(buildSiteSeo(base), seoAfter));
  }
  if (
    gscAfter !== undefined &&
    gscAfter !== (base.googleSiteVerification ?? null)
  ) {
    changes.push(
      gscAfter
        ? 'Google Search Consoleの確認コードを設定しました'
        : 'Google Search Consoleの確認コードを未設定に戻しました',
    );
  }
  if (gaAfter !== undefined && gaAfter !== (base.gaMeasurementId ?? null)) {
    changes.push(
      gaAfter
        ? `Googleアナリティクス測定IDを「${gaAfter}」に変更しました`
        : 'Googleアナリティクス測定IDを未設定（計測しない）に戻しました',
    );
  }

  try {
    if (target === 'preview') {
      // 下書きへ保存する（本番には触れない）。下書きが無ければ
      // 本番の現在値を土台にした一式がそのまま下書きになる。
      // SEO は seo を含めた場合だけ差し替え、それ以外は基準の値を保持。
      await saveSitePreviewDraft(eventId, {
        settings: next,
        bandDisplayName,
        seo: seoAfter ?? buildSiteSeo(base),
      });
    } else {
      await updateEvent(eventId, { ...next, ...seoPatch, bandDisplayName });
    }
  } catch (error) {
    console.error('[ai/site-settings] 保存に失敗:', error);
    return NextResponse.json(
      { error: '特設サイト設定の保存に失敗しました。時間をおいて再試行してください。' },
      { status: 500 },
    );
  }

  const summaryBody =
    changes.length > 0
      ? changes.join('／')
      : 'サイト設定に変更はありませんでした';
  const summary =
    target === 'preview'
      ? `プレビュー下書き: ${summaryBody}`
      : summaryBody;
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
    seo: seoAfter ?? buildSiteSeo(base),
    gaMeasurementId:
      gaAfter !== undefined ? gaAfter : (guard.event.gaMeasurementId ?? null),
    googleSiteVerification:
      gscAfter !== undefined
        ? gscAfter
        : (guard.event.googleSiteVerification ?? null),
    summary,
    ...(target === 'preview' ? { target: 'preview' } : {}),
  });
}
