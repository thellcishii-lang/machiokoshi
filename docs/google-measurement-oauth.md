# Google OAuth 連携（GSC・GA4）の運営設定

管理人が「Googleと連携する」を押して承認するだけで、GSC の登録・
所有権確認と GA4 のプロパティ作成・測定ID設定・キーイベント登録を
システムが行い、連携した AI が `measurement-report` で数字を読める
ようにするための、運営（Push-taro）側の一度きりの設定。

コード側は実装済み。実値（クライアントID・シークレット）は
環境変数でのみ渡し、リポジトリには置かない。未設定の間は連携
ボタンが出ず、手入力の経路（測定ID・確認コード）が従来どおり使える。

## 1. Google Cloud プロジェクトで API を有効化

Google Cloud Console（対象プロジェクト）→「APIとサービス」→
「ライブラリ」で次を有効化する。

- Google Search Console API
- Site Verification API
- Google Analytics Admin API
- Google Analytics Data API

## 2. OAuth 同意画面

「APIとサービス」→「OAuth 同意画面」。

- ユーザータイプ: 外部
- アプリ名・サポートメール・デベロッパー連絡先を入れる
- スコープに次を追加する
  - `openid` / `email`
  - `https://www.googleapis.com/auth/webmasters`
  - `https://www.googleapis.com/auth/siteverification`
  - `https://www.googleapis.com/auth/analytics.edit`
  - `https://www.googleapis.com/auth/analytics.readonly`

注意: `webmasters`・`siteverification`・`analytics.edit` は
センシティブスコープのため、不特定多数の管理人が使うには
Google のアプリ審査（OAuth verification）が必要。審査前は
「未確認のアプリ」警告が出て、利用できるのはテストユーザー
登録したアカウント（最大100）だけ。まずテストユーザーに
自分のアカウントを入れて動作確認し、公開前に審査へ出すこと。

## 3. OAuth クライアント ID

「APIとサービス」→「認証情報」→「認証情報を作成」→
「OAuth クライアント ID」→ ウェブアプリケーション。

承認済みリダイレクト URI に次を登録する（本番ドメインに合わせる）。

```
https://<町おこしアプリの公開ドメイン>/api/google-measurement/callback
```

## 4. 環境変数（App Hosting）

Secret Manager に実値を作ってから `apphosting.yaml` に参照を足す
（実体のないシークレット参照を先に入れるとロールアウトが止まる）。

| 変数 | 内容 |
|---|---|
| `GOOGLE_OAUTH_CLIENT_ID` | OAuth クライアント ID |
| `GOOGLE_OAUTH_CLIENT_SECRET` | OAuth クライアント シークレット |
| `GOOGLE_OAUTH_TOKEN_SECRET` | refresh token 暗号化・state 署名用のランダムな長い文字列（自分で生成） |
| `GOOGLE_OAUTH_REDIRECT_URI` | 任意。未設定なら公開 origin から組み立てる。登録したリダイレクト URI と完全一致させる場合に使う |

`GOOGLE_OAUTH_TOKEN_SECRET` を変えると、保管済みの refresh token が
読めなくなり全管理人が再連携になる。決めたら変えないこと。

## 5. 動作確認

1. テストユーザーの Google アカウントで管理画面を開く
2. 特設サイト編集「SEO設定」の「Googleと連携する」を押す
3. 承認画面で許可する
4. 管理画面に戻り、各手順（GSC所有権確認・GA4作成など）の
   結果が並ぶことを確認する
5. GA アカウントが無いアカウントでは「GAアカウント未作成」で
   止まるのが正しい動き（analytics.google.com で作成後、
   「設定をもう一度実行」で続きが進む）

## 残る前提

- GSC 所有権確認（META タグ方式）は、確認タグが特設サイト
  （push-taro.com 側）に表示されて初めて通る。本家特設サイト側で
  `/public` の `googleSiteVerification` を読んで確認メタタグを出す
  対応が別途必要。それまでは手順が「反映待ち」で止まり、
  本家対応後に「設定をもう一度実行」で確認が完了する。
- GA アカウント自体は API で作れない。アカウントが無い管理人は
  一度だけ analytics.google.com で作成が要る（プロパティ以降は自動）。
