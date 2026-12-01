// app/api/ai/v1/events/[eventId]/notices/route.ts
// AI編集: 特設サイトの追加事項（告知）の取得・追加。
// 追加事項の実体は特設サイト表示設定の siteNotes 配列で、
// ID を持たないため、AI向けには並び順の番号（0始まり）を id として返す。
// 保存は管理画面と同じ検証（normalizeSiteNotes）を通して
// updateEvent で行う。削除は v1 では扱わない（管理画面だけ）。
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase-admin';
import { requireAiEditKey } from '@/lib/event-auth';
import { updateEvent } from '@/lib/event-store';
import { normalizeSiteNotes, type SiteNote } from '@/lib/event-site';
import { recordAiEditLog } from '@/lib/event-ai-edit';

export const dynamic = 'force-dynamic';

function withIds(notes: SiteNote[]) {
  return notes.map((note, index) => ({ id: String(index), ...note }));
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireAiEditKey(request, eventId);
  if ('error' in guard) return guard.error;
  return NextResponse.json({ notices: withIds(guard.event.siteNotes) });
}

export async function POST(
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
  const title = typeof body.title === 'string' ? body.title : '';
  const noteBody = typeof body.body === 'string' ? body.body : '';
  if (!title.trim() || !noteBody.trim()) {
    return NextResponse.json(
      {
        error:
          '追加事項にはタイトルと本文の両方が必要です。両方を入力して再送してください。',
      },
      { status: 400 },
    );
  }

  const current = guard.event.siteNotes;
  let siteNotes: SiteNote[];
  try {
    siteNotes = normalizeSiteNotes([
      ...current,
      { title, body: noteBody },
    ]);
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

  try {
    await updateEvent(eventId, { siteNotes });
  } catch (error) {
    console.error('[ai/notices] 保存に失敗:', error);
    return NextResponse.json(
      { error: '追加事項の保存に失敗しました。時間をおいて再試行してください。' },
      { status: 500 },
    );
  }

  const added = siteNotes[siteNotes.length - 1];
  const summary = `追加事項を追加しました（${added.title}）`;
  await recordAiEditLog(db, eventId, {
    keyId: guard.keyId,
    keyLabel: guard.keyLabel,
    action: 'create',
    target: 'notices',
    summary,
  });
  return NextResponse.json(
    { notices: withIds(siteNotes), summary },
    { status: 201 },
  );
}
