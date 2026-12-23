// lib/event-site.ts
// 特設サイト（本家 push-taro.com 上の公開ページ）の表示内容のモデル。
// プロジェクトドキュメント（events/{eventId}）のトップレベル項目として持つ:
// - siteDescription: ヒーローに表示する紹介文（最大300字）
// - gourmetDefinition: ご当地グルメの定義（その土地のカレー等のルール・
//   素材・スタイル。最大1000字、改行可）
// - organizerName / organizerProfile / organizerContact: 主催者ページ
//   （特設サイト左カラム「主催者」）に出す管理人の名前・紹介文・連絡先。
//   ひとこと（chat.organizerComment）とアイコン（chat.organizerIconUrl）は
//   チャット設定側の既存項目をそのまま使う
// - heroImageUrl: ヒーロー画像の公開URL（未設定は null）
// - topVisual: トップ画像の見せ方と画像（最大7枚）。mode が 'scrub' の
//   ときはスクロールに連動して画像が切り替わる。画像が1枚以上ある場合は
//   heroImageUrl より優先して表示側が使う（未設定は images が空）
// - siteIconUrl: ヘッダーに表示する正方形アイコンの公開URL（未設定は null）
// - themeColor: 特設サイトのテーマカラー（#RRGGBB。未設定は null で、
//   表示側の既定色になる）
// - colors: 特設サイトのエリア別の色（ベースカラーのみ。未設定は null で
//   全エリア既定の見た目。変更は AI連携からのみ想定）
// - colorRequest: 管理画面のカラーホイールで選んだ色を連携中の AI へ
//   伝える伝言（最新の1件。未送信は null）
// - siteNotes: 追加事項（タイトル＋本文の組、最大5件）
// - topBlocks: トップの説明エリアに出すブロック列（本文・見出し＋本文・
//   画像・本文＋画像・画像3枚・リンク。初詣・スタンプラリーの特設サイトと
//   共通の形）。未設定は空配列で、その間トップの説明文は従来表示のまま。
// 説明ページ（ルールページ等）はプロジェクトドキュメントではなく
// events/{eventId}/sitePages サブコレクションに持つ
// （読み書きは lib/event-site-pages.ts、検証はこのファイル）。
// ここは純粋な検証・正規化のみ。Firestore への読み書きは
// lib/event-store.ts と API ルート側で行う。
// 検証方針は主催者リンク（lib/event.ts の normalizeEventLinks）と揃える:
// 保存時は厳密に検証して例外を投げ、読み取り時は寛容に既定値へ倒す
// （導入前に作られたプロジェクトには項目自体が無いため）。

/** 追加事項1件。タイトルと本文は原文のまま表示する（自動翻訳しない）。 */
export interface SiteNote {
  title: string;
  body: string;
}

/** トップ画像の見せ方。'single' = 1枚表示 / 'scrub' = スクロール連動で切替。 */
export type TopVisualMode = 'single' | 'scrub';

/**
 * 特設サイトのトップ画像（初詣の siteSettings.topVisual と同じ形）。
 * images が空なら未設定で、表示側は従来の heroImageUrl に倒す。
 */
export interface SiteTopVisual {
  mode: TopVisualMode;
  images: string[];
}

/**
 * 説明ブロック（トップの説明エリアと説明ページで共用。初詣・
 * スタンプラリーの特設サイトと共通の形）。ページの題名が唯一の h1 で、
 * ブロックの見出しは h2 / h3。link は表示文字＋リンク先（作ったページ
 * pageId か、外部 URL のどちらか一方）のボタン。トップの説明文の後などに
 * 導線を置くために使う。
 */
export type SiteBlock =
  /** 本文だけのブロック（リード文など） */
  | { type: 'text'; text: string }
  /** 見出し＋本文 */
  | { type: 'heading-text'; level: 2 | 3; heading: string; text: string }
  /** 画像1枚 */
  | { type: 'image'; imageUrl: string }
  /** 見出し＋本文＋画像の横並び（画像の左右を選べる） */
  | {
      type: 'text-image';
      level: 2 | 3;
      heading: string;
      text: string;
      imageUrl: string;
      imageSide: 'left' | 'right';
    }
  /** 画像3枚の横並び */
  | { type: 'images-row'; imageUrls: string[] }
  /** リンクボタン（ページへのリンクか外部URLのどちらか一方） */
  | { type: 'link'; label: string; pageId?: string; url?: string };

