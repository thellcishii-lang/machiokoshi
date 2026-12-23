// app/api/help-chat/escalate/route.ts
// 「担当者から連絡が欲しい」: 相談内容を担当者宛てにメールする。
import { NextResponse } from 'next/server';
import {
  escalateHelpChat,
  getHelpChat,
  helpChatId,
  listHelpMessages,
  resolveHelpCaller,
} from '@/lib/help-chat';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  let payload: Record<string, unknown> = {};
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    // ボディなしでも受け付ける
  }
  const eventId =
    typeof payload.eventId === 'string' && payload.eventId.trim()
      ? payload.eventId.trim()
      : null;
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
  if (!doc) {
    return NextResponse.json(
      { error: '先に相談内容を送ってください' },
      { status: 400 },
    );
  }
  await escalateHelpChat(chatId);
  const messages = await listHelpMessages(chatId);
  return NextResponse.json({ messages, escalated: true });
}
