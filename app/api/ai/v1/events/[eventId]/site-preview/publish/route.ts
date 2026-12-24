// app/api/ai/v1/events/[eventId]/site-preview/publish/route.ts
// AI編集: プレビュー下書きを本番へ反映する。
// 本番の見た目が変わる操作のため、管理人の確認が必須
// （ボディに confirmed: true が無い場合は 409 で断る。他の確認必須
// 操作と同じ形）。反映したら下書きは消え、編集履歴に記録する。
// 下書きが無い場合も 409（反映するものが無い）。
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase-admin';
import { requireAiEditKey } from '@/lib/event-auth';
import { recordAiEditLog } from '@/lib/event-ai-edit';
import { publishSitePreview } from '@/lib/site-preview';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireAiEditKey(request, eventId);
  if ('error' in guard) return guard.error;

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  if (body.confirmed !== true) {
    return NextResponse.json(
      {
        error:
          'プレビューの内容を本番に反映するには、管理人の確認が必要です。反映してよいか管理人に確認し、confirmed: true を付けて再送してください。',
        confirmationRequired: true,
      },
      { status: 409 },
    );
  }

  let published: boolean;
  try {
    published = await publishSitePreview(eventId);
  } catch (error) {
    console.error('[ai/site-preview/publish] 反映に失敗:', error);
    return NextResponse.json(
      { error: '本番への反映に失敗しました。時間をおいて再試行してください。' },
      { status: 500 },
    );
  }
  if (!published) {
    return NextResponse.json(
      {
        error:
          'プレビューの下書きがありません。先に site-settings?target=preview で下書きを作成してください。',
        code: 'no_draft',
      },
      { status: 409 },
    );
  }

  const summary = 'プレビューの内容を本番に反映しました';
  await recordAiEditLog(db, eventId, {
    keyId: guard.keyId,
    keyLabel: guard.keyLabel,
    action: 'publish',
    target: 'site-preview',
    summary,
  });
  return NextResponse.json({ published: true, summary });
}