/** 説明ページ（sitePages サブコレクションのドキュメント）。 */
export interface SitePage {
  id: string;
  title: string;
  topImageUrl: string | null;
  blocks: SiteBlock[];
  published: boolean;
  /** トップにタグ（このページへのリンク）を出すかどうか。既定は出す */
  showTag: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * 特設サイトのエリア別の色（ベースカラーのみ、#RRGGBB）。
 * 色はエリアごとに1つのベースカラーだけを持ち、文字色やボタンの
 * 濃淡は表示側（本家）がベースカラーから調和するよう自動で計算する
 * （テーマカラーから accent を導出するのと同じ考え方）。
 * 各キーが null のエリアは既定の見た目になり、colors 自体が
 * null なら全エリアが既定の見た目になる。
 */
export interface SiteColors {
  /** お客さんの登録ボタンの色 */
  registerButton: string | null;
  /** ページ全体の背景色 */
  pageBackground: string | null;
  /** お題の箱の色 */
  themeBox: string | null;
  /** オープンチャットの箱の色 */
  chatBox: string | null;
  /** クーポンの「取得する」ボタンの色 */
  couponButton: string | null;
}

/** 色リクエストの対象。'theme' = テーマカラー、それ以外は colors の各キー。 */
export type SiteColorRequestArea = 'theme' | keyof SiteColors;

/**
 * 管理人が管理画面のカラーホイールで選んだ色を、連携中の AI へ
 * 伝えるためのリクエスト（最新の1件だけを持つ）。
 * ホイールで選んだ色そのものはテーマカラーとして保存もできるが、
 * 「AIに伝える」を押した時点の色をここに保存し、AI が色の変更を
 * 頼まれたときにまずこの値を読んで、その色を themeColor / colors へ
 * 適用する（適用の仕組みは従来の設定更新そのもの）。
 * 未送信は null。
 */
export interface SiteColorRequest {
  /** 選んだ色（#RRGGBB、小文字） */
  hex: string;
  /** その色の使い道 */
  area: SiteColorRequestArea;
  /** 送信した日時（ISO 8601） */
  updatedAt: string;
}

/** 特設サイトの表示内容一式（API の受け渡しとドキュメント保存の形）。 */
export interface SiteSettings {
  siteDescription: string;
  /**
   * ご当地グルメの定義（例: 飯能カレーと呼べる条件・素材・スタイル）。
   * 管理人が書き、特設サイトに表示する。未設定は空文字。改行を含む。
   */
  gourmetDefinition: string;
  /**
   * 主催者ページに出す主催者名（管理人名。最大60字・1行）。
   * 未設定は空文字。表示側（本家）は空のとき名前の行を出さない想定。
   */
  organizerName: string;
  /** 主催者ページに出す紹介文（最大1000字、改行可）。未設定は空文字。 */
  organizerProfile: string;
  /** 主催者ページに出す連絡先（最大300字、改行可）。未設定は空文字。 */
  organizerContact: string;
  heroImageUrl: string | null;
  /** トップ画像の見せ方と画像（最大7枚）。未設定は mode 'single'・images 空 */
  topVisual: SiteTopVisual;
  /** ヘッダーに表示する正方形のプロジェクトアイコン。未設定は null */
  siteIconUrl: string | null;
  /**
   * 特設サイトのテーマカラー（#rrggbb 小文字に正規化）。
   * 未設定は null で、表示側（本家）はサイト既定の色を使う。
   */
  themeColor: string | null;
  /**
   * エリア別の色（ベースカラー）。AI連携からのみ変更する想定で、
   * 管理画面には編集欄を持たない。null = 全エリア既定の見た目。
   */
  colors: SiteColors | null;
  /**
   * カラーホイールから AI へ送った色のリクエスト（最新の1件）。
   * 色そのものの適用先ではなく「AIへの伝言」。AI が色変更時に読む。
   * 未送信は null。
   */
  colorRequest: SiteColorRequest | null;
  siteNotes: SiteNote[];
  /**
   * トップの説明エリアに出すブロック列。未設定は空配列で、その間
   * トップは従来表示（ヒーローの紹介文など）のままになる。
   */
  topBlocks: SiteBlock[];
  /**
   * チャット（問い合わせチャット／オープンチャット）の設定。
   * プロジェクトドキュメントのトップレベル項目 `chat` に持つ。
   * 未設定（導入前のプロジェクト）は全オフの既定値になる。
   * 保存口はチャット設定専用 API（/api/events/[eventId]/chat/settings）で、
   * 特設サイト編集の保存では省略時に現在値を保持する。
   */
  chat: SiteChatSettings;
}

export const MAX_SITE_DESCRIPTION_LENGTH = 300;
export const MAX_GOURMET_DEFINITION_LENGTH = 1000;
export const MAX_ORGANIZER_NAME_LENGTH = 60;
export const MAX_ORGANIZER_PROFILE_LENGTH = 1000;
export const MAX_ORGANIZER_CONTACT_LENGTH = 300;
export const MAX_TOP_VISUAL_IMAGES = 7;
export const MAX_SITE_NOTES = 5;
export const MAX_SITE_NOTE_TITLE_LENGTH = 50;
export const MAX_SITE_NOTE_BODY_LENGTH = 500;
export const MAX_SITE_BLOCKS = 30;
export const MAX_BLOCK_HEADING_LENGTH = 60;
export const MAX_BLOCK_TEXT_LENGTH = 1000;
export const MAX_LINK_LABEL_LENGTH = 40;
export const MAX_SITE_PAGE_TITLE_LENGTH = 60;

function isHttpsUrl(value: string): boolean {
  return value.startsWith('https://');
}

/** 保存時検証: 紹介文。未指定は空文字、空白のみも空文字に倒す。 */
export function normalizeSiteDescription(input: unknown): string {
  if (input === undefined || input === null) return '';
  if (typeof input !== 'string') throw new Error('紹介文の形式が不正です');
  const text = input.trim();
  if (text.length > MAX_SITE_DESCRIPTION_LENGTH) {
    throw new Error(`紹介文は${MAX_SITE_DESCRIPTION_LENGTH}文字までです`);
  }
  return text;
}

/** 読み取り用: 紹介文。文字列でなければ空文字に倒す。 */
export function parseSiteDescription(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, MAX_SITE_DESCRIPTION_LENGTH);
}

/**
 * 保存時検証: ご当地グルメの定義。未指定は空文字、空白のみも空文字に
 * 倒す。改行は本文として保持し、前後の空白だけ落とす。
 */
export function normalizeGourmetDefinition(input: unknown): string {
  if (input === undefined || input === null) return '';
  if (typeof input !== 'string') {
    throw new Error('ご当地グルメの定義の形式が不正です');
  }
  const text = input.trim();
  if (text.length > MAX_GOURMET_DEFINITION_LENGTH) {
    throw new Error(
      `ご当地グルメの定義は${MAX_GOURMET_DEFINITION_LENGTH}文字までです`,
    );
  }
  return text;
}

