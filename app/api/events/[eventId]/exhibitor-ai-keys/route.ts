// app/api/events/[eventId]/exhibitor-ai-keys/route.ts
// 参加店・協賛の自分専用AIキー: 自分の画面（店舗専用ページ）からの
// 発行・一覧。実行できるのは参加店セッションだけ（自分の分のみ）。
// 発行直後のレスポンスで返すのは、1回限り・24時間期限の連携URL
// トークンと、接続メッセージ（連携URLを開けない AI 向けの予備）へ
// 差し込むためのキー平文（この1回だけ。再表示できない）。
// 権限は自分のレコードだけに限定される（lib/exhibitor-ai-key.ts）。
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase-admin';
import { requireEventExhibitor } from '@/lib/event-auth';
import { parseAiEditKeyLabel } from '@/lib/event-ai-edit';
import {
  issueExhibitorAiKey,
  listExhibitorAiKeys,
} from '@/lib/exhibitor-ai-key';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventExhibitor(request, eventId);
  if ('error' in guard) return guard.error;
  const keys = await listExhibitorAiKeys(db, eventId, guard.exhibitor.id);
  return NextResponse.json({ keys });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventExhibitor(request, eventId);
  if ('error' in guard) return guard.error;

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    // ラベル無しの発行も許可する（形式エラーにはしない）
    body = {};
  }
  const parsed = parseAiEditKeyLabel(body.label);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  let material;
  try {
    material = await issueExhibitorAiKey(
      db,
      eventId,
      guard.exhibitor.id,
      parsed.label,
    );
  } catch (error) {
    console.error(
      '[exhibitor-ai-keys] キー発行に失敗しました:',
      error instanceof Error ? `${error.name}: ${error.message}` : 'unknown',
    );
    return NextResponse.json(
      { error: 'キーの発行に失敗しました。時間をおいてもう一度お試しください。' },
      { status: 500 },
    );
  }
  // 連携URLトークンと実キーはこの一度だけ返す。画面側は連携URLと
  // 接続メッセージとしてその場で表示し、コピーしたら表示を消す
  // （保存はしない）。
  return NextResponse.json(
    {
      keyId: material.keyId,
      key: material.key,
      connectToken: material.connectToken,
      connectExpiresAt: material.connectExpiresAt,
    },
    { status: 201 },
  );
}
