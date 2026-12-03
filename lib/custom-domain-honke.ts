// lib/custom-domain-honke.ts
// 特設サイトの独自ドメイン申請: 本家受付 API への署名付き呼び出し
// （サーバー側専用）。純粋ロジックは lib/custom-domain.ts。
//
// 契約（本家 PR #107、honke app/api/custom-domains）:
// - POST   { product: 'machiokoshi', siteId, hostname, ownerUid? }
//          → { domain }（新規 201 / 既存 200。別サイト登録済みは 409）
// - GET    ?hostname= → { domain }（他商品のドメインは 404）
// - DELETE { hostname } → { ok, hostname, status: 'disabled', apiDeleted }
// - 認証はプロビジョニングと同一方式（lib/hmac.ts: HMAC-SHA256(hex) over
//   `${timestamp}.${rawBody}`、ヘッダ X-Event-Key-Id / X-Event-Timestamp /
//   X-Event-Signature、GET は rawBody='' で署名）。鍵はこのアプリが発行
//   した連携APIキー（lib/api-keys.ts）を SMS 消費報告と共用する。
//   本家側は env MACHIOKOSHI_PROVISIONING_KEY_ID /
//   MACHIOKOSHI_PROVISIONING_SECRET でこのキーを保持して照合する。
import { computeSignature } from './hmac';
import {
  findActiveApiKey,
  findLatestActiveApiKey,
  type ApiKeyRecord,
} from './api-keys';
import { HONKE_BASE_URL } from './special-site';
import type { CustomDomainInfo } from './custom-domain';

/**
 * 独自ドメイン申請の署名に使う連携APIキー。
 * 環境変数 HONKE_CUSTOM_DOMAIN_KEY_ID でキーIDを指定できればそれを使い、
 * 無ければ SMS 消費報告と同じ指定（HONKE_SMS_REPORT_KEY_ID）、
 * それも無ければ有効なキーのうち最も新しいものを使う（本家は通常、
 * 最新の発行キーを保持して検証するため）。
 */
export async function resolveCustomDomainSigningKey(
  env: Record<string, string | undefined> = process.env,
): Promise<ApiKeyRecord | null> {
  const specified = env.HONKE_CUSTOM_DOMAIN_KEY_ID ?? env.HONKE_SMS_REPORT_KEY_ID;
  if (specified) {
    const key = await findActiveApiKey(specified);
    if (key) return key;
  }
  return findLatestActiveApiKey();
}

/** 署名ヘッダ（純粋関数）。GET は rawBody='' で署名する。 */
export function buildCustomDomainHeaders(
  key: ApiKeyRecord,
  timestamp: string,
  rawBody: string,
): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'X-Event-Key-Id': key.id,
    'X-Event-Timestamp': timestamp,
    'X-Event-Signature': computeSignature(key.secret, timestamp, rawBody),
  };
}

export interface CustomDomainRequest {
  url: string;
  init: RequestInit;
}

/** 本家受付 API へのリクエスト組み立て（純粋関数）。 */
export function buildCustomDomainRequest(
  key: ApiKeyRecord,
  method: 'POST' | 'GET' | 'DELETE',
  input: { hostname: string; siteId?: string; ownerUid?: string },
  nowSec: number,
): CustomDomainRequest {
  const timestamp = String(nowSec);
  if (method === 'GET') {
    return {
      url: `${HONKE_BASE_URL}/api/custom-domains?hostname=${encodeURIComponent(input.hostname)}`,
      init: {
        method: 'GET',
        headers: buildCustomDomainHeaders(key, timestamp, ''),
      },
    };
  }
  const rawBody =
    method === 'POST'
      ? JSON.stringify({
          product: 'machiokoshi',
          siteId: input.siteId,
          hostname: input.hostname,
          ...(input.ownerUid ? { ownerUid: input.ownerUid } : {}),
        })
      : JSON.stringify({ hostname: input.hostname });
  return {
    url: `${HONKE_BASE_URL}/api/custom-domains`,
    init: {
      method,
      headers: buildCustomDomainHeaders(key, timestamp, rawBody),
      body: rawBody,
    },
  };
}

/** 本家呼び出しの失敗（HTTP ステータスと本家のエラー文を持つ）。 */
export class CustomDomainHonkeError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'CustomDomainHonkeError';
    this.status = status;
  }
}

type FetchImpl = typeof fetch;

async function callHonke(
  method: 'POST' | 'GET' | 'DELETE',
  input: { hostname: string; siteId?: string; ownerUid?: string },
  fetchImpl: FetchImpl,
): Promise<CustomDomainInfo | null> {
  const key = await resolveCustomDomainSigningKey();
  if (!key) {
    throw new CustomDomainHonkeError(
      503,
      '本家との連携キーが未発行のため、独自ドメインを申請できません',
    );
  }
  const { url, init } = buildCustomDomainRequest(
    key,
    method,
    input,
    Math.floor(Date.now() / 1000),
  );
  const res = await fetchImpl(url, init);
  const data = (await res.json().catch(() => ({}))) as {
    domain?: CustomDomainInfo;
    error?: string;
  };
  if (!res.ok) {
    if (method === 'GET' && res.status === 404) return null;
    throw new CustomDomainHonkeError(
      res.status,
      data.error ?? `本家へのリクエストが失敗しました（${res.status}）`,
    );
  }
  return (data.domain as CustomDomainInfo) ?? null;
}

/** 申請（POST）。作成＋本家側の登録開始まで進んだ domain を返す。 */
export async function applyCustomDomainToHonke(
  input: { siteId: string; hostname: string; ownerUid?: string },
  fetchImpl: FetchImpl = fetch,
): Promise<CustomDomainInfo> {
  const domain = await callHonke('POST', input, fetchImpl);
  if (!domain) {
    throw new CustomDomainHonkeError(500, '本家から応答がありませんでした');
  }
  return domain;
}

/** 状態取得（GET）。本家に無ければ null。 */
export async function fetchCustomDomainFromHonke(
  hostname: string,
  fetchImpl: FetchImpl = fetch,
): Promise<CustomDomainInfo | null> {
  return callHonke('GET', { hostname }, fetchImpl);
}

/** 解除（DELETE）。解除後の domain（status: 'disabled'）を返す。 */
export async function removeCustomDomainFromHonke(
  hostname: string,
  fetchImpl: FetchImpl = fetch,
): Promise<CustomDomainInfo | null> {
  return callHonke('DELETE', { hostname }, fetchImpl);
}
