// app/api/events/[eventId]/custom-domain/route.ts
// 特設サイトの独自ドメイン申請・状態・解除（管理人本人だけ）。
// 正本は本家のレジストリ（customDomains/{hostname}）で、この API は
// 本家受付 API（/api/custom-domains）への中継と、プロジェクト
// ドキュメントへの表示用ミラー（customDomainHostname /
// customDomainStatus）の保存だけを行う。本家への呼び出しは
// サーバー側でのみ行い、連携キー（秘密）はクライアントに出さない。
// 実体は lib/custom-domain.ts（純粋ロジック）と
// lib/custom-domain-honke.ts（本家呼び出し）。
import { NextResponse } from 'next/server';
import { requireEventOwner } from '@/lib/event-auth';
import { updateEvent } from '@/lib/event-store';
import {
  validateCustomDomainInput,
  type CustomDomainInfo,
} from '@/lib/custom-domain';
import {
  CustomDomainHonkeError,
  applyCustomDomainToHonke,
  fetchCustomDomainFromHonke,
  removeCustomDomainFromHonke,
} from '@/lib/custom-domain-honke';

export const dynamic = 'force-dynamic';

/** 本家から取得した最新状態をミラーへ保存する（失敗しても応答は止めない）。 */
async function saveMirror(
  eventId: string,
  domain: CustomDomainInfo,
): Promise<void> {
  try {
    await updateEvent(eventId, {
      customDomainHostname: domain.hostname,
      customDomainStatus: domain.status,
    });
  } catch {
    // ミラー保存の失敗は表示だけの問題なので、本処理は続ける
  }
}

function honkeErrorResponse(error: unknown): NextResponse {
  if (error instanceof CustomDomainHonkeError) {
    // 本家の検証エラー（400/409 等）はそのまま主催者に返す。
    // 認証・サーバー側の失敗（401/5xx）は文言を伏せて汎用文にする。
    if (error.status === 400 || error.status === 409) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    return NextResponse.json(
      { error: '本家へのリクエストが失敗しました。時間をおいて再度お試しください' },
      { status: 502 },
    );
  }
  return NextResponse.json(
    { error: '独自ドメインの処理に失敗しました。時間をおいて再度お試しください' },
    { status: 500 },
  );
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventOwner(request, eventId);
  if ('error' in guard) return guard.error;

  const mirrorHostname = guard.event.customDomainHostname;
  const mirror = {
    hostname: mirrorHostname,
    status: guard.event.customDomainStatus,
  };
  if (!mirrorHostname) {
    return NextResponse.json({ domain: null, mirror });
  }
  try {
    const domain = await fetchCustomDomainFromHonke(mirrorHostname);
    if (!domain) {
      // 本家に無い（削除済み等）場合はミラーを未申請に戻す
      await updateEvent(eventId, {
        customDomainHostname: null,
        customDomainStatus: null,
      }).catch(() => {});
      return NextResponse.json({
        domain: null,
        mirror: { hostname: null, status: null },
      });
    }
    await saveMirror(eventId, domain);
    return NextResponse.json({ domain, mirror });
  } catch (error) {
    // 本家に繋がらない間はミラーで表示する（stale フラグ付き）
    if (error instanceof CustomDomainHonkeError) {
      return NextResponse.json({ domain: null, mirror, stale: true });
    }
    throw error;
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventOwner(request, eventId);
  if ('error' in guard) return guard.error;

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'リクエスト本文が不正です' }, { status: 400 });
  }
  const validation = validateCustomDomainInput(body.hostname);
  if (!validation.ok) {
    return NextResponse.json(
      {
        error:
          validation.reason === 'reserved'
            ? 'そのドメインは申請できません'
            : 'ドメインの形式が不正です（例: example.com）',
      },
      { status: 400 },
    );
  }
  // 既に別のドメインが有効な間は、まず解除してから申請してもらう
  const current = guard.event.customDomainHostname;
  if (
    current &&
    current !== validation.hostname &&
    guard.event.customDomainStatus !== 'disabled'
  ) {
    return NextResponse.json(
      { error: '既に別のドメインが申請されています。先に解除してください' },
      { status: 409 },
    );
  }
  try {
    const domain = await applyCustomDomainToHonke({
      siteId: eventId,
      hostname: validation.hostname,
      ownerUid: guard.uid,
    });
    await saveMirror(eventId, domain);
    return NextResponse.json({ domain });
  } catch (error) {
    return honkeErrorResponse(error);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const guard = await requireEventOwner(request, eventId);
  if ('error' in guard) return guard.error;

  const hostname = guard.event.customDomainHostname;
  if (!hostname) {
    return NextResponse.json(
      { error: '申請中のドメインがありません' },
      { status: 400 },
    );
  }
  try {
    const domain = await removeCustomDomainFromHonke(hostname);
    if (domain) {
      await saveMirror(eventId, domain);
      return NextResponse.json({ domain });
    }
    // 本家に既に無い場合はミラーだけ解除済みに倒す
    await updateEvent(eventId, { customDomainStatus: 'disabled' }).catch(
      () => {},
    );
    return NextResponse.json({ domain: null });
  } catch (error) {
    return honkeErrorResponse(error);
  }
}
