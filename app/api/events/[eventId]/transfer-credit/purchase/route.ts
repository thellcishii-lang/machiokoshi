// app/api/events/[eventId]/transfer-credit/purchase/route.ts
// TC 追加パック購入（管理人本人のみ）。
// 石井さん決定（2026-12-29）:
// - 1パック = 1,000,000 TC / ¥2,500・月のサブスク（解約まで毎月続く）
// - 途中追加は次回引き落とし日までの日割り分をその場で課金
//   （Square Payments API、保存済みカード）
// - 枠は日割りしない: その月も満額 +1,000,000 TC/パックが即時使える
// - 次回からは本体 ¥39,800 に TC 分を合算
//   （Square Subscriptions API の price_override_money）
// - リセットは次回引き落とし日（請求サイクル基準、繰り越しなし）
// Square 資格情報は環境変数 SQUARE_ACCESS_TOKEN 等（未設定なら 503）。
// Square 顧客/カード/サブスク ID は契約 config に保存済みのものを使うか、
// リクエストで渡す（本家契約との紐付けは要確認）。
import { NextResponse } from 'next/server';
import { requireEventOwner } from '@/lib/event-auth';
import {
  chargeTcProration,
  prorateTcPurchase,
  squareTcConfig,
  updateSubscriptionCombinedPrice,
} from '@/lib/square-tc';
import {
  getTransferCreditConfig,
  setPurchasedPacks,
} from '@/lib/transfer-credit-store';

export const dynamic = 'force-dynamic';

interface PurchaseBody {
  additionalPacks?: unknown;
  cycleStartDate?: unknown;
  nextBillingDate?: unknown;
  squareCustomerId?: unknown;
  squareCardId?: unknown;
  squareSubscriptionId?: unknown;
  idempotencyKey?: unknown;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const auth = await requireEventOwner(request, eventId);
  if ('error' in auth) return auth.error;

  const config = squareTcConfig();
  if (!config) {
    return NextResponse.json(
      {
        error:
          'Square連携が未設定です（SQUARE_ACCESS_TOKEN 要設定）。枠は増えていません',
        code: 'square_not_configured',
      },
      { status: 503 },
    );
  }

  let body: PurchaseBody;
  try {
    body = (await request.json()) as PurchaseBody;
  } catch {
    return NextResponse.json({ error: 'JSON が不正です' }, { status: 400 });
  }
  const additionalPacks = body.additionalPacks;
  if (
    typeof additionalPacks !== 'number' ||
    !Number.isInteger(additionalPacks) ||
    additionalPacks < 1 ||
    additionalPacks > 100
  ) {
    return NextResponse.json(
      { error: 'additionalPacks は 1〜100 の整数で送ってください' },
      { status: 400 },
    );
  }

  const current = await getTransferCreditConfig(eventId);
  const cycleStartDate = str(body.cycleStartDate) ?? current.cycle.cycleStartDate ?? null;
  const nextBillingDate =
    str(body.nextBillingDate) ?? current.cycle.nextBillingDate ?? null;
  if (!cycleStartDate || !nextBillingDate) {
    return NextResponse.json(
      {
        error:
          '請求サイクル（cycleStartDate / nextBillingDate）が未設定です。日割りとリセット日の確定に必要です',
        code: 'billing_cycle_unknown',
      },
      { status: 400 },
    );
  }
  const squareCustomerId = str(body.squareCustomerId) ?? current.squareCustomerId;
  const squareCardId = str(body.squareCardId) ?? current.squareCardId;
  const squareSubscriptionId =
    str(body.squareSubscriptionId) ?? current.squareSubscriptionId;
  if (!squareCustomerId || !squareCardId || !squareSubscriptionId) {
    return NextResponse.json(
      {
        error:
          'Square顧客・保存カード・本体サブスクの紐付けが未設定です（要確認）。枠は増えていません',
        code: 'square_linkage_unknown',
      },
      { status: 400 },
    );
  }

  const totalPacks = current.purchasedPacks + additionalPacks;
  let proration;
  try {
    proration = prorateTcPurchase({
      packs: additionalPacks,
      now: new Date(),
      cycleStartDate,
      nextBillingDate,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : '日割り計算に失敗しました' },
      { status: 400 },
    );
  }

  try {
    // 1) 日割り分をその場で課金（最低金額未満なら即時課金なし）
    const charge = await chargeTcProration(config, {
      amountYen: proration.immediateChargeYen,
      customerId: squareCustomerId,
      cardId: squareCardId,
      idempotencyKey:
        str(body.idempotencyKey) ??
        `tc-${eventId}-${totalPacks}-${nextBillingDate}`,
    });
    // 2) 次回から本体+TC合算に変更
    const combined = await updateSubscriptionCombinedPrice(config, {
      subscriptionId: squareSubscriptionId,
      purchasedTcPacks: totalPacks,
    });
    // 3) 枠を即時満額で反映（その月も +1,000,000 TC/パック）
    const status = await setPurchasedPacks(eventId, totalPacks, 'active', {
      cycle: { cycleStartDate, nextBillingDate },
      squareCustomerId,
      squareCardId,
      squareSubscriptionId,
    });
    return NextResponse.json({
      transferCredit: status,
      purchase: {
        additionalPacks,
        totalPurchasedPacks: totalPacks,
        immediateChargeYen: proration.immediateChargeYen,
        proratedYen: proration.proratedYen,
        remainingDays: proration.remainingDays,
        cycleDays: proration.cycleDays,
        nextMonthlyPriceYen: combined.monthlyPriceYen,
        nextBillingDate,
        paymentId: charge.paymentId,
        paymentStatus: charge.status,
      },
    });
  } catch (error) {
    console.error('[transfer-credit] purchase failed', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Square決済に失敗しました。枠は増えていません',
        code: 'square_charge_failed',
      },
      { status: 502 },
    );
  }
}
