// lib/measurement-guide.ts
// 公開後の計測（GSC・GA4）について、連携した AI が管理人へ促すための
// 文面と手順の正本（純粋データ）。
//
// 石井さん 2027-01-01: 公開したら AI が GSC・GA4 の設定を促す。
// 連携は Google OAuth（「それの方が、お客さんは簡単だよね」）で、
// 管理人は承認画面で許可を押すだけ。登録・細かな設定はシステムが行い、
// AI は measurement-report で数字を読んで解析する（敏腕エンジニア並み）。
// 細かな計測（問い合わせ・予約・申し込み画面を開いた等）は
// 「そういうことも出来るから、どこまで入れますか」と AI が聞く。

/** 公開直後に AI が管理人へそのまま伝える促し文（石井さんの文面）。 */
export const MEASUREMENT_PROMPT = [
  '公開したら、まずは、Googleに見つけてもらえるようにGSCの設定をします。また、サイトの来訪者の動向を見るのにGA4も入れるとより細やかな来訪者の動向がわかるようになります。',
  '',
  '連携は、管理画面の「Googleと連携する」ボタンを押して、Googleの承認画面で許可していただくだけです。登録や細かな設定は、後はわたしが必要な設定などを致します。敏腕エンジニアのような高度な解析も出来るようになります。',
].join('\n');

/** 計測の深さの選択肢。AI は公開後に「どこまで入れますか」と聞く。 */
export const MEASUREMENT_DEPTH_OPTIONS = [
  {
    key: 'basic',
    label: '基本（来訪者数・流入元・よく見られるページ）',
    events: ['page_view'],
  },
  {
    key: 'actions',
    label:
      '行動まで（問い合わせ画面・予約ページ・申し込み画面を開いた人数）',
    events: [
      'page_view',
      'inquiry_open',
      'reservation_open',
      'signup_open',
      'apply_open',
    ],
  },
  {
    key: 'full',
    label:
      '完了まで（問い合わせ送信・申し込み完了・クーポン取得まで）',
    events: [
      'page_view',
      'inquiry_open',
      'reservation_open',
      'signup_open',
      'apply_open',
      'inquiry_submit',
      'signup_submit',
      'coupon_claim',
    ],
  },
] as const;

export type MeasurementDepthKey =
  (typeof MEASUREMENT_DEPTH_OPTIONS)[number]['key'];

/** GA4 へ送る計測イベント名の正本。画面側の発火はこの名前を使う。 */
export const MEASUREMENT_EVENTS = {
  inquiryOpen: 'inquiry_open',
  reservationOpen: 'reservation_open',
  signupOpen: 'signup_open',
  applyOpen: 'apply_open',
  inquirySubmit: 'inquiry_submit',
  signupSubmit: 'signup_submit',
  couponClaim: 'coupon_claim',
} as const;

/**
 * AI が管理人と一緒に進める手順。
 * 管理人の操作は Google OAuth の承認だけ。登録・設定はシステムが行う。
 */
export const MEASUREMENT_STEPS = [
  '公開（必須項目の完了と特設サイトの最終確認）が済んだら、まず MEASUREMENT_PROMPT の文面で GSC・GA4 の設定を促してください。管理人が「後で」と言ったら無理に進めず、次回接続時に改めて促してください。',
  '計測の深さを聞いてください: 「問い合わせの画面を開いた、予約ページを開いた、申し込み画面まで来た、という人の動向まで分かる形にも出来ます。そういう動きが無ければサイトの見直しが必要だと分かります。どこまで入れますか」と、基本／行動まで／完了までの選択肢で聞いてください。',
  '連携は Google OAuth です。管理人に、管理画面の特設サイト編集「SEO設定」にある「Googleと連携する」ボタンを押してもらい、Google の承認画面で許可してもらってください。管理人の操作はそれだけです。GSC のプロパティ追加・所有権確認・サイトマップ送信、GA4 のプロパティとデータストリーム作成・測定IDの保存・キーイベント登録は、承認後にシステムが自動で行います。測定IDや確認コードをチャットで受け取る必要はありません。',
  '承認が済んだら measurement-setup（GET）で連携状態と各手順の結果を確認してください。未完了の手順（所有権確認の反映待ち、GAアカウント未作成など）が残っていたら、measurement-setup（POST）で設定を再実行してください。GAアカウント自体が無い場合だけ、管理人に analytics.google.com でアカウントを1つ作ってもらう案内を1手順ずつ行い、作成後に再実行してください。',
  '運用: 数字は measurement-report?days=1|7|28|90 で読めます。「昨日は申し込み画面まで何人来ましたか」のような問いに、24時間・7日・28日・3か月の複数時間軸とページ別・流入元別で答えてください。問い合わせ・予約・申し込み画面を開く動きが無ければ、サイトの見直しが必要だと具体的に提案してください。',
] as const;

export interface MeasurementGoogleOAuthStatus {
  /** 運営側の OAuth 設定が入っているか */
  available: boolean;
  connected: boolean;
  email: string | null;
  gaPropertyId: string | null;
  gscVerified: boolean;
  needsGaAccount: boolean;
}

export interface MeasurementGuide {
  prompt: string;
  depthQuestion: string;
  depthOptions: typeof MEASUREMENT_DEPTH_OPTIONS;
  steps: typeof MEASUREMENT_STEPS;
  gaConfigured: boolean;
  gscConfigured: boolean;
  googleOAuth: MeasurementGoogleOAuthStatus;
}

export function buildMeasurementGuide(input: {
  gaMeasurementId: string | null;
  googleSiteVerification: string | null;
  googleOAuth?: MeasurementGoogleOAuthStatus;
}): MeasurementGuide {
  return {
    prompt: MEASUREMENT_PROMPT,
    depthQuestion:
      '問い合わせの画面を開いた、予約ページを開いた、申し込み画面まで来た、という人の動向まで分かる形にも出来ます。どこまで入れますか。',
    depthOptions: MEASUREMENT_DEPTH_OPTIONS,
    steps: MEASUREMENT_STEPS,
    gaConfigured: input.gaMeasurementId !== null,
    gscConfigured: input.googleSiteVerification !== null,
    googleOAuth: input.googleOAuth ?? {
      available: false,
      connected: false,
      email: null,
      gaPropertyId: null,
      gscVerified: false,
      needsGaAccount: false,
    },
  };
}
