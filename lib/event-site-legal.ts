// lib/event-site-legal.ts
// 特設サイトの法務ページまわりの純粋ロジック。
//
// 管理人は特設サイト編集画面の「法務ページ」で、利用規約・
// プライバシーポリシー・FAQ・特定商取引法に基づく表記を項目ごとに
// 編集する。保存先はプロジェクトドキュメントのトップレベル項目
// （siteLegalTermsText / siteLegalPrivacyText / siteLegalFaqItems /
// siteLegalTokusho）で、未設定（null）の項目は本家が持つデフォルトで
// 表示される（本家へは /api/events/{eventId}/public の siteLegal として
// そのまま渡す。null = 本家デフォルトを使う、が契約）。
//
// 編集画面にはこのファイルのデフォルト文を初期値として出し、
// 「現在はデフォルトのままです。内容に相違ないか確認してください」と
// 案内する。管理人が保存した時点でその文面が正になる。
// 特商法は管理人名義の表記で、電話番号は必須（無いと保存できない）。

/** FAQ の1件（質問と回答）。 */
export interface SiteLegalFaqItem {
  q: string;
  a: string;
}

/**
 * 特定商取引法に基づく表記（管理人名義）。
 * additionalNote は販売価格・支払方法などの追記で、無ければ null。
 */
export interface SiteLegalTokusho {
  businessName: string;
  representativeName: string;
  address: string;
  phone: string;
  email: string;
  additionalNote: string | null;
}

/** 本家へ渡す法務ページ一式（/public の siteLegal の形）。 */
export interface SiteLegal {
  termsText: string | null;
  privacyText: string | null;
  faqItems: SiteLegalFaqItem[] | null;
  tokusho: SiteLegalTokusho | null;
}

export const MAX_LEGAL_TERMS_LENGTH = 20000;
export const MAX_LEGAL_PRIVACY_LENGTH = 20000;
export const MAX_LEGAL_FAQ_ITEMS = 20;
export const MAX_LEGAL_FAQ_QUESTION_LENGTH = 200;
export const MAX_LEGAL_FAQ_ANSWER_LENGTH = 2000;
export const MAX_LEGAL_TOKUSHO_BUSINESS_NAME_LENGTH = 100;
export const MAX_LEGAL_TOKUSHO_REPRESENTATIVE_LENGTH = 100;
export const MAX_LEGAL_TOKUSHO_ADDRESS_LENGTH = 300;
export const MAX_LEGAL_TOKUSHO_PHONE_LENGTH = 30;
export const MAX_LEGAL_TOKUSHO_EMAIL_LENGTH = 200;
export const MAX_LEGAL_TOKUSHO_NOTE_LENGTH = 2000;

/** 利用規約のデフォルト文（編集画面の初期値。文面は要確認）。 */
export const DEFAULT_SITE_LEGAL_TERMS_TEXT = `この利用規約は、本プロジェクトの特設サイトおよびお客さん向け画面（以下「本サービス」）の利用条件を定めるものです。お客さんは、本規約に同意のうえ本サービスを利用するものとします。

第1条（本サービスについて）
本サービスは、管理人が運営する町おこしプロジェクトの案内・参加登録・スタンプの記録・クーポンの受け取りと利用のために提供されます。参加は無料です。

第2条（参加登録）
参加登録は、電話番号を登録せず、端末認証で行います。

第3条（スタンプ・クーポン）
1. スタンプは、参加店でお客さんのQRコードをお店の方が読み取ることで付与されます。同じお店では1周につき1回までです。
2. スタンプが設定された個数に達すると、達成特典のクーポンが発行されます。
3. クーポンの内容・利用条件・有効期限は、発行する管理人・参加店の案内によります。
4. クーポンの換金・譲渡・転売はできません。

第4条（レビュー）
1. レビューは、スタンプを押してもらったお客さんだけが書けます。
2. レビューの内容についての責任は、書いたお客さんが負います。
3. 管理人は、公序良俗に反するレビューなどを表示しないことがあります。

第5条（禁止事項）
お客さんは、次に掲げる行為をしてはなりません。
・不正な方法でスタンプやクーポンを取得する行為
・他のお客さんや参加店、第三者に迷惑をかける行為
・本サービスの運営を妨げる行為
・法令や公序良俗に反する行為

第6条（データの取り扱い）
個人情報の取り扱いは、プライバシーポリシーによります。

第7条（免責）
管理人は、天災・通信障害などやむを得ない事情により、本サービスの内容を変更し、または提供を中断・終了することがあります。これによりお客さんに生じた損害について、管理人は故意または重大な過失がある場合を除き責任を負いません。

第8条（規約の変更）
管理人は、必要に応じて本規約を変更することがあります。変更後の規約は、本サービス上に表示した時点から効力を持ちます。`;

