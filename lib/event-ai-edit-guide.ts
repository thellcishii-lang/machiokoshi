// lib/event-ai-edit-guide.ts
// AI編集の「AI向け接続ガイド」の本文を組み立てる純粋関数。
// 初詣の AI編集 v1 と同じ設計の移植で、
// 対象項目と文言を町おこし（プロジェクト・管理人・参加店）に合わせたもの。
//
// 管理人は自分の AI に「このURLを読んで接続して」と渡すだけ。
// ガイドは公開ページ（/ai-edit-guide）で text/plain の Markdown として
// 配る。キー自体は載せない（キーは管理人が別途 AI に渡す）。
// AI取説（機種別マニュアル）と同じ渡し方。

/** AI側 API のエンドポイント一覧を origin とプロジェクトIDから組み立てる。 */
export function aiEditEndpoints(origin: string, eventId: string) {
  const base = `${origin.replace(/\/+$/, '')}/api/ai/v1/events/${encodeURIComponent(eventId)}`;
  return {
    summary: base,
    siteSettings: `${base}/site-settings`,
    notices: `${base}/notices`,
    notice: `${base}/notices/{noticeId}`,
    sitePages: `${base}/site-pages`,
    sitePage: `${base}/site-pages/{pageId}`,
    coupons: `${base}/coupons`,
    coupon: `${base}/coupons/{couponId}`,
    push: `${base}/push`,
    advertisers: `${base}/advertisers`,
    advertiser: `${base}/advertisers/{exhibitorId}`,
    advertiserApprove: `${base}/advertisers/{exhibitorId}/approve`,
    advertiserReject: `${base}/advertisers/{exhibitorId}/reject`,
    advertiserManualPayment: `${base}/advertisers/{exhibitorId}/manual-payment`,
    shopBillings: `${base}/shop-billings`,
  };
}

/**
 * 接続ガイドの本文（Markdown）。
 * eventId は管理人のプロジェクトIDに置き換えて使うプレースホルダ入りの
 * 汎用版。origin はこのアプリの公開オリジン。
 */
