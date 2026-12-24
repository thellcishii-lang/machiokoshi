// app/api/events/[eventId]/ai-edit-keys/route.ts
// AI編集キーの発行と一覧（管理人）。
// このキーは、管理人自身の AI が AI側 API（/api/ai/v1/...）を叩くための
// 認証情報。発行時（POST）のレスポンスで返すのは、1回限り・24時間
// 期限の連携URLトークンだけ（キー平文は画面へ出さず、AI が連携URLを
// 開いた1回だけ見える。lib/ai-connect-token.ts）。GET ではメタ情報
// （ラベル・発行日時・最終利用・失効状態）だけを返す
// （平文・ハッシュ・トークンは絶対に返さない）。保存はハッシュのみ
// （lib/event-ai-edit.ts。SNS 投稿キューキーと同じ方式）。
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase-admin';
import { requireEventOwner } from '@/lib/event-auth';
import {
  issueAiEditKey,
  listAiEditKeys,
  parseAiEditKeyLabel,
} from '@/lib/event-ai-edit';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventOwner(request, eventId);
  if ('error' in guard) return guard.error;

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    // ラベルなしの発行も許可するため、本文が無くてもエラーにしない
    body = {};
  }
  const parsed = parseAiEditKeyLabel(body.label);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const material = await issueAiEditKey(db, eventId, parsed.label);
  return NextResponse.json({
    ok: true,
    keyId: material.keyId,
    connectToken: material.connectToken,
    connectExpiresAt: material.connectExpiresAt,
  });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventOwner(request, eventId);
  if ('error' in guard) return guard.error;

  const keys = await listAiEditKeys(db, eventId);
  return NextResponse.json({ keys });
}