/** プライバシーポリシーのデフォルト文（編集画面の初期値。文面は要確認）。 */
export const DEFAULT_SITE_LEGAL_PRIVACY_TEXT = `このプライバシーポリシーは、本プロジェクトにおけるお客さんの情報の取り扱いを定めるものです。

1. 取得する情報
・端末認証のための識別情報（電話番号は取得しません）
・スタンプの取得履歴、クーポンの取得と利用の履歴
・レビューの内容（評価・文章・ニックネーム・写真）
・プッシュ通知の配信に必要な購読情報

2. 利用目的
・プロジェクトの運営（スタンプの記録、クーポンの発行と確認）
・お知らせのプッシュ通知の配信
・参加状況の集計（個人を特定する形では出しません）

3. 第三者への提供
取得した情報を、法令に基づく場合を除き、本人の同意なく第三者へ提供することはありません。

4. 管理人による閲覧
管理人は、運営のために参加状況の統計や履歴を確認します。電話番号は取得していないため、管理人が電話番号を目にすることはありません。

5. 保存期間
取得した情報は、プロジェクトの運営に必要な期間保持し、不要になったものから消去します。

6. お問い合わせ
情報の取り扱いに関するお問い合わせは、管理人までご連絡ください。`;

/** FAQ のデフォルト一式（編集画面の初期値。文面は要確認）。 */
export const DEFAULT_SITE_LEGAL_FAQ_ITEMS: SiteLegalFaqItem[] = [
  {
    q: '参加に費用はかかりますか？',
    a: '参加は無料です。登録も無料で、電話番号の登録も不要です。',
  },
  {
    q: 'どうやって参加しますか？',
    a: '特設サイトやお店の案内から参加登録をしてください。登録は端末認証で行うため、電話番号の入力はいりません。',
  },
  {
    q: 'スタンプはどうやって貯めますか？',
    a: '参加店で、自分の画面に表示されるQRコードをお店の方に読み取ってもらうとスタンプが付きます。同じお店では1周につき1回までです。',
  },
  {
    q: 'クーポンはどうやって使いますか？',
    a: '取得したクーポンは、自分の画面から表示してお店で見せてください。スタンプを集めると、好きな店で使える達成特典のクーポンも発行されます。',
  },
  {
    q: 'レビューは誰が書けますか？',
    a: 'そのお店でスタンプを押してもらったお客さんだけが書けます。評価や感想は特設サイトに表示されます。',
  },
  {
    q: 'プッシュ通知を止めたい',
    a: '自分の画面（登録したお店やプロジェクトの一覧）から、通知のオン・オフを切り替えられます。オフにすると、そのプロジェクトからの通知は届かなくなります。',
  },
];

