// lib/event-gacha.ts
// Push-taro 町おこし のガチャ基盤（events/{eventId} 配下。初詣の
// lib/event-gacha.ts の移植で、景品の出し方を町おこしに合わせたもの）。
//
// - gachaDraws/{memberId}: 抽選記録。ドキュメントIDの決定論性で
//   「1人1プロジェクトにつき1回」を構造的に担保する。日次リセットの
//   対象（subscribers / members / claims / redemptions）には含めない
//   ため、リセットをまたいでも引き直しはできない（スタンプ・無料
//   クーポンと同じくリセット対象外の台帳）。
// - gachaPrizeCounts/{eventId}: 等位ごとの当選数カウンタ。当選本数の
//   上限（stock）判定を抽選と同じトランザクションで行い、同時抽選でも
//   上限を超えて当選させない。
// - 当選時は freeCoupons に kind='gacha' の当選クーポンを発行する
//   （スタンプ達成・ログインボーナスと同じ取得・消込の仕組み。QR は
//   無料クーポン用ペイロードで、参加店の消込画面で消し込める）。
//   クーポン枠（couponCap）は消費しない（管理人発行の通常クーポンの
//   枠ではないため）。
//
// スタンプ達成の無料クーポンとは厳密に分ける: ガチャの抽選・当選は
// スタンプの記録・周の進行・達成発行に一切触れず、逆にスタンプ達成も
// ガチャの抽選記録に触れない。当選クーポンはスタンプカードの無料
// クーポン一覧にも出さない（lib/event-stamp.ts の getStampCard が除外）。
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import {
  EVENT_SUBCOLLECTIONS,
  type GachaPrize,
} from './event';
import { getEvent } from './event-store';
import {
  EVENT_FREE_COUPONS_COLLECTION,
  getFreeCoupon,
  type StampFreeCoupon,
} from './event-stamp';

/** 抽選記録のサブコレクション名（events/{eventId} 配下）。 */
export const EVENT_GACHA_DRAWS_COLLECTION = 'gachaDraws';

/** 等位ごとの当選数カウンタのサブコレクション名（ドキュメントID = eventId）。 */
export const EVENT_GACHA_PRIZE_COUNTS_COLLECTION = 'gachaPrizeCounts';

export interface GachaDrawRecord {
  memberId: string;
  /** 当選した等位。ハズレは null */
  rank: number | null;
  /** 当選クーポンの名前（抽選時点の写し）。ハズレは null */
  prizeName: string | null;
  /** 発行した当選クーポンのID。ハズレは null */
  freeCouponId: string | null;
  /** 抽選日時（ISO文字列）。保存直後で読めない場合は null */
  drawnAt: string | null;
}

/** お客さん画面に出すガチャの状態。 */
export interface GachaView {
  /** ガチャが有効か（オフの間はタイル自体を出さない） */
  enabled: boolean;
  /** 抽選済みかどうか */
  drawn: boolean;
  /** 当選した等位。未抽選・ハズレは null */
  rank: number | null;
  /** 当選クーポンの名前。未抽選・ハズレは null */
  prizeName: string | null;
  /**
   * 当選クーポン（取得済みクーポンの一覧にも出す）。
   * 未抽選・ハズレ・クーポンが見つからない場合は null。
   * status はクーポン側の現在値（消込済みなら 'used'）。
   */
  coupon: {
    id: string;
    status: 'active' | 'used';
    usedExhibitorName: string | null;
  } | null;
  drawnAt: string | null;
}

function timestampToIso(value: unknown): string | null {
  return value && typeof (value as { toDate?: unknown }).toDate === 'function'
    ? (value as { toDate: () => Date }).toDate().toISOString()
    : null;
}

function toDrawRecord(
  memberId: string,
  data: FirebaseFirestore.DocumentData | undefined,
): GachaDrawRecord | null {
  if (!data) return null;
  const rank =
    typeof data.rank === 'number' && Number.isInteger(data.rank)
      ? data.rank
      : null;
  return {
    memberId,
    rank,
    prizeName: typeof data.prizeName === 'string' ? data.prizeName : null,
    freeCouponId:
      typeof data.freeCouponId === 'string' ? data.freeCouponId : null,
    drawnAt: timestampToIso(data.drawnAt),
  };
}

function drawsRef(db: Firestore, eventId: string) {
  return db
    .collection('events')
    .doc(eventId)
    .collection(EVENT_GACHA_DRAWS_COLLECTION);
}

