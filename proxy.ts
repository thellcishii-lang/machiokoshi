import { NextResponse, type NextRequest } from 'next/server';
import { classifyCustomerTransfer } from './lib/transfer-credit';
import {
  recordTransferCredit,
  transferCreditBlock,
} from './lib/transfer-credit-store';

// 転送クレジット（TC）: お客さん向けデータ転送 API はここで一括して
// 残高判定と計測を行う（入口ごとに書き漏らさないため）。
// - 100%到達: 429 で転送を止める（画面の殻と端末キャッシュは開く）
// - 計測: アクション単価で集約（公開 API は実バイト計測のため 0）
// 管理人・参加店・協賛・AI・課金の API は分類対象外で止まらない。
export async function proxy(request: NextRequest) {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (host === 'www.push-taro.com' || request.nextUrl.hostname === 'www.push-taro.com') {
    const destination = new URL(request.nextUrl.pathname + request.nextUrl.search, 'https://push-taro.com');
    return NextResponse.redirect(destination, 308);
  }

  const transfer = classifyCustomerTransfer(request.nextUrl.pathname);
  if (transfer) {
    const block = await transferCreditBlock(transfer.eventId);
    if (block) return block;
    if (transfer.tc > 0) {
      recordTransferCredit(transfer.eventId, transfer.action, transfer.tc);
    }
  }

  return NextResponse.next();
}
