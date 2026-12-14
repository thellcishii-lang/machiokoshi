// app/api/ai/v1/events/[eventId]/notices/[noticeId]/route.ts
// AI編集: 追加事項1件の文面変更と削除。
// noticeId は表示設定の追加事項配列の並び順（0始まり、GET の id）。
// 保存は管理画面と同じ検証（normalizeSiteNotes）を通す。
// 削除は取り消せないため、管理人の確認（confirmed: true）が
// 無ければ実行しない。削除後は後ろの追加事項の id が繰り上がる。
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase-admin';
import { requireAiEditKey } from '@/lib/event-auth';
import { updateEvent } from '@/lib/event-store';
import { normalizeSiteNotes, type SiteNote } from '@/lib/event-site';
import { recordAiEditLog } from '@/lib/event-ai-edit';

export const dynamic = 'force-dynamic';

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ eventId: string; noticeId: string }> },
) {
  const { eventId, noticeId } = await params;
  const guard = await requireAiEditKey(request, eventId);
  if ('error' in guard) return guard.error;

  const current = guard.event.siteNotes;
  const index = Number(noticeId);
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= current.length
  ) {
    return NextResponse.json(
      {
        error:
          'その追加事項は見つかりません。先に追加事項の一覧を取得して、idを確認してください。',
      },
      { status: 404 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: 'リクエスト形式が不正です。JSONで送ってください。' },
      { status: 400 },
    );
  }
  const existing = current[index];
  const title =
    typeof body.title === 'string' ? body.title : existing.title;
  const noteBody =
    typeof body.body === 'string' ? body.body : existing.body;

  let siteNotes: SiteNote[];
  try {
    siteNotes = normalizeSiteNotes(
      current.map((note, i) =>
        i === index ? { title, body: noteBody } : note,
      ),
    );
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

  const updated = siteNotes[index];
  const summary = `追加事項を変更しました（${updated.title}）`;
  await recordAiEditLog(db, eventId, {
    keyId: guard.keyId,
    keyLabel: guard.keyLabel,
    action: 'update',
    target: `notices/${noticeId}`,
    summary,
  });
  return NextResponse.json({
    notice: { id: noticeId, ...updated },
    summary,
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ eventId: string; noticeId: string }> },
) {
  const { eventId, noticeId } = await params;
  const guard = await requireAiEditKey(request, eventId);
  if ('error' in guard) return guard.error;

  const current = guard.event.siteNotes;
  const index = Number(noticeId);
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= current.length
  ) {
    return NextResponse.json(
      {
        error:
          'その追加事項は見つかりません。先に追加事項の一覧を取得して、idを確認してください。',
      },
      { status: 404 },
    );
  }

  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = await request.json();
    if (parsed && typeof parsed === 'object') {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    // body は任意。確認が無ければ下で止める。
  }
  const target = current[index];
  if (body.confirmed !== true) {
    return NextResponse.json(
      {
        error:
          '追加事項の削除は管理人の確認が必要です。見出しと本文を管理人に提示して確認を取り、confirmed: true を付けて再送してください。',
        confirmationRequired: true,
        pendingNotice: { id: noticeId, ...target },
      },
      { status: 409 },
    );
  }

  const siteNotes = normalizeSiteNotes(
    current.filter((_, i) => i !== index),
  );
  try {
    await updateEvent(eventId, { siteNotes });
  } catch (error) {
    console.error('[ai/notices] 削除に失敗:', error);
    return NextResponse.json(
      { error: '追加事項の削除に失敗しました。時間をおいて再試行してください。' },
      { status: 500 },
    );
  }

  const summary = `追加事項を削除しました（${target.title}）`;
  await recordAiEditLog(db, eventId, {
    keyId: guard.keyId,
    keyLabel: guard.keyLabel,
    action: 'delete',
    target: `notices/${noticeId}`,
    summary,
  });
  return NextResponse.json({ ok: true, summary });
}
