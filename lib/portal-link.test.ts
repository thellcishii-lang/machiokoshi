import { describe, expect, it, vi } from 'vitest';

vi.mock('./firebase-admin', () => ({
  db: {},
  authAdmin: {},
}));

import {
  PORTAL_LINK_API_URL,
  buildRemoveRequestBody,
  buildUnifiedPortalSessionUrl,
  buildUpsertRequestBody,
  isParticipationAddedToPortal,
  isPortalLinkEnabled,
  normalizeTileSnapshot,
  portalLinkSecret,
  portalTileSnapshotsEqual,
  postPortalLinkRequest,
  removeUnifiedPortalDestination,
  snapshotFromDestination,
  toUnifiedDestination,
  upsertUnifiedPortalDestination,
  type PortalLinkFetch,
  type UnifiedDestinationInput,
} from './portal-link';
import type { PortalTile } from './portal';

const DESTINATION: UnifiedDestinationInput = {
  destinationId: 'demo-kagura-curry',
  name: '神楽カレープロジェクト',
  iconUrl: '',
  themeColor: '#b45309',
  url: 'https://machiokoshi--push-taro-machiokoshi.asia-east1.hosted.app/e/demo-kagura-curry',
  unreadCount: 2,
  couponCount: 3,
};

describe('portalLinkSecret / isPortalLinkEnabled', () => {
  it('未設定なら無効（連携は無動作）', () => {
    expect(portalLinkSecret({})).toBeNull();
    expect(portalLinkSecret({ PORTAL_LINK_SECRET: '  ' })).toBeNull();
    expect(isPortalLinkEnabled({})).toBe(false);
  });

  it('設定済みなら有効', () => {
    expect(portalLinkSecret({ PORTAL_LINK_SECRET: ' s3cret ' })).toBe('s3cret');
    expect(isPortalLinkEnabled({ PORTAL_LINK_SECRET: 's3cret' })).toBe(true);
  });
});

describe('buildUnifiedPortalSessionUrl', () => {
  it('本家のセッション発行へ product と本人キーを渡す', () => {
    const url = new URL(buildUnifiedPortalSessionUrl('member-abc'));
    expect(url.origin + url.pathname).toBe(
      'https://push-taro.com/api/portal/session',
    );
    expect(url.searchParams.get('link_product')).toBe('machiokoshi');
    expect(url.searchParams.get('link_key')).toBe('member-abc');
    expect(url.searchParams.get('added_destination')).toBeNull();
  });

  it('1タップ追加の遷移では added_destination も付ける', () => {
    expect(
      buildUnifiedPortalSessionUrl('member-abc', {
        addedDestinationId: 'demo-kagura-curry',
      }),
    ).toBe(
      'https://push-taro.com/api/portal/session?link_product=machiokoshi&link_key=member-abc&added_destination=demo-kagura-curry',
    );
  });
});

describe('isParticipationAddedToPortal（追加済み判定）', () => {
  it('portalAddedAt があれば追加済み', () => {
    expect(
      isParticipationAddedToPortal({
        portalAddedAt: '2026-12-22T03:00:00.000Z',
      }),
    ).toBe(true);
  });

  it('自動同期時代のタイル控えがあれば追加済み', () => {
    expect(
      isParticipationAddedToPortal({
        portalLinkSnapshot: { name: 'x', url: '/e/x' },
      }),
    ).toBe(true);
  });

  it('控えが無ければ未追加', () => {
    expect(isParticipationAddedToPortal({})).toBe(false);
    expect(isParticipationAddedToPortal(null)).toBe(false);
    expect(isParticipationAddedToPortal(undefined)).toBe(false);
    expect(isParticipationAddedToPortal({ portalAddedAt: '  ' })).toBe(false);
    expect(
      isParticipationAddedToPortal({ portalLinkSnapshot: { name: 'x' } }),
    ).toBe(false);
  });
});

