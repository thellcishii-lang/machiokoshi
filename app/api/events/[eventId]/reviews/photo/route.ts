// app/api/events/[eventId]/reviews/photo/route.ts
// レビュー写真のアップロード（来場者）。認証（方式に応じたトークン）＋
// 購読者確認のうえ、Admin SDK で Storage に保存し、表示用 URL を返す。
// 保存先: events/{eventId}/review-photos/{memberId}/{uuid}.{ext}
// 検証（jpg/png/webp、1枚5MBまで）は lib/event-review.ts の純粋関数。
// 書き込みは Admin SDK 経由のみで、storage.rules 側は読み取りは
// 非公開（media 経由のみ）（クライアントからの直接書き込みは許可しない）。
import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getStorage } from 'firebase-admin/storage';
import { resolvePublicOrigin } from '@/lib/app-origin';
import { db } from '@/lib/firebase-admin';
import { EVENT_SUBCOLLECTIONS } from '@/lib/event';
import { memberIdFromRequest } from '@/lib/event-member-auth';
import {
  reviewPhotoStoragePath,
  validateReviewPhoto,
} from '@/lib/event-review';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;

  const auth = await memberIdFromRequest(request, eventId);
  if ('error' in auth) return auth.error;
  const memberId = auth.memberId;

  // 購読者でない来場者ではアップロードできない
  const subscriberSnap = await db
    .collection('events')
    .doc(eventId)
    .collection(EVENT_SUBCOLLECTIONS.subscribers)
    .doc(memberId)
    .get();
  if (!subscriberSnap.exists) {
    return NextResponse.json(
      { error: 'このプロジェクトに登録していません' },
      { status: 403 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: 'リクエスト形式が不正です' },
      { status: 400 },
    );
  }
  const file = formData.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'file が必要です' }, { status: 400 });
  }

  const validation = validateReviewPhoto({
    contentType: file.type,
    size: file.size,
  });
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const storagePath = reviewPhotoStoragePath(
    eventId,
    memberId,
    `${randomUUID()}.${validation.extension}`,
  );
  try {
    const bucket = getStorage().bucket();
    const storedFile = bucket.file(storagePath);
    const buffer = Buffer.from(await file.arrayBuffer());
    await storedFile.save(buffer, {
      metadata: { contentType: file.type, cacheControl: 'private, max-age=86400, immutable' },
    });
    const url = `${resolvePublicOrigin(request)}/api/events/${eventId}/media/${storagePath}`;
    return NextResponse.json({ url, storagePath });
  } catch (error) {
    console.error('[reviews/photo] Storage 保存に失敗:', error);
    return NextResponse.json(
      { error: '写真のアップロードに失敗しました' },
      { status: 500 },
    );
  }
}
