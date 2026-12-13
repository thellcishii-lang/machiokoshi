// app/api/ai/v1/events/[eventId]/exhibitors/[exhibitorId]/route.ts
// AI編集: 参加店1件の取得・基本情報の編集・削除。
// 編集・削除は管理画面とまったく同じ経路
// （updateExhibitorByOrganizer / deleteExhibitorByOrganizer）を通す:
// - 編集（PATCH）: アクセスコードには触れない。メールが他の参加店と
//   競合したら 409。種類（kind）の変更は受け付けない（協賛への
//   付け替えは広告主の経路と混ざるため管理画面だけ）。
// - 削除（DELETE）: クーポン・店舗課金・レビュー・スタンプ・広告・
//   プッシュ依頼の履歴がある参加店は 409 で拒否する。取り消せない
//   操作のため、管理人の確認（confirmed: true）が無ければ実行しない。
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase-admin';
import { requireAiEditKey } from '@/lib/event-auth';
import { getExhibitor } from '@/lib/event-coupon';
import {
  ExhibitorAccessError,
  deleteExhibitorByOrganizer,
  updateExhibitorByOrganizer,
} from '@/lib/exhibitor-access';
import { recordAiEditLog } from '@/lib/event-ai-edit';

export const dynamic = 'force-dynamic';

function toAiExhibitor(exhibitor: {
  id: string;
  name: string;
  email: string | null;
  kind: string;
  source: string;
  delistedAt: string | null;
  closedAt: string | null;
}) {
  return {
    id: exhibitor.id,
    name: exhibitor.name,
    email: exhibitor.email,
    kind: exhibitor.kind,
    source: exhibitor.source,
    delistedAt: exhibitor.delistedAt,
    closedAt: exhibitor.closedAt,
  };
}

async function loadShop(eventId: string, exhibitorId: string) {
  const exhibitor = await getExhibitor(eventId, exhibitorId);
  if (!exhibitor || exhibitor.kind !== 'shop') return null;
  return exhibitor;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string; exhibitorId: string }> },
) {
  const { eventId, exhibitorId } = await params;
  const guard = await requireAiEditKey(request, eventId);
  if ('error' in guard) return guard.error;
  const exhibitor = await loadShop(eventId, exhibitorId);
  if (!exhibitor) {
    return NextResponse.json(
      {
        error:
          'その参加店は見つかりません。先に参加店の一覧を取得して、idを確認してください。',
      },
      { status: 404 },
    );
  }
  return NextResponse.json({ exhibitor: toAiExhibitor(exhibitor) });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ eventId: string; exhibitorId: string }> },
) {
  const { eventId, exhibitorId } = await params;
  const guard = await requireAiEditKey(request, eventId);
  if ('error' in guard) return guard.error;
  const exhibitor = await loadShop(eventId, exhibitorId);
  if (!exhibitor) {
    return NextResponse.json(
      {
        error:
          'その参加店は見つかりません。先に参加店の一覧を取得して、idを確認してください。',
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
  if (body.kind !== undefined) {
    return NextResponse.json(
      {
        error:
          '参加店の種類（参加店／協賛）の変更はAI編集ではできません。管理画面で変更してください。',
      },
      { status: 400 },
    );
  }

  try {
    await updateExhibitorByOrganizer({
      eventId,
      exhibitorId,
      ...(typeof body.name === 'string' ? { name: body.name } : {}),
      ...(typeof body.email === 'string' ? { email: body.email } : {}),
    });
    const updated = await loadShop(eventId, exhibitorId);
    const summary = `参加店の基本情報を更新しました（「${updated?.name ?? exhibitor.name}」）`;
    await recordAiEditLog(db, eventId, {
      keyId: guard.keyId,
      keyLabel: guard.keyLabel,
      action: 'update',
      target: 'exhibitors',
      summary,
    });
    return NextResponse.json({
      exhibitor: updated ? toAiExhibitor(updated) : null,
      summary,
    });
  } catch (error) {
    if (error instanceof ExhibitorAccessError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    return NextResponse.json(
      { error: '参加店の更新に失敗しました。時間をおいて再試行してください。' },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ eventId: string; exhibitorId: string }> },
) {
  const { eventId, exhibitorId } = await params;
  const guard = await requireAiEditKey(request, eventId);
  if ('error' in guard) return guard.error;
  const exhibitor = await loadShop(eventId, exhibitorId);
  if (!exhibitor) {
    return NextResponse.json(
      {
        error:
          'その参加店は見つかりません。先に参加店の一覧を取得して、idを確認してください。',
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
  if (body.confirmed !== true) {
    return NextResponse.json(
      {
        error:
          '参加店の削除は取り消せないため、管理人の確認が必要です。参加店名を管理人に提示して確認を取り、confirmed: true を付けて再送してください。',
        confirmationRequired: true,
        pendingExhibitor: toAiExhibitor(exhibitor),
      },
      { status: 409 },
    );
  }

  try {
    await deleteExhibitorByOrganizer({ eventId, exhibitorId });
    const summary = `参加店を削除しました（「${exhibitor.name}」）`;
    await recordAiEditLog(db, eventId, {
      keyId: guard.keyId,
      keyLabel: guard.keyLabel,
      action: 'delete',
      target: 'exhibitors',
      summary,
    });
    return NextResponse.json({ ok: true, summary });
  } catch (error) {
    if (error instanceof ExhibitorAccessError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    return NextResponse.json(
      { error: '参加店の削除に失敗しました。時間をおいて再試行してください。' },
      { status: 500 },
    );
  }
}
