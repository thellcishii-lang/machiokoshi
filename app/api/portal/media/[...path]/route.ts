// app/api/portal/media/[...path]/route.ts
// ポータルアイコンの配信。Storage は非公開（直読み不可）のため、
// 表示はここを通す。プロジェクトに紐づかないため転送クレジットの
// プールへは寄せられず、proxy.ts の /api/portal/ IP上限で暴走を止める。
import { NextResponse } from 'next/server';
import { getStorage } from 'firebase-admin/storage';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path: segments } = await params;
  const path = segments.map((s) => decodeURIComponent(s)).join('/');
  if (!/^portalIcons\/[^/]+\/[^/]+$/.test(path) || path.includes('..')) {
    return NextResponse.json({ error: '見つかりません' }, { status: 404 });
  }
  try {
    const file = getStorage().bucket().file(path);
    const [metadata] = await file.getMetadata();
    const size = Number(metadata.size ?? 0);
    const stream = file.createReadStream();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        stream.on('data', (chunk: Buffer) =>
          controller.enqueue(new Uint8Array(chunk)),
        );
        stream.on('end', () => controller.close());
        stream.on('error', (error) => controller.error(error));
      },
      cancel() {
        stream.destroy();
      },
    });
    return new NextResponse(body, {
      headers: {
        'Content-Type': metadata.contentType ?? 'application/octet-stream',
        ...(size > 0 ? { 'Content-Length': String(size) } : {}),
        'Cache-Control': 'private, max-age=86400, immutable',
      },
    });
  } catch (error) {
    console.error('[portal/media] 配信に失敗:', error);
    return NextResponse.json({ error: '見つかりません' }, { status: 404 });
  }
}
