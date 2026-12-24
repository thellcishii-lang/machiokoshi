// lib/ai-connect-token.test.ts
// AI連携URLの1回限りトークン（lib/ai-connect-token.ts）の検証:
// - トークンに生キーは入らず、保存項目にもキー平文は入らない
// - 最初の消費だけ成功してキーが復号され、2回目は開けない
// - 発行から24時間を過ぎたら開けない
// - 失効済み・秘密部分が違うトークンは開けない
// - 管理人（aiEditKeys）と参加店・協賛（exhibitorAiKeys）の両方で効く
import { describe, expect, it } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import {
  AI_CONNECT_TOKEN_TTL_MS,
  consumeAiConnectToken,
  createAiConnectToken,
  parseAiConnectToken,
} from './ai-connect-token';

// ---- フェイク Firestore（doc 参照とトランザクションだけ） ----

function createFakeDb() {
  const store = new Map<string, Record<string, unknown>>();

  function docRef(path: string) {
    return {
      id: path.split('/').pop() ?? path,
      path,
      get: async () => {
        const data = store.get(path);
        return {
          exists: Boolean(data),
          id: path.split('/').pop() ?? path,
          data: () => (data ? { ...data } : undefined),
        };
      },
      collection: (name: string) => collectionRef(`${path}/${name}`),
    };
  }
  function collectionRef(path: string) {
    return {
      doc: (id: string) => docRef(`${path}/${id}`),
    };
  }
  type DocRef = ReturnType<typeof docRef>;
  const db = {
    collection: (name: string) => collectionRef(name),
    runTransaction: async (
      updateFunction: (transaction: {
        get: (ref: DocRef) => Promise<unknown>;
        update: (ref: DocRef, data: Record<string, unknown>) => void;
      }) => Promise<unknown>,
    ) => {
      const pending: Array<() => void> = [];
      const transaction = {
        get: (ref: DocRef) => ref.get(),
        update: (ref: DocRef, data: Record<string, unknown>) => {
          pending.push(() => {
            const existing = store.get(ref.path) ?? {};
            store.set(ref.path, { ...existing, ...data });
          });
        },
      };
      const result = await updateFunction(transaction);
      for (const apply of pending) apply();
      return result;
    },
  };
  return { db: db as unknown as Firestore, store };
}

const NOW = new Date('2026-12-24T03:00:00Z');
const KEY = 'test-ai-key-plaintext-0123456789';
const KEY_ID = 'aikey_0123456789abcdef01';

function seedOrganizer(
  store: Map<string, Record<string, unknown>>,
  overrides: Record<string, unknown> = {},
) {
  const material = createAiConnectToken({
    kind: 'organizer',
    eventId: 'proj-1',
    keyId: KEY_ID,
    key: KEY,
    now: NOW,
  });
  store.set(`events/proj-1/aiEditKeys/${KEY_ID}`, {
    label: '自宅のClaude',
    revokedAt: null,
    ...material.fields,
    ...overrides,
  });
  return material;
}

describe('createAiConnectToken / parseAiConnectToken', () => {
  it('トークンにも保存項目にもキー平文は入らず、期限は24時間後', () => {
    const material = createAiConnectToken({
      kind: 'organizer',
      eventId: 'proj-1',
      keyId: KEY_ID,
      key: KEY,
      now: NOW,
    });
    expect(material.token).not.toContain(KEY);
    expect(JSON.stringify(material.fields)).not.toContain(KEY);
    expect(material.fields.connectExpiresAt.getTime()).toBe(
      NOW.getTime() + AI_CONNECT_TOKEN_TTL_MS,
    );
    expect(material.expiresAt).toBe(
      new Date(NOW.getTime() + AI_CONNECT_TOKEN_TTL_MS).toISOString(),
    );
    const parsed = parseAiConnectToken(material.token);
    expect(parsed?.kind).toBe('organizer');
    expect(parsed?.eventId).toBe('proj-1');
    expect(parsed?.keyId).toBe(KEY_ID);
  });

  it('形から外れるトークン（旧形式の生キー含む）は弾く', () => {
    expect(parseAiConnectToken(KEY)).toBeNull();
    expect(parseAiConnectToken('')).toBeNull();
    expect(parseAiConnectToken(null)).toBeNull();
    expect(parseAiConnectToken('o.proj-1.aikey_1.short')).toBeNull();
    expect(
      parseAiConnectToken(`x.${Buffer.from('proj-1').toString('base64url')}.${KEY_ID}.${'a'.repeat(43)}`),
    ).toBeNull();
  });
});

