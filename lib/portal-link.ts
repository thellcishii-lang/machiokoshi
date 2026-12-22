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
// - 参加先の追加は本人の1タップ（addParticipationToPortal）が起点。
//   未追加の人は自動同期せず、追加済みの人だけバッジ同期を続ける。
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
export function buildUnifiedPortalSessionUrl(
  identityKey: string,
  options?: { addedDestinationId?: string },
): string {
  const params = new URLSearchParams({
    link_product: PORTAL_LINK_PRODUCT,
    link_key: identityKey,
  });
  // 1タップ追加の遷移では、追加した参加先（プロジェクトID）を渡す。
  // 本家は紐付け後にそのタイルが実際に会員へ入っていることを確認
  // してから、ポータル画面へ追加完了の確認表示を渡す（タイルが
  // 無ければ確認表示は出ない＝嘘の完了表示をしない）。
  if (options?.addedDestinationId) {
    params.set('added_destination', options.addedDestinationId);
  }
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

/**
 * ポータル統合コード発行のリクエストボディ（純粋関数）。
 * 主案内の逆向き（2026-12-22）: このアプリ側でコードを発行し、
 * 残したいポータル（ホーム画面のマイポータル）の設定画面に
 * 貼ってもらう。貼った側の会員が残り、本人の会員が吸収される
 * （本家 lib/portal-merge-code.ts）。
 * 本人キーが未連携なら本家は会員を作らず code: 'not_linked' で弾く。
 */
export function buildMergeCodeIssueLinkBody(
  identityKey: string,
): Record<string, unknown> {
  return {
    action: 'merge-code-issue',
    product: PORTAL_LINK_PRODUCT,
    identityKey,
  };
}

/**
 * ポータル統合コード入力のリクエストボディ（純粋関数）。
 * 従来の向き（予備）: 残したいポータルで発行したコードをこの
 * アプリで入力し、本人の会員をそちらへ統合する
 * （本家 lib/portal-merge-code.ts）。
 */
export function buildMergeCodeLinkBody(
  identityKey: string,
  code: string,
): Record<string, unknown> {
  return {
    action: 'merge-code',
    product: PORTAL_LINK_PRODUCT,
    identityKey,
    code,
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
 * この参加先（プロジェクト）がマイポータルへ追加済みか（純粋関数）。
 *
 * 正はサーバー側の控え:
 * - portalAddedAt … 本人が「マイポータルに追加」を押してタイル送信が
 *   成功した時刻（ISO 文字列。購読者レコードに控える）
 * - portalLinkSnapshot … タイル送信の控え（町おこしでは
 *   portalLinkSnapshots/{memberId} の tiles[プロジェクトID]）。
 *   明示追加の形になる前に自動同期で既にタイルが入っている人は、
 *   控えがあれば追加済みとして扱う（既存の人のタイルを取り上げない）
 * どちらも無ければ未追加。端末側の保存（localStorage 等）では判定しない。
 */
export function isParticipationAddedToPortal(record: {
  portalAddedAt?: unknown;
  portalLinkSnapshot?: unknown;
} | null | undefined): boolean {
  if (!record) return false;
  if (
    typeof record.portalAddedAt === 'string' &&
    record.portalAddedAt.trim()
  ) {
    return true;
  }
  return normalizeTileSnapshot(record.portalLinkSnapshot) !== null;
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

/** 応答 JSON も読む fetch の差し替え口（テスト用） */
export type PortalLinkJsonFetch = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
  },
) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

export interface PortalLinkJsonDeps {
  secret?: string | null;
  fetchFn?: PortalLinkJsonFetch;
}

/**
 * 登録 API へ POST し、応答 JSON も返す（統合コード発行のように
 * 戻り値が要る場合用）。シークレット未設定・通信失敗では
 * { ok: false, status: 0, data: null }。例外は投げない。
 */
export async function postPortalLinkRequestJson(
  body: Record<string, unknown>,
  deps: PortalLinkJsonDeps = {},
): Promise<{
  ok: boolean;
  status: number;
  data: Record<string, unknown> | null;
}> {
  const secret = deps.secret !== undefined ? deps.secret : portalLinkSecret();
  if (!secret) return { ok: false, status: 0, data: null };
  const fetchFn: PortalLinkJsonFetch =
    deps.fetchFn ?? ((url, init) => fetch(url, init));
  try {
    const res = await fetchFn(PORTAL_LINK_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-portal-secret': secret,
      },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => null)) as
      | Record<string, unknown>
      | null;
    if (!res.ok) {
      console.warn('[portal-link] 共通ポータルへの送信が失敗:', res.status);
    }
    return { ok: res.ok, status: res.status, data };
  } catch (error) {
    console.warn('[portal-link] 共通ポータルへの送信でエラー:', error);
    return { ok: false, status: 0, data: null };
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

function subscriberRef(eventId: string, memberId: string) {
  return db
    .collection('events')
    .doc(eventId)
    .collection(EVENT_SUBCOLLECTIONS.subscribers)
    .doc(memberId);
}

/**
 * この参加先がマイポータルへ追加済みかをサーバーの控えで判定する。
 * 購読者レコードが無い（未登録）場合は registered: false。
 * 画面の「マイポータルに追加／追加済み」表示の正はここ。
 */
export async function getPortalAddedState(
  eventId: string,
  memberId: string,
): Promise<{ registered: boolean; added: boolean }> {
  const snap = await subscriberRef(eventId, memberId).get();
  if (!snap.exists) return { registered: false, added: false };
  const previous = await readTileSnapshot(memberId, eventId);
  return {
    registered: true,
    added: isParticipationAddedToPortal({
      portalAddedAt: snap.data()?.portalAddedAt,
      portalLinkSnapshot: previous,
    }),
  };
}

export type PortalAddResult =
  | 'added'
  | 'already-added'
  | 'not-registered'
  | 'failed';

/**
 * プロジェクトのタイルを共通ポータルへ同期する。
 *
 * 追加は本人の1タップ（「マイポータルに追加」）が起点:
 * - 未追加の人は、登録・画面を開くたびの自動同期ではタイルを送らない。
 *   explicitAdd（追加ボタンの明示操作）のときだけ送り、送信成功後に
 *   portalAddedAt を控える。
 * - 追加済みの人（portalAddedAt あり、または自動同期時代の控え
 *   portalLinkSnapshots のタイルあり）は従来どおり自動でバッジ同期
 *   する。バッジ数などが前回送信分と変わった時と、日が変わった時に
 *   再送する（force で常時送る）。
 * - 参加していない（購読者レコードが無い）場合は、残っているタイルを消す。
 * 失敗しても呼び出し元の処理（登録・画面表示）は止めない。
 * 戻り値は送信したかどうか。
 */
export async function syncUnifiedPortalTile(
  eventId: string,
  memberId: string,
  options?: { force?: boolean; explicitAdd?: boolean },
): Promise<boolean> {
  const result = await syncPortalTileInternal(eventId, memberId, options);
  return result.sent;
}

/**
 * 「マイポータルに追加」の明示操作。タイルを本家へ送り、成功したら
 * 追加済みの控え（portalAddedAt）を残す。既に追加済みでも送り直す
 * （タイルがポータル側で欠けていた場合の自己修復を兼ねる）。
 */
export async function addParticipationToPortal(
  eventId: string,
  memberId: string,
): Promise<PortalAddResult> {
  const result = await syncPortalTileInternal(eventId, memberId, {
    force: true,
    explicitAdd: true,
  });
  if (result.status === 'not-registered') return 'not-registered';
  if (!result.sent) return 'failed';
  return result.wasAdded ? 'already-added' : 'added';
}

export type PortalMergeCodeResult =
  | 'merged'
  | 'not-registered'
  | 'wrong-direction'
  | 'failed';

export type PortalMergeCodeIssueResult =
  | { status: 'issued'; code: string; expiresAt: string }
  | { status: 'not-registered' }
  | { status: 'not-linked' }
  | { status: 'failed' };

/**
 * ポータル統合コードをこのアプリ側で発行する（主案内の逆向き）。
 *
 * 起きる場面: ホーム画面のマイポータルと、このアプリの参加先が
 * 指す共通会員が分かれてしまった場合。ここで表示したコードを
 * ホーム画面のマイポータルの設定（「ポータルをまとめる」）に
 * 貼ってもらうと、貼った側＝ホーム画面のポータルの会員が残り、
 * 本人の会員（タイル・本人キーの索引）がそちらへ吸収される。
 * ホーム画面のアイコンがそのまま正しくなる。
 *
 * 本人キーが本家側で未連携なら not-linked（会員は作られない）。
 * 先に「マイポータルに追加」してもらう案内を出すこと。
 * 統合がポータル側で完了した後は、タイルも索引も残った側へ
 * 移っているため、このアプリ側の追加済み表示（portalAddedAt /
 * タイル控え）はそのまま正しく、次回のタイル同期（日次再送・
 * バッジ変化時）は本人キーの索引経由で残った側へ送られる。
 * 控えが同日・同内容で再送を止めても、タイル自体は統合で
 * 移っているため欠けない。
 */
export async function issuePortalMergeCode(
  eventId: string,
  memberId: string,
): Promise<PortalMergeCodeIssueResult> {
  if (!isPortalLinkEnabled()) return { status: 'failed' };
  const state = await getPortalAddedState(eventId, memberId);
  if (!state.registered) return { status: 'not-registered' };
  const res = await postPortalLinkRequestJson(
    buildMergeCodeIssueLinkBody(memberId),
  );
  if (!res.ok) {
    if (res.data?.code === 'not_linked') return { status: 'not-linked' };
    return { status: 'failed' };
  }
  const code = typeof res.data?.code === 'string' ? res.data.code : '';
  const expiresAt =
    typeof res.data?.expiresAt === 'string' ? res.data.expiresAt : '';
  if (!code) return { status: 'failed' };
  return { status: 'issued', code, expiresAt };
}

/**
 * ポータル統合コードを本家へ送り、本人の会員をコード発行側の
 * ポータルへ統合する。
 *
 * 従来の向き（予備）: 残したいポータルの設定画面で発行したコードを
 * ここで入力すると、タイル・通知・チャット集約の宛先がそちらへ寄る。
 * 主案内は逆向き（issuePortalMergeCode でここから発行し、
 * ホーム画面のポータルに貼る）。このアプリで発行したコードが
 * ここに入力された場合は本家が wrong_direction で弾くので、
 * その旨を返してポータル側への貼り直しを案内する（コードは
 * 使用済みにならない）。
 *
 * 統合後はタイルを明示追加として送り直す。統合でタイルが移っていても
 * 送り直しは上書きで無害で、未追加だった人のタイルも統合先へ入る
 * （「追加済み」の表示と、実際に開くポータルの中身を一致させる）。
 */
export async function redeemPortalMergeCode(
  eventId: string,
  memberId: string,
  code: string,
): Promise<PortalMergeCodeResult> {
  if (!isPortalLinkEnabled()) return 'failed';
  const state = await getPortalAddedState(eventId, memberId);
  if (!state.registered) return 'not-registered';
  const res = await postPortalLinkRequestJson(
    buildMergeCodeLinkBody(memberId, code),
  );
  if (!res.ok) {
    return res.data?.code === 'wrong_direction' ? 'wrong-direction' : 'failed';
  }
  // 統合自体は完了している。タイル送り直しはベストエフォート
  // （失敗しても次回画面を開いたときの日次再送で戻る。ここで失敗と
  //   言うと、使用済みコードの再入力を促してしまう）。
  await syncPortalTileInternal(eventId, memberId, {
    force: true,
    explicitAdd: true,
  }).catch(() => null);
  return 'merged';
}

async function syncPortalTileInternal(
  eventId: string,
  memberId: string,
  options?: { force?: boolean; explicitAdd?: boolean },
): Promise<{
  sent: boolean;
  wasAdded: boolean;
  status: 'sent' | 'unchanged' | 'not-registered' | 'failed';
}> {
  if (!isPortalLinkEnabled()) {
    return { sent: false, wasAdded: false, status: 'failed' };
  }
  try {
    const tile = await buildPortalTile(eventId, memberId, null);
    if (!tile) {
      const previous = await readTileSnapshot(memberId, eventId);
      if (previous) {
        await removeUnifiedPortalDestination(memberId, eventId);
        await deleteTileSnapshot(memberId, eventId);
      }
      return { sent: false, wasAdded: false, status: 'not-registered' };
    }
    const previous = await readTileSnapshot(memberId, eventId);
    const subSnap = await subscriberRef(eventId, memberId).get();
    const added = isParticipationAddedToPortal({
      portalAddedAt: subSnap.data()?.portalAddedAt,
      portalLinkSnapshot: previous,
    });
    // 未追加の人は自動同期しない（追加は本人の1タップから）
    if (!added && !options?.explicitAdd) {
      return { sent: false, wasAdded: false, status: 'unchanged' };
    }
    const destination = toUnifiedDestination(tile);
    const snapshot = snapshotFromDestination(destination);
    // 中身が前回と同じでも、日が変わっていれば送り直す（1日1回）
    const todayJst = jstDateString(new Date());
    if (
      !options?.force &&
      !options?.explicitAdd &&
      portalTileSnapshotsEqual(previous, snapshot, todayJst)
    ) {
      return { sent: false, wasAdded: added, status: 'unchanged' };
    }
    const sent = await upsertUnifiedPortalDestination(memberId, destination);
    if (!sent) {
      return { sent: false, wasAdded: added, status: 'failed' };
    }
    await writeTileSnapshot(memberId, eventId, {
      ...snapshot,
      syncedDate: todayJst,
    });
    if (options?.explicitAdd && !added) {
      // 明示追加の控え。送信が成功したときだけ付ける
      // （付ける前に失敗したら「追加済み」と嘘をつかないため）。
      await subscriberRef(eventId, memberId)
        .update({ portalAddedAt: new Date().toISOString() })
        .catch((error) =>
          console.warn('[portal-link] 追加済みの控えの保存に失敗:', error),
        );
    }
    return { sent: true, wasAdded: added, status: 'sent' };
  } catch (error) {
    console.warn('[portal-link] 共通ポータルへのタイル同期をスキップ:', error);
    return { sent: false, wasAdded: false, status: 'failed' };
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
