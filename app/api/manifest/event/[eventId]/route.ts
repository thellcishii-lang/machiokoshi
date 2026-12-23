// app/api/manifest/event/[eventId]/route.ts
/**
 * お客さんページ専用の Web App Manifest。
 *
 * 本体の組み立ては lib/event-manifest.ts（管理人が設定した
 * ホーム画面アイコン event.appIconUrl があればそれを指し、
 * 無ければ全プロジェクト共通の既定アイコンになる）。
 */

import { eventManifestResponse } from '@/lib/event-manifest';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ eventId: string }> }
) {
  const { eventId } = await params;
  return eventManifestResponse(eventId, 'visitor');
}
