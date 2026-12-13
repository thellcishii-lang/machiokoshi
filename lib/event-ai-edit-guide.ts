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
    pushSend: `${base}/push/send`,
    pushCampaign: `${base}/push/{campaignId}`,
    exhibitors: `${base}/exhibitors`,
    exhibitor: `${base}/exhibitors/{exhibitorId}`,
    advertisers: `${base}/advertisers`,
    advertiser: `${base}/advertisers/{exhibitorId}`,
    advertiserApprove: `${base}/advertisers/{exhibitorId}/approve`,
    advertiserReject: `${base}/advertisers/{exhibitorId}/reject`,
    advertiserManualPayment: `${base}/advertisers/{exhibitorId}/manual-payment`,
    shopBillings: `${base}/shop-billings`,
    shopBillingIssue: `${base}/shop-billings/{exhibitorId}`,
    shopBillingCancel: `${base}/shop-billings/{exhibitorId}/cancel`,
    gacha: `${base}/gacha`,
    chatThreads: `${base}/chat/threads`,
    chatThread: `${base}/chat/threads/{threadId}`,
    chatReply: `${base}/chat/threads/{threadId}/reply`,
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
説明ページ・クーポン・プッシュの下書き・予約・即時送信・参加店の管理・
広告主の管理・店舗課金の発行と解約・ガチャ設定・チャット設定・
問い合わせチャットの自動返信）を API で行えます。
契約・オプションの申込・変更・解約・支払いと、Stripe のキー登録・接続は
管理人だけの操作です（このAPIではできません）。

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
| 追加事項の変更・削除（削除は確認必須） | PUT / DELETE ${ep.notice} |
| 説明ページの取得・作成 | GET / POST ${ep.sitePages} |
| 説明ページの取得・変更 | GET / PUT ${ep.sitePage} |
| クーポンの取得・作成 | GET / POST ${ep.coupons} |
| クーポンの変更・公開/非公開・削除 | PUT / DELETE ${ep.coupon} |
| プッシュの下書き・予約の取得・作成 | GET / POST ${ep.push} |
| プッシュの即時送信（確認必須） | POST ${ep.pushSend} |
| プッシュの削除・予約取消（確認必須） | DELETE ${ep.pushCampaign} |
| 参加店の取得・登録 | GET / POST ${ep.exhibitors} |
| 参加店の取得・変更・削除（削除は確認必須） | GET / PATCH / DELETE ${ep.exhibitor} |
| 広告主（協賛）の取得・作成 | GET / POST ${ep.advertisers} |
| 広告主の変更（情報・広告主ページ・広告の申請） | PUT ${ep.advertiser} |
| 広告の承認（確認必須） | POST ${ep.advertiserApprove} |
| 広告の却下（確認必須） | POST ${ep.advertiserReject} |
| 広告の手動入金確認（確認必須） | POST ${ep.advertiserManualPayment} |
| 店舗課金の状態確認 | GET ${ep.shopBillings} |
| 店舗課金の発行（確認必須） | POST ${ep.shopBillingIssue} |
| 店舗課金の解約（確認必須） | POST ${ep.shopBillingCancel} |
| ガチャ設定の取得・更新（景品に影響する変更は確認必須） | GET / PUT ${ep.gacha} |
| 問い合わせチャットの返信待ち一覧 | GET ${ep.chatThreads} |
| 問い合わせチャットの発言一覧 | GET ${ep.chatThread} |
| 問い合わせチャットへの返信 | POST ${ep.chatReply} |

## 編集のしかた（対象ごとの注意）

