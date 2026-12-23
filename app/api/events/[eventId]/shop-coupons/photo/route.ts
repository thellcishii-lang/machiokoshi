// app/api/events/[eventId]/shop-coupons/photo/route.ts
// クーポン画像のアップロード（参加店本人）。このプロジェクトの参加店で
// あることを確認のうえ、管理人向け（coupons/photo）と同じ保存先・
// 同じ検証で Storage に保存し、表示用 URL を返す。返した URL を
// 自店クーポンの作成・編集（shop-coupons）の imageUrl に使う。
// 保存先: events/{eventId}/coupon-photos/{uuid}.{ext}
// 協賛（広告専用）アカウントは使えない（クーポン発行と同じ扱い）。
import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getStorage } from 'firebase-admin/storage';
import { requireEventExhibitor } from '@/lib/event-auth';
import { couponPhotoStoragePath, validateCouponPhoto } from '@/lib/event-coupon';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventExhibitor(request, eventId);
  if ('error' in guard) return guard.error;
  if (guard.exhibitor.kind === 'advertiser') {
    return NextResponse.json(
      { error: '協賛アカウントではクーポンを発行できません' },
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

  const validation = validateCouponPhoto({
    contentType: file.type,
    size: file.size,
  });
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const storagePath = couponPhotoStoragePath(
    eventId,
    `${randomUUID()}.${validation.extension}`,
  );
  try {
    const bucket = getStorage().bucket();
    const storedFile = bucket.file(storagePath);
    const buffer = Buffer.from(await file.arrayBuffer());
    await storedFile.save(buffer, {
      metadata: { contentType: file.type },
    });
    await storedFile.makePublic();
    const url = `https://storage.googleapis.com/${bucket.name}/${storagePath}`;
    return NextResponse.json({ url, storagePath });
  } catch (error) {
    console.error('[shop-coupons/photo] Storage 保存に失敗:', error);
    return NextResponse.json(
      { error: '画像のアップロードに失敗しました' },
      { status: 500 },
    );
  }
}
