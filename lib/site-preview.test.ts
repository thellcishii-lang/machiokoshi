// lib/site-preview.test.ts
// 特設サイトプレビュー下書きの純粋関数（トークン発行・照合、下書きの
// 組み立て・読み取り、本番への重ね合わせ、反映項目の拾い出し）を守る。
import { describe, expect, it } from 'vitest';
import type { EventConfig } from './event';
import { parseSiteChatSettings } from './event-site';
import {
  PREVIEW_TOKEN_TTL_MS,
  draftFromEvent,
  draftToDocument,
  generatePreviewToken,
  hashPreviewToken,
  mergeDraftOverEvent,
  parseSitePreviewRecord,
  pickPublishFields,
  verifyPreviewToken,
  type SitePreviewDraftData,
} from './site-preview';

function makeEvent(overrides: Record<string, unknown> = {}): EventConfig {
  return {
    id: 'event-1',
    name: 'テストプロジェクト',
    ownerUid: 'owner-1',
    bandDisplayName: '本番の帯',
    siteDescription: '本番の紹介文',
    gourmetDefinition: '',
    organizerName: '本番の主催者',
    organizerProfile: '',
    organizerContact: '',
    heroImageUrl: null,
    topVisual: { mode: 'single', images: [] },
    siteIconUrl: null,
    themeColor: '#8b5e34',
    colors: null,
    colorRequest: null,
    siteNotes: [],
    topBlocks: [],
    chat: parseSiteChatSettings(null),
    siteSeoTitle: '本番タイトル',
    siteSeoDescription: null,
    siteSeoKeywords: null,
    topPlacementPrice: 5000,
    ...overrides,
  } as unknown as EventConfig;
}

function makeDraft(
  overrides: Partial<SitePreviewDraftData> = {},
): SitePreviewDraftData {
  const base = draftFromEvent(makeEvent());
  return {
    ...base,
    settings: { ...base.settings, themeColor: '#c73e2c' },
    bandDisplayName: '下書きの帯',
    seo: { title: '下書きタイトル', description: null, keywords: null },
    ...overrides,
  };
}

describe('プレビュートークン', () => {
  it('32バイトの base64url トークンと、その SHA-256 ハッシュを返す', () => {
    const { token, tokenHash, tokenExpiresAt } = generatePreviewToken(
      new Date('2026-12-24T00:00:00.000Z'),
    );
    // 32バイトの base64url は43文字（パディングなし）
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(tokenHash).toBe(hashPreviewToken(token));
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash).not.toContain(token);
    expect(Date.parse(tokenExpiresAt)).toBe(
      Date.parse('2026-12-24T00:00:00.000Z') + PREVIEW_TOKEN_TTL_MS,
    );
  });

  it('発行のたびに違うトークンになる', () => {
    expect(generatePreviewToken().token).not.toBe(generatePreviewToken().token);
  });

  it('正しいトークンだけが期限内で通る', () => {
    const now = new Date('2026-12-24T12:00:00.000Z');
    const { token, tokenHash, tokenExpiresAt } = generatePreviewToken(now);
    expect(verifyPreviewToken(token, tokenHash, tokenExpiresAt, now)).toBe(true);
    expect(
      verifyPreviewToken('wrong-token', tokenHash, tokenExpiresAt, now),
    ).toBe(false);
    expect(verifyPreviewToken('', tokenHash, tokenExpiresAt, now)).toBe(false);
    expect(verifyPreviewToken(null, tokenHash, tokenExpiresAt, now)).toBe(false);
    expect(verifyPreviewToken(token, null, tokenExpiresAt, now)).toBe(false);
    expect(verifyPreviewToken(token, tokenHash, null, now)).toBe(false);
  });

  it('期限切れは通らない', () => {
    const issued = new Date('2026-12-24T12:00:00.000Z');
    const { token, tokenHash, tokenExpiresAt } = generatePreviewToken(issued);
    const after = new Date(issued.getTime() + PREVIEW_TOKEN_TTL_MS + 1000);
    expect(verifyPreviewToken(token, tokenHash, tokenExpiresAt, after)).toBe(
      false,
    );
  });
});

describe('下書きの組み立てと読み取り', () => {
  it('本番の現在値から下書きを作る（表示設定＋表示名＋SEO）', () => {
    const draft = draftFromEvent(makeEvent());
    expect(draft.settings.siteDescription).toBe('本番の紹介文');
    expect(draft.settings.themeColor).toBe('#8b5e34');
    expect(draft.bandDisplayName).toBe('本番の帯');
    expect(draft.seo).toEqual({
      title: '本番タイトル',
      description: null,
      keywords: null,
    });
  });

  it('保存用ドキュメントは本番と同じ項目名のフラットな形になる', () => {
    const doc = draftToDocument(makeDraft());
    expect(doc.themeColor).toBe('#c73e2c');
    expect(doc.bandDisplayName).toBe('下書きの帯');
    expect(doc.siteSeoTitle).toBe('下書きタイトル');
    expect(doc.siteSeoDescription).toBeNull();
  });

  it('保存済みドキュメントを読み戻せる（トークンのハッシュと期限つき）', () => {
    const record = parseSitePreviewRecord({
      ...draftToDocument(makeDraft()),
      tokenHash: 'a'.repeat(64),
      tokenExpiresAt: '2026-12-25T00:00:00.000Z',
      updatedAt: '2026-12-24T10:00:00.000Z',
    });
    expect(record?.draft.settings.themeColor).toBe('#c73e2c');
    expect(record?.draft.bandDisplayName).toBe('下書きの帯');
    expect(record?.draft.seo.title).toBe('下書きタイトル');
    expect(record?.tokenHash).toBe('a'.repeat(64));
    expect(record?.updatedAt).toBe('2026-12-24T10:00:00.000Z');
  });

  it('ドキュメントが無ければ null、項目の欠けは既定値に倒す', () => {
    expect(parseSitePreviewRecord(null)).toBeNull();
    expect(parseSitePreviewRecord(undefined)).toBeNull();
    const record = parseSitePreviewRecord({});
    expect(record?.draft.settings.siteDescription).toBe('');
    expect(record?.draft.settings.themeColor).toBeNull();
    expect(record?.draft.bandDisplayName).toBeNull();
    expect(record?.tokenHash).toBeNull();
    expect(record?.updatedAt).toBe('');
  });
});

describe('本番への重ね合わせと反映項目', () => {
  it('下書きの項目だけが本番に重なり、対象外は本番のまま', () => {
    const merged = mergeDraftOverEvent(makeEvent(), makeDraft());
    expect(merged.themeColor).toBe('#c73e2c');
    expect(merged.bandDisplayName).toBe('下書きの帯');
    expect(merged.siteSeoTitle).toBe('下書きタイトル');
    // 下書き対象外の運営設定は本番のまま
    expect(merged.topPlacementPrice).toBe(5000);
    expect(merged.name).toBe('テストプロジェクト');
  });

  it('反映項目は表示設定＋表示名＋SEO だけ（運営設定を含まない）', () => {
    const fields = pickPublishFields(makeDraft());
    expect(fields.themeColor).toBe('#c73e2c');
    expect(fields.bandDisplayName).toBe('下書きの帯');
    expect(fields.siteSeoTitle).toBe('下書きタイトル');
    expect(fields).not.toHaveProperty('topPlacementPrice');
    expect(fields).not.toHaveProperty('name');
    expect(fields).not.toHaveProperty('tokenHash');
  });
});
