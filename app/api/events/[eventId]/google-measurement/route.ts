// app/api/events/[eventId]/google-measurement/route.ts
// Google OAuth 連携の状態取得と解除（管理人本人だけ）。
// 返すのはトークンを除いた状態だけ。
import { NextResponse } from 'next/server';
import { requireEventOwner } from '@/lib/event-auth';
import { googleOAuthConfig } from '@/lib/google-measurement';
import {
  disconnectGoogleMeasurement,
  getGoogleMeasurementConnection,
} from '@/lib/google-measurement-store';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventOwner(request, eventId);
  if ('error' in guard) return guard.error;
  const connection = await getGoogleMeasurementConnection(eventId).catch(
    () => null,
  );
  return NextResponse.json({
    /** 運営側の OAuth 設定が入っているか（未設定なら連携ボタンは出さない） */
    available: googleOAuthConfig() !== null,
    connected: connection !== null,
    connection,
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventOwner(request, eventId);
  if ('error' in guard) return guard.error;
  try {
    await disconnectGoogleMeasurement(eventId);
  } catch (error) {
    console.error('[google-measurement] 連携解除に失敗:', error);
    return NextResponse.json(
      { error: '連携の解除に失敗しました' },
      { status: 500 },
    );
  }
  return NextResponse.json({ connected: false, connection: null });
}