/** 読み取り用: ご当地グルメの定義。文字列でなければ空文字に倒す。 */
export function parseGourmetDefinition(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, MAX_GOURMET_DEFINITION_LENGTH);
}

/**
 * 保存時検証: 主催者ページの文面（名前・紹介文・連絡先共通）。
 * 未指定は空文字、空白のみも空文字に倒す。singleLine の項目（名前）は
 * 改行を空白に潰す（ひとことと同じ扱い）。それ以外は改行を保持する。
 */
function normalizeOrganizerText(
  input: unknown,
  label: string,
  maxLength: number,
  singleLine: boolean,
): string {
  if (input === undefined || input === null) return '';
  if (typeof input !== 'string') {
    throw new Error(`${label}の形式が不正です`);
  }
  const text = singleLine
    ? input.trim().replace(/\s*\n\s*/g, ' ')
    : input.trim();
  if (text.length > maxLength) {
    throw new Error(`${label}は${maxLength}文字までです`);
  }
  return text;
}

/** 読み取り用: 主催者ページの文面。文字列でなければ空文字に倒す。 */
function parseOrganizerText(
  value: unknown,
  maxLength: number,
  singleLine: boolean,
): string {
  if (typeof value !== 'string') return '';
  const text = singleLine
    ? value.trim().replace(/\s*\n\s*/g, ' ')
    : value.trim();
  return text.slice(0, maxLength);
}

/** 保存時検証: 主催者名（管理人名）。1行・最大60字。 */
export function normalizeOrganizerName(input: unknown): string {
  return normalizeOrganizerText(
    input,
    '主催者名',
    MAX_ORGANIZER_NAME_LENGTH,
    true,
  );
}

/** 読み取り用: 主催者名。文字列でなければ空文字に倒す。 */
export function parseOrganizerName(value: unknown): string {
  return parseOrganizerText(value, MAX_ORGANIZER_NAME_LENGTH, true);
}

/** 保存時検証: 主催者の紹介文。改行可・最大1000字。 */
export function normalizeOrganizerProfile(input: unknown): string {
  return normalizeOrganizerText(
    input,
    '主催者の紹介文',
    MAX_ORGANIZER_PROFILE_LENGTH,
    false,
  );
}

/** 読み取り用: 主催者の紹介文。文字列でなければ空文字に倒す。 */
export function parseOrganizerProfile(value: unknown): string {
  return parseOrganizerText(value, MAX_ORGANIZER_PROFILE_LENGTH, false);
}

/** 保存時検証: 主催者の連絡先。改行可・最大300字。 */
export function normalizeOrganizerContact(input: unknown): string {
  return normalizeOrganizerText(
    input,
    '主催者の連絡先',
    MAX_ORGANIZER_CONTACT_LENGTH,
    false,
  );
}

/** 読み取り用: 主催者の連絡先。文字列でなければ空文字に倒す。 */
export function parseOrganizerContact(value: unknown): string {
  return parseOrganizerText(value, MAX_ORGANIZER_CONTACT_LENGTH, false);
}

/** 保存時検証: 画像URL（ヒーロー画像・アイコン共通）。未指定・空は null。 */
function normalizeImageUrl(input: unknown, label: string): string | null {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'string') {
    throw new Error(`${label}の形式が不正です`);
  }
  const url = input.trim();
  if (!url) return null;
  if (!isHttpsUrl(url)) {
    throw new Error(`${label}は https:// で始まる必要があります`);
  }
  return url;
}

/** 読み取り用: 画像URL。https の文字列でなければ null に倒す。 */
function parseImageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const url = value.trim();
  return url && isHttpsUrl(url) ? url : null;
}

/** 保存時検証: ヒーロー画像URL。未指定・空は null（未設定）。 */
export function normalizeHeroImageUrl(input: unknown): string | null {
  return normalizeImageUrl(input, 'ヒーロー画像URL');
}

/** 読み取り用: ヒーロー画像URL。https の文字列でなければ null に倒す。 */
export function parseHeroImageUrl(value: unknown): string | null {
  return parseImageUrl(value);
}

/**
 * 保存時検証: トップ画像の見せ方と画像。
 * - 未指定は既定値 { mode: 'single', images: [] }
 * - mode は 'single' / 'scrub' のみ。それ以外はエラー
 * - images の空文字は黙って捨てる（編集画面の空行をそのまま送れるように）
 * - 実質の枚数は最大 MAX_TOP_VISUAL_IMAGES 枚
 */
export function normalizeTopVisual(input: unknown): SiteTopVisual {
  if (input === undefined || input === null) {
    return { mode: 'single', images: [] };
  }
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('トップ画像の形式が不正です');
  }
  const record = input as Record<string, unknown>;
  const mode = record.mode;
  if (mode !== undefined && mode !== 'single' && mode !== 'scrub') {
    throw new Error('トップ画像の形式が不正です');
  }
  if (record.images !== undefined && !Array.isArray(record.images)) {
    throw new Error('トップ画像の形式が不正です');
  }
  const rawImages = Array.isArray(record.images) ? record.images : [];
  const images: string[] = [];
  for (const item of rawImages) {
    const url = normalizeImageUrl(item, 'トップ画像URL');
    if (url) images.push(url);
  }
  if (images.length > MAX_TOP_VISUAL_IMAGES) {
    throw new Error(`トップ画像は最大${MAX_TOP_VISUAL_IMAGES}枚までです`);
  }
  return { mode: mode === 'scrub' ? 'scrub' : 'single', images };
}

