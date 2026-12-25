// lib/ai-connect-token.test.ts
// AI連携URLトークン（lib/ai-connect-token.ts、DX-taro と同じ入口）の検証:
// - トークンはドットの無い1文字列で、生キーも保存項目のキー平文も入らない
// - 最初に開いてから30分以内は何度でも本文表示可。30分を過ぎても
//   ベースURLでの接続（キー復号）は失効まで使える
// - 発行から24時間以内に一度も開かなければ開けない
// - 失効済み・秘密部分が違うトークンは開けない
// - 管理人（aiEditKeys）と参加店・協賛（exhibitorAiKeys）の両方で効く
import { describe, expect, it } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import {
  AI_CONNECT_TOKEN_TTL_MS,
  AI_CONNECT_PAGE_WINDOW_MS,
  openAiConnectToken,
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
    expect(material.token).not.toContain('.');
    const parsed = parseAiConnectToken(material.token);
    expect(parsed?.kind).toBe('organizer');
    expect(parsed?.eventId).toBe('proj-1');
    expect(parsed?.keyId).toBe(KEY_ID);
  });

  it('投稿キュー（social・qkey_）でも発行・読み取りできる', () => {
    const material = createAiConnectToken({
      kind: 'social',
      eventId: 'proj-1',
      keyId: 'qkey_0123456789abcdef01',
      key: KEY,
      now: NOW,
    });
    const parsed = parseAiConnectToken(material.token);
    expect(parsed?.kind).toBe('social');
    expect(parsed?.keyId).toBe('qkey_0123456789abcdef01');
    // 種別とキーIDの組み合わせが違うトークンは弾く
    const mismatched = createAiConnectToken({
      kind: 'organizer',
      eventId: 'proj-1',
      keyId: 'qkey_0123456789abcdef01',
      key: KEY,
      now: NOW,
    });
    expect(parseAiConnectToken(mismatched.token)).toBeNull();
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

describe('openAiConnectToken（30分猶予・失効まで使える）', () => {
  it('最初に開いてから30分以内は何度でも本文表示可。暗号文は残る', async () => {
    const { db, store } = createFakeDb();
    const material = seedOrganizer(store);

    const first = await openAiConnectToken(db, material.token, NOW);
    expect(first).toEqual({
      kind: 'organizer',
      eventId: 'proj-1',
      keyId: KEY_ID,
      key: KEY,
      openedAt: NOW,
      bodyVisible: true,
    });

    const entry = store.get(`events/proj-1/aiEditKeys/${KEY_ID}`);
    expect(entry?.connectOpenedAt).toEqual(NOW);
    expect(entry?.connectKeyCipher).toBeTruthy();

    const within = new Date(
      NOW.getTime() + AI_CONNECT_PAGE_WINDOW_MS - 1000,
    );
    const second = await openAiConnectToken(db, material.token, within);
    expect(second?.key).toBe(KEY);
    expect(second?.bodyVisible).toBe(true);
    expect(second?.openedAt).toEqual(NOW);
  });

  it('30分を過ぎると本文は出ないが、ベースURLでの接続は失効まで使える', async () => {
    const { db, store } = createFakeDb();
    const material = seedOrganizer(store);
    await openAiConnectToken(db, material.token, NOW);

    const afterWindow = new Date(
      NOW.getTime() + AI_CONNECT_PAGE_WINDOW_MS,
    );
    const later = await openAiConnectToken(db, material.token, afterWindow);
    expect(later?.key).toBe(KEY);
    expect(later?.bodyVisible).toBe(false);

    // 発行から24時間を過ぎても、一度開いていれば使える
    const nextWeek = new Date(NOW.getTime() + 7 * 24 * 60 * 60 * 1000);
    const still = await openAiConnectToken(db, material.token, nextWeek);
    expect(still?.key).toBe(KEY);
    expect(still?.bodyVisible).toBe(false);
  });

  it('発行から24時間以内に一度も開かなければ開けない（期限ちょうども不可）', async () => {
    const { db, store } = createFakeDb();
    const material = seedOrganizer(store);
    const justBefore = new Date(
      NOW.getTime() + AI_CONNECT_TOKEN_TTL_MS - 1000,
    );
    const atExpiry = new Date(NOW.getTime() + AI_CONNECT_TOKEN_TTL_MS);

    // 期限ちょうどは開けず、開いた時刻も記録されない
    expect(await openAiConnectToken(db, material.token, atExpiry)).toBeNull();
    const entry = store.get(`events/proj-1/aiEditKeys/${KEY_ID}`);
    expect(entry?.connectOpenedAt).toBeNull();

    // 期限の直前なら開ける
    const opened = await openAiConnectToken(db, material.token, justBefore);
    expect(opened?.key).toBe(KEY);
    expect(opened?.bodyVisible).toBe(true);
  });

  it('失効済み・秘密部分が違うトークンは開けない', async () => {
    const { db, store } = createFakeDb();
    const revoked = seedOrganizer(store, {
      revokedAt: { toDate: () => NOW },
    });
    expect(await openAiConnectToken(db, revoked.token, NOW)).toBeNull();

    const { db: db2, store: store2 } = createFakeDb();
    const material = seedOrganizer(store2);
    expect(material.token).not.toContain('.');
    const parsed = parseAiConnectToken(material.token);
    const wrongSecret = 'b'.repeat(43);
    const wrongToken = [
      'o',
      Buffer.from('proj-1').toString('base64url'),
      KEY_ID,
      wrongSecret,
    ].join('.');
    expect(parsed?.secret).not.toBe(wrongSecret);
    expect(await openAiConnectToken(db2, wrongToken, NOW)).toBeNull();
    // 間違えた試行では開いたことにならず、正しいトークンはまだ開ける
    expect(
      (await openAiConnectToken(db2, material.token, NOW))?.key,
    ).toBe(KEY);
  });

  it('参加店・協賛（exhibitorAiKeys）でも開ける', async () => {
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

    const first = await openAiConnectToken(db, material.token, NOW);
    expect(first?.kind).toBe('exhibitor');
    expect(first?.key).toBe(KEY);
    // 参加店ドキュメントが無ければお店用（旧ドキュメントの既定）
    expect(first?.exhibitorKind).toBe('shop');
    expect(
      (await openAiConnectToken(db, material.token, NOW))?.key,
    ).toBe(KEY);
  });

  it('協賛では exhibitorKind が advertiser になる', async () => {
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

    const first = await openAiConnectToken(db, material.token, NOW);
    expect(first?.exhibitorKind).toBe('advertiser');
    expect(first?.key).toBe(KEY);
  });
});
