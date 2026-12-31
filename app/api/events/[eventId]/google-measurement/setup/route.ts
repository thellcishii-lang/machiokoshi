// app/api/events/[eventId]/google-measurement/setup/route.ts
// 自動設定の再実行（管理人本人だけ）。所有権確認の反映待ちや
// GA アカウント作成後の続きは、ここを押すだけで進む。
import { NextResponse } from 'next/server';
import { requireEventOwner } from '@/lib/event-auth';
import { googleOAuthConfig } from '@/lib/google-measurement';
import { runGoogleMeasurementSetupForEvent } from '@/lib/google-measurement-store';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventOwner(request, eventId);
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
    console.error('[google-measurement] 自動設定に失敗:', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : '自動設定に失敗しました',
      },
      { status: 500 },
    );
  }
}