/** 読み取り用: トップ画像。不正な URL は捨て、上限で切る。 */
export function parseTopVisual(value: unknown): SiteTopVisual {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { mode: 'single', images: [] };
  }
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.images)) {
    return { mode: 'single', images: [] };
  }
  const images = record.images
    .map((url) => parseImageUrl(url))
    .filter((url): url is string => url !== null)
    .slice(0, MAX_TOP_VISUAL_IMAGES);
  return { mode: record.mode === 'scrub' ? 'scrub' : 'single', images };
}

// ─── 説明ブロック ───

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function normalizeBlockLevel(input: unknown): 2 | 3 {
  if (input === undefined || input === null || input === 2) return 2;
  if (input === 3) return 3;
  throw new Error('見出しの種類が不正です');
}

function parseBlockLevel(value: unknown): 2 | 3 {
  return value === 3 ? 3 : 2;
}

function normalizeBlockText(input: unknown, label: string): string {
  if (input === undefined || input === null) return '';
  if (typeof input !== 'string') throw new Error(`${label}の形式が不正です`);
  const text = input.trim();
  if (text.length > MAX_BLOCK_TEXT_LENGTH) {
    throw new Error(`${label}は${MAX_BLOCK_TEXT_LENGTH}文字までです`);
  }
  return text;
}

function normalizeBlockHeading(input: unknown): string {
  if (input === undefined || input === null) return '';
  if (typeof input !== 'string') throw new Error('見出しの形式が不正です');
  const heading = input.trim();
  if (heading.length > MAX_BLOCK_HEADING_LENGTH) {
    throw new Error(`見出しは${MAX_BLOCK_HEADING_LENGTH}文字までです`);
  }
  return heading;
}

function normalizeBlockImageUrl(input: unknown, label: string): string {
  if (typeof input !== 'string') throw new Error(`${label}の形式が不正です`);
  const url = input.trim();
  if (!url || !isHttpsUrl(url)) {
    throw new Error(`${label}は https:// で始まる必要があります`);
  }
  return url;
}

function normalizeBlock(item: unknown): SiteBlock {
  const record = asRecord(item);
  if (!record) throw new Error('ブロックの形式が不正です');
  switch (record.type) {
    case 'text': {
      const text = normalizeBlockText(record.text, '本文');
      if (!text) throw new Error('本文を入力してください');
      return { type: 'text', text };
    }
    case 'heading-text': {
      const heading = normalizeBlockHeading(record.heading);
      if (!heading) throw new Error('見出しを入力してください');
      return {
        type: 'heading-text',
        level: normalizeBlockLevel(record.level),
        heading,
        text: normalizeBlockText(record.text, '本文'),
      };
    }
    case 'image':
      return {
        type: 'image',
        imageUrl: normalizeBlockImageUrl(record.imageUrl, '画像URL'),
      };
    case 'text-image': {
      const text = normalizeBlockText(record.text, '本文');
      if (!text) throw new Error('本文を入力してください');
      const side = record.imageSide;
      if (side !== undefined && side !== 'left' && side !== 'right') {
        throw new Error('画像の配置が不正です');
      }
      return {
        type: 'text-image',
        level: normalizeBlockLevel(record.level),
        heading: normalizeBlockHeading(record.heading),
        text,
        imageUrl: normalizeBlockImageUrl(record.imageUrl, '画像URL'),
        imageSide: side === 'left' ? 'left' : 'right',
      };
    }
    case 'images-row': {
      if (!Array.isArray(record.imageUrls)) {
        throw new Error('画像の形式が不正です');
      }
      const urls = record.imageUrls
        .map((url) => (typeof url === 'string' ? url.trim() : ''))
        .filter((url) => url.length > 0);
      if (urls.length !== 3) {
        throw new Error('横並びの画像は3枚ちょうど指定してください');
      }
      for (const url of urls) {
        if (!isHttpsUrl(url)) {
          throw new Error('画像URLは https:// で始まる必要があります');
        }
      }
      return { type: 'images-row', imageUrls: urls };
    }
    case 'link': {
      if (record.label !== undefined && typeof record.label !== 'string') {
        throw new Error('リンクの表示文字の形式が不正です');
      }
      const label =
        typeof record.label === 'string' ? record.label.trim() : '';
      if (!label) throw new Error('リンクの表示文字を入力してください');
      if (label.length > MAX_LINK_LABEL_LENGTH) {
        throw new Error(
          `リンクの表示文字は${MAX_LINK_LABEL_LENGTH}文字までです`,
        );
      }
      if (record.pageId !== undefined && record.pageId !== null && typeof record.pageId !== 'string') {
        throw new Error('リンク先ページの形式が不正です');
      }
      if (record.url !== undefined && record.url !== null && typeof record.url !== 'string') {
        throw new Error('リンクURLの形式が不正です');
      }
      const pageId =
        typeof record.pageId === 'string' ? record.pageId.trim() : '';
      const url = typeof record.url === 'string' ? record.url.trim() : '';
      if (pageId && url) {
        throw new Error('リンク先はページかURLのどちらか一方にしてください');
      }
      if (!pageId && !url) {
        throw new Error('リンク先（ページまたはURL）を指定してください');
      }
      if (url && !isHttpsUrl(url)) {
        throw new Error('リンクURLは https:// で始まる必要があります');
      }
      return pageId
        ? { type: 'link', label, pageId }
        : { type: 'link', label, url };
    }
    default:
      throw new Error('ブロックの種類が不正です');
  }
}

/** 保存時検証: ブロック配列。 */
export function normalizeSiteBlocks(input: unknown): SiteBlock[] {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) throw new Error('ブロックの形式が不正です');
  if (input.length > MAX_SITE_BLOCKS) {
    throw new Error(`ブロックは最大${MAX_SITE_BLOCKS}件までです`);
  }
  return input.map(normalizeBlock);
}

