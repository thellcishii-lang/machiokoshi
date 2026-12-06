// app/api/portal/home/route.ts
// マルチテナント（お客さんポータル）のホーム取得: プロフィールと、参加中の
// プロジェクトのタイル（未読数・使えるクーポン数・通知オンオフ）を返す。
// 本人確認は端末認証の ID トークンから導く memberId（lib/portal.ts）。
// タイルの組み立ては lib/portal.ts の buildPortalTile（共通ポータルへの
// 同期と共用する単一の計算元）。
import { NextResponse } from 'next/server';
import {
  buildPortalTile,
  getPortalProfile,
  listPortalEventIds,
  resolvePortalMember,
  type PortalTile,
} from '@/lib/portal';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await resolvePortalMember(request);
  if (!auth) {
    return NextResponse.json({ error: '認証が必要です' }, { status: 401 });
  }
  const { memberId } = auth;

  const profile = await getPortalProfile(memberId);
  const eventIds = await listPortalEventIds(memberId);

  const tiles = (
    await Promise.all(
      eventIds.map((eventId) => buildPortalTile(eventId, memberId, profile)),
    )
  ).filter((t): t is PortalTile => t !== null);

  return NextResponse.json({ profile, tiles });
}
