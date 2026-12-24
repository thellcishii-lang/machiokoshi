// app/api/events/[eventId]/ai-edit-keys/route.ts
// AI編集キーの発行と一覧（管理人）。
// このキーは、管理人自身の AI が AI側 API（/api/ai/v1/...）を叩くための
// 認証情報。発行時（POST）のレスポンスで返すのは、1回限り・24時間
// 期限の連携URLトークンと、接続メッセージ（連携URLを開けない AI 向け
// の予備。2026-12-24 Dola が開けなかったため復活）へ差し込むための
// キー平文（この1回だけ。再表示はできない）。GET ではメタ情報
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

  let material;
  try {
    material = await issueAiEditKey(db, eventId, parsed.label);
  } catch (error) {
    // キー・トークンはログに残さない。画面には理由の分かる形で返す
    // （素の 500 HTML だと画面が「操作に失敗しました」だけになる）。
    console.error(
      '[ai-edit-keys] キー発行に失敗しました:',
      error instanceof Error ? `${error.name}: ${error.message}` : 'unknown',
    );
    return NextResponse.json(
      { error: 'キーの発行に失敗しました。時間をおいてもう一度お試しください。' },
      { status: 500 },
    );
  }
  return NextResponse.json({
    ok: true,
    keyId: material.keyId,
    // 接続メッセージへ差し込む実キー。発行直後のこの応答でのみ返す。
    key: material.key,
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
