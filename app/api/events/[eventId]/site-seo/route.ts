// app/api/events/[eventId]/site-seo/route.ts
// 特設サイトの SEO 設定の取得・保存（管理人本人だけ）。
// 保存先はプロジェクトドキュメントのトップレベル項目
// （siteSeoTitle / siteSeoDescription / siteSeoKeywords）。
// 未設定（null）の項目は自動生成の文面が使われ、編集画面には
// lib/event-site-seo.ts の自動生成文面を「現在の表示」として出す。
// 項目ごとに独立して保存できる（検証・正規化は lib/event-site-seo.ts の
// 純粋関数に寄せ、updateEvent 経由で保存する。法務ページと同じ経路）。
import { NextResponse } from 'next/server';
import { requireEventOwner } from '@/lib/event-auth';
import { updateEvent, type UpdateEventInput } from '@/lib/event-store';
import {
  buildSiteSeo,
  generateAutoSiteSeo,
  normalizeSeoDescription,
  normalizeSeoKeywords,
  normalizeSeoTitle,
  type AutoSiteSeo,
  type SiteSeo,
} from '@/lib/event-site-seo';
import { normalizeGaMeasurementId } from '@/lib/google-analytics';
import { normalizeGoogleSiteVerification } from '@/lib/google-search-console';

export const dynamic = 'force-dynamic';

interface SiteSeoResponse {
  /** 保存されている値（未設定の項目は null = 自動生成） */
  seo: SiteSeo;
  /** GA4 測定 ID（未設定は null = 計測しない） */
  gaMeasurementId: string | null;
  /** GSC 所有権確認コード（未設定は null） */
  googleSiteVerification: string | null;
  /** 未設定の項目に使われる自動生成の文面（編集画面の初期値・AI編集と共通） */
  auto: AutoSiteSeo;
}

function buildResponse(event: {
  name: string;
  siteDescription: string;
  gourmetDefinition: string;
  siteSeoTitle: string | null;
  siteSeoDescription: string | null;
  siteSeoKeywords: string | null;
  gaMeasurementId?: string | null;
  googleSiteVerification?: string | null;
}): SiteSeoResponse {
  return {
    seo: buildSiteSeo(event),
    gaMeasurementId: event.gaMeasurementId ?? null,
    googleSiteVerification: event.googleSiteVerification ?? null,
    auto: generateAutoSiteSeo(event),
  };
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventOwner(request, eventId);
  if ('error' in guard) return guard.error;
  return NextResponse.json(buildResponse(guard.event));
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventOwner(request, eventId);
  if ('error' in guard) return guard.error;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: 'リクエスト形式が不正です' },
      { status: 400 },
    );
  }

  // 項目ごとに独立して保存する。キーが無い項目は変更しない。
  // 明示的な null・空文字は「自動に戻す」（未設定化）。
  const patch: UpdateEventInput = {};
  try {
    if ('title' in body) {
      patch.siteSeoTitle = normalizeSeoTitle(body.title);
    }
    if ('description' in body) {
      patch.siteSeoDescription = normalizeSeoDescription(body.description);
    }
    if ('keywords' in body) {
      patch.siteSeoKeywords = normalizeSeoKeywords(body.keywords);
    }
    if ('gaMeasurementId' in body) {
      patch.gaMeasurementId = normalizeGaMeasurementId(body.gaMeasurementId);
    }
    if ('googleSiteVerification' in body) {
      patch.googleSiteVerification = normalizeGoogleSiteVerification(
        body.googleSiteVerification,
      );
    }
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : '入力内容が不正です',
      },
      { status: 400 },
    );
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json(
      { error: '保存する項目がありません' },
      { status: 400 },
    );
  }

  try {
    await updateEvent(eventId, patch);
  } catch (error) {
    console.error('[site-seo] 保存に失敗:', error);
    return NextResponse.json(
      { error: 'SEO設定の保存に失敗しました' },
      { status: 500 },
    );
  }
  return NextResponse.json(
    buildResponse({
      ...guard.event,
      ...mergedSeo(guard.event, patch),
      gaMeasurementId:
        patch.gaMeasurementId !== undefined
          ? patch.gaMeasurementId
          : (guard.event.gaMeasurementId ?? null),
      googleSiteVerification:
        patch.googleSiteVerification !== undefined
          ? patch.googleSiteVerification
          : (guard.event.googleSiteVerification ?? null),
    }),
  );
}

/** 保存後の SEO 保存値（レスポンス用にパッチを当てたもの）。 */
function mergedSeo(
  event: {
    siteSeoTitle: string | null;
    siteSeoDescription: string | null;
    siteSeoKeywords: string | null;
  },
  patch: UpdateEventInput,
): typeof event {
  return {
    siteSeoTitle:
      patch.siteSeoTitle !== undefined ? patch.siteSeoTitle : event.siteSeoTitle,
    siteSeoDescription:
      patch.siteSeoDescription !== undefined
        ? patch.siteSeoDescription
        : event.siteSeoDescription,
    siteSeoKeywords:
      patch.siteSeoKeywords !== undefined
        ? patch.siteSeoKeywords
        : event.siteSeoKeywords,
  };
}
