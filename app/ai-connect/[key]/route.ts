// app/ai-connect/[key]/route.ts
// AI連携URL（/ai-connect/{token}）。「AI連携URLを発行する」で画面へ
// 出る1つのURLで、管理人（参加店・協賛も同じ）はこれをコピーして
// 自分の AI に渡すだけ。AI が開くと、2026-12-24 朝に接続メッセージの
// 貼り付けで実際に接続できた文面（ガイドURL・実プロジェクトID入りの
// ベースURL・実キー・setup-status の最初の一手・ガイド付きセット
// アップの指示）そのままだけが text/plain で返る。見出し・説明・
// ガイド全文は足さない（同日 石井さん: 「そこを直して」）。
//
// 仕様（2026-12-24 石井さん指定）:
// - 連携URLは「1度だけ開けるリンク」で、発行から24時間で期限切れ。
//   最初の GET が成功した時点で消費され、2回目以降は開けない。
//   URLに入るのは生キーではなく1回限りトークンで、キー平文は
//   この1回の応答でのみ見える（lib/ai-connect-token.ts）。
// - HEAD とプリフェッチ目的の GET では消費しない（本文を返す GET
//   だけが消費する）。取得途中で途切れた場合も消費済みになるため、
//   その場合は発行し直してもらう（要確認として PR に明記）。
//
// セキュリティ:
// - 認証はURL内のトークンそのもの（トークン以外に認証は無い）。
//   サーバー側で保存済みハッシュと照合し、消費はトランザクションで
//   行うため同時アクセスでも1回だけ成功する。
// - 無効・消費済み・期限切れ・失効済みは、理由を区別せず同じ 404 の
//   平文だけを返す（プロジェクトやキーの存在を漏らさない。
//   提示されたトークンも本文に映さない）。
// - noindex / nofollow、Cache-Control: no-store、Referrer-Policy:
//   no-referrer で、検索・キャッシュ・参照元にトークンを残さない。
// - 成功応答は Accept で出し分ける: text/html を求める取得系
//   （text/plain を落とす AI のブラウズ機能向け）には同じ本文を
//   最小 HTML の <pre> で包んで返し、それ以外は text/plain。
//   404 / 503 は Accept によらず同じ平文（理由を区別しない）。
// - 開く行為ではレート制限を消費せず、最終利用時刻も更新しない
//   （説明を読む行為はAPI利用ではない）。
import { db } from '@/lib/firebase-admin';
import {
  consumeAiConnectToken,
  parseAiConnectToken,
} from '@/lib/ai-connect-token';
import {
  buildAiConnectionMessage,
  buildExhibitorAiConnectionMessage,
  wrapAiConnectPageHtml,
} from '@/lib/event-ai-edit-guide';
import { resolveAppOrigin } from '@/lib/app-origin';

export const dynamic = 'force-dynamic';

const HEADERS = {
  'Content-Type': 'text/plain; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
} as const;

const NOT_FOUND_BODY = [
  'この連携URLは使えません。',
  'すでに開かれたか、発行から24時間が過ぎたか、キーが失効している可能性があります。',
  '発行した人に、新しい連携URLを発行して、渡し直してもらってください。',
  '',
].join('\n');

function plain(body: string, status: number): Response {
  return new Response(body, { status, headers: HEADERS });
}

/**
 * 消費に成功した本文の応答。Accept に text/html が含まれる取得系
 * （ブラウザや、text/plain を読めない AI のブラウズ機能）には同じ
 * 本文を HTML で包んで返し、それ以外は text/plain のまま返す。
 * どちらも消費は本文を返す GET の1回だけ（出し分けで消費は増えない）。
 */
function page(request: Request, body: string): Response {
  const accept = (request.headers.get('accept') ?? '').toLowerCase();
  if (accept.includes('text/html')) {
    return new Response(wrapAiConnectPageHtml(body), {
      status: 200,
      headers: {
        ...HEADERS,
        'Content-Type': 'text/html; charset=utf-8',
        Vary: 'Accept',
      },
    });
  }
  return new Response(body, {
    status: 200,
    headers: { ...HEADERS, Vary: 'Accept' },
  });
}

function readToken(raw: string): string {
  try {
    return decodeURIComponent(raw ?? '').trim();
  } catch {
    return '';
  }
}

/**
 * HEAD では消費しない。本文は返さず、トークンの有効・無効も
 * 区別しない（形だけ見て、存在確認の手がかりにさせない）。
 */
export async function HEAD(
  _request: Request,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key: rawToken } = await params;
  const token = readToken(rawToken);
  return new Response(null, {
    status: parseAiConnectToken(token) ? 200 : 404,
    headers: HEADERS,
  });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key: rawToken } = await params;
  const token = readToken(rawToken);
  // トークンの形から外れるものは照合せず同じ 404 に倒す
  // （旧形式の生キー入りURLもここで倒れる。再発行が必要）。
  if (!parseAiConnectToken(token)) {
    return plain(NOT_FOUND_BODY, 404);
  }

  // プリフェッチ・プリレンダー目的の取得では消費しない。
  // 本物の遷移・AI の取得（本文を返す GET）だけが消費する。
  const purpose = [
    request.headers.get('sec-purpose') ?? '',
    request.headers.get('purpose') ?? '',
    request.headers.get('x-purpose') ?? '',
  ]
    .join(' ')
    .toLowerCase();
  if (purpose.includes('prefetch') || purpose.includes('prerender')) {
    return plain(NOT_FOUND_BODY, 404);
  }

  // ベースURLは、AI がこのページを開いたのと同じ origin で組み立てる
  // （画面でコピーしたURLのホストと一致させる）。
  let origin = resolveAppOrigin();
  try {
    origin = new URL(request.url).origin;
  } catch {
    // request.url が読めない場合は公開 origin に倒す
  }

  try {
    const consumed = await consumeAiConnectToken(db, token);
    if (!consumed) {
      return plain(NOT_FOUND_BODY, 404);
    }
    if (consumed.kind === 'organizer') {
      return page(
        request,
        buildAiConnectionMessage({
          origin,
          eventId: consumed.eventId,
          key: consumed.key,
        }),
      );
    }
    return page(
      request,
      buildExhibitorAiConnectionMessage({
        origin,
        kind: consumed.exhibitorKind ?? 'shop',
        key: consumed.key,
        eventId: consumed.eventId,
      }),
    );
  } catch (error) {
    // トークンはログに残さない。詳細も本文に出さない。
    // 消費トランザクションが失敗した場合は未消費のままなので、
    // 同じURLを開き直せる。
    console.error(
      '[ai-connect] 接続情報の取得に失敗しました:',
      error instanceof Error ? error.message : 'unknown error',
    );
    return plain(
      'いま接続情報を取得できません。時間をおいて、もう一度このURLを開いてください。\n',
      503,
    );
  }
}