function parseBlock(item: unknown): SiteBlock | null {
  const record = asRecord(item);
  if (!record) return null;
  const text =
    typeof record.text === 'string'
      ? record.text.trim().slice(0, MAX_BLOCK_TEXT_LENGTH)
      : '';
  const heading =
    typeof record.heading === 'string'
      ? record.heading.trim().slice(0, MAX_BLOCK_HEADING_LENGTH)
      : '';
  const imageUrl =
    typeof record.imageUrl === 'string' && isHttpsUrl(record.imageUrl.trim())
      ? record.imageUrl.trim()
      : null;
  switch (record.type) {
    case 'text':
      return text ? { type: 'text', text } : null;
    case 'heading-text':
      return heading
        ? {
            type: 'heading-text',
            level: parseBlockLevel(record.level),
            heading,
            text,
          }
        : null;
    case 'image':
      return imageUrl ? { type: 'image', imageUrl } : null;
    case 'text-image':
      return text && imageUrl
        ? {
            type: 'text-image',
            level: parseBlockLevel(record.level),
            heading,
            text,
            imageUrl,
            imageSide: record.imageSide === 'left' ? 'left' : 'right',
          }
        : null;
    case 'images-row': {
      if (!Array.isArray(record.imageUrls)) return null;
      const urls = record.imageUrls
        .map((url) => (typeof url === 'string' ? url.trim() : ''))
        .filter((url) => url && isHttpsUrl(url))
        .slice(0, 3);
      return urls.length === 3 ? { type: 'images-row', imageUrls: urls } : null;
    }
    case 'link': {
      const label =
        typeof record.label === 'string'
          ? record.label.trim().slice(0, MAX_LINK_LABEL_LENGTH)
          : '';
      if (!label) return null;
      const pageId =
        typeof record.pageId === 'string' ? record.pageId.trim() : '';
      if (pageId) return { type: 'link', label, pageId };
      const url =
        typeof record.url === 'string' && isHttpsUrl(record.url.trim())
          ? record.url.trim()
          : '';
      return url ? { type: 'link', label, url } : null;
    }
    default:
      return null;
  }
}

/** 読み取り用: ブロック配列。不正なブロックは捨て、上限で切る。 */
export function parseSiteBlocks(value: unknown): SiteBlock[] {
  if (!Array.isArray(value)) return [];
  const blocks: SiteBlock[] = [];
  for (const item of value) {
    const block = parseBlock(item);
    if (block) {
      blocks.push(block);
      if (blocks.length >= MAX_SITE_BLOCKS) break;
    }
  }
  return blocks;
}

// ─── 説明ページ ───

export interface SitePageInput {
  title: string;
  topImageUrl: string | null;
  blocks: SiteBlock[];
  published: boolean;
  showTag: boolean;
  sortOrder: number;
}

/** 保存時検証: 説明ページの入力。タグ表示は未指定なら出す（true）。 */
export function normalizeSitePageInput(input: unknown): SitePageInput {
  const record = asRecord(input);
  if (!record) throw new Error('ページの形式が不正です');
  if (typeof record.title !== 'string' || !record.title.trim()) {
    throw new Error('ページのタイトルを入力してください');
  }
  const title = record.title.trim();
  if (title.length > MAX_SITE_PAGE_TITLE_LENGTH) {
    throw new Error(
      `ページのタイトルは${MAX_SITE_PAGE_TITLE_LENGTH}文字までです`,
    );
  }
  let topImageUrl: string | null = null;
  if (
    record.topImageUrl !== undefined &&
    record.topImageUrl !== null &&
    record.topImageUrl !== ''
  ) {
    topImageUrl = normalizeBlockImageUrl(record.topImageUrl, 'トップ画像URL');
  }
  if (record.published !== undefined && typeof record.published !== 'boolean') {
    throw new Error('公開設定の形式が不正です');
  }
  if (record.showTag !== undefined && typeof record.showTag !== 'boolean') {
    throw new Error('タグ表示の設定形式が不正です');
  }
  let sortOrder = 0;
  if (record.sortOrder !== undefined && record.sortOrder !== null) {
    if (
      typeof record.sortOrder !== 'number' ||
      !Number.isInteger(record.sortOrder) ||
      record.sortOrder < 0 ||
      record.sortOrder > 9999
    ) {
      throw new Error('並び順が不正です');
    }
    sortOrder = record.sortOrder;
  }
  return {
    title,
    topImageUrl,
    blocks: normalizeSiteBlocks(record.blocks),
    published: record.published === true,
    showTag: record.showTag !== false,
    sortOrder,
  };
}

/** 読み取り用: 説明ページのドキュメントを防御的に読む。 */
export function parseSitePage(
  id: string,
  data: Record<string, unknown> | null | undefined,
): SitePage {
  const toIso = (value: unknown): string => {
    if (typeof value === 'string') return value;
    const ts = value as { toDate?: () => Date } | null;
    return ts && typeof ts.toDate === 'function'
      ? ts.toDate().toISOString()
      : '';
  };
  return {
    id,
    title:
      typeof data?.title === 'string'
        ? data.title.trim().slice(0, MAX_SITE_PAGE_TITLE_LENGTH)
        : '',
    topImageUrl:
      typeof data?.topImageUrl === 'string' &&
      isHttpsUrl(data.topImageUrl.trim())
        ? data.topImageUrl.trim()
        : null,
    blocks: parseSiteBlocks(data?.blocks),
    published: data?.published === true,
    showTag: data?.showTag !== false,
    sortOrder:
      typeof data?.sortOrder === 'number' && Number.isFinite(data.sortOrder)
        ? data.sortOrder
        : 0,
    createdAt: toIso(data?.createdAt),
    updatedAt: toIso(data?.updatedAt),
  };
}

