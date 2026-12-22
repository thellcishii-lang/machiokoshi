// app/api/events/[eventId]/registration-status/route.ts
// 来場者本人の登録状態確認: この端末がこのプロジェクトに登録済みかを返す。
// 来場者ページが開いた直後に呼び、登録済みの端末には登録バナー
// （通知許可の段階）を出さず、そのまま利用画面へ進めるために使う。
// 認証は他の来場者 API と同じ作法: ID トークンから memberId を導き
// （lib/event-member-auth.ts）、購読者レコードの有無で判定する。
// 町おこしのプロジェクトは常設で、スケジューラ（event-tick）は日次
// リセットを行わないため、購読者レコードが存在することがそのまま
// 「登録済み」を意味する（リセットやラウンドでの絞り込みは無い）。
//
// ついでに2つ返す・行う:
// - portalSessionUrl: 連携ボタンと「マイポータルに戻る」導線の飛び先
//   （共通ポータルのセッション発行 URL。本人キーを含むため、この
//   ルートで組み立てて画面へ渡す）。link_key はタイル同期と同じ
//   本人キー（memberIdFromRequest: SMS は電話番号ハッシュ、端末認証は
//   別名解決済みの端末キー）にすること。素の入口や別キーで開くと、
//   クッキーが見えない開き方で別の共通会員が作られてしまう。
// - 登録済みなら、共通ポータルへタイルのバッジ数を同期する
//   （プロジェクトトップを開いたタイミングの最新化。送信は変化時のみで、
//   共有シークレット未設定の間は無動作。lib/portal-link.ts）。
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase-admin';
import { EVENT_SUBCOLLECTIONS } from '@/lib/event';
import { memberIdFromRequest } from '@/lib/event-member-auth';
import { getEvent } from '@/lib/event-store';
import {
  buildUnifiedPortalSessionUrl,
  syncUnifiedPortalTile,
} from '@/lib/portal-link';
import { subscriberTokens } from '@/lib/event-register';
import { isPortalEventMuted } from '@/lib/portal';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;

  const auth = await memberIdFromRequest(request, eventId);
  if ('error' in auth) return auth.error;
  const memberId = auth.memberId;

  const event = await getEvent(eventId);
  if (!event) {
    return NextResponse.json({ error: 'イベントが見つかりません' }, { status: 404 });
  }

  const subscriberSnap = await db
    .collection('events')
    .doc(eventId)
    .collection(EVENT_SUBCOLLECTIONS.subscribers)
    .doc(memberId)
    .get();
  const registered = subscriberSnap.exists;
  // pushEnabled は、本人の実際の購読（トークン）の有無。「登録済み」
  // （購読者レコードの有無）の意味は変えず、画面は現在の開き方ではなく
  // こちらで「通知が有効か」を表示する。本人が通知をオフにした場合は
  // レコードが残っても pushEnabled は false になる。
  const subData = subscriberSnap.exists ? subscriberSnap.data() : undefined;
  // ポータルで通知オフにした先も「通知は有効でない」として返す。
  // ミュート判定に失敗したときはオフ側に倒す（付け直しの誤作動防止）。
  const portalMuted = registered
    ? await isPortalEventMuted(memberId, eventId).catch(() => true)
    : false;
  const pushEnabled =
    registered &&
    subData?.pushOptOut !== true &&
    !portalMuted &&
    subscriberTokens(subData).length > 0;

  if (registered) {
    // プロジェクトトップ表示のタイミングで共通ポータルのバッジを最新化する
    // （失敗しても状態確認は止めない。sync 側でも例外は握りつぶす）。
    await syncUnifiedPortalTile(eventId, memberId).catch(() => {});
  }

  return NextResponse.json({
    registered,
    pushEnabled,
    portalSessionUrl: buildUnifiedPortalSessionUrl(memberId),
  });
}
