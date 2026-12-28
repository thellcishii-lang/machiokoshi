// lib/square-tc.ts
// TC 追加購入の Square 連携（石井さん決定 2026-12-29）。
//
// 形:
// - 追加パックは ¥2,500/パック・月のサブスクで、解約まで毎月続く。
// - 途中で入れた月は、本体の次回引き落とし日までの日割り分を
//   その場で引き落とす（Payments API、保存済みカード）。
// - ただし枠は日割りしない: その月も 1パック = 1,000,000 TC 満額が
//   すぐ使える。TC は暦月（JST）リセットで繰り越しは無い。
// - 次回からは本体料金に TC 分を合算して引き落とす
//   （Subscriptions API の price_override_money を
//   ¥39,800 + ¥2,500×パック数 に変更。STATIC 価格プランが前提）。
//
// 資格情報は環境変数だけから読む（実値はコード・リポジトリに置かない）:
// - SQUARE_ACCESS_TOKEN（必須）
// - SQUARE_API_BASE_URL（任意。既定 https://connect.squareup.com、
//   サンドボックスは https://connect.squareupsandbox.com）
// - SQUARE_VERSION（任意。Square-Version ヘッダー）
// 未設定の間は購入APIが 503 で止まり、枠は増えない。
import { combinedMonthlyPriceYen } from './pricing';
import { TC_PRICE_YEN_PER_PACK } from './transfer-credit';

/** Square サブスクの最低金額（JPY）。日割りがこれ未満なら即時課金しない。 */
export const SQUARE_MIN_CHARGE_YEN = 100;

export interface TcProration {
  packs: number;
  /** 日割りでその場で引き落とす額（円）。最低金額未満は 0（即時課金なし） */
  immediateChargeYen: number;
  /** 日割り計算の素の額（最低金額判定前） */
  proratedYen: number;
  remainingDays: number;
  cycleDays: number;
  /** 次回から合算される月額（本体 + TC） */
  nextMonthlyPriceYen: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function parseDate(value: string): number {
  // 'YYYY-MM-DD' は JST の日付として扱う（UTC 0時で数える）
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const t = Date.parse(value);
  if (!Number.isFinite(t)) throw new Error(`日付が不正です: ${value}`);
  return t;
}

function jstDateMs(now: Date): number {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate());
}

/**
 * 途中追加の日割り計算（純粋関数）。
 * 残り日数 ÷ 請求サイクル日数 × ¥2,500×パック数（円未満切り上げ）。
 * 枠（TC）はこの計算に関係なく満額付く。
 */
export function prorateTcPurchase(input: {
  packs: number;
  now: Date;
  cycleStartDate: string;
  nextBillingDate: string;
}): TcProration {
  const packs = Math.max(0, Math.floor(input.packs));
  const cycleStart = parseDate(input.cycleStartDate);
  const nextBilling = parseDate(input.nextBillingDate);
  if (nextBilling <= cycleStart) {
    throw new Error('次回引き落とし日はサイクル開始日より後で指定してください');
  }
  const cycleDays = Math.max(1, Math.ceil((nextBilling - cycleStart) / DAY_MS));
  const remainingMs = nextBilling - jstDateMs(input.now);
  const remainingDays = Math.min(
    cycleDays,
    Math.max(0, Math.ceil(remainingMs / DAY_MS)),
  );
  const proratedYen =
    packs === 0
      ? 0
      : Math.ceil((TC_PRICE_YEN_PER_PACK * packs * remainingDays) / cycleDays);
  return {
    packs,
    immediateChargeYen: proratedYen >= SQUARE_MIN_CHARGE_YEN ? proratedYen : 0,
    proratedYen,
    remainingDays,
    cycleDays,
    nextMonthlyPriceYen: combinedMonthlyPriceYen(packs),
  };
}

export interface SquareTcConfig {
  accessToken: string;
  baseUrl: string;
  version: string | null;
}

/** 環境変数から Square 設定を読む。未設定なら null（購入は止める）。 */
export function squareTcConfig(
  env: Record<string, string | undefined> = process.env,
): SquareTcConfig | null {
  const accessToken = env.SQUARE_ACCESS_TOKEN?.trim();
  if (!accessToken) return null;
  const baseUrl = (env.SQUARE_API_BASE_URL?.trim() || 'https://connect.squareup.com')
    .replace(/\/+$/, '');
  if (!baseUrl.startsWith('https://')) return null;
  return { accessToken, baseUrl, version: env.SQUARE_VERSION?.trim() || null };
}

export type SquareFetch = typeof fetch;

async function squareRequest(
  config: SquareTcConfig,
  fetchFn: SquareFetch,
  method: 'GET' | 'POST' | 'PUT',
  path: string,
  body?: unknown,
): Promise<Record<string, unknown>> {
  const res = await fetchFn(`${config.baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      'Content-Type': 'application/json',
      ...(config.version ? { 'Square-Version': config.version } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const errors = Array.isArray(data.errors) ? data.errors : [];
    const detail = errors
      .map((e) =>
        e && typeof e === 'object' && 'detail' in e ? String(e.detail) : '',
      )
      .filter(Boolean)
      .join(' / ');
    throw new Error(`Square API ${method} ${path} が失敗しました (${res.status})${detail ? `: ${detail}` : ''}`);
  }
  return data;
}

/** 日割り分を保存済みカードへその場で課金する（Payments API）。 */
export async function chargeTcProration(
  config: SquareTcConfig,
  input: {
    amountYen: number;
    customerId: string;
    cardId: string;
    idempotencyKey: string;
    note?: string;
  },
  fetchFn: SquareFetch = fetch,
): Promise<{ paymentId: string | null; status: string | null }> {
  if (input.amountYen <= 0) return { paymentId: null, status: 'skipped' };
  const data = await squareRequest(config, fetchFn, 'POST', '/v2/payments', {
    source_id: input.cardId,
    customer_id: input.customerId,
    amount_money: { amount: input.amountYen, currency: 'JPY' },
    idempotency_key: input.idempotencyKey,
    autocomplete: true,
    note: input.note ?? '転送クレジット（TC）追加パック 日割り分',
  });
  const payment =
    data.payment && typeof data.payment === 'object'
      ? (data.payment as Record<string, unknown>)
      : {};
  return {
    paymentId: typeof payment.id === 'string' ? payment.id : null,
    status: typeof payment.status === 'string' ? payment.status : null,
  };
}

/**
 * 本体サブスクの次回請求額を本体+TC合算に変更する
 * （Subscriptions API。STATIC 価格プランで price_override_money が効く）。
 */
export async function updateSubscriptionCombinedPrice(
  config: SquareTcConfig,
  input: { subscriptionId: string; purchasedTcPacks: number },
  fetchFn: SquareFetch = fetch,
): Promise<{ monthlyPriceYen: number }> {
  const monthlyPriceYen = combinedMonthlyPriceYen(input.purchasedTcPacks);
  const current = await squareRequest(
    config,
    fetchFn,
    'GET',
    `/v2/subscriptions/${encodeURIComponent(input.subscriptionId)}`,
  );
  const subscription =
    current.subscription && typeof current.subscription === 'object'
      ? (current.subscription as Record<string, unknown>)
      : {};
  const version =
    typeof subscription.version === 'number' ? subscription.version : undefined;
  await squareRequest(
    config,
    fetchFn,
    'PUT',
    `/v2/subscriptions/${encodeURIComponent(input.subscriptionId)}`,
    {
      subscription: {
        ...(version === undefined ? {} : { version }),
        price_override_money: { amount: monthlyPriceYen, currency: 'JPY' },
      },
    },
  );
  return { monthlyPriceYen };
}