describe('リクエストボディ（本家のコントラクト）', () => {
  it('upsert は action / product / identityKey / destination を持つ', () => {
    expect(buildUpsertRequestBody('member-abc', DESTINATION)).toEqual({
      action: 'upsert',
      product: 'machiokoshi',
      identityKey: 'member-abc',
      destination: DESTINATION,
    });
  });

  it('remove は action / product / identityKey / destinationId を持つ', () => {
    expect(buildRemoveRequestBody('member-abc', 'demo-kagura-curry')).toEqual({
      action: 'remove',
      product: 'machiokoshi',
      identityKey: 'member-abc',
      destinationId: 'demo-kagura-curry',
    });
  });
});

describe('toUnifiedDestination', () => {
  const tile: PortalTile = {
    eventId: 'demo-kagura-curry',
    name: '神楽カレープロジェクト',
    iconUrl: 'https://example.com/icon.png',
    themeColor: '#b45309',
    url: '/e/demo-kagura-curry',
    unreadCount: 2,
    couponCount: 3,
    muted: false,
  };

  it('相対 URL を絶対 URL に直し、バッジ数を引き継ぐ', () => {
    expect(toUnifiedDestination(tile, 'https://example.app')).toEqual({
      destinationId: 'demo-kagura-curry',
      name: '神楽カレープロジェクト',
      iconUrl: 'https://example.com/icon.png',
      themeColor: '#b45309',
      url: 'https://example.app/e/demo-kagura-curry',
      unreadCount: 2,
      couponCount: 3,
    });
  });

  it('テーマカラー未設定は null のまま', () => {
    const result = toUnifiedDestination(
      { ...tile, themeColor: null },
      'https://example.app',
    );
    expect(result.themeColor).toBeNull();
  });
});

describe('控え（スナップショット）', () => {
  it('snapshotFromDestination は再送判定に使う項目だけを残す', () => {
    expect(snapshotFromDestination(DESTINATION)).toEqual({
      name: DESTINATION.name,
      iconUrl: '',
      themeColor: '#b45309',
      url: DESTINATION.url,
      unreadCount: 2,
      couponCount: 3,
    });
  });

  it('normalizeTileSnapshot は壊れたデータを null に倒す', () => {
    expect(normalizeTileSnapshot(null)).toBeNull();
    expect(normalizeTileSnapshot('x')).toBeNull();
    expect(normalizeTileSnapshot({ url: '/e/x' })).toBeNull();
    expect(
      normalizeTileSnapshot({
        name: 'x',
        url: '/e/x',
        unreadCount: '2',
        themeColor: 5,
      }),
    ).toEqual({
      name: 'x',
      iconUrl: '',
      themeColor: null,
      url: '/e/x',
      unreadCount: 0,
      couponCount: 0,
    });
  });

  it('portalTileSnapshotsEqual はバッジ数の変化を検出する', () => {
    const base = snapshotFromDestination(DESTINATION);
    expect(portalTileSnapshotsEqual(base, { ...base })).toBe(true);
    expect(portalTileSnapshotsEqual(base, { ...base, unreadCount: 3 })).toBe(
      false,
    );
    expect(portalTileSnapshotsEqual(base, { ...base, couponCount: 0 })).toBe(
      false,
    );
    expect(portalTileSnapshotsEqual(null, base)).toBe(false);
    expect(portalTileSnapshotsEqual(null, null)).toBe(true);
  });

  it('portalTileSnapshotsEqual は中身が同じでも送信日が今日でなければ false（送り直し）', () => {
    const base = snapshotFromDestination(DESTINATION);
    expect(
      portalTileSnapshotsEqual(
        { ...base, syncedDate: '2026-12-20' },
        base,
        '2026-12-21',
      ),
    ).toBe(false);
    expect(
      portalTileSnapshotsEqual(
        { ...base, syncedDate: '2026-12-21' },
        base,
        '2026-12-21',
      ),
    ).toBe(true);
    // 旧控え（syncedDate なし）は送り直しになる
    expect(portalTileSnapshotsEqual(base, base, '2026-12-21')).toBe(false);
    // todayJst を渡さなければ従来どおり中身だけで判定する
    expect(portalTileSnapshotsEqual(base, base)).toBe(true);
  });

  it('portalTileSnapshotsEqual はアイコンが変わったら件数が同じでも false（送り直し）', () => {
    const base = snapshotFromDestination(DESTINATION);
    const withIcon = { ...base, iconUrl: 'https://example.com/icon.png' };
    // 旧控え（iconUrl 空）はアイコン付きで送り直しになる
    expect(portalTileSnapshotsEqual(base, withIcon)).toBe(false);
    expect(
      portalTileSnapshotsEqual(
        { ...base, iconUrl: 'https://example.com/old.png' },
        withIcon,
      ),
    ).toBe(false);
    expect(portalTileSnapshotsEqual(withIcon, { ...withIcon })).toBe(true);
  });

  it('normalizeTileSnapshot は syncedDate を保持する', () => {
    expect(
      normalizeTileSnapshot({
        name: 'x',
        url: '/e/x',
        syncedDate: '2026-12-21',
      }),
    ).toEqual({
      name: 'x',
      iconUrl: '',
      themeColor: null,
      url: '/e/x',
      unreadCount: 0,
      couponCount: 0,
      syncedDate: '2026-12-21',
    });
    expect(
      normalizeTileSnapshot({ name: 'x', url: '/e/x', syncedDate: 123 }),
    ).toEqual({
      name: 'x',
      iconUrl: '',
      themeColor: null,
      url: '/e/x',
      unreadCount: 0,
      couponCount: 0,
    });
  });
});