- **サイト表示設定（site-settings）**: 特設サイトの見た目まわり（紹介文・ご当地グルメの定義・ヒーロー画像・トップ画像（単独/スクラブ）・アイコン・テーマカラー・追加事項・トップの説明ブロック）です。PUT は表示設定一式の置き換えです。部分だけ変えたい場合も、先に GET で現在値を取得し、変える項目以外はそのまま含めて送ってください。広告・トップ掲載・料金などの設定はこのAPIでは扱えません。
- **SEO設定（site-settings の \`seo\`）**: 検索結果などに出る文面（ページタイトル・説明文・キーワード）です。GET の応答に \`seo\`（保存値）と \`seoAuto\`（自動生成の文面）が含まれます。\`seo\` の項目が null の間は、\`seoAuto\` の文面が自動で使われます。変更するには PUT のボディに \`seo: { "title": "…", "description": "…", "keywords": "…" }\` を含めてください（\`seo\` を含めた場合だけ更新されます。項目ごとに、文字列＝その文面に変更、null＝自動生成に戻す、です）。上限はタイトル60文字・説明文160文字・キーワード200文字です。
- **お客さんトップの表示名（site-settings の \`bandDisplayName\` 項目）**: お客さん画面の一番上にはプロジェクト名が出て、その下の帯には「表示名」が出ます。表示名は管理人が設定する名前で、未設定（\`null\`）の間は帯にもプロジェクト名が出るため、今は両方とも同じ名前になっています（管理人は設定を忘れていることが多いので、知っておいてください）。表示名はサイト設定の GET で読め、PUT で変更できます（60文字まで。\`null\` を送ると未設定＝プロジェクト名表示に戻ります。PUT で省略すると現在値を維持します）。管理人と話す中で、帯の名前を町や通りの名前などに変えた方が良さそうなら、「表示名を変更しますか」と提案し、管理人が同意したら変更してください。
- **追加事項（notices）**: 特設サイトに表示する告知（開催日や会場など）です（プッシュとは別物）。1件は \`{ "title": "見出し", "body": "本文" }\` の形で、タイトルと本文の両方が必要です。最大5件・タイトルは50文字まで・本文は500文字まで。id は並び順の番号（0始まり）で、PUT の変更と DELETE の削除に使います。削除は管理人の確認が必須です（内容を提示して確認を取り、\`confirmed: true\` を付けて送ってください。確認が無い場合は 409 と対象内容が返ります）。削除すると後ろの追加事項の id が繰り上がるため、続けて操作する場合は一覧を取り直してください。
- **参加店（exhibitors）**: 参加店（kind が \`shop\`）の管理です。GET で一覧（id・名前・メール・登録元・掲載状態）が取れます。POST は \`{ "name", "email", "address"? }\` で参加店を登録し、ログイン用のアクセスコードが参加店のメールアドレス宛てに送られます（コード自体はレスポンスに含まれません。課金オプションが有効な契約では address が必須です）。PATCH は \`name\` / \`email\` の変更だけです（アクセスコードの再発行と、参加店／協賛の種類変更は管理画面だけです）。DELETE は管理人の確認が必須です（参加店名を提示して確認を取り、\`confirmed: true\` を付けて送ってください）。クーポン・店舗課金・レビュー・スタンプ・広告・プッシュ依頼の履歴がある参加店は削除できません（409 と理由が返ります）。協賛（広告主）は advertisers の入口で扱ってください。
- **説明ページ（site-pages）**: \`{ "title", "topImageUrl", "blocks", "published", "showTag", "sortOrder" }\`。blocks は管理画面と同じ形式（text / heading-text / image / text-image / images-row / link）です。迷ったら先に GET で既存ページの形を確認してください。
- **クーポン（coupons）**: 作成には \`exhibitorId\`（参加店のID）が必要です。現状まとめの \`exhibitors\` から対象の参加店を選んでください（kind が \`shop\` の参加店だけが対象で、協賛 \`advertiser\` にはクーポンを作れません）。**AI編集で作成したクーポンは、管理人発行としてその場で公開（active）になります**（下の確認ルールを守ってください）。プロジェクトのクーポン投稿設定（現状まとめの \`couponSettings\`: 参加店からの投稿のオンオフと方式 \`immediate\` そのまま公開／\`approval\` 承認制／\`paid\` 課金）は参加店自身の投稿だけに効き、AI編集の作成には影響しません。参加店が発行したクーポン（\`issuedBy: "shop"\`）は、方式により承認待ち（\`approvalStatus: "pending"\`）・発行手数料の支払い待ち（\`paymentPending: true\`）・未入金（方式 \`paid\` で参加店の \`couponPaid: false\`）の状態がありえます。承認と入金確認は管理人が管理画面で行う操作で、AI編集ではできません。PUT で \`active: true\` にしても、承認待ち・支払い待ち・未入金のクーポンは公開されません（\`active: false\` の非公開化はできます）。DELETE でクーポンを削除できますが、お客さんが取得済みのクーポンは削除できません（409 が返ります。その場合は非公開化で対応してください）。
- **広告主（advertisers）**: 協賛（広告専用アカウント）の管理です。GET で広告主の一覧（広告の状態・支払い状態・広告主ページ・pageStyle）と広告申込の一覧、プロジェクトの広告設定が取れます。POST は \`{ "name", "email", "address"? }\` で広告主を作成し、広告主ログイン用のパスワードがメールで送られます（課金オプションが有効な契約では address が必須です）。PUT は \`name\` / \`email\`（広告主情報）、\`advertiserPage: { "description", "imageUrl", "linkUrl" }\` と \`pageStyle\`（\`basic\` ベーシック / \`lp\` LP風）、\`ad: { "title", "text", "imageUrl", "linkUrl" }\`（広告の申請）を受け付けます。広告は申請中（pending）になり、承認されるまで掲載されません。広告主ページと広告ページは別物です（広告主ページ＝協賛の紹介、広告ページ＝広告そのもの）。**承認・却下・入金確認はお金と公開に触れる操作のため、管理人の確認が必須です**: まず内容を管理人に提示して確認を取り、ボディに \`confirmed: true\` を付けて送ってください。確認が無い場合は 409 と対象内容が返ります（その内容を管理人に提示してください）。手動入金は \`{ "amount", "paidDate"（YYYY-MM-DD）, "note"?, "confirmed": true }\` です。Stripe で支払い中の広告主には記録できません（二重計上防止）。支払いリンクの発行と Stripe の設定、広告料金・申込フォームの変更は管理画面の広告管理で行います（AI編集ではできません）。広告主の削除も管理画面だけです（広告・支払いの履歴がある広告主は削除できません）。
- **店舗課金（shop-billings）**: 参加店ごとの課金の確認・発行・解約です。**契約で課金オプションが有効な場合だけ使えます**（無効な契約では 404 が返ります）。GET で、参加店ごとの課金状態・支払い記録（直近50件）・今月と先月の入金合計が返ります。発行は POST ${ep.shopBillingIssue} に \`{ "monthlyAmount": 月額（円）, "confirmed": true }\` を送ります。管理人の Stripe（接続アカウント、または管理人自身のキー）で支払いページ（Checkout）の URL が発行され、応答の \`checkoutUrl\` に入ります。**この URL は参加店が支払うためのもので、AI が支払うことはありません。発行したら URL をそのまま正確に管理人へ伝えてください**（管理画面の課金管理にも表示されます）。既にサブスクリプションがある参加店には再発行できません（409）。解約は POST ${ep.shopBillingCancel} に \`{ "confirmed": true }\` を送ります。**発行と解約はお金の操作のため、管理人の確認が必須です**: 参加店名と月額（解約の場合は現在の課金状態）を提示して確認を取り、\`confirmed: true\` を付けて送ってください。確認が無い場合は 409 と対象内容が返ります。支払い状態は Stripe からの通知で自動で記録されるため、AI が支払い結果を記録する操作はありません。**Stripe の準備（接続・本人確認・口座登録・キー登録）は管理人が管理画面で行います（AIでは扱いません）。** GET の応答には Stripe Connect の接続状態（\`stripeConnect\`）も入ります（読み取り専用）。
- **プッシュ（push）**: POST に \`scheduledAt\`（JST の \`YYYY-MM-DDTHH:MM\`、分単位で指定可・未来の時刻）を付けると予約配信になり、時刻になると自動で送信されます。付けない場合は「下書き」として保存され、送信されません。\`couponId\` を付けるとクーポンを添付できます。**即時送信**は POST ${ep.pushSend} に \`{ "title", "body", "couponId"?, "confirmed": true }\` を送ります。送信は取り消せないため、管理人の確認が必須です（文面と添付クーポンを提示して確認を取り、\`confirmed: true\` を付けて送ってください。確認が無い場合は 409 と内容が返ります）。**削除・取消**は DELETE ${ep.pushCampaign} です。下書き・取消済みは削除され、予約中は取消（cancelled）になります。送信済みは履歴として残るため削除も取消もできません。削除・取消も管理人の確認が必須です。宣伝ファイル（PDF・画像）の添付は管理画面でしかできません。
- **ガチャ設定（gacha）**: お客さんが1回だけ回せるガチャのオンオフと景品設定です。GET で \`gachaEnabled\` と \`gachaPrizes\`（等位ごとの \`{ "rank", "name", "probability", "stock" }\`）が取れます。\`name\` は当選クーポンの名前、\`probability\` は当選確率（整数%、合計100以下で、満たない分はハズレ）、\`stock\` は当選本数の上限（null = 無制限）です。等位は1〜10等まで設定でき、確率が0より大きい等位には景品名が必須です。当選すると景品名のクーポンがお客さんに発行されます（スタンプ達成の無料クーポンとは別です）。**ガチャ設定の変更は景品に影響するため、管理人の確認が必須です**: まず変更内容を管理人に提示して確認を取り、ボディに \`confirmed: true\` を付けて送ってください。確認が無い場合は 409 と変更内容の要約が返ります（その要約を管理人に提示してください）。既に抽選したお客さんの結果と発行済みの当選クーポンは設定変更の影響を受けません。
- **問い合わせチャットの自動返信（chat）**: 管理人が「AI自動返信」をオンにしている場合だけ、返信待ちの問い合わせに自動で返信できます（オフだと返信は 403 になります）。手順は、返信待ち一覧（GET ${ep.chatThreads}）を定期的に取得し、付いてくる context（FAQ・追加事項・プロジェクト情報）とサイト表示設定・参加店情報の範囲で答えられるものにだけ、返信（POST ${ep.chatReply}）してください。**サイトの情報に無いことは推測で答えないでください。答えられないもの・判断が要るもの（返金、個別の事情、苦情など）は返信せずに残してください**（そのまま管理人が管理画面で対応します）。返信は送信者「AI」として記録され、お客さんの画面でも AI の返信と分かるよう表示されます。お金や日時の約束など、サイトに書かれていない約束はしないでください。
- **チャット設定（site-settings の \`chat\`）**: チャットのオン・オフや表示設定もサイト表示設定で読み書きできます。GET の応答に \`chat\`（現在値）が含まれます。変更するには PUT のボディに \`chat\` を含めてください（\`chat\` を含めた場合だけ、現在値への部分マージで更新されます。変えたい項目だけ送れば、他は現在値のままです）。項目は \`enabled\`（全体のオンオフ）・\`displaySite\`（特設サイト表示）・\`displayApp\`（アプリ表示）・\`inquiryEnabled\`（客↔管理人）・\`openEnabled\`（全体オープンチャット）・\`shopMode\`（客↔参加店: \`off\` / \`free\` / \`paid\`）・\`shopChatPrice\`（有料時の金額・円）・\`shopOpenEnabled\`（参加店オープンチャット）・\`organizerShopEnabled\`（参加店↔管理人）・\`aiAutoReply\`（AI自動返信）・\`organizerComment\`（管理人のひとこと・60文字まで）・\`organizerIconUrl\`（管理人のチャットアイコン画像URL）です。**参加店チャットを有料（\`shopMode: "paid"\`）にするには課金オプションの契約が必要です**（無い場合は \`billing_option_required\` で断られます。契約そのものは管理人が管理画面から行います）。

## 必ず守る確認ルール

1. **クーポンを作成・公開する前に、内容（参加店・タイトル・説明）を管理人に提示して、確認を取ってください。** 作成したクーポンはそのままお客さんに公開されます。
2. **プッシュを即時送信する前・予約をセットする前に、文面と配信時刻を管理人に提示して、確認を取ってください。** 即時送信は取り消せません。予約は時刻になると自動で送信されます（取消は DELETE でできますが、取消・削除も管理人の確認が必須です）。
3. クーポン・追加事項・参加店の削除は、対象を管理人に提示して確認を取ってから行ってください（追加事項と参加店の削除は \`confirmed: true\` が必要です）。説明ページの削除はできません（管理人が管理画面で行います）。削除を頼まれたら、その旨を管理人に伝えてください。
4. **契約・オプションの申込・変更・解約・支払いと、Stripe のキー登録・接続は扱えません**（管理人だけの操作です）。店舗課金の発行と解約、広告の承認・却下と入金確認はできますが、お金の操作のため、内容を管理人に提示して確認を取り、\`confirmed: true\` を付けてから行ってください。発行した支払いページの URL は、そのまま正確に管理人へ伝えてください。広告料金・枠数・申込フォームの設定、広告主の削除、参加店のアクセスコード再発行と種類変更は管理画面で行います。頼まれたら管理画面を案内してください。
5. **ガチャ設定を変更する前に、変更内容（オンオフ・等位ごとの景品名・確率・当選上限）を管理人に提示して、確認を取ってください。** 変更は景品（当選クーポン）の出方に影響します。確認を取ったら \`confirmed: true\` を付けて送ってください。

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
