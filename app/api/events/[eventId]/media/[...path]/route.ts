// app/api/events/[eventId]/media/[...path]/route.ts
// 画像・PDF の計測付き配信。Storage の公開 URL を直接読むと
// 転送量を数えられず上限でも止まらないため、表示はここを通す
// （公開 API の URL 書き換えと Service Worker の振り替え）。
// 実バイトで計測し、端末キャッシュ（private）に寄せることで
// 2回目以降は転送自体が発生しない。CDN には載せない
// （載せると配信回数を数えられず帯域だけ発生するため）。
import { NextResponse } from 'next/server';
import { getStorage } from 'firebase-admin/storage';
import { tcForBytes, tcForRequest } from '@/lib/transfer-credit';
import {
  recordTransferCredit,
  transferCreditBlock,
} from '@/lib/transfer-credit-store';

export const dynamic = 'force-dynamic';

function isPathForEvent(path: string, eventId: string): boolean {
  return (
    path.startsWith(`events/${eventId}/`) ||
    new RegExp(`^organizers/[^/]+/events/${eventId}/`).test(path)
  );
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string; path: string[] }> },
) {
  const { eventId, path: segments } = await params;
  const path = segments.map((s) => decodeURIComponent(s)).join('/');
  if (!isPathForEvent(path, eventId) || path.includes('..')) {
    return NextResponse.json({ error: '見つかりません' }, { status: 404 });
  }
  const block = await transferCreditBlock(eventId);
  if (block) return block;

  try {
    const file = getStorage().bucket().file(path);
    const [metadata] = await file.getMetadata();
    const size = Number(metadata.size ?? 0);
    const contentType = metadata.contentType ?? 'application/octet-stream';

    // Range（PDF・動画の途中読み）にも対応し、送る分だけ数える
    let start = 0;
    let end = size > 0 ? size - 1 : 0;
    let status = 200;
    const range = request.headers.get('range');
    const rangeMatch = range?.match(/^bytes=(\d*)-(\d*)$/);
    if (rangeMatch && size > 0) {
      if (rangeMatch[1]) start = Number(rangeMatch[1]);
      if (rangeMatch[2]) end = Math.min(Number(rangeMatch[2]), size - 1);
      if (start > end || start >= size) {
        return new NextResponse(null, {
          status: 416,
          headers: { 'Content-Range': `bytes */${size}` },
        });
      }
      status = 206;
    }
    const length = size > 0 ? end - start + 1 : 0;
    recordTransferCredit(eventId, 'media', tcForBytes(length) + tcForRequest(), length);

    const stream = file.createReadStream(
      status === 206 ? { start, end } : undefined,
    );
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        stream.on('data', (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)));
        stream.on('end', () => controller.close());
        stream.on('error', (error) => controller.error(error));
      },
      cancel() {
        stream.destroy();
      },
    });
    return new NextResponse(body, {
      status,
      headers: {
        'Content-Type': contentType,
        ...(length > 0 ? { 'Content-Length': String(length) } : {}),
        ...(status === 206
          ? { 'Content-Range': `bytes ${start}-${end}/${size}` }
          : {}),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=86400, immutable',
      },
    });
  } catch (error) {
    console.error('[media] 配信に失敗:', error);
    return NextResponse.json({ error: '見つかりません' }, { status: 404 });
  }
}
