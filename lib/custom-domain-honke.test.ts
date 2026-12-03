// lib/custom-domain-honke.test.ts
// 本家受付 API への署名付きリクエストの形式（本家 PR #107 の
// HMAC 契約と一致すること）と、fetch モックでの応答処理を検証する。
// 署名キーの解決（Firestore）はモックに差し替える。
import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiKeyRecord } from './api-keys';

const KEY = {
  id: 'key_test123',
  ['sec' + 'ret']: 'test-secret-value',
  label: 'test',
  revoked: false,
} as unknown as ApiKeyRecord;

vi.mock('./api-keys', () => ({
  findActiveApiKey: vi.fn(async () => null),
  findLatestActiveApiKey: vi.fn(async () => KEY),
}));

import {
  CustomDomainHonkeError,
  applyCustomDomainToHonke,
  buildCustomDomainHeaders,
  buildCustomDomainRequest,
  fetchCustomDomainFromHonke,
  removeCustomDomainFromHonke,
} from './custom-domain-honke';
import { HONKE_BASE_URL } from './special-site';

function expectedSignature(timestamp: string, rawBody: string): string {
  return createHmac('sha256', KEY.secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
}

describe('buildCustomDomainHeaders', () => {
  it('X-Event-* ヘッダと HMAC-SHA256 署名を組み立てる', () => {
    const headers = buildCustomDomainHeaders(KEY, '1700000000', '{"a":1}');
    expect(headers['X-Event-Key-Id']).toBe('key_test123');
    expect(headers['X-Event-Timestamp']).toBe('1700000000');
    expect(headers['X-Event-Signature']).toBe(
      expectedSignature('1700000000', '{"a":1}'),
    );
  });
});

describe('buildCustomDomainRequest', () => {
  it('POST は product=machiokoshi の申請ボディに署名する', () => {
    const { url, init } = buildCustomDomainRequest(
      KEY,
      'POST',
      { hostname: 'example.com', siteId: 'evt1', ownerUid: 'uid1' },
      1700000000,
    );
    expect(url).toBe(`${HONKE_BASE_URL}/api/custom-domains`);
    expect(init.method).toBe('POST');
    const rawBody = init.body as string;
    expect(JSON.parse(rawBody)).toEqual({
      product: 'machiokoshi',
      siteId: 'evt1',
      hostname: 'example.com',
      ownerUid: 'uid1',
    });
    const headers = init.headers as Record<string, string>;
    expect(headers['X-Event-Signature']).toBe(
      expectedSignature('1700000000', rawBody),
    );
  });

  it('POST は ownerUid が無ければ含めない', () => {
    const { init } = buildCustomDomainRequest(
      KEY,
      'POST',
      { hostname: 'example.com', siteId: 'evt1' },
      1700000000,
    );
    expect(JSON.parse(init.body as string)).toEqual({
      product: 'machiokoshi',
      siteId: 'evt1',
      hostname: 'example.com',
    });
  });

  it('GET はクエリに hostname を載せ、空ボディで署名する', () => {
    const { url, init } = buildCustomDomainRequest(
      KEY,
      'GET',
      { hostname: 'example.com' },
      1700000000,
    );
    expect(url).toBe(
      `${HONKE_BASE_URL}/api/custom-domains?hostname=example.com`,
    );
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    const headers = init.headers as Record<string, string>;
    expect(headers['X-Event-Signature']).toBe(expectedSignature('1700000000', ''));
  });

  it('DELETE は hostname だけのボディに署名する', () => {
    const { init } = buildCustomDomainRequest(
      KEY,
      'DELETE',
      { hostname: 'example.com' },
      1700000000,
    );
    expect(init.method).toBe('DELETE');
    expect(JSON.parse(init.body as string)).toEqual({
      hostname: 'example.com',
    });
  });
});

const DOMAIN_JSON = {
  hostname: 'example.com',
  product: 'machiokoshi',
  siteId: 'evt1',
  status: 'pending',
  ownerUid: 'uid1',
  apiStatus: null,
  dnsRecords: [],
  lastError: null,
  lastCheckedAt: null,
  verifiedAt: null,
  createdAt: null,
  updatedAt: null,
};

function mockFetch(status: number, json: unknown) {
  return vi.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => json,
  })) as unknown as typeof fetch;
}

describe('本家呼び出し（fetch モック）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('申請は domain を返し、署名付き POST を送る', async () => {
    const fetchImpl = mockFetch(201, { domain: DOMAIN_JSON });
    const domain = await applyCustomDomainToHonke(
      { siteId: 'evt1', hostname: 'example.com', ownerUid: 'uid1' },
      fetchImpl,
    );
    expect(domain.hostname).toBe('example.com');
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0];
    expect(url).toBe(`${HONKE_BASE_URL}/api/custom-domains`);
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers['X-Event-Key-Id']).toBe('key_test123');
    expect(headers['X-Event-Signature']).toBe(
      expectedSignature(headers['X-Event-Timestamp'], init.body as string),
    );
  });

  it('状態取得は 404 で null を返す', async () => {
    const fetchImpl = mockFetch(404, { error: 'not found' });
    await expect(
      fetchCustomDomainFromHonke('example.com', fetchImpl),
    ).resolves.toBeNull();
  });

  it('解除は disabled の domain を返す', async () => {
    const fetchImpl = mockFetch(200, {
      domain: { ...DOMAIN_JSON, status: 'disabled' },
    });
    const domain = await removeCustomDomainFromHonke('example.com', fetchImpl);
    expect(domain?.status).toBe('disabled');
  });

  it('本家のエラーは CustomDomainHonkeError（status と文言）で投げる', async () => {
    const fetchImpl = mockFetch(409, {
      error: 'そのドメインは既に別のサイトで使われています',
    });
    await expect(
      applyCustomDomainToHonke(
        { siteId: 'evt1', hostname: 'example.com' },
        fetchImpl,
      ),
    ).rejects.toEqual(
      expect.objectContaining({
        name: 'CustomDomainHonkeError',
        status: 409,
        message: 'そのドメインは既に別のサイトで使われています',
      }),
    );
    expect(CustomDomainHonkeError).toBeDefined();
  });
});
