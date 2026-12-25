// lib/google-analytics.ts
// Google アナリティクス（GA4）の測定 ID の純粋ロジック。
//
// 管理人は特設サイト編集画面の「SEO設定」で、プロジェクトごとの
// GA4 測定 ID（G-XXXXXXXXXX）を設定できる。保存先はプロジェクト
// ドキュメントのトップレベル項目 gaMeasurementId で、未設定（null）の
// 間はタグを出さない（計測しない）。設定するとお客さん画面
// （/e/{eventId} 配下）に gtag.js が入り、本家へは
// /api/events/{eventId}/public の gaMeasurementId として渡す
// （特設サイト側で同じ ID を使うための契約）。
// AI編集（site-settings の gaMeasurementId）でも同じ項目を変更できる。

/** GA4 測定 ID の形（G- の後に英数字）。 */
const GA_MEASUREMENT_ID_PATTERN = /^G-[A-Z0-9]{4,20}$/;

/**
 * 保存時検証: GA4 測定 ID。未指定・空は null（計測しないに戻す）。
 * 小文字で入れても大文字に正規化する。形式が違う場合はエラー。
 */
export function normalizeGaMeasurementId(input: unknown): string | null {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'string') {
    throw new Error('Googleアナリティクス測定IDの形式が不正です');
  }
  const value = input.trim().toUpperCase();
  if (!value) return null;
  if (!GA_MEASUREMENT_ID_PATTERN.test(value)) {
    throw new Error(
      'Googleアナリティクス測定IDは「G-」で始まる形式で入力してください（例: G-XXXXXXXXXX）',
    );
  }
  return value;
}

/** 読み取り用: GA4 測定 ID。形式が合わなければ null（タグを出さない）に倒す。 */
export function parseGaMeasurementId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toUpperCase();
  return GA_MEASUREMENT_ID_PATTERN.test(trimmed) ? trimmed : null;
}
