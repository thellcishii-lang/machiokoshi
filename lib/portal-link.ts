// lib/portal-link.ts
// 共通ポータル（Push-taro ポータル）への参加先タイル連携。
//
// 本家（push-taro.com）側の基盤が持つ登録 API へ、このアプリ（町おこし）の
// 参加先（プロジェクト）を登録し、お客さんが push-taro.com のポータルを
// 1つ作れば全製品の参加先が一気に入る形にするためのサーバー側ヘルパー。
//
// 基盤のコントラクト（本家 lib/unified-portal.ts / app/api/portal/link）:
//   POST https://push-taro.com/api/portal/link
//   ヘッダー x-portal-secret: 製品ごとの共有シークレット
//     （本家側は PORTAL_LINK_SECRET_MACHIOKOSHI を見る。こちらは
//      環境変数 PORTAL_LINK_SECRET に同じ値を入れる）
//   ボディ:
//     { action: 'upsert', product: 'machiokoshi', identityKey,
//       destination: { destinationId, name, iconUrl, themeColor, url,
//                      unreadCount, couponCount } }
//     { action: 'remove', product: 'machiokoshi', identityKey, destinationId }
//   本人キー（identityKey）はこのアプリの memberId（端末 uid のハッシュ）
//   そのもの。電話番号・メール等の個人情報は送らない。
//
// - シークレット未設定の間は連携の準備ができていないものとして、
//   全ての連携処理が無動作（no-op）になる。シークレットの用意は別途行う。
// - 連携の失敗で登録・画面表示などの本体処理を止めない（例外を投げない）。
// - バッジ数（未読・クーポン）の再送は、最後に送った控え
//   （portalLinkSnapshots/{memberId}）と比べて変わった時だけ行う。
import { FieldValue } from 'firebase-admin/firestore';
import { db } from './firebase-admin';
import { EVENT_SUBCOLLECTIONS, jstDateString } from './event';
import { resolveAppOrigin } from './app-origin';
import { buildPortalTile, type PortalTile } from './portal';

/** 共通ポータルでのこのアプリの製品 ID（本家 PORTAL_PRODUCTS の1つ） */
export const PORTAL_LINK_PRODUCT = 'machiokoshi';
/** 本家の登録 API */
export const PORTAL_LINK_API_URL = 'https://push-taro.com/api/portal/link';
/** 通知中継 API（マイポータルの購読へ同じ通知を届ける） */
export const PORTAL_NOTIFY_API_URL = 'https://push-taro.com/api/portal/notify';
/** 本家のセッション発行（連携ボタンの飛び先） */
export const PORTAL_SESSION_URL = 'https://push-taro.com/api/portal/session';
// 共通ポータルの画面そのもの（キー無しの素の入口）への定数は置かない。
// 素の入口で開くと、クッキーが見えない開き方では本家が別の共通会員を
// 作ってしまうため、入口は必ず本人キー付きセッション発行 URL にする。
/** 共有シークレットを入れる環境変数名 */
export const PORTAL_LINK_SECRET_ENV_NAME = 'PORTAL_LINK_SECRET';
/** 送信済みタイルの控え（バッジ再送の判定用） */
export const PORTAL_LINK_SNAPSHOTS_COLLECTION = 'portalLinkSnapshots';

// ---------------------------------------------------------------------------
// 純粋関数（URL・リクエスト組み立て・控えの比較）
// ---------------------------------------------------------------------------

/** 共有シークレットを読む。未設定・空なら null（=連携は無動作）。 */
export function portalLinkSecret(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const value = env[PORTAL_LINK_SECRET_ENV_NAME]?.trim();
  return value ? value : null;
}

/** 連携が有効か（シークレット設定済みか）。 */
export function isPortalLinkEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return portalLinkSecret(env) !== null;
}

/**
 * 連携ボタン（お客さん向け）の飛び先 URL。
 * 共通ポータルのセッションを発行し、このアプリの本人キーをその共通会員へ
 * 紐付けてからポータル画面へ進む（本家 app/api/portal/session の契約）。
 */
