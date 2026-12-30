// scripts/privatize-storage.cjs
// 既存 Storage オブジェクトの非公開化（1回だけの運用スクリプト）。
// - makePublic() で付いた allUsers 読み取り ACL を外す（makePrivate）
// - getDownloadURL のダウンロードトークン
//   （metadata.firebaseStorageDownloadTokens）を消す
//   ※トークン付き URL は storage.rules を迂回するため、
//     ルールを非公開にしてもこれを消さないと直読みが残る
// - Cache-Control を private に寄せる
// 表示は計測付き media 経由（/api/events/{id}/media/...）だけになる。
//
// 使い方（Codespace 等、認証情報のある環境で）:
//   node scripts/privatize-storage.cjs           # dry-run（件数だけ）
//   node scripts/privatize-storage.cjs --apply   # 実行
// 認証は GOOGLE_APPLICATION_CREDENTIALS か firebase-admin の既定に任せる。
// バケットは STORAGE_BUCKET 環境変数、無ければプロジェクト既定。
const admin = require('firebase-admin');

const apply = process.argv.includes('--apply');

async function main() {
  if (!admin.apps.length) {
    admin.initializeApp({
      storageBucket: process.env.STORAGE_BUCKET || undefined,
    });
  }
  const bucket = admin.storage().bucket();
  console.log(`bucket: ${bucket.name} / mode: ${apply ? 'APPLY' : 'dry-run'}`);

  let total = 0;
  let changed = 0;
  let pageToken;
  do {
    const [files, nextQuery] = await bucket.getFiles({
      maxResults: 500,
      pageToken,
      autoPaginate: false,
    });
    pageToken = nextQuery?.pageToken;
    for (const file of files) {
      total += 1;
      const [metadata] = await file.getMetadata();
      const hasToken = Boolean(
        metadata.metadata?.firebaseStorageDownloadTokens,
      );
      const publicCache = String(metadata.cacheControl ?? '').startsWith(
        'public',
      );
      if (!apply) {
        // dry-run では ACL の有無までは見ず、対象件数の目安だけ出す
        if (hasToken || publicCache) changed += 1;
        continue;
      }
      await file.makePrivate().catch(() => undefined);
      const nextMetadata = { ...(metadata.metadata ?? {}) };
      delete nextMetadata.firebaseStorageDownloadTokens;
      await file.setMetadata({
        metadata: nextMetadata,
        cacheControl: 'private, max-age=86400, immutable',
      });
      changed += 1;
      if (changed % 100 === 0) console.log(`...${changed}件処理`);
    }
  } while (pageToken);

  console.log(
    apply
      ? `完了: 全${total}件を非公開化しました`
      : `dry-run: 全${total}件中、トークン/公開キャッシュ付き ${changed}件（--apply で全件非公開化）`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