function countsRef(db: Firestore, eventId: string) {
  return db
    .collection('events')
    .doc(eventId)
    .collection(EVENT_GACHA_PRIZE_COUNTS_COLLECTION)
    .doc(eventId);
}

function freeCouponsRef(db: Firestore, eventId: string) {
  return db
    .collection('events')
    .doc(eventId)
    .collection(EVENT_FREE_COUPONS_COLLECTION);
}

/** 既存の抽選記録を読む。無ければ null。 */
export async function getGachaDraw(
  db: Firestore,
  eventId: string,
  memberId: string,
): Promise<GachaDrawRecord | null> {
  const snap = await drawsRef(db, eventId).doc(memberId).get();
  if (!snap.exists) return null;
  return toDrawRecord(memberId, snap.data());
}

/**
 * ガチャの抽選（純粋関数・テスト対象。初詣の pickGachaPrize と同じ規則）。
 * - 抽選対象は「景品名があり確率が 0 より大きい」等位だけ。
 * - roll は 0〜100 の一様乱数。等位の確率帯は設定どおりに並べ、
 *   roll が合計確率を超えたらハズレ。
 * - 在庫切れ（stock 到達）の等位の確率帯に当たった場合もハズレにし、
 *   確率を他の等位へ再配分しない（管理人の設定どおりの確率を守る）。
 */
export function pickGachaPrize(
  prizes: GachaPrize[],
  exhaustedRanks: ReadonlySet<number>,
  random: () => number = Math.random,
): GachaPrize | null {
  const roll = random() * 100;
  let cumulative = 0;
  const ordered = [...prizes].sort((a, b) => a.rank - b.rank);
  for (const prize of ordered) {
    if (!prize.name || prize.probability <= 0) continue;
    cumulative += prize.probability;
    if (roll < cumulative) {
      return exhaustedRanks.has(prize.rank) ? null : prize;
    }
  }
  return null;
}

/** カウンタドキュメントから等位ごとの当選数を Map で読む（防御的）。 */
export function parseGachaWinCounts(
  data: FirebaseFirestore.DocumentData | undefined,
): Map<number, number> {
  const counts = new Map<number, number>();
  const raw = data?.counts;
  if (!raw || typeof raw !== 'object') return counts;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const rank = Number(key);
    if (Number.isInteger(rank) && typeof value === 'number' && value >= 0) {
      counts.set(rank, value);
    }
  }
  return counts;
}

/** 在庫切れ（当選本数の上限到達）の等位集合を求める（純粋関数）。 */
export function exhaustedGachaRanks(
  prizes: GachaPrize[],
  winCounts: ReadonlyMap<number, number>,
): Set<number> {
  const exhausted = new Set<number>();
  for (const prize of prizes) {
    if (prize.stock !== null && (winCounts.get(prize.rank) ?? 0) >= prize.stock) {
      exhausted.add(prize.rank);
    }
  }
  return exhausted;
}

function couponView(
  coupon: StampFreeCoupon | null,
  memberId: string,
): GachaView['coupon'] {
  // 本人のガチャ当選クーポンでなければ出さない（記録の不整合への防御）
  if (!coupon || coupon.memberId !== memberId || coupon.kind !== 'gacha') {
    return null;
  }
  return {
    id: coupon.id,
    status: coupon.status,
    usedExhibitorName: coupon.usedExhibitorName,
  };
}

async function buildView(
  db: Firestore,
  eventId: string,
  memberId: string,
  enabled: boolean,
  draw: GachaDrawRecord | null,
): Promise<GachaView> {
  const coupon = draw?.freeCouponId
    ? couponView(await getFreeCoupon(db, eventId, draw.freeCouponId), memberId)
    : null;
  return {
    enabled,
    drawn: draw !== null,
    rank: draw?.rank ?? null,
    prizeName: draw?.prizeName ?? null,
    coupon,
    drawnAt: draw?.drawnAt ?? null,
  };
}

/**
 * お客さん本人のガチャ状態。プロジェクトが無ければ null。
 * ガチャがオフでも、抽選済みの結果と当選クーポンは返す
 * （オフはタイルと新規抽選を止めるだけで、発行済みクーポンは使える）。
 */
export async function getGachaView(
  db: Firestore,
  eventId: string,
  memberId: string,
): Promise<GachaView | null> {
  const event = await getEvent(eventId);
  if (!event) return null;
  const draw = await getGachaDraw(db, eventId, memberId);
  return buildView(db, eventId, memberId, event.gachaEnabled, draw);
}