const THEME_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/**
 * 保存時検証: テーマカラー。未指定・空は null（サイト既定）。
 * #RRGGBB 形式のみを受け付け、小文字に正規化する。
 */
export function normalizeThemeColor(input: unknown): string | null {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'string') {
    throw new Error('テーマカラーの形式が不正です');
  }
  const value = input.trim();
  if (!value) return null;
  if (!THEME_COLOR_PATTERN.test(value)) {
    throw new Error('テーマカラーは #RRGGBB の形式で指定してください');
  }
  return value.toLowerCase();
}

/** 読み取り用: テーマカラー。#RRGGBB 形式でなければ null に倒す。 */
export function parseThemeColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return THEME_COLOR_PATTERN.test(trimmed) ? trimmed.toLowerCase() : null;
}

function siteColorsFromRecord(
  record: Record<string, unknown>,
): SiteColors {
  return {
    registerButton: parseThemeColor(record.registerButton),
    pageBackground: parseThemeColor(record.pageBackground),
    themeBox: parseThemeColor(record.themeBox),
    chatBox: parseThemeColor(record.chatBox),
    couponButton: parseThemeColor(record.couponButton),
  };
}

/**
 * 保存時検証: エリア別の色一式。colors 自体が未指定・null・
 * オブジェクトでなければ null（= 全エリア既定の見た目）。
 * 各キーは #RRGGBB のときだけ小文字化して残し、それ以外
 * （未指定・null・形式違い）は null に倒す。AI の一式置き換えで
 * 1キーの形式違いが他の設定まで巻き込んで弾かないよう、
 * テーマカラーと違って例外にはしない。
 */
export function normalizeSiteColors(input: unknown): SiteColors | null {
  const record = asRecord(input);
  if (!record) return null;
  return siteColorsFromRecord(record);
}

/** 読み取り用: エリア別の色一式。保存時と同じく寛容に倒す。 */
export function parseSiteColors(value: unknown): SiteColors | null {
  const record = asRecord(value);
  if (!record) return null;
  return siteColorsFromRecord(record);
}

const SITE_COLOR_REQUEST_AREAS: readonly SiteColorRequestArea[] = [
  'theme',
  'registerButton',
  'pageBackground',
  'themeBox',
  'chatBox',
  'couponButton',
];

/**
 * 色リクエスト1件の共通の読み解き。色・対象・日時のどれか1つでも
 * 形式が合わなければ、リクエスト自体が無かったものとして null に倒す
 * （colors と同じ寛容さ。伝言1件の形式違いで設定一式の保存や読み取りを
 * 巻き込んで失敗させないため）。日時は ISO 8601 に正規化して返す。
 */
function siteColorRequestFromRecord(
  record: Record<string, unknown>,
): SiteColorRequest | null {
  const hex = parseThemeColor(record.hex);
  if (!hex) return null;
  const area =
    typeof record.area === 'string' &&
    (SITE_COLOR_REQUEST_AREAS as readonly string[]).includes(record.area)
      ? (record.area as SiteColorRequestArea)
      : null;
  if (!area) return null;
  if (typeof record.updatedAt !== 'string') return null;
  const time = Date.parse(record.updatedAt);
  if (Number.isNaN(time)) return null;
  return { hex, area, updatedAt: new Date(time).toISOString() };
}

/** 保存時検証: 色リクエスト。未指定・形式違いは null（= 未送信）に倒す。 */
export function normalizeSiteColorRequest(
  input: unknown,
): SiteColorRequest | null {
  const record = asRecord(input);
  if (!record) return null;
  return siteColorRequestFromRecord(record);
}

/** 読み取り用: 色リクエスト。保存時と同じく寛容に倒す。 */
export function parseSiteColorRequest(
  value: unknown,
): SiteColorRequest | null {
  const record = asRecord(value);
  if (!record) return null;
  return siteColorRequestFromRecord(record);
}

/** 保存時検証: アイコン画像URL。未指定・空は null（未設定）。 */
export function normalizeSiteIconUrl(input: unknown): string | null {
  return normalizeImageUrl(input, 'アイコン画像URL');
}

/** 読み取り用: アイコン画像URL。https の文字列でなければ null に倒す。 */
export function parseSiteIconUrl(value: unknown): string | null {
  return parseImageUrl(value);
}

function readNoteFields(
  item: unknown,
): { title: string; body: string } | null {
  if (typeof item !== 'object' || item === null) return null;
  const record = item as Record<string, unknown>;
  const title = record.title === undefined ? '' : record.title;
  const body = record.body === undefined ? '' : record.body;
  if (typeof title !== 'string' || typeof body !== 'string') return null;
  return { title: title.trim(), body: body.trim() };
}

/**
 * 保存時検証: 追加事項。
 * - 両方空の行は黙って捨てる（編集画面の空行をそのまま送れるように）
 * - 片方だけ入力された行はエラー（中途半端な表示を防ぐ）
 * - 実質の件数は最大 MAX_SITE_NOTES 件
 */
export function normalizeSiteNotes(input: unknown): SiteNote[] {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) throw new Error('追加事項の形式が不正です');
  const notes: SiteNote[] = [];
  for (const item of input) {
    const fields = readNoteFields(item);
    if (!fields) throw new Error('追加事項の形式が不正です');
    if (!fields.title && !fields.body) continue;
    if (!fields.title || !fields.body) {
      throw new Error('追加事項のタイトルと本文は両方入力してください');
    }
    if (fields.title.length > MAX_SITE_NOTE_TITLE_LENGTH) {
      throw new Error(
        `追加事項のタイトルは${MAX_SITE_NOTE_TITLE_LENGTH}文字までです`,
      );
    }
    if (fields.body.length > MAX_SITE_NOTE_BODY_LENGTH) {
      throw new Error(
        `追加事項の本文は${MAX_SITE_NOTE_BODY_LENGTH}文字までです`,
      );
    }
    notes.push(fields);
  }
  if (notes.length > MAX_SITE_NOTES) {
    throw new Error(`追加事項は最大${MAX_SITE_NOTES}件までです`);
  }
  return notes;
}

