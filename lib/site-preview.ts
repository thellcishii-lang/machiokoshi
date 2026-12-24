// lib/site-preview.ts
// 特設サイトのプレビュー編集（下書き）の保存層。
// 石井さん設計（2026-12-24）: 特設サイト編集は本番でしか見えないため、
// 全画面プレビューの中で編集し、「本番に反映」で初めて公開する。
// 下書きは本番（events/{eventId}）とは別のドキュメント
// sitePreviews/{eventId} に持ち、反映（publish）までは本番に触れない。
//
// 下書きの対象は表示設定一式（SiteSettings）＋お客さんトップの表示名
// （bandDisplayName）＋SEO 設定（siteSeoTitle / Description / Keywords）。
// 料金・広告・トップ掲載などの運営設定は下書きの対象外（従来どおり
// 管理画面の保存で即時に本番へ入る）。
//
// プレビューの閲覧はトークン付き URL（特設サイトURL?preview=<token>）
// で行う。本家（push-taro.com）が ?preview= を公開 API へ中継し、
// ページ移動のときは Referer からトークンを引き継ぐ（本家側の実装）。
// トークンはランダム32バイト（base64url）で、保存するのは SHA-256
// ハッシュだけ（生トークンは保存しない）。有効期限は発行から24時間。
// 管理画面でプレビューを開くたびにトークンを回転させるため、古い
// プレビューURLはその時点で使えなくなる。
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { db } from './firebase-admin';
import type { EventConfig } from './event';
import { normalizeBandDisplayName } from './event';
import {
  parseSiteSettings,
  type SiteSettings,
} from './event-site';
import {
  buildSiteSeo,
  parseSeoDescription,
  parseSeoKeywords,
  parseSeoTitle,
  type SiteSeo,
} from './event-site-seo';
import { updateEvent, type UpdateEventInput } from './event-store';
import { pickAiSiteSettings } from './event-ai-edit';

export const SITE_PREVIEWS_COLLECTION = 'sitePreviews';
/** プレビュートークンの有効期限（発行から24時間）。 */
export const PREVIEW_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

/** 下書きの中身（表示設定一式＋表示名＋SEO）。 */
export interface SitePreviewDraftData {
  settings: SiteSettings;
  bandDisplayName: string | null;
  seo: SiteSeo;
}

/** 保存済み下書きレコード（トークンのハッシュと期限つき）。 */
export interface SitePreviewRecord {
  draft: SitePreviewDraftData;
  /** 最終更新日時（ISO 8601）。管理画面の自動再読み込み判定に使う。 */
  updatedAt: string;
  /** トークンの SHA-256 ハッシュ（未発行は null）。生トークンは持たない。 */
  tokenHash: string | null;
  /** トークンの有効期限（ISO 8601、未発行は null）。 */
  tokenExpiresAt: string | null;
}

// ─── 純粋関数: トークン ───

/** プレビュートークンの SHA-256 ハッシュ（16進）。保存用。 */
export function hashPreviewToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * 新しいプレビュートークンを発行する（純粋関数ではないが副作用は
 * 乱数だけ）。生トークンは呼び出し側が URL に載せて渡し、保存するのは
 * tokenHash と tokenExpiresAt だけ。
 */
export function generatePreviewToken(now: Date = new Date()): {
  token: string;
  tokenHash: string;
  tokenExpiresAt: string;
} {
  const token = randomBytes(32).toString('base64url');
  return {
    token,
    tokenHash: hashPreviewToken(token),
    tokenExpiresAt: new Date(now.getTime() + PREVIEW_TOKEN_TTL_MS).toISOString(),
  };
}

/**
 * 提示されたトークンが保存済みハッシュと一致し、期限内かどうか
 * （純粋関数）。比較は timingSafeEqual で行う。形式が違うものは
 * すべて false（例外は投げない。公開 API は不一致でも本番表示に倒す）。
 */
export function verifyPreviewToken(
  token: string | null | undefined,
  tokenHash: string | null | undefined,
  tokenExpiresAt: string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!token || !tokenHash || !tokenExpiresAt) return false;
  const expiresAt = Date.parse(tokenExpiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= now.getTime()) return false;
  const presented = Buffer.from(hashPreviewToken(token), 'utf8');
  const stored = Buffer.from(tokenHash, 'utf8');
  if (presented.length !== stored.length) return false;
  return timingSafeEqual(presented, stored);
}

// ─── 純粋関数: 下書きの組み立て・読み取り・反映 ───

/** 本番の現在値から下書きの初期値を作る（純粋関数）。 */
export function draftFromEvent(event: EventConfig): SitePreviewDraftData {
  return {
    settings: pickAiSiteSettings(event),
    bandDisplayName: event.bandDisplayName,
    seo: buildSiteSeo(event),
  };
}

/**
 * 保存済みドキュメントから下書きを寛容に読み取る（純粋関数）。
 * ドキュメントが無ければ null。項目の欠けは表示設定の既定値に倒す
 * （parseSiteSettings と同じ寛容さ）。
 */
export function parseSitePreviewRecord(
  data: Record<string, unknown> | null | undefined,
): SitePreviewRecord | null {
  if (!data || typeof data !== 'object') return null;
  let bandDisplayName: string | null = null;
  try {
    bandDisplayName = normalizeBandDisplayName(
      typeof data.bandDisplayName === 'string' ? data.bandDisplayName : null,
    );
  } catch {
    bandDisplayName = null;
  }
  return {
    draft: {
      settings: parseSiteSettings(data),
      bandDisplayName,
      seo: {
        title: parseSeoTitle(data.siteSeoTitle),
        description: parseSeoDescription(data.siteSeoDescription),
        keywords: parseSeoKeywords(data.siteSeoKeywords),
      },
    },
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
    tokenHash: typeof data.tokenHash === 'string' ? data.tokenHash : null,
    tokenExpiresAt:
      typeof data.tokenExpiresAt === 'string' ? data.tokenExpiresAt : null,
  };
}