describe('consumeAiConnectToken（1回だけ開ける）', () => {
  it('最初の消費だけ成功し、2回目は開けない。暗号文は消える', async () => {
    const { db, store } = createFakeDb();
    const material = seedOrganizer(store);

    const first = await consumeAiConnectToken(db, material.token, NOW);
    expect(first).toEqual({
      kind: 'organizer',
      eventId: 'proj-1',
      keyId: KEY_ID,
      key: KEY,
    });

    const entry = store.get(`events/proj-1/aiEditKeys/${KEY_ID}`);
    expect(entry?.connectConsumedAt).toEqual(NOW);
    expect(entry?.connectKeyCipher).toBeNull();

    const second = await consumeAiConnectToken(db, material.token, NOW);
    expect(second).toBeNull();
  });

  it('発行から24時間を過ぎたら開けない（期限ちょうども不可）', async () => {
    const { db, store } = createFakeDb();
    const material = seedOrganizer(store);
    const justBefore = new Date(
      NOW.getTime() + AI_CONNECT_TOKEN_TTL_MS - 1000,
    );
    const atExpiry = new Date(NOW.getTime() + AI_CONNECT_TOKEN_TTL_MS);

    // 期限ちょうどは開けず、消費もされない
    expect(await consumeAiConnectToken(db, material.token, atExpiry)).toBeNull();
    const entry = store.get(`events/proj-1/aiEditKeys/${KEY_ID}`);
    expect(entry?.connectConsumedAt).toBeNull();

    // 期限の直前なら開ける
    const consumed = await consumeAiConnectToken(
      db,
      material.token,
      justBefore,
    );
    expect(consumed?.key).toBe(KEY);
  });

  it('失効済み・秘密部分が違うトークンは開けない', async () => {
    const { db, store } = createFakeDb();
    const revoked = seedOrganizer(store, {
      revokedAt: { toDate: () => NOW },
    });
    expect(await consumeAiConnectToken(db, revoked.token, NOW)).toBeNull();

    const { db: db2, store: store2 } = createFakeDb();
    const material = seedOrganizer(store2);
    const parsed = parseAiConnectToken(material.token);
    const wrongSecret = 'b'.repeat(43);
    const wrongToken = [
      'o',
      Buffer.from('proj-1').toString('base64url'),
      KEY_ID,
      wrongSecret,
    ].join('.');
    expect(parsed?.secret).not.toBe(wrongSecret);
    expect(await consumeAiConnectToken(db2, wrongToken, NOW)).toBeNull();
    // 間違えた試行では消費されず、正しいトークンはまだ開ける
    expect(
      (await consumeAiConnectToken(db2, material.token, NOW))?.key,
    ).toBe(KEY);
  });

  it('参加店・協賛（exhibitorAiKeys）でも1回だけ開ける', async () => {
    const { db, store } = createFakeDb();
    const material = createAiConnectToken({
      kind: 'exhibitor',
      eventId: 'proj-1',
      keyId: KEY_ID,
      key: KEY,
      now: NOW,
    });
    store.set(`events/proj-1/exhibitorAiKeys/${KEY_ID}`, {
      exhibitorId: 'shop-1',
      label: '自分のAI',
      revokedAt: null,
      ...material.fields,
    });

    const first = await consumeAiConnectToken(db, material.token, NOW);
    expect(first?.kind).toBe('exhibitor');
    expect(first?.key).toBe(KEY);
    // 参加店ドキュメントが無ければお店用（旧ドキュメントの既定）
    expect(first?.exhibitorKind).toBe('shop');
    expect(await consumeAiConnectToken(db, material.token, NOW)).toBeNull();
  });

  it('協賛の消費では exhibitorKind が advertiser になる', async () => {
    const { db, store } = createFakeDb();
    const material = createAiConnectToken({
      kind: 'exhibitor',
      eventId: 'proj-1',
      keyId: KEY_ID,
      key: KEY,
      now: NOW,
    });
    store.set(`events/proj-1/exhibitorAiKeys/${KEY_ID}`, {
      exhibitorId: 'ad-1',
      label: '自分のAI',
      revokedAt: null,
      ...material.fields,
    });
    store.set('events/proj-1/exhibitors/ad-1', { kind: 'advertiser' });

    const first = await consumeAiConnectToken(db, material.token, NOW);
    expect(first?.exhibitorKind).toBe('advertiser');
    expect(first?.key).toBe(KEY);
  });
});