describe('postPortalLinkRequest', () => {
  it('シークレット未設定なら送らない', async () => {
    const fetchFn = vi.fn<PortalLinkFetch>();
    const sent = await postPortalLinkRequest(
      { action: 'link' },
      { secret: null, fetchFn },
    );
    expect(sent).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('シークレット付きで本家の登録 API へ送る', async () => {
    const fetchFn = vi
      .fn<PortalLinkFetch>()
      .mockResolvedValue({ ok: true, status: 200 });
    const body = buildUpsertRequestBody('member-abc', DESTINATION);
    const sent = await postPortalLinkRequest(body, {
      secret: 's3cret',
      fetchFn,
    });
    expect(sent).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(PORTAL_LINK_API_URL);
    expect(init.method).toBe('POST');
    expect(init.headers['x-portal-secret']).toBe('s3cret');
    expect(JSON.parse(init.body)).toEqual(body);
  });

  it('応答が失敗なら false（例外にしない）', async () => {
    const fetchFn = vi
      .fn<PortalLinkFetch>()
      .mockResolvedValue({ ok: false, status: 401 });
    await expect(
      postPortalLinkRequest({ action: 'link' }, { secret: 'x', fetchFn }),
    ).resolves.toBe(false);
  });

  it('通信エラーでも false（例外にしない）', async () => {
    const fetchFn = vi
      .fn<PortalLinkFetch>()
      .mockRejectedValue(new Error('network'));
    await expect(
      postPortalLinkRequest({ action: 'link' }, { secret: 'x', fetchFn }),
    ).resolves.toBe(false);
  });
});

describe('upsert / remove ラッパー', () => {
  it('upsert は upsert ボディを送る', async () => {
    const fetchFn = vi
      .fn<PortalLinkFetch>()
      .mockResolvedValue({ ok: true, status: 200 });
    await upsertUnifiedPortalDestination('member-abc', DESTINATION, {
      secret: 'x',
      fetchFn,
    });
    const body = JSON.parse(fetchFn.mock.calls[0][1].body);
    expect(body.action).toBe('upsert');
    expect(body.destination).toEqual(DESTINATION);
  });

  it('remove は remove ボディを送る', async () => {
    const fetchFn = vi
      .fn<PortalLinkFetch>()
      .mockResolvedValue({ ok: true, status: 200 });
    await removeUnifiedPortalDestination('member-abc', 'demo-kagura-curry', {
      secret: 'x',
      fetchFn,
    });
    const body = JSON.parse(fetchFn.mock.calls[0][1].body);
    expect(body).toEqual({
      action: 'remove',
      product: 'machiokoshi',
      identityKey: 'member-abc',
      destinationId: 'demo-kagura-curry',
    });
  });
});
