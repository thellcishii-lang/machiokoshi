// app/api/events/[eventId]/notifications/off/route.test.ts
// 通知オフ API の検証: 認証必須、オフで全トークンが空になり
// pushOptOut が立つこと。
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  subscribers: new Map<string, Record<string, unknown>>(),
  verifyIdToken: vi.fn(),
  getEvent: vi.fn(),
  findOrganizerByOwnerUid: vi.fn(),
  unsubscribeFromTopic: vi.fn(async (_tokens: string[], _topic: string) => ({})),
  setPortalEventMuted: vi.fn(async () => {}),
}));

vi.mock('@/lib/firebase-admin', () => ({
  db: {
    collection: (_name: string) => ({
      doc: (_eventId: string) => ({
        collection: (_sub: string) => ({
          doc: (id: string) => ({
            get: async () => {
              const data = mocks.subscribers.get(id);
              return { exists: Boolean(data), id, data: () => data };
            },
            update: async (patch: Record<string, unknown>) => {
              const current = mocks.subscribers.get(id);
              if (current) Object.assign(current, patch);
            },
            set: async (
              data: Record<string, unknown>,
              options?: { merge?: boolean },
            ) => {
              const current = options?.merge
                ? mocks.subscribers.get(id)
                : undefined;
              mocks.subscribers.set(id, { ...current, ...data });
            },
          }),
        }),
      }),
    }),
  },
  messaging: {
    subscribeToTopic: vi.fn(async () => ({})),
    unsubscribeFromTopic: mocks.unsubscribeFromTopic,
  },
  authAdmin: { verifyIdToken: mocks.verifyIdToken },
}));

vi.mock('firebase-admin/firestore', () => ({
  FieldValue: { serverTimestamp: () => null, delete: () => null },
}));

vi.mock('@/lib/event-store', () => ({
  getEvent: mocks.getEvent,
}));
vi.mock('@/lib/organizers', () => ({
  findOrganizerByOwnerUid: mocks.findOrganizerByOwnerUid,
}));
vi.mock('@/lib/portal', () => ({
  isPortalEventMuted: vi.fn(async () => false),
  recordPortalMembership: vi.fn(async () => {}),
  setPortalEventMuted: mocks.setPortalEventMuted,
}));

const { POST } = await import('./route');
const { memberIdForDevice } = await import('@/lib/event-coupon');

const EVENT_ID = 'event-1';
const MEMBER_ID = memberIdForDevice('device-1');

function request(token?: string) {
  return new Request(
    `http://localhost/api/events/${EVENT_ID}/notifications/off`,
    {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    },
  );
}

function params(eventId: string = EVENT_ID) {
  return { params: Promise.resolve({ eventId }) };
}

beforeEach(() => {
  mocks.subscribers.clear();
  mocks.verifyIdToken.mockReset();
  mocks.verifyIdToken.mockResolvedValue({ uid: 'device-1' });
  mocks.getEvent.mockReset();
  mocks.getEvent.mockResolvedValue({
    id: EVENT_ID,
    ownerUid: 'owner-1',
    status: 'live',
    defaultLocale: 'ja',
  });
  mocks.findOrganizerByOwnerUid.mockReset();
  mocks.findOrganizerByOwnerUid.mockResolvedValue(null);
  mocks.unsubscribeFromTopic.mockClear();
  mocks.setPortalEventMuted.mockClear();
});

describe('通知オフ API', () => {
  it('認証が無ければ 401', async () => {
    const res = await POST(request(), params());
    expect(res.status).toBe(401);
  });

  it('オフにすると全トークンが空になり pushOptOut が立つ', async () => {
    mocks.subscribers.set(MEMBER_ID, {
      memberId: MEMBER_ID,
      fcmToken: 'token-2',
      fcmTokens: ['token-1', 'token-2'],
      lang: 'ja',
    });
    const res = await POST(request('valid-token'), params());
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true, pushEnabled: false });
    expect(mocks.unsubscribeFromTopic).toHaveBeenCalled();
    const unsubscribed = mocks.unsubscribeFromTopic.mock.calls[0][0];
    expect(unsubscribed).toEqual(['token-1', 'token-2']);
    expect(mocks.subscribers.get(MEMBER_ID)?.fcmTokens).toEqual([]);
    expect(mocks.subscribers.get(MEMBER_ID)?.fcmToken).toBe('');
    expect(mocks.subscribers.get(MEMBER_ID)?.pushOptOut).toBe(true);
    // ポータルのミュート仕組みにもオフが記録される
    expect(mocks.setPortalEventMuted).toHaveBeenCalledWith(
      MEMBER_ID,
      EVENT_ID,
      true,
    );
  });

  it('イベントが無ければ認証で弾かれる（401）', async () => {
    // 町おこしの memberIdFromRequest はイベントが引けない場合に従来方式
    // （電話番号）に倒れるため、端末トークンでは 401 になる
    mocks.getEvent.mockResolvedValue(null);
    const res = await POST(request('valid-token'), params());
    expect(res.status).toBe(401);
  });
});
