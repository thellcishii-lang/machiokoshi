// app/api/ai/v1/events/[eventId]/measurement-report/route.ts
// AI編集: GSC・GA4 の数字を AI が読むためのレポート（読み取り専用）。
// Google のトークンはサーバー側だけが持ち、AI には数字だけを返す。
// ?days=1|7|28|90（既定 28）。24時間・7日・28日・3か月で読む運用に合わせる。
import { NextResponse } from 'next/server';
import { requireAiEditKey } from '@/lib/event-auth';
import { getGoogleMeasurementReport } from '@/lib/google-measurement-store';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireAiEditKey(request, eventId);
  if ('error' in guard) return guard.error;
  const days = Number(new URL(request.url).searchParams.get('days') ?? 28);
  try {
    const report = await getGoogleMeasurementReport(
      eventId,
      Number.isFinite(days) ? days : 28,
    );
    return NextResponse.json(report);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : 'レポートの取得に失敗しました',
      },
      { status: 409 },
    );
  }
}