/** 下書きを保存用ドキュメントの形（本番と同じ項目名のフラット）に直す。 */
export function draftToDocument(draft: SitePreviewDraftData): Record<string, unknown> {
  return {
    ...draft.settings,
    bandDisplayName: draft.bandDisplayName,
    siteSeoTitle: draft.seo.title,
    siteSeoDescription: draft.seo.description,
    siteSeoKeywords: draft.seo.keywords,
  };
}

/**
 * 下書きを本番イベントの上に重ねた表示用イベントを返す（純粋関数）。
 * 公開 API がプレビュー表示のときに使う。下書きの対象外の項目
 * （名前・期間・料金など）は本番のまま。
 */
export function mergeDraftOverEvent(
  event: EventConfig,
  draft: SitePreviewDraftData,
): EventConfig {
  return {
    ...event,
    ...draft.settings,
    bandDisplayName: draft.bandDisplayName,
    siteSeoTitle: draft.seo.title,
    siteSeoDescription: draft.seo.description,
    siteSeoKeywords: draft.seo.keywords,
  };
}

/**
 * 「本番に反映」で本番へ書き込む項目だけを下書きから拾う（純粋関数）。
 * updateEvent にそのまま渡せる形。対象外の項目は含めない。
 */
export function pickPublishFields(
  draft: SitePreviewDraftData,
): UpdateEventInput {
  return {
    ...draft.settings,
    bandDisplayName: draft.bandDisplayName,
    siteSeoTitle: draft.seo.title,
    siteSeoDescription: draft.seo.description,
    siteSeoKeywords: draft.seo.keywords,
  };
}

// ─── Firestore 読み書き（Admin SDK） ───

function previewRef(eventId: string) {
  return db.collection(SITE_PREVIEWS_COLLECTION).doc(eventId);
}

/** 保存済み下書きを読む。無ければ null。 */
export async function getSitePreviewRecord(
  eventId: string,
): Promise<SitePreviewRecord | null> {
  const snap = await previewRef(eventId).get();
  if (!snap.exists) return null;
  return parseSitePreviewRecord(snap.data() as Record<string, unknown>);
}

/**
 * 下書きを保存する（トークンのハッシュ・期限は既存を保持する。
 * 下書きが無ければトークン未発行の状態で作る）。
 * updatedAt は保存のたびに更新する（管理画面の自動再読み込み判定用）。
 */
export async function saveSitePreviewDraft(
  eventId: string,
  draft: SitePreviewDraftData,
): Promise<SitePreviewRecord> {
  const existing = await getSitePreviewRecord(eventId);
  const updatedAt = new Date().toISOString();
  await previewRef(eventId).set({
    ...draftToDocument(draft),
    tokenHash: existing?.tokenHash ?? null,
    tokenExpiresAt: existing?.tokenExpiresAt ?? null,
    updatedAt,
  });
  return {
    draft,
    updatedAt,
    tokenHash: existing?.tokenHash ?? null,
    tokenExpiresAt: existing?.tokenExpiresAt ?? null,
  };
}

/**
 * 下書きが無ければ本番の現在値で作り、あればそのまま返す。
 * トークンは回転させない（AI のプレビュー書き込み・色変更の初期化用）。
 */
export async function ensureSitePreviewDraft(
  event: EventConfig,
): Promise<SitePreviewRecord> {
  const existing = await getSitePreviewRecord(event.id);
  if (existing) return existing;
  return saveSitePreviewDraft(event.id, draftFromEvent(event));
}

/**
 * プレビューを開く: 下書きを用意し（無ければ本番の現在値で作成）、
 * トークンを新しく発行して回転させる。生トークンは戻り値でのみ渡す。
 * updatedAt は下書き自体の更新時刻のまま（開いただけでは変えない。
 * 管理画面の自動再読み込みが誤って発火しないため）。
 */
export async function openSitePreview(event: EventConfig): Promise<{
  token: string;
  record: SitePreviewRecord;
}> {
  const ensured = await ensureSitePreviewDraft(event);
  const { token, tokenHash, tokenExpiresAt } = generatePreviewToken();
  await previewRef(event.id).set(
    { tokenHash, tokenExpiresAt },
    { merge: true },
  );
  return {
    token,
    record: { ...ensured, tokenHash, tokenExpiresAt },
  };
}

/**
 * 公開 API 用: トークンが有効なら下書きを、そうでなければ null を返す。
 * 無効・期限切れ・下書き無しはすべて null（呼び出し側は本番表示に倒す。
 * エラーにはしない）。
 */
export async function resolvePreviewDraft(
  eventId: string,
  token: string | null | undefined,
): Promise<SitePreviewDraftData | null> {
  if (!token) return null;
  const record = await getSitePreviewRecord(eventId);
  if (!record) return null;
  if (!verifyPreviewToken(token, record.tokenHash, record.tokenExpiresAt)) {
    return null;
  }
  return record.draft;
}

/** 下書きを破棄する（無くてもエラーにしない）。 */
export async function discardSitePreview(eventId: string): Promise<void> {
  await previewRef(eventId).delete();
}

/**
 * 下書きを本番へ反映して下書きを消す。下書きが無ければ false
 * （何もしない）。反映は updateEvent 経由で、本番の保存と同じ検証を通す。
 */
export async function publishSitePreview(eventId: string): Promise<boolean> {
  const record = await getSitePreviewRecord(eventId);
  if (!record) return false;
  await updateEvent(eventId, pickPublishFields(record.draft));
  await discardSitePreview(eventId);
  return true;
}
