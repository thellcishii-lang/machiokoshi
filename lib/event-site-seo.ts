// lib/event-site-seo.ts
// 特設サイトの SEO 設定（ページタイトル・説明文・キーワード）の純粋ロジック。
//
// 管理人は特設サイト編集画面の「SEO設定」で、検索結果などに出る
// 文面を項目ごとに書き換えられる。保存先はプロジェクトドキュメントの
// トップレベル項目（siteSeoTitle / siteSeoDescription / siteSeoKeywords）で、
// 未設定（null）の項目は自動生成の文面が使われる。
// 本家へは /api/events/{eventId}/public の siteSeo として「保存した生の値」を
// そのまま渡す（null = 自動生成を使う、が契約。自動文面への差し替えは
// 表示側＝本家が行う）。
//
// 自動生成の文面はこのファイルの generateAutoSiteSeo が作り、管理画面と
// AI編集が同じ文面を見られるようにする（プロジェクト名・サイト紹介文・
// ご当地グルメの定義から決定的に作る）。

/** 本家へ渡す SEO 設定一式（/public の siteSeo の形）。null = 自動生成。 */
export interface SiteSeo {
  title: string | null;
  description: string | null;
  keywords: string | null;
}

/** 自動生成された SEO 文面一式（すべて文字列）。 */
export interface AutoSiteSeo {
  title: string;
  description: string;
  keywords: string;
}

export const MAX_SEO_TITLE_LENGTH = 60;
export const MAX_SEO_DESCRIPTION_LENGTH = 160;
export const MAX_SEO_KEYWORDS_LENGTH = 200;

function normalizeSeoText(
  input: unknown,
  maxLength: number,
  label: string,
): string | null {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'string') {
    throw new Error(`${label}の形式が不正です`);
  }
  const value = input.trim();
  if (!value) return null;
  if (value.length > maxLength) {
    throw new Error(`${label}は${maxLength}文字までです`);
  }
  return value;
}

function parseSeoText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

/** 保存時検証: ページタイトル。未指定・空は null（自動生成に戻す）。 */
export function normalizeSeoTitle(input: unknown): string | null {
  return normalizeSeoText(input, MAX_SEO_TITLE_LENGTH, 'ページタイトル');
}

/** 読み取り用: ページタイトル。文字列でなければ null に倒す。 */
export function parseSeoTitle(value: unknown): string | null {
  return parseSeoText(value, MAX_SEO_TITLE_LENGTH);
}

/** 保存時検証: 説明文。未指定・空は null（自動生成に戻す）。 */
export function normalizeSeoDescription(input: unknown): string | null {
  return normalizeSeoText(input, MAX_SEO_DESCRIPTION_LENGTH, '説明文');
}

/** 読み取り用: 説明文。文字列でなければ null に倒す。 */
export function parseSeoDescription(value: unknown): string | null {
  return parseSeoText(value, MAX_SEO_DESCRIPTION_LENGTH);
}

/** 保存時検証: キーワード。未指定・空は null（自動生成に戻す）。 */
export function normalizeSeoKeywords(input: unknown): string | null {
  return normalizeSeoText(input, MAX_SEO_KEYWORDS_LENGTH, 'キーワード');
}

/** 読み取り用: キーワード。文字列でなければ null に倒す。 */
export function parseSeoKeywords(value: unknown): string | null {
  return parseSeoText(value, MAX_SEO_KEYWORDS_LENGTH);
}

/** プロジェクトの保存値から、本家へ渡す siteSeo を組み立てる（生の値のまま）。 */
export function buildSiteSeo(source: {
  siteSeoTitle: string | null;
  siteSeoDescription: string | null;
  siteSeoKeywords: string | null;
}): SiteSeo {
  return {
    title: source.siteSeoTitle,
    description: source.siteSeoDescription,
    keywords: source.siteSeoKeywords,
  };
}

/** 改行を空白に畳んで1行にし、上限で切り詰める（説明文の材料用）。 */
function flattenText(text: string, maxLength: number): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

/**
 * 自動生成の SEO 文面（決定的）。
 * プロジェクトの実データ（名前・サイト紹介文・ご当地グルメの定義）から作る。
 * - タイトル: 「{プロジェクト名}｜町おこし特設サイト」
 * - 説明文: サイト紹介文があればそれ、無ければご当地グルメの定義、
 *   どちらも無ければプロジェクト名入りの定型文
 * - キーワード: プロジェクト名＋町おこしの定番語
 */
export function generateAutoSiteSeo(source: {
  name: string;
  siteDescription: string;
  gourmetDefinition: string;
}): AutoSiteSeo {
  const name = source.name.trim();
  const title = flattenText(
    `${name}｜町おこし特設サイト`,
    MAX_SEO_TITLE_LENGTH,
  );

  const fromDescription = flattenText(
    source.siteDescription,
    MAX_SEO_DESCRIPTION_LENGTH,
  );
  const fromGourmet = flattenText(
    source.gourmetDefinition,
    MAX_SEO_DESCRIPTION_LENGTH,
  );
  const description =
    fromDescription ||
    fromGourmet ||
    flattenText(
      `${name}の特設サイトです。参加店の情報やクーポン、スタンプ集め、レビューなどをご覧いただけます。`,
      MAX_SEO_DESCRIPTION_LENGTH,
    );

  const keywordParts = [
    name,
    '町おこし',
    'ご当地グルメ',
    '特設サイト',
    'クーポン',
    'スタンプラリー',
  ].filter((part) => part.length > 0);
  let keywords = '';
  for (const part of keywordParts) {
    const next = keywords ? `${keywords},${part}` : part;
    if (next.length > MAX_SEO_KEYWORDS_LENGTH) break;
    keywords = next;
  }

  return { title, description, keywords };
}
