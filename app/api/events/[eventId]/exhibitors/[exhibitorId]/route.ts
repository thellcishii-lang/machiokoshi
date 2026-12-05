// app/api/events/[eventId]/exhibitors/[exhibitorId]/route.ts
// 主催者向け: 参加店の基本情報（名前・メール・種類）の編集と削除。
// 間違えて登録した参加店を訂正・取り消すための入口で、どちらも
// イベント所有者だけが行える。
// - 編集（PATCH）: アクセスコード（パスワード）には触れない。変更は
//   パスワード再発行の仕事。メールが他の参加店と競合したら 409。
// - 削除（DELETE）: クーポン・店舗課金・レビュー・スタンプ・広告・
//   プッシュ依頼の履歴がある参加店は 409 で拒否する（理由を返す）。
//   履歴が無ければドキュメントごと削除する。
import { NextResponse } from 'next/server';
import { requireEventOwner } from '@/lib/event-auth';
import { listExhibitors, parseExhibitorKind } from '@/lib/event-coupon';
import {
  ExhibitorAccessError,
  deleteExhibitorByOrganizer,
  updateExhibitorByOrganizer,
} from '@/lib/exhibitor-access';

export const dynamic = 'force-dynamic';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ eventId: string; exhibitorId: string }> },
) {
  const { eventId, exhibitorId } = await params;
  const guard = await requireEventOwner(request, eventId);
  if ('error' in guard) return guard.error;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'リクエスト形式が不正です' }, { status: 400 });
  }

  try {
    await updateExhibitorByOrganizer({
      eventId,
      exhibitorId,
      // 渡された項目だけを編集対象にする（未指定は変更しない）。
      ...(typeof body.name === 'string' ? { name: body.name } : {}),
      ...(typeof body.email === 'string' ? { email: body.email } : {}),
      ...(body.kind !== undefined
        ? { kind: parseExhibitorKind(body.kind) }
        : {}),
    });
    const exhibitors = await listExhibitors(eventId);
    const exhibitor = exhibitors.find((e) => e.id === exhibitorId) ?? null;
    return NextResponse.json({ exhibitor });
  } catch (error) {
    if (error instanceof ExhibitorAccessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: '参加店の更新に失敗しました' },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ eventId: string; exhibitorId: string }> },
) {
  const { eventId, exhibitorId } = await params;
  const guard = await requireEventOwner(request, eventId);
  if ('error' in guard) return guard.error;

  try {
    await deleteExhibitorByOrganizer({ eventId, exhibitorId });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ExhibitorAccessError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: '参加店の削除に失敗しました' },
      { status: 500 },
    );
  }
}
