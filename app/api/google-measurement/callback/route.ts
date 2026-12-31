// app/api/google-measurement/callback/route.ts
// Google OAuth の戻り先。state を検証し、コードをトークンに交換して
// 保管し、そのまま自動設定（GSC・GA4）まで実行して管理画面へ戻す。
// 管理人の操作は承認画面で「許可」を押すことだけ。
import { NextResponse } from 'next/server';
import { resolvePublicOrigin } from '@/lib/app-origin';
import { getEvent } from '@/lib/event-store';
import {
  exchangeGoogleCode,
  googleMeasurementRedirectUri,
  googleOAuthConfig,
  verifyOAuthState,
} from '@/lib/google-measurement';
import { saveGoogleMeasurementConnection } from '@/lib/google-measurement-store';

export const dynamic = 'force-dynamic';

function backToAdmin(
  request: Request,
  eventId: string | null,
  result: 'done' | 'error',
): NextResponse {
  const origin = resolvePublicOrigin(request);
  const path = eventId
    ? `/event-admin/${encodeURIComponent(eventId)}/site?googleMeasurement=${result}`
    : `/?googleMeasurement=${result}`;
  return NextResponse.redirect(`${origin}${path}`);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const config = googleOAuthConfig();
  if (!config) return backToAdmin(request, null, 'error');

  const state = url.searchParams.get('state') ?? '';
  const verified = verifyOAuthState(config, state);
  if (!verified) return backToAdmin(request, null, 'error');
  const { eventId, uid } = verified;

  const code = url.searchParams.get('code');
  if (!code || url.searchParams.get('error')) {
    return backToAdmin(request, eventId, 'error');
  }

  // state の uid がプロジェクトの管理人本人か、最後にもう一度確かめる
  const event = await getEvent(eventId).catch(() => null);
  if (!event || event.ownerUid !== uid) {
    return backToAdmin(request, eventId, 'error');
  }

  try {
    const tokens = await exchangeGoogleCode(config, {
      code,
      redirectUri: googleMeasurementRedirectUri(
        config,
        resolvePublicOrigin(request),
      ),
    });
    if (!tokens.refreshToken) {
      // 同意画面を毎回出しているため通常は返る。返らなければ再承認へ
      return backToAdmin(request, eventId, 'error');
    }
    await saveGoogleMeasurementConnection({
      config,
      eventId,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      scope: tokens.scope,
    });
    return backToAdmin(request, eventId, 'done');
  } catch (error) {
    console.error('[google-measurement] コールバック処理に失敗:', error);
    return backToAdmin(request, eventId, 'error');
  }
}
