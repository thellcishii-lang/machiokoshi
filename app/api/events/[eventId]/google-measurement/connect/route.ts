// app/api/events/[eventId]/google-measurement/connect/route.ts
// Google 承認画面への URL を発行する（管理人本人だけ）。
// 管理人はこの URL で「許可」を押すだけで、残りの設定は
// コールバック側でシステムが行う。
import { NextResponse } from 'next/server';
import { requireEventOwner } from '@/lib/event-auth';
import { resolvePublicOrigin } from '@/lib/app-origin';
import {
  buildGoogleAuthorizeUrl,
  googleMeasurementRedirectUri,
  googleOAuthConfig,
  signOAuthState,
} from '@/lib/google-measurement';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventOwner(request, eventId);
  if ('error' in guard) return guard.error;
  const config = googleOAuthConfig();
  if (!config) {
    return NextResponse.json(
      { error: 'Google連携は未設定です（運営の設定待ち）' },
      { status: 503 },
    );
  }
  const url = buildGoogleAuthorizeUrl(config, {
    redirectUri: googleMeasurementRedirectUri(
      config,
      resolvePublicOrigin(request),
    ),
    state: signOAuthState(config, { eventId, uid: guard.uid }),
  });
  return NextResponse.json({ url });
}
