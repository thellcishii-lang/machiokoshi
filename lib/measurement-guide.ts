// lib/measurement-guide.ts
// 公開後の計測（GSC・GA4）について、連携した AI が管理人へ促すための
// 文面と手順の正本（純粋データ）。
//
// 石井さん 2027-01-01: 公開したら AI が GSC・GA4 の設定を促し、
// 登録は管理人本人がやる必要があるが一緒に進め、連携できたら
// AI が必要な設定と解析（敏腕エンジニア並み）を行う形にする。
// 細かな計測（問い合わせ・予約・申し込み画面を開いた等）は
// 「そういうことも出来るから、どこまで入れますか」と AI が聞く。

/** 公開直後に AI が管理人へそのまま伝える促し文（石井さんの文面）。 */
export const MEASUREMENT_PROMPT = [
  '公開したら、まずは、Googleに見つけてもらえるようにGSCの設定をします。また、サイトの来訪者の動向を見るのにGA4も入れるとより細やかな来訪者の動向がわかるようになります。',
  '',
  '登録はそちらでやる必要があるのですが、一緒に進めて行きましょう。登録出来たら、わたしと連携してくれたら、後はわたしが必要な設定などを致します。敏腕エンジニアのような高度な解析も出来るようになります。',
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
 * 登録そのもの（Google アカウントでの操作）は管理人本人しかできない。
 * AI は画面を1手順ずつ案内し、受け取った値を設定 API で入れる。
 */
export const MEASUREMENT_STEPS = [
  '公開（必須項目の完了と特設サイトの最終確認）が済んだら、まず MEASUREMENT_PROMPT の文面で GSC・GA4 の設定を促してください。管理人が「後で」と言ったら無理に進めず、次回接続時に改めて促してください。',
  '計測の深さを聞いてください: 「問い合わせの画面を開いた、予約ページを開いた、申し込み画面まで来た、という人の動向まで分かる形にも出来ます。そういう動きが無ければサイトの見直しが必要だと分かります。どこまで入れますか」と、基本／行動まで／完了までの選択肢で聞いてください。',
  'GSC（Google Search Console）: 管理人に search.google.com/search-console を開いてもらい、特設サイトのURLでプロパティを追加するよう案内してください。所有権の確認は「HTMLタグ」方式を選び、表示されたメタタグ（または content の値）をこのチャットに貼ってもらってください。受け取ったら site-settings の googleSiteVerification に保存し、管理人に「確認」ボタンを押してもらってください。確認できたら、サイトマップの送信まで案内してください。',
  'GA4（Google アナリティクス）: 管理人に analytics.google.com でプロパティとウェブデータストリームを作成してもらい、測定 ID（G-XXXXXXXXXX）をこのチャットに貼ってもらってください。受け取ったら site-settings の gaMeasurementId に保存してください。保存した時点でお客さん画面と特設サイトの計測が始まります。',
  '連携: 管理人に、GSC と GA4 の画面で AI（この会話）が数字を読める形にしてもらってください（画面の共有・スクリーンショット・エクスポートの受け渡し、または AI が直接ログインできる環境ならその連携）。連携できたら、キーイベント（問い合わせ送信・申し込み完了など選んだ深さの完了イベント）の印付け、カスタムディメンション、内部トラフィック除外など、細かな設定は AI が案内・実施してください。',
  '運用: 連携後は「昨日は申し込み画面まで何人来ましたか」のような問いに、24時間・7日・28日・3か月の複数時間軸とページ別・流入元別で答えてください。問い合わせ・予約・申し込み画面を開く動きが無ければ、サイトの見直しが必要だと具体的に提案してください。',
] as const;

export interface MeasurementGuide {
  prompt: string;
  depthQuestion: string;
  depthOptions: typeof MEASUREMENT_DEPTH_OPTIONS;
  steps: typeof MEASUREMENT_STEPS;
  gaConfigured: boolean;
  gscConfigured: boolean;
}

export function buildMeasurementGuide(input: {
  gaMeasurementId: string | null;
  googleSiteVerification: string | null;
}): MeasurementGuide {
  return {
    prompt: MEASUREMENT_PROMPT,
    depthQuestion:
      '問い合わせの画面を開いた、予約ページを開いた、申し込み画面まで来た、という人の動向まで分かる形にも出来ます。どこまで入れますか。',
    depthOptions: MEASUREMENT_DEPTH_OPTIONS,
    steps: MEASUREMENT_STEPS,
    gaConfigured: input.gaMeasurementId !== null,
    gscConfigured: input.googleSiteVerification !== null,
  };
}
