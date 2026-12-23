// app/api/help-chat/route.ts
// 管理画面ヘルプチャット（管理人側）。
// GET: 自分のスレッドの履歴。POST: メッセージ送信
// （最初のメッセージ／キー期限切れ後の書き込みで Muse 宛て通知メール）。
import { NextResponse } from 'next/server';
import {
  getHelpChat,
  helpChatId,
  listHelpMessages,
  postCustomerHelpMessage,
  resolveHelpCaller,
  validateHelpMessageBody,
} from '@/lib/help-chat';

export const dynamic = 'force-dynamic';

function eventIdFrom(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export async function GET(request: Request) {
  const eventId = eventIdFrom(new URL(request.url).searchParams.get('eventId'));
  const resolved = await resolveHelpCaller(request, eventId);
  if ('error' in resolved) {
    return NextResponse.json(
      { error: resolved.error },
      { status: resolved.status },
    );
  }
  const { caller } = resolved;
  const chatId = helpChatId(caller.uid, caller.eventId);
  const doc = await getHelpChat(chatId);
  const messages = doc ? await listHelpMessages(chatId) : [];
  return NextResponse.json({
    messages,
    escalated: Boolean(doc?.escalatedAt),
  });
}

export async function POST(request: Request) {
  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: '不正なリクエストです' }, { status: 400 });
  }
  const validated = validateHelpMessageBody(payload.body);
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }
  const resolved = await resolveHelpCaller(request, eventIdFrom(payload.eventId));
  if ('error' in resolved) {
    return NextResponse.json(
      { error: resolved.error },
      { status: resolved.status },
    );
  }
  const { caller } = resolved;
  const result = await postCustomerHelpMessage({
    ownerUid: caller.uid,
    eventId: caller.eventId,
    projectName: caller.projectName,
    organizerEmail: caller.email,
    body: validated.body,
  });
  const messages = await listHelpMessages(result.chatId);
  return NextResponse.json({ messages });
}
