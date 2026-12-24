// app/api/events/[eventId]/social-queue-keys/route.ts
// Instagram 投稿キューの連携URL発行と一覧（管理人）。
// 発行時（POST）に返すのは連携URLトークンだけ（キー平文は連携URL
// 本文の表示猶予内でのみ見える）。GET ではメタ情報（発行日時・
// 失効状態）だけを返す（平文・ハッシュは絶対に返さない）。
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase-admin';
import { requireEventOwner } from '@/lib/event-auth';
import { issueQueueKey, listQueueKeys } from '@/lib/event-social';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventOwner(request, eventId);
  if ('error' in guard) return guard.error;

  const material = await issueQueueKey(db, eventId);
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

  const keys = await listQueueKeys(db, eventId);
  return NextResponse.json({ keys });
}