export type DrawGachaResult =
  | {
      ok: true;
      view: GachaView;
      /** 既に引いていた場合は true（再抽選はしていない）。 */
      alreadyDrawn: boolean;
    }
  | { ok: false; status: number; error: string };

/**
 * ガチャを回す（1人1プロジェクトにつき1回・冪等）。
 * - プロジェクトが無ければ 404、ガチャがオフなら 403、
 *   開催中でなければ 403、未登録のお客さんは 403。
 * - 抽選・当選数の加算・当選クーポンの発行は1つのトランザクションで
 *   行い、同時抽選でも当選本数の上限を超えない。既存記録があれば
 *   それをそのまま返す（引き直しはできない）。
 * - スタンプの記録・周の進行には触れない。
 */
export async function drawGacha(
  db: Firestore,
  input: {
    eventId: string;
    memberId: string;
    random?: () => number;
  },
): Promise<DrawGachaResult> {
  const { eventId, memberId } = input;
  const event = await getEvent(eventId);
  if (!event) {
    return { ok: false, status: 404, error: 'プロジェクトが見つかりません' };
  }
  if (!event.gachaEnabled) {
    return {
      ok: false,
      status: 403,
      error: 'このプロジェクトではガチャを実施していません',
    };
  }
  if (event.status !== 'live') {
    return {
      ok: false,
      status: 403,
      error: 'このプロジェクトは現在ガチャを受け付けていません',
    };
  }

  const memberSnap = await db
    .collection('events')
    .doc(eventId)
    .collection(EVENT_SUBCOLLECTIONS.members)
    .doc(memberId)
    .get();
  if (!memberSnap.exists) {
    return { ok: false, status: 403, error: '先にプロジェクトへ登録してください' };
  }

  const drawRef = drawsRef(db, eventId).doc(memberId);
  const prizeCountsRef = countsRef(db, eventId);
  const random = input.random ?? Math.random;

  const outcome = await db.runTransaction(async (tx) => {
    const existing = await tx.get(drawRef);
    if (existing.exists) {
      const record = toDrawRecord(memberId, existing.data());
      if (record) return { record, alreadyDrawn: true };
    }
    const countsSnap = await tx.get(prizeCountsRef);
    const winCounts = parseGachaWinCounts(countsSnap.data());
    const picked = pickGachaPrize(
      event.gachaPrizes,
      exhaustedGachaRanks(event.gachaPrizes, winCounts),
      random,
    );
    let freeCouponId: string | null = null;
    if (picked) {
      // 当選クーポンの発行（スタンプ達成・ログインボーナスと同じ
      // freeCoupons の仕組み。発行元 kind='gacha' で厳密に分ける）。
      const freeRef = freeCouponsRef(db, eventId).doc();
      freeCouponId = freeRef.id;
      tx.set(freeRef, {
        memberId,
        kind: 'gacha',
        // round は発行元で意味が変わる（gacha は当選した等位）
        round: picked.rank,
        gachaRank: picked.rank,
        prizeName: picked.name,
        // 特典スナップショットとしても写す（表示の互換用。発行後に
        // 設定を変えても発行済みクーポンの表示は変わらない）
        rewardType: 'benefit',
        benefitText: picked.name,
        status: 'active',
        issuedAt: FieldValue.serverTimestamp(),
      });
      winCounts.set(picked.rank, (winCounts.get(picked.rank) ?? 0) + 1);
      const counts: Record<string, number> = {};
      for (const [rank, count] of winCounts) counts[String(rank)] = count;
      tx.set(prizeCountsRef, { eventId, counts }, { merge: true });
    }
    tx.set(drawRef, {
      memberId,
      rank: picked?.rank ?? null,
      prizeName: picked?.name ?? null,
      freeCouponId,
      drawnAt: FieldValue.serverTimestamp(),
    });
    return {
      record: {
        memberId,
        rank: picked?.rank ?? null,
        prizeName: picked?.name ?? null,
        freeCouponId,
        drawnAt: null,
      } as GachaDrawRecord,
      alreadyDrawn: false,
    };
  });

  // 確定した抽選日時を読み直す（サーバータイムスタンプの解決後）。
  const saved = await getGachaDraw(db, eventId, memberId);
  const view = await buildView(
    db,
    eventId,
    memberId,
    event.gachaEnabled,
    saved ?? outcome.record,
  );
  return { ok: true, view, alreadyDrawn: outcome.alreadyDrawn };
}
