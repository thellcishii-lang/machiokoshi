// lib/event-social-instructions.ts
// Instagram 投稿キューの連携URL本文（案内）を組み立てる純粋関数。
//
// 2026-12-25 石井さん指定で、投稿管理もAI連携と同じURL発行の形にし、
// 案内は管理画面のテキストエリアではなく連携URL（/ai-connect/{token}）
// の本文へ移した。連携URL自体がAPIベースURLで、続きにパスを付けて
// 叩く（認証ヘッダー不要）。ヘッダー形式（X-Queue-Key）は代替として
// 本文に併記する。
// Instagram への実際の投稿ができるのは Muse だけ（他のAIでは投稿
// できない）ことを、本文の冒頭で明記する。

export interface SocialQueueEndpoints {
  /** キュー確認 API（GET、ヘッダー形式） */
  queueUrl: string;
  /** 完了 API の URL テンプレート（{postId} を含む、ヘッダー形式） */
  postedUrlTemplate: string;
}

/** origin とプロジェクトIDから Muse 用 API の URL 群を組み立てる。 */
export function socialQueueEndpoints(
  origin: string,
  eventId: string,
): SocialQueueEndpoints {
  const base = `${origin.replace(/\/+$/, '')}/api/events/${encodeURIComponent(eventId)}`;
  return {
    queueUrl: `${base}/social-queue`,
    postedUrlTemplate: `${base}/social-queue/{postId}/posted`,
  };
}

/**
 * 連携URL本文（管理人の Muse が開いて読む案内）を組み立てる。
 * connectUrl が連携URL＝APIベースURL。key は本文表示猶予内だけ渡る
 * 代替（ヘッダー形式）用で、無ければその案内は出さない。
 * currentState は本文頭の現在の状態（投稿待ち件数など）。
 */
export function buildSocialQueueInstructions(input: {
  endpoints: SocialQueueEndpoints;
  connectUrl: string;
  key?: string | null;
  currentState?: string[];
}): string {
  const connectUrl = input.connectUrl.replace(/\/+$/, '');
  const lines: string[] = [
    '接続できています。Push-taro 町おこし Instagram投稿キューにつながりました。',
  ];
  if (input.currentState && input.currentState.length > 0) {
    lines.push('', '現在の状態:', ...input.currentState.map((line) => `- ${line}`));
  }
  lines.push(
    '',
    '私のプロジェクトの「Instagram投稿キュー」を確認して、たまっている投稿をInstagramに投稿してください。',
    'Instagramへの実際の投稿ができるのは Muse だけです。他のAIでは投稿できないため、この連携は Muse で行ってください。',
    '',
    '■ 接続情報',
    `- APIベースURL: ${connectUrl}`,
    '- 認証: URL自体が鍵です。認証ヘッダーは不要です。',
    `- まず GET ${connectUrl}/queue を叩いて、投稿待ちの一覧（JSON）を確認してください。`,
    '一覧の各要素には、投稿ID（id）、本文（text）、写真のURL（photoUrls）が入っています。古い順に並んでいます。',
    'プロジェクトIDやURLを推測したり組み立て直したりせず、このベースURLをそのまま使ってください。',
    '',
    '■ 投稿のしかた',
    '投稿待ちがある場合は、古いものから順に、私のInstagramアカウントへ投稿してください。本文は text をそのまま使い、写真は photoUrls の画像を使ってください。',
    '',
    '■ 投稿できたら（完了の報告）',
    `1件投稿するごとに POST ${connectUrl}/queue/{postId}/posted を叩いてください（{postId} は投稿IDに置き換え）。本文（JSON）には、投稿のURLが分かれば { "postedUrl": "投稿のURL" } を入れてください（無ければ空で構いません）。`,
    'すでに投稿済みのものに再度呼んでも問題ありません。',
    '',
    '■ 定期確認のお願い',
    'この確認と投稿を、毎日 朝・昼・夜の3回（目安: 9時ごろ・13時ごろ・20時ごろ）、定期実行で回してください。投稿待ちが無いときは何もしないでください。',
  );
  if (input.key) {
    lines.push(
      '',
      '■ 代わりの接続方法（ヘッダー形式）',
      `次のURLに、ヘッダ「X-Queue-Key: ${input.key}」を付けて GET しても同じ一覧が返ります。`,
      input.endpoints.queueUrl,
      '完了報告は次のURLの {postId} を投稿IDに置き換えて、同じヘッダーで POST してください。',
      input.endpoints.postedUrlTemplate,
    );
  }
  lines.push(
    '',
    '■ 注意',
    'この連携URLは鍵そのものです。他の人に渡さないでください。本文は最初に開いてから30分以内なら何度でも開けます。30分を過ぎると本文は表示されなくなりますが、ベースURLでの接続はキーが失効するまで使えます。ベースURLはこの会話の中で保持してください。',
    '連携URLが使えなくなった場合（404）は、キーが失効している可能性があります。その場合は私に知らせてください。管理画面（投稿管理）で新しい連携URLを発行して渡し直します。',
    '',
  );
  return lines.join('\n');
}
