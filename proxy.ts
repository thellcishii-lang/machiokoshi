import { NextResponse, type NextRequest } from 'next/server';
import {
  classifyTransfer,
  tcForBytes,
  tcForTranslationEstimate,
  TC_CUSTOMER_BLOCKED_MESSAGE,
} from './lib/transfer-credit';
import {
  recordTransferCredit,
  transferCreditBlock,
} from './lib/transfer-credit-store';

// 転送クレジット: プロジェクトに紐づく全経路（お客さん・運営・AI・
// 画面の殻・静的素材）をここで一括して残高判定と計測を行う。
// 数えていない経路があると、人数が増えた分だけ赤字になるため、
// 未分類の入口も既定で数える（lib/transfer-credit.ts）。
// - 100%到達: API は 429、画面は小さい「混み合っています」画面へ
//   差し替えて殻の転送自体を止める（端末キャッシュはそのまま開く）
// - 購入・残高確認・ログイン導線だけは止めない
// - アップロード本文（Content-Length）と翻訳料も見積計上する
// プロジェクトに紐づかない入口（会員チャット・ポータル・認証・
// ヘルプ等）はプールへ寄せられないため、IP 単位の上限で暴走を止める。

const RATE_LIMITS: Array<{ pattern: RegExp; limitPerMinute: number }> = [
  { pattern: /^\/api\/authenticator\//, limitPerMinute: 30 },
  { pattern: /^\/api\/help-chat/, limitPerMinute: 30 },
  { pattern: /^\/api\/contact-relay/, limitPerMinute: 10 },
  { pattern: /^\/api\/member-(chat|friends)/, limitPerMinute: 300 },
  { pattern: /^\/api\/portal\//, limitPerMinute: 300 },
  { pattern: /^\/api\/ai\/v1\/me(\/|$)/, limitPerMinute: 120 },
  { pattern: /^\/api\/admin\//, limitPerMinute: 600 },
  { pattern: /^\/api\/provisioning\//, limitPerMinute: 120 },
  { pattern: /^\/api\/organizers\//, limitPerMinute: 120 },
  { pattern: /^\/api\/manifest(\/|$)/, limitPerMinute: 300 },
  { pattern: /^\/api\/events\/?$/, limitPerMinute: 120 },
];

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimited(request: NextRequest, pathname: string): boolean {
  for (const entry of RATE_LIMITS) {
    if (!entry.pattern.test(pathname)) continue;
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip') ||
      'unknown';
    const key = `${entry.pattern.source}:${ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
      return false;
    }
    bucket.count += 1;
    return bucket.count > entry.limitPerMinute;
  }
  return false;
}

export async function proxy(request: NextRequest) {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (host === 'www.push-taro.com' || request.nextUrl.hostname === 'www.push-taro.com') {
    const destination = new URL(request.nextUrl.pathname + request.nextUrl.search, 'https://push-taro.com');
    return NextResponse.redirect(destination, 308);
  }

  const pathname = request.nextUrl.pathname;
  if (rateLimited(request, pathname)) {
    return NextResponse.json(
      { error: TC_CUSTOMER_BLOCKED_MESSAGE, code: 'rate_limited' },
      { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } },
    );
  }

  let refererPathname: string | null = null;
  const referer = request.headers.get('referer');
  if (referer) {
    try {
      refererPathname = new URL(referer).pathname;
    } catch {
      refererPathname = null;
    }
  }

  const transfer = classifyTransfer(pathname, refererPathname);
  if (transfer) {
    if (transfer.blockAtLimit) {
      const block = await transferCreditBlock(transfer.eventId);
      if (block) {
        if (transfer.kind === 'page') {
          const url = request.nextUrl.clone();
          url.pathname = '/tc-blocked';
          url.search = '';
          return NextResponse.rewrite(url);
        }
        return block;
      }
    }
    let tc = transfer.tc;
    // アップロード・大きい本文は実バイトで上乗せ（画像・PDF・CSV等）
    const contentLength = Number(request.headers.get('content-length') ?? 0);
    if (Number.isFinite(contentLength) && contentLength > 10_000) {
      tc += tcForBytes(contentLength);
    }
    // 翻訳料（チャット投稿・翻訳・配信/クーポン作成）は文字数課金
    if (transfer.translationEstimate && contentLength > 0) {
      tc += tcForTranslationEstimate(
        contentLength,
        transfer.action === 'chat-translate',
      );
    }
    if (tc > 0) {
      recordTransferCredit(transfer.eventId, transfer.action, tc);
    }
  }

  return NextResponse.next();
}
