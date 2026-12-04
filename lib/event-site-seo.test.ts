// lib/event-site-seo.test.ts
// SEO 設定の検証・正規化・読み取り、公開ペイロード（siteSeo）の組み立て、
// 自動生成文面の生成を検証する。未設定は null（自動生成を使う）の往復と、
// /public には保存した生の値がそのまま出ることが契約。
import { describe, expect, it } from 'vitest';
import {
  buildSiteSeo,
  generateAutoSiteSeo,
  MAX_SEO_DESCRIPTION_LENGTH,
  MAX_SEO_KEYWORDS_LENGTH,
  MAX_SEO_TITLE_LENGTH,
  normalizeSeoDescription,
  normalizeSeoKeywords,
  normalizeSeoTitle,
  parseSeoDescription,
  parseSeoKeywords,
  parseSeoTitle,
} from './event-site-seo';

describe('normalize（保存時検証）', () => {
  it('未指定・空は null（自動生成に戻す）', () => {
    expect(normalizeSeoTitle(undefined)).toBeNull();
    expect(normalizeSeoTitle(null)).toBeNull();
    expect(normalizeSeoDescription('   ')).toBeNull();
    expect(normalizeSeoKeywords('')).toBeNull();
  });

  it('前後の空白を除いて保存する', () => {
    expect(normalizeSeoTitle('  独自タイトル  ')).toBe('独自タイトル');
    expect(normalizeSeoDescription('\n説明文\n')).toBe('説明文');
    expect(normalizeSeoKeywords(' カレー,飯能 ')).toBe('カレー,飯能');
  });

  it('上限ちょうどは通し、上限超えと文字列でない値はエラー', () => {
    expect(normalizeSeoTitle('あ'.repeat(MAX_SEO_TITLE_LENGTH))).toHaveLength(
      MAX_SEO_TITLE_LENGTH,
    );
    expect(() =>
      normalizeSeoTitle('あ'.repeat(MAX_SEO_TITLE_LENGTH + 1)),
    ).toThrow('ページタイトルは60文字までです');
    expect(() =>
      normalizeSeoDescription('あ'.repeat(MAX_SEO_DESCRIPTION_LENGTH + 1)),
    ).toThrow('説明文は160文字までです');
    expect(() =>
      normalizeSeoKeywords('あ'.repeat(MAX_SEO_KEYWORDS_LENGTH + 1)),
    ).toThrow('キーワードは200文字までです');
    expect(() => normalizeSeoTitle(123)).toThrow();
  });
});

describe('parse（読み取り）', () => {
  it('文字列以外・空は null に倒し、長すぎる値は切り詰める', () => {
    expect(parseSeoTitle(undefined)).toBeNull();
    expect(parseSeoTitle(42)).toBeNull();
    expect(parseSeoDescription('  ')).toBeNull();
    expect(parseSeoKeywords('カレー')).toBe('カレー');
    expect(parseSeoTitle('あ'.repeat(MAX_SEO_TITLE_LENGTH + 10))).toHaveLength(
      MAX_SEO_TITLE_LENGTH,
    );
  });

  it('normalize → parse の往復で値が保たれる', () => {
    const title = normalizeSeoTitle('  飯能カレープロジェクト  ');
    expect(parseSeoTitle(title)).toBe('飯能カレープロジェクト');
    expect(parseSeoDescription(normalizeSeoDescription(null))).toBeNull();
  });
});

describe('buildSiteSeo（公開ペイロード）', () => {
  it('保存値を生のまま組み立てる（未設定は null のまま）', () => {
    expect(
      buildSiteSeo({
        siteSeoTitle: null,
        siteSeoDescription: null,
        siteSeoKeywords: null,
      }),
    ).toEqual({ title: null, description: null, keywords: null });
    expect(
      buildSiteSeo({
        siteSeoTitle: '独自タイトル',
        siteSeoDescription: null,
        siteSeoKeywords: 'カレー,飯能',
      }),
    ).toEqual({
      title: '独自タイトル',
      description: null,
      keywords: 'カレー,飯能',
    });
  });
});

describe('generateAutoSiteSeo（自動生成）', () => {
  it('紹介文がある場合はそれを説明文に使う', () => {
    const auto = generateAutoSiteSeo({
      name: '飯能カレープロジェクト',
      siteDescription: '飯能のカレーを巡るプロジェクトです。',
      gourmetDefinition: '',
    });
    expect(auto.title).toBe('飯能カレープロジェクト｜町おこし特設サイト');
    expect(auto.description).toBe('飯能のカレーを巡るプロジェクトです。');
    expect(auto.keywords).toBe(
      '飯能カレープロジェクト,町おこし,ご当地グルメ,特設サイト,クーポン,スタンプラリー',
    );
  });

  it('紹介文が無ければグルメ定義を使い、どちらも無ければ定型文になる', () => {
    const fromGourmet = generateAutoSiteSeo({
      name: '森里村カレープロジェクト',
      siteDescription: '',
      gourmetDefinition: '森里村カレーとは、地元野菜を使うカレーのことです。',
    });
    expect(fromGourmet.description).toBe(
      '森里村カレーとは、地元野菜を使うカレーのことです。',
    );

    const fallback = generateAutoSiteSeo({
      name: '森里村カレープロジェクト',
      siteDescription: '',
      gourmetDefinition: '',
    });
    expect(fallback.description).toContain('森里村カレープロジェクトの特設サイトです');
  });

  it('改行は空白に畳み、上限で切り詰める（決定的）', () => {
    const source = {
      name: 'テストプロジェクト',
      siteDescription: `1行目\n2行目${'あ'.repeat(300)}`,
      gourmetDefinition: '',
    };
    const auto = generateAutoSiteSeo(source);
    expect(auto.description).not.toContain('\n');
    expect(auto.description.length).toBe(MAX_SEO_DESCRIPTION_LENGTH);
    expect(generateAutoSiteSeo(source)).toEqual(auto);
  });

  it('長いプロジェクト名でもタイトルとキーワードは上限に収まる', () => {
    const auto = generateAutoSiteSeo({
      name: 'あ'.repeat(100),
      siteDescription: '',
      gourmetDefinition: '',
    });
    expect(auto.title.length).toBeLessThanOrEqual(MAX_SEO_TITLE_LENGTH);
    expect(auto.keywords.length).toBeLessThanOrEqual(MAX_SEO_KEYWORDS_LENGTH);
  });
});
