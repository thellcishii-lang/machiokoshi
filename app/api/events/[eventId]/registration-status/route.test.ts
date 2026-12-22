// app/api/events/[eventId]/registration-status/route.test.ts
// 登録状態確認 API を検証する:
// - 購読者レコードがある端末は registered: true
// - 無い端末は registered: false
// - 連携ボタンの飛び先（共通ポータルのセッション発行 URL）も返す
// - 認証が無ければ 401、プロジェクトが無ければ 404
// 認証は実物の memberIdFromRequest（lib/event-member-auth.ts）を通し、
// 端末認証（SMSオフ既定）では匿名認証の uid から memberId が導かれる。
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifyIdToken: vi.fn(),
  getEvent: vi.fn(),
  findOrganizerByOwnerUid: vi.fn(),
  subscriberDoc: vi.fn(),
  subscriberGet: vi.fn(),
  isPortalEventMuted: vi.fn(),
  aliasGet: vi.fn(),
}));

vi.mock('@/lib/firebase-admin', () => ({
  authAdmin: { verifyIdToken: mocks.verifyIdToken },
  getAdminAccessToken: vi.fn(async () => 'access-token'),
  db: {
    collection: () => ({
      doc: (id: string) => ({
        collection: () => ({
          doc: mocks.subscriberDoc,
        }),
        // memberUidAliases/{端末キー} の別名引き（getMemberAlias）
        get: () => mocks.aliasGet(id),
      }),
    }),
  },
}));
vi.mock('@/lib/event-store', () => ({
  getEvent: mocks.getEvent,
}));
vi.mock('@/lib/organizers', () => ({
  findOrganizerByOwnerUid: mocks.findOrganizerByOwnerUid,
}));
vi.mock('@/lib/portal', () => ({
  isPortalEventMuted: mocks.isPortalEventMuted,
}));

import { GET } from './route';
import { memberIdForDevice, memberIdForPhone } from '@/lib/event-coupon';
import { buildUnifiedPortalSessionUrl } from '@/lib/portal-link';

const EVENT_ID = 'event-1';
const DEVICE_UID = 'anon-uid-xyz';
const PHONE = '+819012345678';

function getRequest(token?: string) {
  return new Request(
    `http://localhost/api/events/${EVENT_ID}/registration-status`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    },
  );
}

function callGet(token?: string) {
  return GET(getRequest(token), {
    params: Promise.resolve({ eventId: EVENT_ID }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getEvent.mockResolvedValue({ id: EVENT_ID, ownerUid: 'owner-1' });
  // 契約レコードが引けない既定では端末認証（smsAuthEnabled: false）
  mocks.findOrganizerByOwnerUid.mockResolvedValue(null);
  mocks.verifyIdToken.mockResolvedValue({ uid: DEVICE_UID });
  mocks.subscriberDoc.mockReturnValue({ get: mocks.subscriberGet });
  mocks.subscriberGet.mockResolvedValue({
    exists: true,
    data: () => ({ fcmToken: 'token-1', fcmTokens: ['token-1'], lang: 'ja' }),
  });
  mocks.isPortalEventMuted.mockResolvedValue(false);
  mocks.aliasGet.mockResolvedValue({ exists: false, data: () => undefined });
});

describe('GET /api/events/[eventId]/registration-status', () => {
  it('購読者レコードがある端末は registered: true', async () => {
    const response = await callGet('token');
    expect(response.status).toBe(200);
    // 連携ボタンの飛び先（共通ポータル）も一緒に返す
    expect(await response.json()).toEqual({
      registered: true,
      pushEnabled: true,
      portalSessionUrl: buildUnifiedPortalSessionUrl(memberIdForDevice(DEVICE_UID)),
    });
    // 本人キーは登録時と同じ導出（端末 uid のハッシュ）で引く
    expect(mocks.subscriberDoc).toHaveBeenCalledWith(memberIdForDevice(DEVICE_UID));
  });

  it('購読者レコードが無い端末は registered: false', async () => {
    mocks.subscriberGet.mockResolvedValue({ exists: false, data: () => undefined });
    const response = await callGet('token');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      registered: false,
      pushEnabled: false,
      portalSessionUrl: buildUnifiedPortalSessionUrl(memberIdForDevice(DEVICE_UID)),
    });
  });

  it('別名が付いた端末では、別名解決済みのキーで入口 URL を作る（タイル同期と同じキー）', async () => {
    const baseMemberId = memberIdForDevice(DEVICE_UID);
    mocks.aliasGet.mockImplementation(async (id: string) =>
      id === baseMemberId
        ? { exists: true, data: () => ({ memberId: 'alias-resolved-1' }) }
        : { exists: false, data: () => undefined },
    );
    const response = await callGet('token');
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.portalSessionUrl).toBe(
      buildUnifiedPortalSessionUrl('alias-resolved-1'),
    );
    expect(mocks.subscriberDoc).toHaveBeenCalledWith('alias-resolved-1');
  });

  it('SMS 認証では電話番号ハッシュで入口 URL を作る（タイル同期と同じキー）', async () => {
    mocks.findOrganizerByOwnerUid.mockResolvedValue({ smsAuthEnabled: true });
    mocks.verifyIdToken.mockResolvedValue({ phone_number: PHONE });
    const response = await callGet('token');
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.portalSessionUrl).toBe(
      buildUnifiedPortalSessionUrl(memberIdForPhone(PHONE)),
    );
    expect(mocks.subscriberDoc).toHaveBeenCalledWith(memberIdForPhone(PHONE));
  });

  it('通知オフ済みは registered: true のまま pushEnabled: false', async () => {
    mocks.subscriberGet.mockResolvedValue({
      exists: true,
      data: () => ({ fcmToken: '', fcmTokens: [], pushOptOut: true, lang: 'ja' }),
    });
    const response = await callGet('token');
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.registered).toBe(true);
    expect(body.pushEnabled).toBe(false);
  });

  it('ポータルで通知オフなら pushEnabled: false', async () => {
    mocks.isPortalEventMuted.mockResolvedValue(true);
    const response = await callGet('token');
    const body = await response.json();
    expect(body.registered).toBe(true);
    expect(body.pushEnabled).toBe(false);
  });

  it('ミュート判定に失敗したらオフ側に倒す（pushEnabled: false）', async () => {
    mocks.isPortalEventMuted.mockRejectedValue(new Error('db down'));
    const response = await callGet('token');
    const body = await response.json();
    expect(body.pushEnabled).toBe(false);
  });

  it('認証が無ければ 401 で、購読者は引かない', async () => {
    const response = await callGet();
    expect(response.status).toBe(401);
    expect(mocks.subscriberGet).not.toHaveBeenCalled();
  });

  it('プロジェクトが無ければ 404', async () => {
    mocks.getEvent.mockResolvedValue(null);
    // プロジェクトが引けない場合の認証は従来方式（電話番号）に倒れる
    mocks.verifyIdToken.mockResolvedValue({ phone_number: PHONE });
    const response = await callGet('token');
    expect(response.status).toBe(404);
    expect(mocks.subscriberGet).not.toHaveBeenCalled();
  });
});
