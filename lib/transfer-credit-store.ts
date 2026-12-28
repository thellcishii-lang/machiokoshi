// lib/transfer-credit-store.ts
// TC 台帳（Firestore）と計測の集約。
//
// データ配置（プロジェクト配下で完結）:
// - events/{eventId}/transferCredit/config
//     { includedPacks, purchasedPacks, subscriptionStatus }
// - events/{eventId}/transferCredit/{YYYY-MM}
//     { usedTc, requests, bytes, byAction: { [action]: tc } }
//
// 低転送の要: 計測のたびに Firestore へ書くと、その書き込み自体が
// 原価と競合になる。インスタンス内で集約し、5,000 TC たまるか
// 30秒たったらまとめて1回書く。残高確認も15秒キャッシュする。
// 100%判定は最大で集約分だけ遅れる（枠の性質上許容する）。
import { FieldValue } from 'firebase-admin/firestore';
import { NextResponse } from 'next/server';
import { db } from './firebase-admin';
import {
  buildTransferCreditStatus,
  tcForBytes,
  tcForRequest,
  tcMonthKey,
  type TransferCreditStatus,
} from './transfer-credit';

const FLUSH_THRESHOLD_TC = 5_000;
const FLUSH_INTERVAL_MS = 30_000;
const STATUS_CACHE_MS = 15_000;

interface Pending {
  tc: number;
  requests: number;
  bytes: number;
  byAction: Record<string, number>;
  timer: ReturnType<typeof setTimeout> | null;
}

const pendingByEvent = new Map<string, Pending>();
const statusCache = new Map<string, { at: number; status: TransferCreditStatus }>();

function configRef(eventId: string) {
  return db.collection('events').doc(eventId).collection('transferCredit').doc('config');
}
function usageRef(eventId: string, month: string) {
  return db.collection('events').doc(eventId).collection('transferCredit').doc(month);
}

function packs(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : fallback;
}

export async function getTransferCreditStatus(
  eventId: string,
  now: Date = new Date(),
): Promise<TransferCreditStatus> {
  const month = tcMonthKey(now);
  const [configSnap, usageSnap] = await Promise.all([
    configRef(eventId).get(),
    usageRef(eventId, month).get(),
  ]);
  const config = configSnap.exists ? configSnap.data()! : {};
  const usage = usageSnap.exists ? usageSnap.data()! : {};
  const pending = pendingByEvent.get(eventId)?.tc ?? 0;
  return buildTransferCreditStatus({
    month,
    usedTc: packs(usage.usedTc, 0) + pending,
    includedPacks: packs(config.includedPacks, 1),
    purchasedPacks: packs(config.purchasedPacks, 0),
  });
}

async function cachedStatus(eventId: string): Promise<TransferCreditStatus> {
  const hit = statusCache.get(eventId);
  if (hit && Date.now() - hit.at < STATUS_CACHE_MS) {
    // 集約中の分はキャッシュ値に足して判定する
    const pending = pendingByEvent.get(eventId)?.tc ?? 0;
    if (pending === 0) return hit.status;
    return buildTransferCreditStatus({
      month: hit.status.month,
      usedTc: hit.status.usedTc + pending,
      includedPacks: hit.status.includedPacks,
      purchasedPacks: hit.status.purchasedPacks,
    });
  }
  const status = await getTransferCreditStatus(eventId);
  statusCache.set(eventId, { at: Date.now(), status });
  return status;
}

/**
 * 100%に達していたら 429 を返す（お客さんは画面を開けても
 * データ転送はできない）。台帳が読めないときは止めない
 * （計測障害でお客さん画面を落とさない）。
 */
export async function transferCreditBlock(
  eventId: string,
): Promise<NextResponse | null> {
  try {
    const status = await cachedStatus(eventId);
    if (!status.blocked) return null;
    return NextResponse.json(
      {
        error: '転送クレジットの上限に達しています',
        code: 'transfer_credit_exhausted',
        transferCredit: status,
      },
      { status: 429, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('[transfer-credit] status check failed', error);
    return null;
  }
}

async function flush(eventId: string): Promise<void> {
  const pending = pendingByEvent.get(eventId);
  if (!pending || pending.tc <= 0) return;
  const snapshot = { ...pending, byAction: { ...pending.byAction } };
  pendingByEvent.delete(eventId);
  if (snapshot.timer) clearTimeout(snapshot.timer);
  const byAction: Record<string, unknown> = {};
  for (const [action, tc] of Object.entries(snapshot.byAction)) {
    byAction[action] = FieldValue.increment(tc);
  }
  try {
    await usageRef(eventId, tcMonthKey()).set(
      {
        usedTc: FieldValue.increment(snapshot.tc),
        requests: FieldValue.increment(snapshot.requests),
        bytes: FieldValue.increment(snapshot.bytes),
        byAction,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    statusCache.delete(eventId);
  } catch (error) {
    console.error('[transfer-credit] flush failed', error);
  }
}

/** TC 消費を集約する（書き込みはまとめて行う）。 */
export function recordTransferCredit(
  eventId: string,
  action: string,
  tc: number,
  bytes = 0,
): void {
  if (tc <= 0) return;
  let pending = pendingByEvent.get(eventId);
  if (!pending) {
    pending = { tc: 0, requests: 0, bytes: 0, byAction: {}, timer: null };
    pendingByEvent.set(eventId, pending);
  }
  pending.tc += tc;
  pending.requests += 1;
  pending.bytes += bytes;
  pending.byAction[action] = (pending.byAction[action] ?? 0) + tc;
  if (pending.tc >= FLUSH_THRESHOLD_TC) {
    void flush(eventId);
    return;
  }
  if (!pending.timer) {
    pending.timer = setTimeout(() => void flush(eventId), FLUSH_INTERVAL_MS);
    pending.timer.unref?.();
  }
}

/**
 * 実レスポンスのバイト数で計測する（公開 API 用）。
 * レスポンス自体はそのまま返し、計測は集約側に寄せる。
 */
export async function meterTransferCreditResponse(
  eventId: string,
  action: string,
  response: NextResponse,
): Promise<NextResponse> {
  try {
    const bytes = (await response.clone().arrayBuffer()).byteLength;
    recordTransferCredit(eventId, action, tcForBytes(bytes) + tcForRequest(), bytes);
  } catch {
    recordTransferCredit(eventId, action, tcForRequest());
  }
  return response;
}

/**
 * 購入パック数の反映（決済完了後の本家連携／運営操作用）。
 * purchasedPacks は絶対値。サブスク解約時は 0 に戻す想定。
 */
export async function setPurchasedPacks(
  eventId: string,
  purchasedPacks: number,
  subscriptionStatus: string | null = null,
): Promise<TransferCreditStatus> {
  await configRef(eventId).set(
    {
      purchasedPacks: Math.max(0, Math.floor(purchasedPacks)),
      subscriptionStatus,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
  statusCache.delete(eventId);
  return getTransferCreditStatus(eventId);
}

/** 購入導線 URL（未設定なら null。Square リンクは作らず設定待ち）。 */
export function transferCreditPurchaseUrl(): string | null {
  const url =
    process.env.TC_PURCHASE_URL ?? process.env.NEXT_PUBLIC_TC_PURCHASE_URL ?? '';
  return url.startsWith('https://') ? url : null;
}