function normalizeLegalText(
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

function parseLegalText(
  value: unknown,
  maxLength: number,
): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

/** 保存時検証: 利用規約。未指定・空は null（デフォルト表示に戻す）。 */
export function normalizeLegalTermsText(input: unknown): string | null {
  return normalizeLegalText(input, MAX_LEGAL_TERMS_LENGTH, '利用規約');
}

/** 読み取り用: 利用規約。文字列でなければ null に倒す。 */
export function parseLegalTermsText(value: unknown): string | null {
  return parseLegalText(value, MAX_LEGAL_TERMS_LENGTH);
}

/** 保存時検証: プライバシーポリシー。未指定・空は null（デフォルト表示に戻す）。 */
export function normalizeLegalPrivacyText(input: unknown): string | null {
  return normalizeLegalText(input, MAX_LEGAL_PRIVACY_LENGTH, 'プライバシーポリシー');
}

/** 読み取り用: プライバシーポリシー。文字列でなければ null に倒す。 */
export function parseLegalPrivacyText(value: unknown): string | null {
  return parseLegalText(value, MAX_LEGAL_PRIVACY_LENGTH);
}

function readFaqFields(item: unknown): { q: string; a: string } | null {
  if (typeof item !== 'object' || item === null) return null;
  const record = item as Record<string, unknown>;
  const q = record.q === undefined ? '' : record.q;
  const a = record.a === undefined ? '' : record.a;
  if (typeof q !== 'string' || typeof a !== 'string') return null;
  return { q: q.trim(), a: a.trim() };
}

/**
 * 保存時検証: FAQ。
 * - 未指定は null（デフォルト表示）
 * - 両方空の行は黙って捨てる（編集画面の空行をそのまま送れるように）
 * - 片方だけ入力された行はエラー
 * - 実質の件数が 0 件なら null（デフォルト表示に戻す）
 */
export function normalizeLegalFaqItems(
  input: unknown,
): SiteLegalFaqItem[] | null {
  if (input === undefined || input === null) return null;
  if (!Array.isArray(input)) throw new Error('よくある質問の形式が不正です');
  const items: SiteLegalFaqItem[] = [];
  for (const item of input) {
    const fields = readFaqFields(item);
    if (!fields) throw new Error('よくある質問の形式が不正です');
    if (!fields.q && !fields.a) continue;
    if (!fields.q || !fields.a) {
      throw new Error('よくある質問の質問と回答は両方入力してください');
    }
    if (fields.q.length > MAX_LEGAL_FAQ_QUESTION_LENGTH) {
      throw new Error(
        `よくある質問の質問は${MAX_LEGAL_FAQ_QUESTION_LENGTH}文字までです`,
      );
    }
    if (fields.a.length > MAX_LEGAL_FAQ_ANSWER_LENGTH) {
      throw new Error(
        `よくある質問の回答は${MAX_LEGAL_FAQ_ANSWER_LENGTH}文字までです`,
      );
    }
    items.push(fields);
  }
  if (items.length > MAX_LEGAL_FAQ_ITEMS) {
    throw new Error(`よくある質問は最大${MAX_LEGAL_FAQ_ITEMS}件までです`);
  }
  return items.length > 0 ? items : null;
}

/** 読み取り用: FAQ。不正な行は捨て、上限で切り、実質 0 件なら null。 */
export function parseLegalFaqItems(value: unknown): SiteLegalFaqItem[] | null {
  if (!Array.isArray(value)) return null;
  const items: SiteLegalFaqItem[] = [];
  for (const item of value) {
    const fields = readFaqFields(item);
    if (fields && fields.q && fields.a) {
      items.push({
        q: fields.q.slice(0, MAX_LEGAL_FAQ_QUESTION_LENGTH),
        a: fields.a.slice(0, MAX_LEGAL_FAQ_ANSWER_LENGTH),
      });
      if (items.length >= MAX_LEGAL_FAQ_ITEMS) break;
    }
  }
  return items.length > 0 ? items : null;
}

function requireTokushoField(
  value: string | null,
  maxLength: number,
  label: string,
  requiredMessage?: string,
): string {
  if (value === null || value === '') {
    throw new Error(requiredMessage ?? `${label}を入力してください`);
  }
  if (value.length > maxLength) {
    throw new Error(`${label}は${maxLength}文字までです`);
  }
  return value;
}

/**
 * 保存時検証: 特商法表記。
 * 事業者名・責任者・所在地・電話番号・メールアドレスは必須。
 * とくに電話番号は、無ければ表記として成立しないため必ず求める。
 * 追記（additionalNote）は任意で、空なら null。
 * 未指定（null）は未設定（公開側は表記なし）に戻す。
 */
export function normalizeLegalTokusho(input: unknown): SiteLegalTokusho | null {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('特定商取引法に基づく表記の形式が不正です');
  }
  const record = input as Record<string, unknown>;
  const raw: Record<string, string | null> = {};
  for (const key of [
    'businessName',
    'representativeName',
    'address',
    'phone',
    'email',
    'additionalNote',
  ]) {
    const value = record[key];
    if (value !== undefined && value !== null && typeof value !== 'string') {
      throw new Error('特定商取引法に基づく表記の形式が不正です');
    }
    raw[key] = typeof value === 'string' ? value.trim() : null;
  }
  const businessName = requireTokushoField(
    raw.businessName,
    MAX_LEGAL_TOKUSHO_BUSINESS_NAME_LENGTH,
    '事業者名',
  );
  const representativeName = requireTokushoField(
    raw.representativeName,
    MAX_LEGAL_TOKUSHO_REPRESENTATIVE_LENGTH,
    '運営責任者',
  );
  const address = requireTokushoField(
    raw.address,
    MAX_LEGAL_TOKUSHO_ADDRESS_LENGTH,
    '所在地',
  );
  const phone = requireTokushoField(
    raw.phone,
    MAX_LEGAL_TOKUSHO_PHONE_LENGTH,
    '電話番号',
    '電話番号は必ずご記入下さい',
  );
  const email = requireTokushoField(
    raw.email,
    MAX_LEGAL_TOKUSHO_EMAIL_LENGTH,
    'メールアドレス',
  );
  let additionalNote: string | null = null;
  if (raw.additionalNote) {
    if (raw.additionalNote.length > MAX_LEGAL_TOKUSHO_NOTE_LENGTH) {
      throw new Error(`追記は${MAX_LEGAL_TOKUSHO_NOTE_LENGTH}文字までです`);
    }
    additionalNote = raw.additionalNote;
  }
  return { businessName, representativeName, address, phone, email, additionalNote };
}

