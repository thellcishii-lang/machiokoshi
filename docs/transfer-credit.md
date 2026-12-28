# 転送クレジット（TC）— 町おこし先行実装

石井さん決定（2026-12-28）: 原価 ¥1,000 分 = 1,000,000 TC。
1,000,000 TC を ¥2,500 のサブスクで売る。使用率 50%超で黄色、
75%超で赤、100%でお客さんは開けても転送できない。
まず町おこしで作って確認し、その後 Push-taro シリーズ全てへ。

石井さん決定（2026-12-29）:
- 町おこしは月額 ¥39,800 で購読者無制限・配信無制限。
  ¥78,000 の料金段階は廃止（システム側 lib/pricing.ts が正。
  公開LPの文言修正は石井さん。5万人枠・¥78,000 表記が残っていれば指摘のみ）。
- TC は契約単位でプール（プロジェクト3つまでで共有）。
  基本枠は契約ごとに月1パック含む。
- 100%時のお客さん文言は「ただいま混み合っています」。
- 追加購入は ¥2,500/パック・月のサブスク（解約まで毎月続く）。
  途中追加は価格だけ日割り、枠はその月も満額 +1,000,000 TC/パック。
- リセットは請求サイクル基準。次回引き落とし日にリセットし、
  基本1パック + 購入パックから開始する（繰り越しなし）。
  例: 20日目に追加 → 価格は残り約1/3の日割り、枠は即 +1,000,000 TC。
  次回引き落とし日にリセットして 2,000,000 TC から開始。

## 単位の数学

- 1 TC = 原価 ¥0.001（¥1,000 ÷ 1,000,000 TC）
- 帯域 $0.20/GiB・為替 ¥162/$（2026-12-28 試算）:
  0.4MB の表示 ≈ ¥0.0127 ≈ 13 TC。ページを毎回転送すると
  1回開くごとに十数 TC。
- Firestore 読み取り $0.038/10万・書き込み $0.115/10万・
  リクエスト $0.40/100万: 小さい API 1回 ≈ ¥0.001 ≈ 1 TC。
- 効くのは「開く回数 × 転送量」。クーポン消込そのものは誤差。

## 低転送の形（DX-taro 方式の当て方）

- 公開データ（/public 等）は CDN キャッシュ
  （s-maxage=300, stale-while-revalidate=3600）＋
  Service Worker の端末キャッシュ（6時間はネットワークに出ない）。
- お客さん画面は公開データを localStorage にも持ち、
  TC 上限で転送が止まってもキャッシュで開く。
- 毎日ログインは状態を端末に持ち、同日は取得 API を呼ばない。
  チェックインは小さい API 1回 ≈ 1 TC。
- TC 計測の書き込み自体も集約する（5,000 TC か 30秒で1回）。
  残高確認は15秒キャッシュ。計測が原価を増やさない形。
- 目標: 5万人が毎日ログインしても月約150万 TC
  （原価約 ¥1,500、キャッシュ分を引いて約 ¥1,150）。
  基本枠1パック（100万 TC）を超える分は追加パック ¥2,500。

## 枠と購入

- 基本枠: 契約ごとに月1パック含む（3プロジェクトでプール）。
  請求サイクル（次回引き落とし日）でリセット。請求日が未設定の
  契約だけ、請求日が分かるまで暦月（JST）で暫定リセットする。
- 追加: 1パック = 100万 TC / ¥2,500・月のサブスク。
- 購入API: `POST /api/events/{eventId}/transfer-credit/purchase`
  （管理人本人）。Square Payments API で日割り分をその場で課金し、
  Subscriptions API の price_override_money を
  ¥39,800 + ¥2,500×購入パック数 に変更して次回から合算する。
  枠は課金成功後に即時満額で反映する。
  日割りが ¥100 未満のときは即時課金しない（Square 最低金額）。
- Square 資格情報は環境変数のみ: `SQUARE_ACCESS_TOKEN`（必須）、
  `SQUARE_API_BASE_URL`（任意）、`SQUARE_VERSION`（任意）。
  未設定の間は購入APIが 503 で止まり枠は増えない。
  実リンク・実キーは作っていない。
- Square 顧客/保存カード/本体サブスク ID は契約 config に保存する
  （本家契約との紐付け方法は要確認。STATIC 価格プランが前提）。
- 決済完了後の反映（本家連携）: HMAC署名で
  `POST /api/events/{eventId}/transfer-credit`
  に `{ "purchasedPacks": N, "subscriptionStatus": "active",
  "cycleStartDate": "YYYY-MM-DD", "nextBillingDate": "YYYY-MM-DD" }`
  を送ると枠と請求サイクルに反映される。解約時は 0 に戻す。

## 止める範囲

- 止める: お客さん向けデータ転送 API
  （public / クーポン / お知らせ / マイ系 / ログインボーナス /
  ガチャ / 登録 / チャット / レビュー等。分類は
  lib/transfer-credit.ts の CUSTOMER_ACTIONS）。
  100%で 429 `transfer_credit_exhausted`、文言「ただいま混み合っています」。
- 止めない: 管理人・参加店・協賛・AI連携・課金の API、
  画面の殻（静的）と端末キャッシュ。
- 台帳が読めないときは止めない（計測障害で画面を落とさない）。

## 台帳

- `organizers/{contractId}/transferCredit/config`
  { includedPacks, purchasedPacks, subscriptionStatus,
    cycleStartDate, nextBillingDate,
    squareCustomerId, squareCardId, squareSubscriptionId }
- `organizers/{contractId}/transferCredit/{サイクル開始日}`
  { usedTc, requests, bytes, byAction, byProject }
- 契約が引けないプロジェクトは `events/{eventId}/transferCredit`
  配下の単独プール。旧・プロジェクト単位台帳（#108）の使用量は
  プール移行で引き継がない（二重計上防止）。

## 要確認

- 契約ごとの請求日（cycleStartDate / nextBillingDate）を本家から
  どう送るか。未設定の間は暦月暫定リセット。
- Square 顧客/保存カード/本体サブスク ID の紐付け方法
  （本体契約が STATIC 価格プランかも含む）。
- `SQUARE_ACCESS_TOKEN` の設定（Secret Manager 等）と
  本番での少額テスト（日割り即時課金＋次回合算の確認）。
- 公開LPの 5万人枠・¥78,000 表記の修正（石井さん）。
- 管理画面の文言（現在は日本語のみ。他言語は要確認）。
