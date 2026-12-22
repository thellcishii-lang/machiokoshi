// lib/portal-notify-relay.ts
// 共通ポータル（マイポータル）への通知中継（サーバー側）。
//
// - 製品側の通知（チャット返信・友達チャット・管理人配信）を送る
//   タイミングで、本家の中継 API（POST /api/portal/notify）へも同じ
//   内容を渡す。マイポータルを入れた人は、町おこしの画面を開いて
//   いなくてもポータルのアイコン側で通知を受け取れる。
// - 製品側の通知は従来どおり送る（ポータル分は追加）。失敗しても
//   例外は投げず、製品側の送信を止めない。
// - シークレット未設定の環境では完全に無動作（portal-link と同じ）。
// - 配信の中継は、ポータル連携の控え（portalLinkSnapshots/{memberId}
//   の tiles にこのプロジェクトがある人）だけに絞る（未連携の全員へ
//   中継を叩かないため）。通知オフ（pushOptOut）の購読者には中継
//   しない。ポータル側の参加先ミュートは本家側でも判定される。
import { db } from './firebase-admin';
import { EVENT_SUBCOLLECTIONS, type EventConfig } from './event';
import { resolveLocale, type Locale } from './i18n';
import {
  PORTAL_LINK_SNAPSHOTS_COLLECTION,
  buildPortalNotifyBody,
  isPortalLinkEnabled,
  postPortalNotify,
  type PortalNotifyInput,
} from './portal-link';

/** 連携が有効か（シークレット設定済みか）。 */
export function isPortalNotifyEnabled(): boolean {
  return isPortalLinkEnabled();
}

/** 1人分の中継。失敗しても false を返すだけ。 */
export async function relayPortalNotification(
  memberId: string,
  input: PortalNotifyInput,
): Promise<boolean> {
  if (!isPortalNotifyEnabled()) return false;
  try {
    return await postPortalNotify(buildPortalNotifyBody(memberId, input));
  } catch (error) {
    console.warn('[portal-notify] 中継をスキップ:', error);
    return false;
  }
}

/** 中継先として選ばれた購読者（本人キーと言語） */
export interface PortalRelayRecipient {
  memberId: string;
  locale: Locale;
}

/**
 * 購読者ドキュメント群から中継先を選ぶ（純粋関数）。
 * - ポータル連携の控えがある人だけ（portalLinked）
 * - 通知オフ（pushOptOut）の人は除く
 * 言語は購読者の lang をプロジェクト既定で解決する。
 */
export function selectPortalRelayRecipients(
  docs: Array<{
    id: string;
    data: Record<string, unknown>;
    portalLinked: boolean;
  }>,
  eventDefaultLocale: unknown,
): PortalRelayRecipient[] {
  const recipients: PortalRelayRecipient[] = [];
  for (const doc of docs) {
    if (doc.data.pushOptOut === true) continue;
    if (!doc.portalLinked) continue;
    recipients.push({
      memberId: doc.id,
      locale: resolveLocale(doc.data.lang, eventDefaultLocale),
    });
  }
  return recipients;
}

/** 連携控えの tiles にこのプロジェクトがあるか（純粋関数）。 */
export function snapshotHasProject(
  snapshotData: Record<string, unknown> | undefined,
  eventId: string,
): boolean {
  const tiles = snapshotData?.tiles;
  if (!tiles || typeof tiles !== 'object') return false;
  return Boolean((tiles as Record<string, unknown>)[eventId]);
}

const MEMBER_PAGE_SIZE = 450;
const RELAY_CONCURRENCY = 20;

/**
 * 配信（管理人プッシュ）をポータル連携済みの購読者へ中継する。
 * 言語ごとの文面は呼び出し側が用意する。戻り値は中継できた件数。
 * 失敗しても例外は投げない（配信本体は成立させる）。
 */
export async function relayBroadcastToPortal(
  event: Pick<EventConfig, 'id' | 'defaultLocale' | 'appIconUrl'>,
  textForLocale: (locale: Locale) => { title: string; body: string },
): Promise<number> {
  if (!isPortalNotifyEnabled()) return 0;
  try {
    const subscribersRef = db
      .collection('events')
      .doc(event.id)
      .collection(EVENT_SUBCOLLECTIONS.subscribers);
    const snapshotsRef = db.collection(PORTAL_LINK_SNAPSHOTS_COLLECTION);
    let relayed = 0;
    let lastId: string | null = null;
    for (;;) {
      let query = subscribersRef.orderBy('__name__').limit(MEMBER_PAGE_SIZE);
      if (lastId) query = query.startAfter(lastId);
      const snap = await query.get();
      if (snap.empty) break;
      // 連携控えは購読者ページ分をまとめて引く（未連携へ中継を叩かない）
      const snapshotDocs = await db.getAll(
        ...snap.docs.map((doc) => snapshotsRef.doc(doc.id)),
      );
      const linkedById = new Map(
        snapshotDocs.map((doc) => [
          doc.id,
          doc.exists &&
            snapshotHasProject(
              doc.data() as Record<string, unknown> | undefined,
              event.id,
            ),
        ]),
      );
      const recipients = selectPortalRelayRecipients(
        snap.docs.map((doc) => ({
          id: doc.id,
          data: (doc.data() ?? {}) as Record<string, unknown>,
          portalLinked: linkedById.get(doc.id) === true,
        })),
        event.defaultLocale,
      );
      for (let i = 0; i < recipients.length; i += RELAY_CONCURRENCY) {
        const chunk = recipients.slice(i, i + RELAY_CONCURRENCY);
        const results = await Promise.all(
          chunk.map((recipient) => {
            const text = textForLocale(recipient.locale);
            return relayPortalNotification(recipient.memberId, {
              title: text.title,
              body: text.body,
              destinationId: event.id,
              ...(event.appIconUrl ? { iconUrl: event.appIconUrl } : {}),
            });
          }),
        );
        relayed += results.filter(Boolean).length;
      }
      lastId = snap.docs[snap.docs.length - 1].id;
      if (snap.size < MEMBER_PAGE_SIZE) break;
    }
    return relayed;
  } catch (error) {
    console.warn('[portal-notify] 配信の中継をスキップ:', error);
    return 0;
  }
}
