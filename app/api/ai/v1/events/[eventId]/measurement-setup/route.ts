// app/api/ai/v1/events/[eventId]/measurement-setup/route.ts
// AI編集: GSC・GA4 自動設定の実行・再実行。
// 承認（OAuth）自体は管理人本人の操作だが、承認後の設定は
// AI がここを叩くだけでシステムが進める。
import { NextResponse } from 'next/server';
import { requireAiEditKey } from '@/lib/event-auth';
import { googleOAuthConfig } from '@/lib/google-measurement';
import {
  getGoogleMeasurementConnection,
  runGoogleMeasurementSetupForEvent,
} from '@/lib/google-measurement-store';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireAiEditKey(request, eventId);
  if ('error' in guard) return guard.error;
  const connection = await getGoogleMeasurementConnection(eventId).catch(
    () => null,
  );
  return NextResponse.json({
    available: googleOAuthConfig() !== null,
    connected: connection !== null,
    connection,
    hint:
      connection === null
        ? '管理画面の特設サイト編集「SEO設定」にある「Googleと連携する」ボタンを押して、Googleの承認画面で許可してもらってください。承認後の登録・設定はシステムが行います。'
        : '連携済みです。設定の続きは POST measurement-setup、数字は GET measurement-report?days=1|7|28|90 で読めます。',
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireAiEditKey(request, eventId);
  if ('error' in guard) return guard.error;
  if (!googleOAuthConfig()) {
    return NextResponse.json(
      { error: 'Google連携は未設定です（運営の設定待ち）' },
      { status: 503 },
    );
  }
  try {
    const connection = await runGoogleMeasurementSetupForEvent(eventId);
    return NextResponse.json({ connected: true, connection });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : '自動設定に失敗しました',
      },
      { status: 409 },
    );
  }
}
