// app/api/manifest/event/[eventId]/admin/route.ts
/**
 * 管理画面専用の Web App Manifest（start_url = 管理画面トップ）。
 *
 * 本体の組み立ては lib/event-manifest.ts。お客さん用・参加店用と
 * アイコンは同じ規則（管理人が設定した event.appIconUrl があれば
 * それを指し、無ければ全プロジェクト共通の既定アイコン）。
 */
import { eventManifestResponse } from '@/lib/event-manifest';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  return eventManifestResponse(eventId, 'admin');
}
