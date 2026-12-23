// app/api/help-chat/reply/route.ts
// Muse 側の返信 API。通知メールに載ったセッションキー
// （X-Help-Key ヘッダー、発行から24時間有効）で認証する。
// GET ?chatId=... : 相談の文脈と履歴。POST {chatId, body}: 返信投稿。
// キーは管理画面には出ず、サーバー側はハッシュだけを保持する。
import { NextResponse } from 'next/server';
import {
  getHelpChat,
  isHelpKeyValid,
  listHelpMessages,
  postSupportHelpMessage,
  validateHelpMessageBody,
  type HelpChatDoc,
} from '@/lib/help-chat';

export const dynamic = 'force-dynamic';

async function authorize(
  request: Request,
  chatId: string | null,
): Promise<{ doc: HelpChatDoc } | NextResponse> {
  if (!chatId) {
    return NextResponse.json({ error: 'chatId が必要です' }, { status: 400 });
  }
  const doc = await getHelpChat(chatId);
  const presented = request.headers.get('X-Help-Key');
  if (!doc || !isHelpKeyValid(doc, presented, new Date())) {
    return NextResponse.json(
      {
        error:
          'キーが正しくないか、有効期限が切れています。管理人が新しく書き込むと新しいキーがメールで送られます。',
      },
      { status: 401 },
    );
  }
  return { doc };
}

export async function GET(request: Request) {
  const chatId = new URL(request.url).searchParams.get('chatId');
  const authorized = await authorize(request, chatId);
  if (authorized instanceof NextResponse) return authorized;
  const { doc } = authorized;
  const messages = await listHelpMessages(chatId as string);
  return NextResponse.json({
    chatId,
    projectName: doc.projectName,
    eventId: doc.eventId,
    organizerEmail: doc.organizerEmail,
    escalated: Boolean(doc.escalatedAt),
    keyExpiresAt: doc.keyExpiresAt,
    messages,
  });
}

export async function POST(request: Request) {
  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: '不正なリクエストです' }, { status: 400 });
  }
  const chatId = typeof payload.chatId === 'string' ? payload.chatId : null;
  const validated = validateHelpMessageBody(payload.body);
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }
  const authorized = await authorize(request, chatId);
  if (authorized instanceof NextResponse) return authorized;
  const message = await postSupportHelpMessage(chatId as string, validated.body);
  return NextResponse.json({ message });
}
