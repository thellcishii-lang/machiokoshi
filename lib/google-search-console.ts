// lib/google-search-console.ts
// Google Search Console（GSC）の所有権確認（HTMLタグ方式）の純粋ロジック。
//
// 管理人が GSC でプロパティを追加し「HTMLタグ」方式を選ぶと
// <meta name="google-site-verification" content="..." /> が表示される。
// その content の値（タグ全体を貼ってもよい）をプロジェクトに保存し、
// お客さん画面の <head> と、本家特設サイトへ渡す /public に出す。
// AI編集（site-settings の googleSiteVerification）でも変更できる。

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{10,200}$/;

/**
 * 保存時検証: GSC 確認トークン。未指定・空は null（未設定に戻す）。
 * メタタグ全体を貼られた場合は content の値を取り出す。
 */
export function normalizeGoogleSiteVerification(
  input: unknown,
): string | null {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'string') {
    throw new Error('Google Search Console確認コードの形式が不正です');
  }
  let value = input.trim();
  if (!value) return null;
  const metaMatch = value.match(/content\s*=\s*["']([^"']+)["']/i);
  if (metaMatch) value = metaMatch[1].trim();
  if (!TOKEN_PATTERN.test(value)) {
    throw new Error(
      'Google Search Consoleの確認コード（メタタグの content の値）を入力してください',
    );
  }
  return value;
}

/** 読み取り用: 形式が合わなければ null（タグを出さない）に倒す。 */
export function parseGoogleSiteVerification(
  value: unknown,
): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return TOKEN_PATTERN.test(trimmed) ? trimmed : null;
}
