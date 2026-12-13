// app/api/ai/v1/me/coupons/[couponId]/route.ts
// 参加店の自分専用キー: 自店クーポン1件の変更・削除。
// 対象はキーが指す参加店本人のクーポンだけ。他店のクーポンは
// 存在自体を隠して 404 にする（店舗専用ページの [couponId] と同じ作法）。
// 変更できるのはタイトル・説明・キーワードだけ。公開状態（active）・
// 承認状態（approvalStatus）・支払い待ち（paymentPending）は管理人の
// 担当で、ここでは変えない（承認済みクーポンを編集しても承認待ちには
// 戻らない。店舗専用ページの編集と同じ）。
// 削除は lib の deleteCoupon の鉄則どおり、お客さんの取得記録が
// 残っているクーポンは 409 で断る。削除は取り消せないため確認カード
// 必須: body の confirmed: true（または ?confirmed=true）が無ければ
// 実行せず、409 と対象内容を返す。
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase-admin';
import { requireExhibitorAiKey } from '@/lib/event-auth';
import {
  deleteCoupon,
  getCoupon,
  updateCoupon,
  type EventCoupon,
  type EventExhibitor,
} from '@/lib/event-coupon';
import { recordAiEditLog } from '@/lib/event-ai-edit';

export const dynamic = 'force-dynamic';

const ADVERTISER_ERROR = '協賛アカウントではクーポンを発行できません';

/** 自店のクーポンだけを引く。他店・不存在はどちらも 404 に倒す。 */
async function requireOwnCoupon(
  eventId: string,
  exhibitor: EventExhibitor,
  couponId: string,
): Promise<{ coupon: EventCoupon } | { error: NextResponse }> {
  if (exhibitor.kind === 'advertiser') {
    return {
      error: NextResponse.json({ error: ADVERTISER_ERROR }, { status: 403 }),
    };
  }
  const coupon = await getCoupon(eventId, couponId);
  if (!coupon || coupon.exhibitorId !== exhibitor.id) {
    return {
      error: NextResponse.json(
        {
          error:
            'そのクーポンは見つかりません。先に自店のクーポン一覧（GET /api/ai/v1/me/coupons）を取得して、idを確認してください。',
        },
        { status: 404 },
      ),
    };
  }
  return { coupon };
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ couponId: string }> },
) {
  const { couponId } = await params;
  const guard = await requireExhibitorAiKey(request);
  if ('error' in guard) return guard.error;
  const { eventId, exhibitor } = guard;

  const own = await requireOwnCoupon(eventId, exhibitor, couponId);
  if ('error' in own) return own.error;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: 'リクエスト形式が不正です。JSONで送ってください。' },
      { status: 400 },
    );
  }

  if (body.imageUrl !== undefined) {
    return NextResponse.json(
      {
        error:
          '町おこしのクーポンに画像はありません。title・description・keywords だけを変更できます。',
      },
      { status: 400 },
    );
  }
  const title = typeof body.title === 'string' ? body.title : undefined;
  if (title !== undefined && !title.trim()) {
    return NextResponse.json(
      { error: 'クーポンのタイトルが必要です' },
      { status: 400 },
    );
  }
  const input = {
    title,
    description:
      typeof body.description === 'string' ? body.description : undefined,
    keywords: Array.isArray(body.keywords)
      ? body.keywords.filter((k): k is string => typeof k === 'string')
      : undefined,
  };
  if (
    input.title === undefined &&
    input.description === undefined &&
    input.keywords === undefined
  ) {
    return NextResponse.json(
      { error: '変更項目がありません' },
      { status: 400 },
    );
  }

  try {
    const coupon = await updateCoupon(eventId, couponId, input);
    if (!coupon) {
      return NextResponse.json(
        { error: 'そのクーポンは見つかりません。' },
        { status: 404 },
      );
    }
    const stateLabel = coupon.paymentPending
      ? '発行手数料の支払い待ち'
      : coupon.approvalStatus === 'pending'
        ? '管理人の承認待ち'
        : coupon.active
          ? '公開中'
          : '非公開';
    const summary = `自分のクーポンを変更しました（「${coupon.title}」・${stateLabel}）`;
    await recordAiEditLog(db, eventId, {
      keyId: guard.keyId,
      keyLabel: guard.keyLabel,
      action: 'update',
      target: `coupons/${couponId}`,
      summary,
    });
    return NextResponse.json({ coupon, summary });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'クーポンの変更に失敗しました。時間をおいて再試行してください。',
      },
      { status: 400 },
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ couponId: string }> },
) {
  const { couponId } = await params;
  const guard = await requireExhibitorAiKey(request);
  if ('error' in guard) return guard.error;
  const { eventId, exhibitor } = guard;

  const own = await requireOwnCoupon(eventId, exhibitor, couponId);
  if ('error' in own) return own.error;

  // 削除は取り消せないため、参加店の確認（confirmed: true）が
  // 無ければ実行しない。body の JSON とクエリの両方を受け付ける。
  let confirmed = new URL(request.url).searchParams.get('confirmed') === 'true';
  if (!confirmed) {
    try {
      const parsed: unknown = await request.json();
      if (parsed && typeof parsed === 'object') {
        confirmed =
          (parsed as Record<string, unknown>).confirmed === true;
      }
    } catch {
      // body 無しは未確認として扱う
    }
  }
  if (!confirmed) {
    return NextResponse.json(
      {
        error:
          'クーポンの削除は取り消せません。削除するクーポンの内容を参加店に提示して確認を取り、confirmed: true を付けて再送してください。',
        confirmationRequired: true,
        coupon: own.coupon,
      },
      { status: 409 },
    );
  }

  try {
    const result = await deleteCoupon(eventId, couponId);
    if (!result.ok && result.reason === 'not-found') {
      return NextResponse.json(
        { error: 'そのクーポンは見つかりません。' },
        { status: 404 },
      );
    }
    if (!result.ok) {
      // 取得記録が残っているクーポンは履歴保護のため削除できない。
      // 公開・非公開の切り替えは管理人の担当なので、非公開化は
      // 管理人への依頼を案内する（店舗専用ページの削除と同じ）。
      return NextResponse.json(
        {
          error: `このクーポンにはお客さんの取得記録が残っているため削除できません（取得${result.claimedCount}件・消込済み${result.redeemedCount}件）。お客さんへの表示を止める場合は、管理人に連絡して非公開にしてもらってください。`,
          coupon: result.coupon,
        },
        { status: 409 },
      );
    }
    const summary = `自分のクーポンを削除しました（「${result.coupon.title}」）`;
    await recordAiEditLog(db, eventId, {
      keyId: guard.keyId,
      keyLabel: guard.keyLabel,
      action: 'delete',
      target: `coupons/${couponId}`,
      summary,
    });
    return NextResponse.json({ deleted: true, coupon: result.coupon, summary });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'クーポンの削除に失敗しました。時間をおいて再試行してください。',
      },
      { status: 400 },
    );
  }
}
