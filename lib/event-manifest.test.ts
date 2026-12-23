// lib/event-manifest.test.ts
// プロジェクト別 manifest の組み立て: start_url / 名前はプロジェクト
// ごとに違い、アイコンは「管理人設定があればその画像、無ければ既定
// アイコン」で切り替わることを検証する。
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getEvent: vi.fn(),
}));

vi.mock('./event-store', () => ({
  getEvent: mocks.getEvent,
}));

import { buildEventManifest } from './event-manifest';

const EVENT_ID = 'event-1';
const CUSTOM_ICON =
  'https://storage.googleapis.com/bucket/events/event-1/site-images/a.png';
const DEFAULT_ICONS = [
  { src: '/icon-192x192.png', sizes: '192x192', type: 'image/png' },
  { src: '/icon-512x512.png', sizes: '512x512', type: 'image/png' },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('buildEventManifest', () => {
  it('アイコン未設定: 既定アイコン、名前はプロジェクト名｜Push-taro 町おこし', async () => {
    mocks.getEvent.mockResolvedValue({ name: 'テスト町', appIconUrl: null });
    const manifest = await buildEventManifest(EVENT_ID);
    expect(manifest.name).toBe('テスト町｜Push-taro 町おこし');
    expect(manifest.short_name).toBe('テスト町');
    expect(manifest.start_url).toBe(`/e/${EVENT_ID}`);
    expect(manifest.scope).toBe(`/e/${EVENT_ID}`);
    expect(manifest.icons).toEqual(DEFAULT_ICONS);
  });

  it('アイコン設定済み: その画像を指す', async () => {
    mocks.getEvent.mockResolvedValue({
      name: 'テスト町',
      appIconUrl: CUSTOM_ICON,
    });
    const manifest = await buildEventManifest(EVENT_ID);
    expect(manifest.icons).toEqual([
      { src: CUSTOM_ICON, sizes: '512x512', purpose: 'any' },
    ]);
  });

  it('プロジェクトが取れない: 汎用名＋既定アイコンで返す', async () => {
    mocks.getEvent.mockResolvedValue(null);
    const manifest = await buildEventManifest(EVENT_ID);
    expect(manifest.name).toBe('Push-taro 町おこし');
    expect(manifest.short_name).toBe('EVENT');
    expect(manifest.icons).toEqual(DEFAULT_ICONS);
  });

  it('取得で例外が出ても manifest 自体は返す', async () => {
    mocks.getEvent.mockRejectedValue(new Error('firestore down'));
    const manifest = await buildEventManifest(EVENT_ID);
    expect(manifest.name).toBe('Push-taro 町おこし');
    expect(manifest.icons).toEqual(DEFAULT_ICONS);
  });
});

describe('buildEventManifest（入り口ごとの出し分け）', () => {
  it('参加店: start_url は参加店画面、名前はプロジェクト名｜参加店画面', async () => {
    mocks.getEvent.mockResolvedValue({ name: 'テスト町', appIconUrl: null });
    const manifest = await buildEventManifest(EVENT_ID, 'shop');
    expect(manifest.name).toBe('テスト町｜参加店画面');
    expect(manifest.short_name).toBe('テスト町');
    expect(manifest.start_url).toBe(`/e/${EVENT_ID}/shop`);
    expect(manifest.scope).toBe(`/e/${EVENT_ID}/shop`);
    expect(manifest.id).toBe(`/e/${EVENT_ID}/shop`);
    expect(manifest.icons).toEqual(DEFAULT_ICONS);
  });

  it('管理画面: start_url は管理画面トップ、名前はプロジェクト名｜管理画面', async () => {
    mocks.getEvent.mockResolvedValue({ name: 'テスト町', appIconUrl: null });
    const manifest = await buildEventManifest(EVENT_ID, 'admin');
    expect(manifest.name).toBe('テスト町｜管理画面');
    expect(manifest.start_url).toBe(`/event-admin/${EVENT_ID}`);
    expect(manifest.scope).toBe(`/event-admin/${EVENT_ID}`);
  });

  it('アイコン設定済み: どの入り口でもその画像を指す', async () => {
    mocks.getEvent.mockResolvedValue({ name: 'テスト町', appIconUrl: CUSTOM_ICON });
    for (const variant of ['visitor', 'shop', 'admin'] as const) {
      const manifest = await buildEventManifest(EVENT_ID, variant);
      expect(manifest.icons).toEqual([
        { src: CUSTOM_ICON, sizes: '512x512', purpose: 'any' },
      ]);
    }
  });

  it('プロジェクトが取れない: 入り口ごとの汎用名で返す', async () => {
    mocks.getEvent.mockResolvedValue(null);
    const shop = await buildEventManifest(EVENT_ID, 'shop');
    expect(shop.name).toBe('参加店画面');
    expect(shop.short_name).toBe('参加店');
    const admin = await buildEventManifest(EVENT_ID, 'admin');
    expect(admin.name).toBe('管理画面');
    expect(admin.short_name).toBe('管理画面');
  });
});
