// lib/custom-domain.ts
// 特設サイトの独自ドメイン申請の純粋ロジック（検証・表示状態・
// ミラー読み取り）。クライアント（コンソール画面）からも import できる
// よう、サーバー専用の依存を持たない。本家への署名付き呼び出しは
// lib/custom-domain-honke.ts（サーバー側専用）。
//
// 契約（本家 PR #107、honke app/api/custom-domains）:
// - 本家がレジストリ customDomains/{hostname} の正本。アプリ側の
//   プロジェクトドキュメントに持つ customDomainHostname /
//   customDomainStatus は表示専用のミラーで、コンソール表示のたびに
//   本家 GET で最新化する。
// - hostname の検証・予約済み判定は本家 lib/custom-domains.ts の
//   ミラー（食い違うと本家が 400 を返すため、同じ規則に揃える）。

/** 本家レジストリでのドメインの状態。 */
export type CustomDomainStatus = 'pending' | 'active' | 'disabled';

/** App Hosting API が要求する DNS レコード（本家 dnsRecords の1件）。 */
export interface CustomDomainDnsRecord {
  domainName: string;
  type: string;
  rdata: string;
  /** 'ADD' = 追加するレコード、'REMOVE' = 削除するレコード */
  requiredAction: 'ADD' | 'REMOVE';
}

/** 本家 GET / POST が返す domain オブジェクト。 */
export interface CustomDomainInfo {
  hostname: string;
  product: string | null;
  siteId: string | null;
  status: CustomDomainStatus | null;
  ownerUid: string | null;
  apiStatus: {
    hostState: string | null;
    ownershipState: string | null;
    certState: string | null;
  } | null;
  dnsRecords: CustomDomainDnsRecord[];
  lastError: string | null;
  lastCheckedAt: string | null;
  verifiedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

// ─── hostname の検証（本家 lib/custom-domains.ts のミラー） ──────────────

const HOSTNAME_LABEL = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

/**
 * ホスト名の正規化（本家 normalizeHostname のミラー）。
 * trim → 小文字化 → ポート除去 → 末尾ドット除去。空になれば null。
 */
export function normalizeHostname(host: string | null | undefined): string | null {
  if (!host) return null;
  let h = host.trim().toLowerCase();
  if (h.startsWith('[')) {
    const end = h.indexOf(']');
    if (end < 0) return null;
    h = h.slice(1, end);
  } else {
    h = h.split(':')[0];
  }
  h = h.replace(/\.$/, '');
  return h.length > 0 ? h : null;
}

/** 正規化済みホスト名の形式検証（本家 isValidHostname のミラー）。 */
export function isValidHostname(hostname: string): boolean {
  if (hostname.length === 0 || hostname.length > 253) return false;
  if (!hostname.includes('.')) return false;
  return hostname.split('.').every((label) => HOSTNAME_LABEL.test(label));
}

/** 本家自身のホスト（本家 isDefaultHost のミラー）。 */
export function isDefaultHost(hostname: string): boolean {
  return (
    hostname === 'push-taro.com' ||
    hostname === 'www.push-taro.com' ||
    hostname.endsWith('.hosted.app') ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '127.0.0.1' ||
    hostname === '::1'
  );
}

/** 申請できないホスト名（本家 isReservedHostname のミラー）。 */
export function isReservedHostname(hostname: string): boolean {
  if (isDefaultHost(hostname)) return true;
  if (hostname === 'push-taro.com') return true;
  if (hostname.endsWith('.push-taro.com')) return true;
  return false;
}

export type CustomDomainValidation =
  | { ok: true; hostname: string }
  | { ok: false; reason: 'invalid' | 'reserved' };

/** 主催者の入力を検証する（正規化 → 形式 → 予約済みの順）。 */
export function validateCustomDomainInput(
  raw: unknown,
): CustomDomainValidation {
  if (typeof raw !== 'string') return { ok: false, reason: 'invalid' };
  const hostname = normalizeHostname(raw);
  if (!hostname || !isValidHostname(hostname)) {
    return { ok: false, reason: 'invalid' };
  }
  if (isReservedHostname(hostname)) return { ok: false, reason: 'reserved' };
  return { ok: true, hostname };
}

// ─── 表示状態への対応付け ────────────────────────────────────────────────

/** コンソールの表示状態。 */
export type CustomDomainDisplayState =
  | 'applying' // 申請中（DNS 案内がまだ無い）
  | 'dns' // DNS 設定待ち（dnsRecords の案内あり）
  | 'active' // 接続完了
  | 'error' // エラー（lastError あり）
  | 'disabled'; // 解除済み

/**
 * 本家の domain オブジェクトを表示状態に対応付ける。
 * active は lastError が残っていても接続完了を優先し、それ以外は
 * エラーを DNS 設定待ち・申請中より先に出す。
 */
export function customDomainDisplayState(
  domain: Pick<CustomDomainInfo, 'status' | 'dnsRecords' | 'lastError'>,
): CustomDomainDisplayState {
  if (domain.status === 'disabled') return 'disabled';
  if (domain.status === 'active') return 'active';
  if (domain.lastError) return 'error';
  if (domain.status === 'pending' && domain.dnsRecords.length > 0) {
    return 'dns';
  }
  return 'applying';
}

/** ミラー（ステータス文字列だけ）から表示状態を引く（本家未達時の表示用）。 */
export function customDomainDisplayStateFromMirror(
  status: CustomDomainStatus | null,
): CustomDomainDisplayState | null {
  if (status === 'active') return 'active';
  if (status === 'disabled') return 'disabled';
  if (status === 'pending') return 'applying';
  return null;
}

// ─── プロジェクトドキュメントのミラー項目の読み取り ─────────────────────

/** ミラー用ホスト名の防御的な読み取り（不正値は null）。 */
export function parseCustomDomainHostname(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const hostname = normalizeHostname(value);
  return hostname && isValidHostname(hostname) ? hostname : null;
}

/** ミラー用ステータスの防御的な読み取り（不正値は null）。 */
export function parseCustomDomainStatus(value: unknown): CustomDomainStatus | null {
  return value === 'pending' || value === 'active' || value === 'disabled'
    ? value
    : null;
}
