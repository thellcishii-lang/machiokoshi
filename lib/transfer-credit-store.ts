// lib/transfer-credit-store.ts
// TC 台帳（Firestore）と計測の集約。石井さん決定（2026-12-29）:
// - TC は契約単位でプール（プロジェクト3つまでで共有）。基本枠は契約ごとに月1パック。
// - リセットは請求サイクル基準。次回引き落とし日にリセットし、
//   基本1パック + 購入パックから開始（繰り越しなし）。
//   例: 20日目に追加 → 価格は日割りでも枠は即 +1,000,000 TC、
//   次回引き落とし日にリセットして 2,000,000 TC から開始。
// - 100%時のお客さん文言は「ただいま混み合っています」。
// データ配置:
// - organizers/{contractId}/transferCredit/config
//     { includedPacks, purchasedPacks, subscriptionStatus, cycleStartDate,
//       nextBillingDate, squareCustomerId, squareCardId, squareSubscriptionId }
// - organizers/{contractId}/transferCredit/{periodKey}
//     periodKey = サイクル開始日（請求日未設定の契約だけ暫定で暦月）
//     { usedTc, requests, bytes, byAction, byProject }
// - 契約が引けないプロジェクトは events/{eventId}/transferCredit の単独プール。
// - 旧・プロジェクト単位台帳（#108）の使用量は引き継がない（二重計上防止）。
// 計測は集約する（200 TC か5秒で1回書く。残高確認は5秒キャッシュ）。
// 集約分は残高判定に足し、書き込み失敗時は捨てずに戻して再試行する。
// 台帳が読めないときは止める（fail-closed。通すと無制限に転送され、
// 人数が増えた分だけ赤字になるため）。
import { FieldValue } from 'firebase-admin/firestore';
import { NextResponse } from 'next/server';
import { db } from './firebase-admin';
import {
  buildTransferCreditStatus,
  rewriteStorageUrls,
  tcForBytes,
  tcForRequest,
  tcPeriodFor,
  TC_PUBLIC_CACHE_CONTROL,
  TC_CUSTOMER_BLOCKED_MESSAGE,
  type TcBillingCycle,
  type TransferCreditStatus,
} from './transfer-credit';

const FLUSH_THRESHOLD_TC = 200;
const FLUSH_INTERVAL_MS = 5_000;
const STATUS_CACHE_MS = 5_000;
const POOL_CACHE_MS = 60_000;

interface Pending {
  tc: number;
  requests: number;
  bytes: number;
  byAction: Record<string, number>;
  byProject: Record<string, number>;
  timer: ReturnType<typeof setTimeout> | null;
}

interface PoolRef {
  poolId: string;
  scope: 'contract' | 'project';
  configRef: FirebaseFirestore.DocumentReference;
  usageRef: (periodKey: string) => FirebaseFirestore.DocumentReference;
}

const pendingByPool = new Map<string, Pending>();
const statusCache = new Map<string, { at: number; status: TransferCreditStatus }>();
const poolCache = new Map<string, { at: number; pool: PoolRef }>();

function poolRefs(poolId: string, scope: 'contract' | 'project'): PoolRef {
  const base =
    scope === 'contract'
      ? db.collection('organizers').doc(poolId).collection('transferCredit')
      : db.collection('events').doc(poolId).collection('transferCredit');
  return {
    poolId,
    scope,
    configRef: base.doc('config'),
    usageRef: (periodKey: string) => base.doc(periodKey),
  };
}

/** プロジェクト → TC プール（契約）を解決する。引けなければ単独プール。 */
export async function resolveTransferCreditPool(eventId: string): Promise<PoolRef> {
  const hit = poolCache.get(eventId);
  if (hit && Date.now() - hit.at < POOL_CACHE_MS) return hit.pool;
  let pool = poolRefs(eventId, 'project');
  try {
    const eventSnap = await db.collection('events').doc(eventId).get();
    const ownerUid = eventSnap.exists ? eventSnap.data()?.ownerUid : null;
    if (typeof ownerUid === 'string' && ownerUid) {
      const organizerSnap = await db
        .collection('organizers')
        .where('ownerUid', '==', ownerUid)
        .limit(1)
        .get();
      if (!organizerSnap.empty) pool = poolRefs(organizerSnap.docs[0].id, 'contract');
    }
  } catch (error) {
    console.error('[transfer-credit] pool resolve failed', error);
  }
  poolCache.set(eventId, { at: Date.now(), pool });
  return pool;
}

function packs(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : fallback;
}

export interface TransferCreditConfig {
  includedPacks: number;
  purchasedPacks: number;
  subscriptionStatus: string | null;
  cycle: Partial<TcBillingCycle>;
  squareCustomerId: string | null;
  squareCardId: string | null;
  squareSubscriptionId: string | null;
}