export function buildUnifiedPortalSessionUrl(identityKey: string): string {
  const params = new URLSearchParams({
    link_product: PORTAL_LINK_PRODUCT,
    link_key: identityKey,
  });
  return `${PORTAL_SESSION_URL}?${params.toString()}`;
}

/** 登録 API へ送る参加先タイル（本家 LinkRequestDestination と同形） */
export interface UnifiedDestinationInput {
  destinationId: string;
  name: string;
  iconUrl: string;
  themeColor: string | null;
  url: string;
  unreadCount: number;
  couponCount: number;
}

/**
 * アプリ内ポータルのタイルを、共通ポータル向けの参加先に寄せる。
 * タイルの URL はアプリ内向けの相対パス（/e/{eventId}）のため、
 * 共通ポータル（push-taro.com）から辿れるよう絶対 URL に直す。
 * アイコンはプロジェクトのアプリ用アイコン（tile.iconUrl）を送る。
 * 控えの一致判定に iconUrl が入っているため、アイコン変更時は
 * 件数が同じでも送り直される。
 */
export function toUnifiedDestination(
  tile: PortalTile,
  origin: string = resolveAppOrigin(),
): UnifiedDestinationInput {
  return {
    destinationId: tile.eventId,
    name: tile.name,
    iconUrl: tile.iconUrl,
    themeColor: tile.themeColor,
    url: tile.url.startsWith('/') ? `${origin}${tile.url}` : tile.url,
    unreadCount: tile.unreadCount,
    couponCount: tile.couponCount,
  };
}

/** upsert のリクエストボディ（純粋関数） */
export function buildUpsertRequestBody(
  identityKey: string,
  destination: UnifiedDestinationInput,
): Record<string, unknown> {
  return {
    action: 'upsert',
    product: PORTAL_LINK_PRODUCT,
    identityKey,
    destination,
  };
}

/** remove のリクエストボディ（純粋関数） */
export function buildRemoveRequestBody(
  identityKey: string,
  destinationId: string,
): Record<string, unknown> {
  return {
    action: 'remove',
    product: PORTAL_LINK_PRODUCT,
    identityKey,
    destinationId,
  };
}

/** 送信済みタイルの控え（再送判定に使う項目だけ） */
export interface PortalTileSnapshot {
  name: string;
  iconUrl: string;
  themeColor: string | null;
  url: string;
  unreadCount: number;
  couponCount: number;
  /** 最後に送信できた日（JST の YYYY-MM-DD）。旧控えには無い */
  syncedDate?: string;
}

/** 参加先から控えを取り出す（純粋関数） */
export function snapshotFromDestination(
  destination: UnifiedDestinationInput,
): PortalTileSnapshot {
  return {
    name: destination.name,
    iconUrl: destination.iconUrl,
    themeColor: destination.themeColor,
    url: destination.url,
    unreadCount: destination.unreadCount,
    couponCount: destination.couponCount,
  };
}

/** Firestore のデータを控えに寄せる（壊れたデータは null） */
export function normalizeTileSnapshot(
  value: unknown,
): PortalTileSnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (typeof v.name !== 'string' || typeof v.url !== 'string') return null;
  return {
    name: v.name,
    iconUrl: typeof v.iconUrl === 'string' ? v.iconUrl : '',
    themeColor: typeof v.themeColor === 'string' ? v.themeColor : null,
    url: v.url,
    unreadCount: typeof v.unreadCount === 'number' ? v.unreadCount : 0,
    couponCount: typeof v.couponCount === 'number' ? v.couponCount : 0,
    ...(typeof v.syncedDate === 'string' ? { syncedDate: v.syncedDate } : {}),
  };
}

/**
 * 控え同士の一致判定（純粋関数）。前回と同じなら再送しない。
 * 中身が同じでも、前回送信日が今日（JST）でなければ送り直す
 * （todayJst を渡した場合）。ポータル側で会員の付け替え等が起きて
 * タイルが移っていない場合でも、翌日には本人の画面を開いた時点で
 * タイルが戻るようにするため。
 */
