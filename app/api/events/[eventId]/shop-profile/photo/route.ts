// app/api/events/[eventId]/shop-profile/photo/route.ts
// 店舗写真のアップロード（店舗専用ページ）。参加店セッションを確認のうえ、
// Admin SDK で Storage に保存し、表示用 URL を返す。
// 保存先: events/{eventId}/shop-photos/{exhibitorId}/{uuid}.{ext}
// 無料の一品の写真はフォームの purpose='free-dish' で区別し、同じ
// ディレクトリに free-dish- 接頭辞で保存する（読み取りは非公開（media 経由のみ））。
// ログインボーナス特典は purpose='login-reward'（login-reward- 接頭辞）、
// 広告画像は purpose='ad'（ad- 接頭辞）、お店のトップ画像は
// purpose='cover'（cover- 接頭辞）で同じ作法にする。
// 検証（jpg/png/webp、1枚5MBまで）はレビュー写真と同じ純粋関数。
// 書き込みは Admin SDK 経由のみで、storage.rules 側は読み取りは
// 非公開（media 経由のみ）（クライアントからの直接書き込みは許可しない）。
import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getStorage } from 'firebase-admin/storage';
import { resolvePublicOrigin } from '@/lib/app-origin';
import { requireEventExhibitor } from '@/lib/event-auth';
import { validateReviewPhoto } from '@/lib/event-review';
import {
  shopCoverPhotoStoragePath,
  shopFreeDishPhotoStoragePath,
  shopLoginRewardPhotoStoragePath,
  shopPhotoStoragePath,
} from '@/lib/event-shop';
import { shopAdPhotoStoragePath } from '@/lib/event-ads';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventExhibitor(request, eventId);
  if ('error' in guard) return guard.error;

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

  const fileName = `${randomUUID()}.${validation.extension}`;
  const purpose = formData.get('purpose');
  // 協賛（広告専用）アカウントが上げられるのは広告画像だけ
  if (guard.exhibitor.kind === 'advertiser' && purpose !== 'ad') {
    return NextResponse.json(
      { error: '協賛アカウントは広告画像だけをアップロードできます' },
      { status: 403 },
    );
  }
  const storagePath =
    purpose === 'free-dish'
      ? shopFreeDishPhotoStoragePath(eventId, guard.exhibitor.id, fileName)
      : purpose === 'login-reward'
        ? shopLoginRewardPhotoStoragePath(eventId, guard.exhibitor.id, fileName)
        : purpose === 'ad'
          ? shopAdPhotoStoragePath(eventId, guard.exhibitor.id, fileName)
          : purpose === 'cover'
            ? shopCoverPhotoStoragePath(eventId, guard.exhibitor.id, fileName)
            : shopPhotoStoragePath(eventId, guard.exhibitor.id, fileName);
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
    console.error('[shop-profile/photo] Storage 保存に失敗:', error);
    return NextResponse.json(
      { error: '写真のアップロードに失敗しました' },
      { status: 500 },
    );
  }
}