/**
 * 読み取り用: 特商法表記。必須項目が欠けた保存値は公開しない
 * （不完全な表記を出さないため null に倒す）。追記は空なら null。
 */
export function parseLegalTokusho(value: unknown): SiteLegalTokusho | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const read = (key: string): string | null => {
    const v = record[key];
    return typeof v === 'string' && v.trim() ? v.trim() : null;
  };
  const businessName = read('businessName');
  const representativeName = read('representativeName');
  const address = read('address');
  const phone = read('phone');
  const email = read('email');
  if (!businessName || !representativeName || !address || !phone || !email) {
    return null;
  }
  const note = read('additionalNote');
  return {
    businessName: businessName.slice(0, MAX_LEGAL_TOKUSHO_BUSINESS_NAME_LENGTH),
    representativeName: representativeName.slice(
      0,
      MAX_LEGAL_TOKUSHO_REPRESENTATIVE_LENGTH,
    ),
    address: address.slice(0, MAX_LEGAL_TOKUSHO_ADDRESS_LENGTH),
    phone: phone.slice(0, MAX_LEGAL_TOKUSHO_PHONE_LENGTH),
    email: email.slice(0, MAX_LEGAL_TOKUSHO_EMAIL_LENGTH),
    additionalNote: note ? note.slice(0, MAX_LEGAL_TOKUSHO_NOTE_LENGTH) : null,
  };
}

/** プロジェクトの保存値から、本家へ渡す siteLegal を組み立てる。 */
export function buildSiteLegal(source: {
  siteLegalTermsText: string | null;
  siteLegalPrivacyText: string | null;
  siteLegalFaqItems: SiteLegalFaqItem[] | null;
  siteLegalTokusho: SiteLegalTokusho | null;
}): SiteLegal {
  return {
    termsText: source.siteLegalTermsText,
    privacyText: source.siteLegalPrivacyText,
    faqItems: source.siteLegalFaqItems,
    tokusho: source.siteLegalTokusho,
  };
}