/** 読み取り用: 追加事項。不正な行は捨て、上限で切り、長さも丸める。 */
export function parseSiteNotes(value: unknown): SiteNote[] {
  if (!Array.isArray(value)) return [];
  const notes: SiteNote[] = [];
  for (const item of value) {
    const fields = readNoteFields(item);
    if (fields && fields.title && fields.body) {
      notes.push({
        title: fields.title.slice(0, MAX_SITE_NOTE_TITLE_LENGTH),
        body: fields.body.slice(0, MAX_SITE_NOTE_BODY_LENGTH),
      });
      if (notes.length >= MAX_SITE_NOTES) break;
    }
  }
  return notes;
}

/** ドキュメント等から特設サイト表示内容を寛容に読み取る。 */
export function parseSiteSettings(
  source: Record<string, unknown> | null | undefined,
): SiteSettings {
  return {
    siteDescription: parseSiteDescription(source?.siteDescription),
    gourmetDefinition: parseGourmetDefinition(source?.gourmetDefinition),
    organizerName: parseOrganizerName(source?.organizerName),
    organizerProfile: parseOrganizerProfile(source?.organizerProfile),
    organizerContact: parseOrganizerContact(source?.organizerContact),
    heroImageUrl: parseHeroImageUrl(source?.heroImageUrl),
    topVisual: parseTopVisual(source?.topVisual),
    siteIconUrl: parseSiteIconUrl(source?.siteIconUrl),
    themeColor: parseThemeColor(source?.themeColor),
    colors: parseSiteColors(source?.colors),
    colorRequest: parseSiteColorRequest(source?.colorRequest),
    siteNotes: parseSiteNotes(source?.siteNotes),
    topBlocks: parseSiteBlocks(source?.topBlocks),
    chat: parseSiteChatSettings(source?.chat),
  };
}


// ─── チャット設定 ───

/** 客↔参加店（参加店ページの問い合わせチャット）の出し方。 */
export type ShopChatMode = 'off' | 'free' | 'paid';

export interface SiteChatSettings {
  /** マスター: チャット全体のオン／オフ */
  enabled: boolean;
  /** 特設サイト（本家）にチャットの入口・画面を出す */
  displaySite: boolean;
  /** お客さんアプリにチャットボタンを出す */
  displayApp: boolean;
  /** 客↔管理人（問い合わせチャット） */
  inquiryEnabled: boolean;
  /** サイト全体のオープンチャット */
  openEnabled: boolean;
  /** 客↔参加店（参加店ページの問い合わせチャット）の出し方 */
  shopMode: ShopChatMode;
  /** 有料時の金額（円・税別）。paid のときだけ意味を持つ */
  shopChatPrice: number | null;
  /** 参加店ページのオープンチャット */
  shopOpenEnabled: boolean;
  /** 参加店↔管理人（専用チャット） */
  organizerShopEnabled: boolean;
  /** 管理人の AI による自動返信を許可する（AI編集キー経由） */
  aiAutoReply: boolean;
  /**
   * 管理人の「ひとこと」（LINE のステータスメッセージ相当）。
   * チャットのトーク一覧で管理人の行に出す。管理人が管理画面の
   * チャット設定で書く。未設定（旧ドキュメント）は空文字。
   */
  organizerComment: string;
  /**
   * 管理人のチャットアイコン画像 URL。チャットで管理人の発言や
   * トーク一覧の管理人の行に相手へ出す。未設定（旧ドキュメント）は
   * null で、表示側は既定の絵文字（🏮）に倒す。
   */
  organizerIconUrl: string | null;
}

/** 管理人のひとことの最大文字数（トーク一覧の1行に収まる長さ）。 */
export const MAX_ORGANIZER_COMMENT_LENGTH = 60;

/**
 * ひとことの保存時検証（純粋関数）。前後の空白と改行を除き、
 * 上限を超えたらエラー。未指定は空文字。
 */
export function normalizeOrganizerComment(input: unknown): string {
  if (input === undefined || input === null) return '';
  if (typeof input !== 'string') {
    throw new Error('ひとことの形式が不正です');
  }
  const comment = input.trim().replace(/\s*\n\s*/g, ' ');
  if (comment.length > MAX_ORGANIZER_COMMENT_LENGTH) {
    throw new Error(
      `ひとことは${MAX_ORGANIZER_COMMENT_LENGTH}文字以内で入力してください`,
    );
  }
  return comment;
}

/** 読み取り用: ひとこと。壊れた値は空文字に倒す。 */
export function parseOrganizerComment(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .trim()
    .replace(/\s*\n\s*/g, ' ')
    .slice(0, MAX_ORGANIZER_COMMENT_LENGTH);
}

/**
 * 保存時検証: 管理人のチャットアイコン画像 URL（任意）。
 * 未指定・空は「アイコンなし」（null）。値がある場合はチャット画像と
 * 同じ規則（https の文字列・長さ上限）で検証する。
 */
export function normalizeOrganizerIconUrl(input: unknown): string | null {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'string') {
    throw new Error('アイコン画像の形式が不正です');
  }
  const url = input.trim();
  if (!url) return null;
  if (!url.startsWith('https://') || url.length > 2048) {
    throw new Error('アイコン画像の形式が不正です');
  }
  return url;
}

