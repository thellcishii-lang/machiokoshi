// app/api/ai/v1/events/[eventId]/site-settings/route.ts
// AI編集: 特設サイトの表示設定の取得・更新。
// 検証・保存は管理画面の API とまったく同じ経路
// （lib/event-site.ts の normalize 群 → updateEvent）を通す。
// 対象は表示設定だけ（紹介文・グルメ定義・ヒーロー画像・トップ画像・
// アイコン・テーマカラー・追加事項・トップ説明ブロック）。
// 広告・トップ掲載・料金などの設定は AI編集の対象外（管理画面だけ）。
// AI が送る設定は「一式の置き換え」。部分だけ変えたい場合は、
// 先に GET で現在値を取得し、変える項目以外はそのまま含めて送ること
// （接続ガイドにも明記）。
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase-admin';
import { requireAiEditKey } from '@/lib/event-auth';
import { updateEvent } from '@/lib/event-store';
import {
  normalizeGourmetDefinition,
  normalizeHeroImageUrl,
  normalizeSiteBlocks,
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
} from '@/lib/event-ai-edit';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireAiEditKey(request, eventId);
  if ('error' in guard) return guard.error;
  return NextResponse.json(pickAiSiteSettings(guard.event));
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
  try {
    next = {
      siteDescription: normalizeSiteDescription(body.siteDescription),
      gourmetDefinition: normalizeGourmetDefinition(body.gourmetDefinition),
      heroImageUrl: normalizeHeroImageUrl(body.heroImageUrl),
      topVisual: normalizeTopVisual(body.topVisual),
      siteIconUrl: normalizeSiteIconUrl(body.siteIconUrl),
      themeColor: normalizeThemeColor(body.themeColor),
      siteNotes: normalizeSiteNotes(body.siteNotes),
      topBlocks: normalizeSiteBlocks(body.topBlocks),
    };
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

  const before = pickAiSiteSettings(guard.event);
  const changes = summarizeSiteSettingsDiff(before, next);

  try {
    await updateEvent(eventId, next);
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
  return NextResponse.json({ ...next, summary });
}