async function readConfig(pool: PoolRef): Promise<TransferCreditConfig> {
  const snap = await pool.configRef.get();
  const data = snap.exists ? snap.data()! : {};
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return {
    includedPacks: packs(data.includedPacks, 1),
    purchasedPacks: packs(data.purchasedPacks, 0),
    subscriptionStatus: str(data.subscriptionStatus),
    cycle: {
      cycleStartDate: str(data.cycleStartDate) ?? undefined,
      nextBillingDate: str(data.nextBillingDate) ?? undefined,
    },
    squareCustomerId: str(data.squareCustomerId),
    squareCardId: str(data.squareCardId),
    squareSubscriptionId: str(data.squareSubscriptionId),
  };
}

export async function getTransferCreditStatus(
  eventId: string,
  now: Date = new Date(),
): Promise<TransferCreditStatus> {
  const pool = await resolveTransferCreditPool(eventId);
  const config = await readConfig(pool);
  const period = tcPeriodFor(config.cycle, now);
  if (period.rolledCycle) {
    await pool.configRef.set(
      { ...period.rolledCycle, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
  }
  const usageSnap = await pool.usageRef(period.periodKey).get();
  const usage = usageSnap.exists ? usageSnap.data()! : {};
  const pending = pendingByPool.get(pool.poolId)?.tc ?? 0;
  return buildTransferCreditStatus({
    month: period.periodKey,
    usedTc: packs(usage.usedTc, 0) + pending,
    includedPacks: config.includedPacks,
    purchasedPacks: config.purchasedPacks,
    periodStart: period.periodStart,
    periodEnd: period.periodEnd,
    resetType: period.resetType,
    scope: pool.scope,
  });
}

async function cachedStatus(eventId: string): Promise<TransferCreditStatus> {
  const hit = statusCache.get(eventId);
  if (hit && Date.now() - hit.at < STATUS_CACHE_MS) {
    const pool = await resolveTransferCreditPool(eventId);
    const pending = pendingByPool.get(pool.poolId)?.tc ?? 0;
    if (pending === 0) return hit.status;
    return buildTransferCreditStatus({
      month: hit.status.month,
      usedTc: hit.status.usedTc + pending,
      includedPacks: hit.status.includedPacks,
      purchasedPacks: hit.status.purchasedPacks,
      periodStart: hit.status.periodStart,
      periodEnd: hit.status.periodEnd,
      resetType: hit.status.resetType,
      scope: hit.status.scope,
    });
  }
  const status = await getTransferCreditStatus(eventId);
  statusCache.set(eventId, { at: Date.now(), status });
  return status;
}

/** 100%で 429（文言「ただいま混み合っています」）。台帳障害時も止める。 */
export async function transferCreditBlock(eventId: string): Promise<NextResponse | null> {
  try {
    const status = await cachedStatus(eventId);
    if (!status.blocked) return null;
    return NextResponse.json(
      {
        error: TC_CUSTOMER_BLOCKED_MESSAGE,
        code: 'transfer_credit_exhausted',
        transferCredit: status,
      },
      { status: 429, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('[transfer-credit] status check failed', error);
    return NextResponse.json(
      { error: TC_CUSTOMER_BLOCKED_MESSAGE, code: 'transfer_credit_unavailable' },
      { status: 429, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}

async function flush(poolId: string, eventIdForPool: string): Promise<void> {
  const pending = pendingByPool.get(poolId);
  if (!pending || pending.tc <= 0) return;
  const snapshot = {
    ...pending,
    byAction: { ...pending.byAction },
    byProject: { ...pending.byProject },
  };
  pendingByPool.delete(poolId);
  if (snapshot.timer) clearTimeout(snapshot.timer);
  const increments = (record: Record<string, number>) => {
    const out: Record<string, unknown> = {};
    for (const [key, tc] of Object.entries(record)) out[key] = FieldValue.increment(tc);
    return out;
  };
  try {
    const pool = await resolveTransferCreditPool(eventIdForPool);
    const config = await readConfig(pool);
    const period = tcPeriodFor(config.cycle);
    await pool.usageRef(period.periodKey).set(
      {
        usedTc: FieldValue.increment(snapshot.tc),
        requests: FieldValue.increment(snapshot.requests),
        bytes: FieldValue.increment(snapshot.bytes),
        byAction: increments(snapshot.byAction),
        byProject: increments(snapshot.byProject),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    statusCache.clear();
  } catch (error) {
    console.error('[transfer-credit] flush failed', error);
    // 捨てるとその分が未計測になるため、集約へ戻して再試行する
    let pending = pendingByPool.get(poolId);
    if (!pending) {
      pending = { tc: 0, requests: 0, bytes: 0, byAction: {}, byProject: {}, timer: null };
      pendingByPool.set(poolId, pending);
    }
    pending.tc += snapshot.tc;
    pending.requests += snapshot.requests;
    pending.bytes += snapshot.bytes;
    for (const [k, v] of Object.entries(snapshot.byAction)) pending.byAction[k] = (pending.byAction[k] ?? 0) + v;
    for (const [k, v] of Object.entries(snapshot.byProject)) pending.byProject[k] = (pending.byProject[k] ?? 0) + v;
    if (!pending.timer) {
      pending.timer = setTimeout(() => void flush(poolId, eventIdForPool), FLUSH_INTERVAL_MS);
      pending.timer.unref?.();
    }
  }
}

/** TC 消費を契約プールへ集約する（書き込みはまとめて行う）。 */
export function recordTransferCredit(
  eventId: string,
  action: string,
  tc: number,
  bytes = 0,
): void {
  if (tc <= 0) return;
  void (async () => {
    try {
    const pool = await resolveTransferCreditPool(eventId);
    let pending = pendingByPool.get(pool.poolId);
    if (!pending) {
      pending = { tc: 0, requests: 0, bytes: 0, byAction: {}, byProject: {}, timer: null };
      pendingByPool.set(pool.poolId, pending);
    }
    pending.tc += tc;
    pending.requests += 1;
    pending.bytes += bytes;
    pending.byAction[action] = (pending.byAction[action] ?? 0) + tc;
    pending.byProject[eventId] = (pending.byProject[eventId] ?? 0) + tc;
    if (pending.tc >= FLUSH_THRESHOLD_TC) {
      void flush(pool.poolId, eventId);
      return;
    }
    if (!pending.timer) {
      pending.timer = setTimeout(() => void flush(pool.poolId, eventId), FLUSH_INTERVAL_MS);
      pending.timer.unref?.();
    }
    } catch (error) {
      console.error('[transfer-credit] record failed', error);
    }
  })();
}

/** 実レスポンスのバイト数で計測する（公開 API 用）。 */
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
 * 購入パック数と請求サイクルの反映（本家連携／購入API用）。
 * purchasedPacks は絶対値。枠は即時満額で効く（日割りは価格だけ）。
 */
export async function setPurchasedPacks(
  eventId: string,
  purchasedPacks: number,
  subscriptionStatus: string | null = null,
  extra: {
    cycle?: Partial<TcBillingCycle>;
    squareCustomerId?: string | null;
    squareCardId?: string | null;
    squareSubscriptionId?: string | null;
  } = {},
): Promise<TransferCreditStatus> {
  const pool = await resolveTransferCreditPool(eventId);
  await pool.configRef.set(
    {
      purchasedPacks: Math.max(0, Math.floor(purchasedPacks)),
      subscriptionStatus,
      ...(extra.cycle?.cycleStartDate ? { cycleStartDate: extra.cycle.cycleStartDate } : {}),
      ...(extra.cycle?.nextBillingDate ? { nextBillingDate: extra.cycle.nextBillingDate } : {}),
      ...(extra.squareCustomerId !== undefined ? { squareCustomerId: extra.squareCustomerId } : {}),
      ...(extra.squareCardId !== undefined ? { squareCardId: extra.squareCardId } : {}),
      ...(extra.squareSubscriptionId !== undefined
        ? { squareSubscriptionId: extra.squareSubscriptionId }
        : {}),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
  statusCache.clear();
  return getTransferCreditStatus(eventId);
}

/** 現在の購入パック数と Square 紐付け（購入API用）。 */
export async function getTransferCreditConfig(
  eventId: string,
): Promise<TransferCreditConfig> {
  const pool = await resolveTransferCreditPool(eventId);
  return readConfig(pool);
}

/** 購入導線 URL（未設定なら null。Square リンクは作らず設定待ち）。 */
export function transferCreditPurchaseUrl(): string | null {
  const url = process.env.TC_PURCHASE_URL ?? process.env.NEXT_PUBLIC_TC_PURCHASE_URL ?? '';
  return url.startsWith('https://') ? url : null;
}

/**
 * 公開 GET の応答: 画像・PDF URL を計測付き media 経由へ書き換え、
 * 実バイトで計測する。キャッシュは端末のみ（CDN に載せると
 * 配信回数を数えられず帯域だけ発生するため）。
 */
export async function meteredPublicJson(
  eventId: string,
  action: string,
  request: Request,
  payload: unknown,
): Promise<NextResponse> {
  const origin = new URL(request.url).origin;
  const response = NextResponse.json(rewriteStorageUrls(payload, origin, eventId));
  response.headers.set('Cache-Control', TC_PUBLIC_CACHE_CONTROL);
  return meterTransferCreditResponse(eventId, action, response);
}
