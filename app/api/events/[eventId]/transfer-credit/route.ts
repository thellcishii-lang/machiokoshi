// app/api/events/[eventId]/transfer-credit/route.ts
// 転送クレジット（TC）の残高照会と購入パック反映。
// - GET: 管理人本人だけ（ダッシュボードのインジケーター用）
// - POST: 本家連携（HMAC署名）のみ。決済完了後に購入パック数を
//   絶対値で反映する。Square リンク自体は環境変数 TC_PURCHASE_URL
//   で受け取り、未設定の間は購入ボタンを出さない（リンクは作らない）。
import { NextResponse } from 'next/server';
import { requireEventOwner } from '@/lib/event-auth';
import { verifyProvisioningRequest } from '@/lib/provisioning-auth';
import {
  getTransferCreditStatus,
  setPurchasedPacks,
  transferCreditPurchaseUrl,
} from '@/lib/transfer-credit-store';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const auth = await requireEventOwner(request, eventId);
  if ('error' in auth) return auth.error;
  const status = await getTransferCreditStatus(eventId);
  return NextResponse.json({
    transferCredit: status,
    purchaseUrl: transferCreditPurchaseUrl(),
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const rawBody = await request.text();
  const verified = await verifyProvisioningRequest(request, rawBody);
  if (!verified) {
    return NextResponse.json({ error: '署名検証に失敗しました' }, { status: 401 });
  }
  const { eventId } = await params;
  let body: { purchasedPacks?: unknown; subscriptionStatus?: unknown };
  try {
    body = JSON.parse(rawBody || '{}');
  } catch {
    return NextResponse.json({ error: 'JSON が不正です' }, { status: 400 });
  }
  if (
    typeof body.purchasedPacks !== 'number' ||
    !Number.isInteger(body.purchasedPacks) ||
    body.purchasedPacks < 0 ||
    body.purchasedPacks > 1000
  ) {
    return NextResponse.json(
      { error: 'purchasedPacks は 0〜1000 の整数で送ってください' },
      { status: 400 },
    );
  }
  const status = await setPurchasedPacks(
    eventId,
    body.purchasedPacks,
    typeof body.subscriptionStatus === 'string' ? body.subscriptionStatus : null,
  );
  return NextResponse.json({ transferCredit: status });
}