/** 読み取り用: 管理人のチャットアイコン画像 URL。壊れた値は null に倒す。 */
export function parseOrganizerIconUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  if (!value.startsWith('https://') || value.length > 2048) return null;
  return value;
}

/** 有料チャットの金額の下限・上限（円）。店舗課金の金額範囲に合わせる。 */
export const MIN_SHOP_CHAT_PRICE = 50;
export const MAX_SHOP_CHAT_PRICE = 1_000_000;

/** チャット設定の初期値（全オフ）。 */
export function emptySiteChatSettings(): SiteChatSettings {
  return {
    enabled: false,
    displaySite: false,
    displayApp: false,
    inquiryEnabled: false,
    openEnabled: false,
    shopMode: 'off',
    shopChatPrice: null,
    shopOpenEnabled: false,
    organizerShopEnabled: false,
    aiAutoReply: false,
    organizerComment: '',
    organizerIconUrl: null,
  };
}

const SHOP_CHAT_MODES: readonly ShopChatMode[] = ['off', 'free', 'paid'];

function normalizeShopChatPrice(input: unknown): number | null {
  if (input === undefined || input === null) return null;
  if (
    typeof input !== 'number' ||
    !Number.isInteger(input) ||
    input < MIN_SHOP_CHAT_PRICE ||
    input > MAX_SHOP_CHAT_PRICE
  ) {
    throw new Error(
      `チャットの金額は${MIN_SHOP_CHAT_PRICE}円〜${MAX_SHOP_CHAT_PRICE}円の整数で指定してください`,
    );
  }
  return input;
}

function parseShopChatPrice(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_SHOP_CHAT_PRICE &&
    value <= MAX_SHOP_CHAT_PRICE
    ? value
    : null;
}

/** 保存時検証: チャット設定。paid のときは金額が必須。 */
export function normalizeSiteChatSettings(input: unknown): SiteChatSettings {
  if (input === undefined || input === null) return emptySiteChatSettings();
  const record = asRecord(input);
  if (!record) throw new Error('チャット設定の形式が不正です');
  const bool = (value: unknown, label: string): boolean => {
    if (value === undefined || value === null) return false;
    if (typeof value !== 'boolean') {
      throw new Error(`${label}の形式が不正です`);
    }
    return value;
  };
  const shopMode = record.shopMode ?? 'off';
  if (!SHOP_CHAT_MODES.includes(shopMode as ShopChatMode)) {
    throw new Error('参加店チャットの設定が不正です');
  }
  const shopChatPrice = normalizeShopChatPrice(record.shopChatPrice);
  if (shopMode === 'paid' && shopChatPrice === null) {
    throw new Error('有料チャットの金額を入力してください');
  }
  return {
    enabled: bool(record.enabled, 'チャットのオンオフ'),
    displaySite: bool(record.displaySite, '特設サイト表示'),
    displayApp: bool(record.displayApp, 'アプリ表示'),
    inquiryEnabled: bool(record.inquiryEnabled, '問い合わせチャット'),
    openEnabled: bool(record.openEnabled, 'オープンチャット'),
    shopMode: shopMode as ShopChatMode,
    shopChatPrice,
    shopOpenEnabled: bool(record.shopOpenEnabled, '参加店オープンチャット'),
    organizerShopEnabled: bool(
      record.organizerShopEnabled,
      '参加店とのチャット',
    ),
    aiAutoReply: bool(record.aiAutoReply, 'AI自動返信'),
    organizerComment: normalizeOrganizerComment(record.organizerComment),
    organizerIconUrl: normalizeOrganizerIconUrl(record.organizerIconUrl),
  };
}

/** 読み取り用: チャット設定。壊れた値は既定（オフ側）に倒す。 */
export function parseSiteChatSettings(value: unknown): SiteChatSettings {
  const record = asRecord(value);
  if (!record) return emptySiteChatSettings();
  const shopMode = SHOP_CHAT_MODES.includes(record.shopMode as ShopChatMode)
    ? (record.shopMode as ShopChatMode)
    : 'off';
  return {
    enabled: record.enabled === true,
    displaySite: record.displaySite === true,
    displayApp: record.displayApp === true,
    inquiryEnabled: record.inquiryEnabled === true,
    openEnabled: record.openEnabled === true,
    shopMode,
    shopChatPrice: parseShopChatPrice(record.shopChatPrice),
    shopOpenEnabled: record.shopOpenEnabled === true,
    organizerShopEnabled: record.organizerShopEnabled === true,
    aiAutoReply: record.aiAutoReply === true,
    organizerComment: parseOrganizerComment(record.organizerComment),
    organizerIconUrl: parseOrganizerIconUrl(record.organizerIconUrl),
  };
}

/** 機能（相手ペア・ルーム）のどれかがオンかどうか。 */
export function chatAnyFunctionOn(chat: SiteChatSettings): boolean {
  return (
    chat.inquiryEnabled ||
    chat.openEnabled ||
    chat.shopMode !== 'off' ||
    chat.shopOpenEnabled ||
    chat.organizerShopEnabled
  );
}

/** 特設サイトにチャットの入口を出せる状態か（マスター＋表示＋機能）。 */
export function siteChatVisible(chat: SiteChatSettings): boolean {
  return chat.enabled && chat.displaySite && chatAnyFunctionOn(chat);
}

/** お客さんアプリにチャットボタンを出せる状態か（マスター＋表示＋機能）。 */
export function appChatVisible(chat: SiteChatSettings): boolean {
  return chat.enabled && chat.displayApp && chatAnyFunctionOn(chat);
}

/** ヒーロー画像の保存先パス（レビュー写真・店舗写真と同じ配置）。 */
export function siteImageStoragePath(eventId: string, fileName: string): string {
  return `events/${eventId}/site-images/${fileName}`;
}
