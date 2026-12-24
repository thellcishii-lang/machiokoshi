// app/api/events/[eventId]/site-preview/route.ts
// 特設サイトのプレビュー編集（下書き）の管理人向け API（本人だけ）。
// 下書きは本番とは別に持ち（lib/site-preview.ts）、「本番に反映」
// （publish）までは本番に触れない。
// - GET: 下書きの有無・最終更新・テーマカラー（管理画面が約3秒ごとに
//   見て、AI が下書きを書き換えたらプレビューを自動で再読み込みする）
// - POST { action: 'open' }: 下書きを用意し（無ければ本番の現在値で
//   作成）、プレビュートークンを回転させてプレビューURLを返す
// - PATCH { themeColor }: 下書きのテーマカラーだけを更新する
//   （プレビュー画面の色ボタン用。下書きが無ければ本番の現在値で作る）
// - POST { action: 'publish' }: 下書きを本番へ反映して下書きを消す
// - POST { action: 'discard' }: 下書きを破棄する
import { NextResponse } from 'next/server';
import { requireEventOwner } from '@/lib/event-auth';
import { normalizeThemeColor } from '@/lib/event-site';
import { specialSiteUrl } from '@/lib/special-site';
import {
  discardSitePreview,
  ensureSitePreviewDraft,
  getSitePreviewRecord,
  openSitePreview,
  publishSitePreview,
  saveSitePreviewDraft,
} from '@/lib/site-preview';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventOwner(request, eventId);
  if ('error' in guard) return guard.error;
  const record = await getSitePreviewRecord(eventId);
  return NextResponse.json({
    hasDraft: record !== null,
    updatedAt: record?.updatedAt ?? null,
    themeColor: record?.draft.settings.themeColor ?? null,
  });
}

export async function POST(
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
      { error: 'リクエスト形式が不正です。JSONで送ってください。' },
      { status: 400 },
    );
  }

  try {
    if (body.action === 'open') {
      const { token, record } = await openSitePreview(guard.event);
      return NextResponse.json({
        previewUrl: `${specialSiteUrl(eventId)}?preview=${encodeURIComponent(token)}`,
        themeColor: record.draft.settings.themeColor,
        updatedAt: record.updatedAt,
        hasDraft: true,
      });
    }
    if (body.action === 'publish') {
      const published = await publishSitePreview(eventId);
      if (!published) {
        return NextResponse.json(
          { error: 'プレビューの下書きがありません' },
          { status: 409 },
        );
      }
      return NextResponse.json({ published: true, hasDraft: false });
    }
    if (body.action === 'discard') {
      await discardSitePreview(eventId);
      return NextResponse.json({ discarded: true, hasDraft: false });
    }
  } catch (error) {
    console.error('[site-preview] 操作に失敗:', error);
    return NextResponse.json(
      { error: 'プレビューの操作に失敗しました。時間をおいて再試行してください。' },
      { status: 500 },
    );
  }
  return NextResponse.json(
    { error: 'action は open / publish / discard のいずれかです' },
    { status: 400 },
  );
}

export async function PATCH(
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
      { error: 'リクエスト形式が不正です。JSONで送ってください。' },
      { status: 400 },
    );
  }

  if (!('themeColor' in body)) {
    return NextResponse.json(
      { error: 'themeColor を指定してください（既定に戻す場合は null）' },
      { status: 400 },
    );
  }
  let themeColor: string | null;
  try {
    themeColor = normalizeThemeColor(body.themeColor);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : 'テーマカラーの形式が不正です',
      },
      { status: 400 },
    );
  }

  try {
    const ensured = await ensureSitePreviewDraft(guard.event);
    const record = await saveSitePreviewDraft(eventId, {
      ...ensured.draft,
      settings: { ...ensured.draft.settings, themeColor },
    });
    return NextResponse.json({
      themeColor,
      updatedAt: record.updatedAt,
      hasDraft: true,
    });
  } catch (error) {
    console.error('[site-preview] 色の保存に失敗:', error);
    return NextResponse.json(
      { error: 'プレビューの色の保存に失敗しました。時間をおいて再試行してください。' },
      { status: 500 },
    );
  }
}