export function buildAiEditGuide(origin: string): string {
  const root = origin.replace(/\/+$/, '');
  const ep = aiEditEndpoints(root, '{eventId}');
  return `# Push-taro 町おこし「AI編集」接続ガイド

このガイドは、Push-taro 町おこしの管理人から編集を頼まれた AI のためのものです。
管理人の代わりに、管理画面で行う編集（特設サイトの表示設定・追加事項・
説明ページ・クーポン・プッシュの下書きと予約・広告主の管理）を API で行えます。

## 接続方法

- すべてのリクエストに、ヘッダ \`X-AI-Key: ＜管理人から受け取ったAI編集キー＞\` を付けてください。
- URL の \`{eventId}\` は、管理人のプロジェクトIDに置き換えてください（管理人に確認してください）。
- リクエスト・レスポンスは JSON です（このガイドだけはテキストです）。
- まずは現状まとめ（GET ${ep.summary}）を取得して、プロジェクトの状態と各コンテンツの件数、参加店の一覧を把握してから編集してください。

## できること（エンドポイント）

| 操作 | メソッドとURL |
|---|---|
| プロジェクトの現状まとめ | GET ${ep.summary} |
| サイト表示設定の取得・更新 | GET / PUT ${ep.siteSettings} |
| 追加事項の取得・追加 | GET / POST ${ep.notices} |
| 追加事項の変更 | PUT ${ep.notice} |
| 説明ページの取得・作成 | GET / POST ${ep.sitePages} |
| 説明ページの取得・変更 | GET / PUT ${ep.sitePage} |
| クーポンの取得・作成 | GET / POST ${ep.coupons} |
| クーポンの変更・公開/非公開・削除 | PUT / DELETE ${ep.coupon} |
| プッシュの下書き・予約の取得・作成 | GET / POST ${ep.push} |
| 広告主（協賛）の取得・作成 | GET / POST ${ep.advertisers} |
| 広告主の変更（情報・広告主ページ・広告の申請） | PUT ${ep.advertiser} |
| 広告の承認（確認必須） | POST ${ep.advertiserApprove} |
| 広告の却下（確認必須） | POST ${ep.advertiserReject} |
| 広告の手動入金確認（確認必須） | POST ${ep.advertiserManualPayment} |
| 店舗課金の状態確認（読み取り専用） | GET ${ep.shopBillings} |

## 編集のしかた（対象ごとの注意）

- **サイト表示設定（site-settings）**: 特設サイトの見た目まわり（紹介文・ご当地グルメの定義・ヒーロー画像・トップ画像（単独/スクラブ）・アイコン・テーマカラー・追加事項・トップの説明ブロック）です。PUT は表示設定一式の置き換えです。部分だけ変えたい場合も、先に GET で現在値を取得し、変える項目以外はそのまま含めて送ってください。広告・トップ掲載・料金などの設定はこのAPIでは扱えません。
- **SEO設定（site-settings の \`seo\`）**: 検索結果などに出る文面（ページタイトル・説明文・キーワード）です。GET の応答に \`seo\`（保存値）と \`seoAuto\`（自動生成の文面）が含まれます。\`seo\` の項目が null の間は、\`seoAuto\` の文面が自動で使われます。変更するには PUT のボディに \`seo: { "title": "…", "description": "…", "keywords": "…" }\` を含めてください（\`seo\` を含めた場合だけ更新されます。項目ごとに、文字列＝その文面に変更、null＝自動生成に戻す、です）。上限はタイトル60文字・説明文160文字・キーワード200文字です。
- **追加事項（notices）**: 特設サイトに表示する告知（開催日や会場など）です（プッシュとは別物）。1件は \`{ "title": "見出し", "body": "本文" }\` の形で、タイトルと本文の両方が必要です。最大5件・タイトルは50文字まで・本文は500文字まで。id は並び順の番号（0始まり）で、PUT の変更に使います。
- **説明ページ（site-pages）**: \`{ "title", "topImageUrl", "blocks", "published", "showTag", "sortOrder" }\`。blocks は管理画面と同じ形式（text / heading-text / image / text-image / images-row / link）です。迷ったら先に GET で既存ページの形を確認してください。
- **クーポン（coupons）**: 作成には \`exhibitorId\`（参加店のID）が必要です。現状まとめの \`exhibitors\` から対象の参加店を選んでください（kind が \`shop\` の参加店だけが対象で、協賛 \`advertiser\` にはクーポンを作れません）。**AI編集で作成したクーポンは、管理人発行としてその場で公開（active）になります**（下の確認ルールを守ってください）。プロジェクトのクーポン投稿設定（現状まとめの \`couponSettings\`: 参加店からの投稿のオンオフと方式 \`immediate\` そのまま公開／\`approval\` 承認制／\`paid\` 課金）は参加店自身の投稿だけに効き、AI編集の作成には影響しません。参加店が発行したクーポン（\`issuedBy: "shop"\`）は、方式により承認待ち（\`approvalStatus: "pending"\`）・発行手数料の支払い待ち（\`paymentPending: true\`）・未入金（方式 \`paid\` で参加店の \`couponPaid: false\`）の状態がありえます。承認と入金確認は管理人が管理画面で行う操作で、AI編集ではできません。PUT で \`active: true\` にしても、承認待ち・支払い待ち・未入金のクーポンは公開されません（\`active: false\` の非公開化はできます）。DELETE でクーポンを削除できますが、お客さんが取得済みのクーポンは削除できません（409 が返ります。その場合は非公開化で対応してください）。
- **広告主（advertisers）**: 協賛（広告専用アカウント）の管理です。GET で広告主の一覧（広告の状態・支払い状態・広告主ページ・pageStyle）と広告申込の一覧、プロジェクトの広告設定が取れます。POST は \`{ "name", "email", "address"? }\` で広告主を作成し、広告主ログイン用のパスワードがメールで送られます（課金オプションが有効な契約では address が必須です）。PUT は \`name\` / \`email\`（広告主情報）、\`advertiserPage: { "description", "imageUrl", "linkUrl" }\` と \`pageStyle\`（\`basic\` ベーシック / \`lp\` LP風）、\`ad: { "title", "text", "imageUrl", "linkUrl" }\`（広告の申請）を受け付けます。広告は申請中（pending）になり、承認されるまで掲載されません。広告主ページと広告ページは別物です（広告主ページ＝協賛の紹介、広告ページ＝広告そのもの）。**承認・却下・入金確認はお金と公開に触れる操作のため、管理人の確認が必須です**: まず内容を管理人に提示して確認を取り、ボディに \`confirmed: true\` を付けて送ってください。確認が無い場合は 409 と対象内容が返ります（その内容を管理人に提示してください）。手動入金は \`{ "amount", "paidDate"（YYYY-MM-DD）, "note"?, "confirmed": true }\` です。Stripe で支払い中の広告主には記録できません（二重計上防止）。支払いリンクの発行と Stripe の設定、広告料金・申込フォームの変更は管理画面の広告管理で行います（AI編集ではできません）。広告主の削除も管理画面だけです（広告・支払いの履歴がある広告主は削除できません）。
- **店舗課金（shop-billings）**: 参加店ごとの課金状態の確認です（読み取り専用）。**契約で課金オプションが有効な場合だけ使えます**（無効な契約では 404 が返ります）。GET で、参加店ごとの課金状態・支払い記録（直近50件）・今月と先月の入金合計が返ります。支払い状態は Stripe からの通知で自動で記録されるため、AI が支払い結果を記録する操作はありません。支払いリンクの発行と解約は管理画面の課金管理で行います（AI編集ではできません）。**Stripe の準備は管理人が管理画面で行います（AIでは扱いません）。通常は課金管理の「Stripeを接続する」から、Stripe の画面で本人確認と入金口座の登録を済ませる形です（APIキーの貼り付けは要りません）。接続済みの契約では、発行した支払いページは接続アカウント上の決済になり、支払いは管理人の名前で入金されます。接続を使わない契約では、管理人自身の Stripe キー（APIキーと Webhook シークレット）の保存が代替経路になります。その登録・変更も管理画面でのみ行います。** GET の応答には Stripe Connect の接続状態（\`stripeConnect\`）も入ります（読み取り専用）。
- **プッシュ（push）**: POST に \`scheduledAt\`（JST の \`YYYY-MM-DDTHH:MM\`、分単位で指定可・未来の時刻）を付けると予約配信になり、時刻になると自動で送信されます。付けない場合は「下書き」として保存され、送信されません。\`couponId\` を付けるとクーポンを添付できます。**即時送信はできません。** 宣伝ファイル（PDF・画像）の添付は管理画面でしかできません。

## 必ず守る確認ルール

1. **クーポンを作成・公開する前に、内容（参加店・タイトル・説明）を管理人に提示して、確認を取ってください。** 作成したクーポンはそのままお客さんに公開されます。
2. **プッシュの予約をセットする前に、文面と配信時刻を管理人に提示して、確認を取ってください。** 予約は時刻になると自動で送信され、取り消しは管理画面でしかできません。
3. クーポンの削除は、対象（参加店・タイトル）を管理人に提示して確認を取ってから行ってください。追加事項・説明ページの削除はできません（管理人が管理画面で行います）。削除を頼まれたら、その旨を管理人に伝えてください。
4. 課金オプション（参加店課金）・広告オプション・契約まわり、参加店のアカウントまわりは扱えません。広告主（協賛）の作成・変更と広告の申請はできますが、広告の承認・却下と入金確認は、内容を管理人に提示して確認を取り、\`confirmed: true\` を付けてから行ってください。支払いリンクの発行、広告料金・枠数・申込フォームの設定、広告主の削除は管理画面の広告管理で行います。頼まれたら管理画面を案内してください。

## レスポンスとエラー

- 成功レスポンスには \`summary\`（変更内容の要約）が入っています。作業の報告を管理人にするときは、この要約を使ってください。
- エラーは理由が文章で返ります（\`error\` 項目）。読んで内容を直し、再送してください。同じエラーを繰り返さないでください。
- 401 の場合はキーが失効している可能性があります。再送を繰り返さず、管理人に管理画面でキーの状態を確認してもらってください。
- 429 の場合は利用回数の上限です。レスポンスの \`retryAfterSeconds\` 秒待ってから再試行してください。

## セキュリティ

- AI編集キーは他人に教えないでください。漏れた可能性がある場合は、管理人が管理画面からキーを失効して新しいキーを発行します。
- キーはこのプロジェクトにだけ効きます。他のプロジェクトの編集を頼まれたら、そのプロジェクト用のキーを別途受け取ってください。
`;
}