export function portalTileSnapshotsEqual(
  a: PortalTileSnapshot | null,
  b: PortalTileSnapshot | null,
  todayJst?: string,
): boolean {
  if (a === null || b === null) return a === b;
  const sameContent =
    a.name === b.name &&
    a.iconUrl === b.iconUrl &&
    a.themeColor === b.themeColor &&
    a.url === b.url &&
    a.unreadCount === b.unreadCount &&
    a.couponCount === b.couponCount;
  if (!sameContent) return false;
  if (todayJst && a.syncedDate !== todayJst) return false;
  return true;
}

// ---------------------------------------------------------------------------
// 登録 API への送信
// ---------------------------------------------------------------------------

/** fetch の差し替え口（テスト用） */
export type PortalLinkFetch = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
  },
) => Promise<{ ok: boolean; status: number }>;

const defaultPortalLinkFetch: PortalLinkFetch = (url, init) =>
  fetch(url, init);

export interface PortalLinkSendDeps {
  secret?: string | null;
  fetchFn?: PortalLinkFetch;
}

/**
 * 登録 API へ1件送る。シークレット未設定なら送らず false。
 * 通信・応答の失敗は例外にせず false を返す（呼び出し元の処理を止めない）。
 */
export async function postPortalLinkRequest(
  body: Record<string, unknown>,
  deps: PortalLinkSendDeps = {},
): Promise<boolean> {
  const secret = deps.secret !== undefined ? deps.secret : portalLinkSecret();
  if (!secret) return false;
  const fetchFn = deps.fetchFn ?? defaultPortalLinkFetch;
  try {
    const res = await fetchFn(PORTAL_LINK_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-portal-secret': secret,
      },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** 参加先タイルを共通ポータルへ登録・更新する。成否を返す。 */
export async function upsertUnifiedPortalDestination(
  identityKey: string,
  destination: UnifiedDestinationInput,
  deps: PortalLinkSendDeps = {},
): Promise<boolean> {
  return postPortalLinkRequest(
    buildUpsertRequestBody(identityKey, destination),
    deps,
  );
}

/** 参加先タイルを共通ポータルから消す。成否を返す。 */
export async function removeUnifiedPortalDestination(
  identityKey: string,
  destinationId: string,
  deps: PortalLinkSendDeps = {},
): Promise<boolean> {
  return postPortalLinkRequest(
    buildRemoveRequestBody(identityKey, destinationId),
    deps,
  );
}

/** 通知中継で送る内容（本家 PortalNotifyRequest と同形） */
export interface PortalNotifyInput {
  title: string;
  body: string;
  /** 参加先ID（プロジェクトID）。タップ先とポータル側ミュート判定に使う */
  destinationId?: string;
  iconUrl?: string;
}

/** 通知中継のリクエストボディを組み立てる（純粋関数）。 */
export function buildPortalNotifyBody(
  identityKey: string,
  input: PortalNotifyInput,
): Record<string, unknown> {
  return {
    product: PORTAL_LINK_PRODUCT,
    identityKey,
    title: input.title,
    body: input.body,
    ...(input.destinationId ? { destinationId: input.destinationId } : {}),
    ...(input.iconUrl ? { iconUrl: input.iconUrl } : {}),
  };
}

/**
 * 通知中継 API へ POST する。シークレット未設定なら何もせず false。
 * 失敗しても例外は投げない（製品側の通知送信を止めないため）。
 */
export async function postPortalNotify(
  body: Record<string, unknown>,
  deps: PortalLinkSendDeps = {},
): Promise<boolean> {
  const secret = deps.secret !== undefined ? deps.secret : portalLinkSecret();
  if (!secret) return false;
  const fetchFn = deps.fetchFn ?? defaultPortalLinkFetch;
  try {
    const res = await fetchFn(PORTAL_NOTIFY_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-portal-secret': secret,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      console.warn('[portal-notify] 共通ポータルへの中継が失敗:', res.status);
      return false;
    }
    return true;
  } catch (error) {
    console.warn('[portal-notify] 共通ポータルへの中継でエラー:', error);
    return false;
  }
}

// ---------------------------------------------------------------------------
// 送信済み控え（portalLinkSnapshots/{memberId} の tiles マップ）
// ---------------------------------------------------------------------------

function snapshotRef(memberId: string) {
  return db.collection(PORTAL_LINK_SNAPSHOTS_COLLECTION).doc(memberId);
}

export async function readTileSnapshot(
  memberId: string,
  eventId: string,
): Promise<PortalTileSnapshot | null> {
  const snap = await snapshotRef(memberId).get();
  const tiles = snap.data()?.tiles;
  if (!tiles || typeof tiles !== 'object') return null;
  return normalizeTileSnapshot(
    (tiles as Record<string, unknown>)[eventId],
  );
}

export async function writeTileSnapshot(
  memberId: string,
  eventId: string,
  snapshot: PortalTileSnapshot,
): Promise<void> {
  await snapshotRef(memberId).set(
    {
      tiles: { [eventId]: { ...snapshot } },
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
}

export async function deleteTileSnapshot(
  memberId: string,
  eventId: string,
): Promise<void> {
  await snapshotRef(memberId).set(
    {
      tiles: { [eventId]: FieldValue.delete() },
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
}

// ---------------------------------------------------------------------------
// 同期の本体（登録時・プロジェクトトップ表示時・プロジェクト削除時）
// ---------------------------------------------------------------------------

/**
 * プロジェクトのタイルを共通ポータルへ同期する。
 * - シークレット未設定の間は何もしない。
 * - バッジ数などが前回送信分と変わった時と、日が変わった時に再送する。
 * - 参加していない（購読者レコードが無い）場合は、残っているタイルを消す。
 * 失敗しても呼び出し元の処理（登録・画面表示）は止めない。
 */
export async function syncUnifiedPortalTile(
  eventId: string,
  memberId: string,
): Promise<void> {
  if (!isPortalLinkEnabled()) return;
  try {
    const tile = await buildPortalTile(eventId, memberId, null);
    if (!tile) {
      const previous = await readTileSnapshot(memberId, eventId);
      if (previous) {
        await removeUnifiedPortalDestination(memberId, eventId);
        await deleteTileSnapshot(memberId, eventId);
      }
      return;
    }
    const destination = toUnifiedDestination(tile);
    const snapshot = snapshotFromDestination(destination);
    const previous = await readTileSnapshot(memberId, eventId);
    // 中身が前回と同じでも、日が変わっていれば送り直す（1日1回）
    const todayJst = jstDateString(new Date());
    if (portalTileSnapshotsEqual(previous, snapshot, todayJst)) return;
    const sent = await upsertUnifiedPortalDestination(memberId, destination);
    if (sent) {
      await writeTileSnapshot(memberId, eventId, {
        ...snapshot,
        syncedDate: todayJst,
      });
    }
  } catch (error) {
    console.warn('[portal-link] 共通ポータルへのタイル同期をスキップ:', error);
  }
}

/** プロジェクトの参加者（購読者）の memberId 一覧。削除前の控え取り用。 */
export async function listEventMemberIds(eventId: string): Promise<string[]> {
  const snap = await db
    .collection('events')
    .doc(eventId)
    .collection(EVENT_SUBCOLLECTIONS.subscribers)
    .get();
  return snap.docs.map((doc) => doc.id);
}

/**
 * プロジェクト削除時に、そのプロジェクトのタイルを全員分消す。
 * memberIds は削除前に listEventMemberIds で控えておくこと。
 * 失敗しても削除自体は止めない。
 */
export async function removeUnifiedPortalTilesForEvent(
  eventId: string,
  memberIds: string[],
): Promise<void> {
  if (!isPortalLinkEnabled()) return;
  for (const memberId of memberIds) {
    try {
      await removeUnifiedPortalDestination(memberId, eventId);
      await deleteTileSnapshot(memberId, eventId);
    } catch (error) {
      console.warn(
        '[portal-link] 共通ポータルからのタイル削除をスキップ:',
        error,
      );
    }
  }
}
