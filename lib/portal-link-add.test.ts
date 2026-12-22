// lib/portal-link-add.test.ts
// 1タップ追加の同期規則の検証:
// - 未追加の人は自動同期（登録・画面表示）ではタイルを送らない
// - 明示追加（addParticipationToPortal）で初めて送り、成功後に
//   portalAddedAt とタイル控えを残す
// - 追加済み（控えあり）の人は従来どおり自動でバッジ同期する
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  const store = new Map<string, Record<string, any>>();
  function mergeInto(path: string, data: Record<string, any>) {
    const current = { ...(store.get(path) ?? {}) };
    for (const [key, value] of Object.entries(data)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        current[key] = { ...(current[key] ?? {}), ...value };
      } else {
        current[key] = value;
      }
    }
    store.set(path, current);
  }
  function makeDocRef(path: string): any {
    return {
      id: path.split('/').pop(),
      get: async () => ({
        exists: store.has(path),
        data: () => store.get(path),
      }),
      update: async (data: Record<string, any>) => mergeInto(path, data),
      set: async (data: Record<string, any>) => mergeInto(path, data),
      collection: (name: string) => ({
        doc: (id: string) => makeDocRef(`${path}/${name}/${id}`),
      }),
    };
  }
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => makeDocRef(`${name}/${id}`),
    }),
  };
  return { store, db };
});

vi.mock('./firebase-admin', () => ({
  db: fake.db,
  authAdmin: {},
}));
vi.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    serverTimestamp: () => 'server-ts',
    delete: () => undefined,
  },
}));
vi.mock('./event', () => ({
  EVENT_SUBCOLLECTIONS: { subscribers: 'subscribers', members: 'members' },
  jstDateString: () => '2026-12-22',
}));
vi.mock('./app-origin', () => ({
  resolveAppOrigin: () => 'https://example.com',
}));
vi.mock('./portal', () => ({
  buildPortalTile: async (eventId: string, memberId: string) =>
    fake.store.has(`events/${eventId}/subscribers/${memberId}`)
      ? {
          eventId,
          name: '神楽カレープロジェクト',
          iconUrl: '',
          themeColor: '#b45309',
          url: `/e/${eventId}`,
          unreadCount: 0,
          couponCount: 0,
          muted: false,
        }
      : null,
}));

const {
  addParticipationToPortal,
  getPortalAddedState,
  syncUnifiedPortalTile,
} = await import('./portal-link');

const SUB_PATH = 'events/event-1/subscribers/member-1';
const SNAP_PATH = 'portalLinkSnapshots/member-1';
const fetchFn = vi.fn(async () => ({ ok: true, status: 200 }));

beforeEach(() => {
  fake.store.clear();
  fetchFn.mockClear();
  fetchFn.mockResolvedValue({ ok: true, status: 200 });
  process.env.PORTAL_LINK_SECRET = 'test-secret';
  vi.stubGlobal('fetch', fetchFn);
});

afterEach(() => {
  delete process.env.PORTAL_LINK_SECRET;
  vi.unstubAllGlobals();
});

describe('1タップ追加の同期規則', () => {
  it('未追加の人は自動同期ではタイルを送らない', async () => {
    fake.store.set(SUB_PATH, { lang: 'ja' });
    await expect(
      syncUnifiedPortalTile('event-1', 'member-1', { force: true }),
    ).resolves.toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
    await expect(getPortalAddedState('event-1', 'member-1')).resolves.toEqual({
      registered: true,
      added: false,
    });
  });

  it('明示追加でタイルを送り、成功後に追加済みの控えを残す', async () => {
    fake.store.set(SUB_PATH, { lang: 'ja' });
    await expect(addParticipationToPortal('event-1', 'member-1')).resolves.toBe(
      'added',
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('https://push-taro.com/api/portal/link');
    expect(JSON.parse(init.body as string)).toMatchObject({
      action: 'upsert',
      product: 'machiokoshi',
      identityKey: 'member-1',
      destination: { destinationId: 'event-1', name: '神楽カレープロジェクト' },
    });
    expect(typeof fake.store.get(SUB_PATH)?.portalAddedAt).toBe('string');
    expect(fake.store.get(SNAP_PATH)?.tiles?.['event-1']).toMatchObject({
      syncedDate: '2026-12-22',
    });
    await expect(getPortalAddedState('event-1', 'member-1')).resolves.toEqual({
      registered: true,
      added: true,
    });
  });

  it('追加済み（自動同期時代の控え）の人は自動でバッジ同期し、明示追加は already-added', async () => {
    fake.store.set(SUB_PATH, { lang: 'ja' });
    fake.store.set(SNAP_PATH, {
      tiles: {
        'event-1': {
          name: '神楽カレープロジェクト',
          iconUrl: '',
          themeColor: '#b45309',
          url: 'https://example.com/e/event-1',
          unreadCount: 0,
          couponCount: 0,
          syncedDate: '2026-12-21',
        },
      },
    });
    await expect(syncUnifiedPortalTile('event-1', 'member-1')).resolves.toBe(
      true,
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await expect(addParticipationToPortal('event-1', 'member-1')).resolves.toBe(
      'already-added',
    );
  });

  it('未登録（購読者レコードなし）は追加できない', async () => {
    await expect(addParticipationToPortal('event-1', 'member-1')).resolves.toBe(
      'not-registered',
    );
    expect(fetchFn).not.toHaveBeenCalled();
    await expect(getPortalAddedState('event-1', 'member-1')).resolves.toEqual({
      registered: false,
      added: false,
    });
  });

  it('送信に失敗したら追加済みの控えを付けない', async () => {
    fake.store.set(SUB_PATH, { lang: 'ja' });
    fetchFn.mockResolvedValueOnce({ ok: false, status: 500 });
    await expect(addParticipationToPortal('event-1', 'member-1')).resolves.toBe(
      'failed',
    );
    expect(fake.store.get(SUB_PATH)?.portalAddedAt).toBeUndefined();
    await expect(getPortalAddedState('event-1', 'member-1')).resolves.toEqual({
      registered: true,
      added: false,
    });
  });
});
