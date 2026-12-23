// lib/help-chat.ts
// 管理画面ヘルプチャット（Muse 対応）。
//
// 管理画面右下のヘルプボタンから開くチャットで、管理人（主催者）が
// 運営側へ相談できる。流れ（石井さん決定 2026-12-23）:
// 1. 管理人が最初のメッセージを送ると、相談内容・プロジェクト情報・
//    API 接続情報（返信 API のエンドポイントとセッションキー）を載せた
//    メールが Muse のメールボックスへ送られる。
// 2. Muse はそのキーで返信 API に直接接続し、このチャットへ返信する。
//    相談が入ったことは Muse から石井さんへ報告される運用。
// 3. キーは管理画面には一切出さず、サーバー側にハッシュだけを保存する。
//    有効期限は発行から24時間（翌日には切れる）。期限切れ後に管理人が
//    新しく書き込むと、新しいキーで再度メールが送られる。
// 4. 「担当者から連絡が欲しい」ボタンでは、相談内容を載せたメールが
//    担当者（石井さん）宛てに送られる。
//
// 宛先は環境変数で与える（コードにアドレスを直書きしない）:
// - HELP_CHAT_MAIL_TO: Muse のメールボックスアドレス
// - HELP_ESCALATION_MAIL_TO: 担当者連絡先メールアドレス
// 未設定の場合はメール送信をスキップし、チャット自体は保存される
// （notifiedAt / escalatedAt は付かない）。
//
// 保存先: helpChats/{chatId}（chatId は ownerUid と eventId のハッシュで、
// プロジェクトごとに1スレッド）+ messages サブコレクション。
// 読み書きはサーバー API（Admin SDK）経由のみ。firestore.rules は
// catch-all で admin クレーム以外を閉じているため追加ルールは不要。
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { authAdmin, db } from './firebase-admin';
import { getEvent } from './event-store';
import { sendEmail } from './mailer';
import { resolveAppOrigin } from './app-origin';

export const HELP_CHATS_COLLECTION = 'helpChats';
export const HELP_CHAT_PRODUCT_NAME = '町おこし';
export const MAX_HELP_MESSAGE_LENGTH = 4000;
/** セッションキーの有効期限（発行から24時間＝翌日には切れる）。 */
export const HELP_KEY_TTL_MS = 24 * 60 * 60 * 1000;
/** 担当者連絡メールの再送クールダウン。 */
export const HELP_ESCALATION_COOLDOWN_MS = 10 * 60 * 1000;

export type HelpMessageSender = 'customer' | 'support' | 'system';

export interface HelpChatMessage {
  id: string;
  sender: HelpMessageSender;
  body: string;
  createdAt: string;
}

export interface HelpChatDoc {
  ownerUid: string;
  eventId: string | null;
  projectName: string | null;
  organizerEmail: string | null;
  keyHash: string | null;
  keyExpiresAt: string | null;
  notifiedAt: string | null;
  escalatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** プロジェクトごとに1スレッドにするための決定的な chatId。 */
export function helpChatId(ownerUid: string, eventId: string | null): string {
  return createHash('sha256')
    .update(`${ownerUid}:${eventId ?? ''}`)
    .digest('hex')
    .slice(0, 32);
}

export function generateHelpKey(): string {
  return `help_${randomBytes(32).toString('base64url')}`;
}

export function hashHelpKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

export function helpKeyExpiresAt(now: Date): string {
  return new Date(now.getTime() + HELP_KEY_TTL_MS).toISOString();
}

export function isHelpKeyValid(
  doc: Pick<HelpChatDoc, 'keyHash' | 'keyExpiresAt'>,
  presented: string | null,
  now: Date,
): boolean {
  if (!presented || !doc.keyHash || !doc.keyExpiresAt) return false;
  if (Date.parse(doc.keyExpiresAt) <= now.getTime()) return false;
  const presentedHash = Buffer.from(hashHelpKey(presented), 'hex');
  const storedHash = Buffer.from(doc.keyHash, 'hex');
  return (
    presentedHash.length === storedHash.length &&
    timingSafeEqual(presentedHash, storedHash)
  );
}

export function validateHelpMessageBody(
  body: unknown,
): { ok: true; body: string } | { ok: false; error: string } {
  if (typeof body !== 'string' || body.trim().length === 0) {
    return { ok: false, error: 'メッセージを入力してください' };
  }
  const trimmed = body.trim();
  if (trimmed.length > MAX_HELP_MESSAGE_LENGTH) {
    return {
      ok: false,
      error: `メッセージは${MAX_HELP_MESSAGE_LENGTH}文字以内で入力してください`,
    };
  }
  return { ok: true, body: trimmed };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function nl2br(value: string): string {
  return escapeHtml(value).replace(/\n/g, '<br />');
}

export interface HelpNotificationContext {
  chatId: string;
  projectName: string | null;
  eventId: string | null;
  organizerEmail: string | null;
  messageBody: string;
  /** 返信 API の絶対 URL（キー付き接続情報としてメールに載せる）。 */
  replyApiUrl: string;
  sessionKey: string;
  keyExpiresAt: string;
}

/**
 * Muse 宛て通知メールの件名・本文。
 * キーはこのメールにだけ載る（管理画面には出さない）。
 */
export function buildHelpNotificationEmail(ctx: HelpNotificationContext): {
  subject: string;
  html: string;
} {
  const projectLabel = ctx.projectName ?? '（プロジェクト未指定）';
  const subject = `【ヘルプ相談】${HELP_CHAT_PRODUCT_NAME} ${projectLabel}`;
  const html = [
    `<p>${HELP_CHAT_PRODUCT_NAME}の管理画面ヘルプチャットに相談が入りました。</p>`,
    '<ul>',
    `<li>プロジェクト: ${escapeHtml(projectLabel)}${ctx.eventId ? `（ID: ${escapeHtml(ctx.eventId)}）` : ''}</li>`,
    `<li>管理人のメールアドレス: ${escapeHtml(ctx.organizerEmail ?? '不明')}</li>`,
    `<li>チャットID: ${escapeHtml(ctx.chatId)}</li>`,
    '</ul>',
    '<p><strong>相談内容</strong></p>',
    `<p>${nl2br(ctx.messageBody)}</p>`,
    '<hr />',
    '<p><strong>返信方法（Muse 用）</strong></p>',
    `<p>次の API に接続すると、このチャットへ直接返信できます。キーの有効期限は ${escapeHtml(ctx.keyExpiresAt)} までです。</p>`,
    '<ul>',
    `<li>履歴取得: GET ${escapeHtml(ctx.replyApiUrl)}?chatId=${escapeHtml(ctx.chatId)}</li>`,
    `<li>返信投稿: POST ${escapeHtml(ctx.replyApiUrl)}（JSON: {"chatId": "${escapeHtml(ctx.chatId)}", "body": "返信文"}）</li>`,
    `<li>認証ヘッダー: X-Help-Key: ${escapeHtml(ctx.sessionKey)}</li>`,
    '</ul>',
    '<p>対応したら、相談が入ったことを石井さんへ報告してください。担当者からの連絡が必要な場合は、その旨をチャットで案内してください。</p>',
  ].join('\n');
  return { subject, html };
}

export interface HelpEscalationContext {
  chatId: string;
  projectName: string | null;
  eventId: string | null;
  organizerEmail: string | null;
  messages: HelpChatMessage[];
}

/** 担当者（石井さん）宛て「連絡が欲しい」メールの件名・本文。 */
export function buildHelpEscalationEmail(ctx: HelpEscalationContext): {
  subject: string;
  html: string;
} {
  const projectLabel = ctx.projectName ?? '（プロジェクト未指定）';
  const subject = `【担当者連絡希望】${HELP_CHAT_PRODUCT_NAME} ${projectLabel}`;
  const history = ctx.messages
    .map((m) => {
      const who =
        m.sender === 'customer'
          ? '管理人'
          : m.sender === 'support'
            ? 'サポート'
            : 'システム';
      return `<p><strong>${who}</strong>（${escapeHtml(m.createdAt)}）<br />${nl2br(m.body)}</p>`;
    })
    .join('\n');
  const html = [
    `<p>${HELP_CHAT_PRODUCT_NAME}の管理画面ヘルプチャットで、担当者からの連絡希望がありました。</p>`,
    '<ul>',
    `<li>プロジェクト: ${escapeHtml(projectLabel)}${ctx.eventId ? `（ID: ${escapeHtml(ctx.eventId)}）` : ''}</li>`,
    `<li>管理人のメールアドレス: ${escapeHtml(ctx.organizerEmail ?? '不明')}</li>`,
    `<li>チャットID: ${escapeHtml(ctx.chatId)}</li>`,
    '</ul>',
    '<p><strong>やり取り</strong></p>',
    history || '<p>（メッセージなし）</p>',
  ].join('\n');
  return { subject, html };
}

function chatRef(chatId: string) {
  return db.collection(HELP_CHATS_COLLECTION).doc(chatId);
}

export async function getHelpChat(chatId: string): Promise<HelpChatDoc | null> {
  const snap = await chatRef(chatId).get();
  return snap.exists ? (snap.data() as HelpChatDoc) : null;
}

export async function listHelpMessages(
  chatId: string,
  limit = 100,
): Promise<HelpChatMessage[]> {
  const snap = await chatRef(chatId)
    .collection('messages')
    .orderBy('createdAt', 'asc')
    .limit(limit)
    .get();
  return snap.docs.map((doc) => {
    const data = doc.data() as Omit<HelpChatMessage, 'id'>;
    return { id: doc.id, ...data };
  });
}

async function appendMessage(
  chatId: string,
  sender: HelpMessageSender,
  body: string,
  nowIso: string,
): Promise<HelpChatMessage> {
  const ref = chatRef(chatId).collection('messages').doc();
  const message: HelpChatMessage = {
    id: ref.id,
    sender,
    body,
    createdAt: nowIso,
  };
  await ref.set({ sender, body, createdAt: nowIso });
  return message;
}

export interface PostCustomerMessageInput {
  ownerUid: string;
  eventId: string | null;
  projectName: string | null;
  organizerEmail: string | null;
  body: string;
  now?: Date;
}

export interface PostCustomerMessageResult {
  chatId: string;
  message: HelpChatMessage;
  /** この投稿で Muse 宛て通知メールを送った（または送ろうとした）か。 */
  notified: boolean;
  /** 通知メールの送信が成功したか（宛先未設定なら false）。 */
  notificationSent: boolean;
}

/**
 * 管理人のメッセージを保存する。スレッドの最初のメッセージ、または
 * セッションキー期限切れ後の新しい書き込みでは、キーを（再）発行して
 * Muse 宛て通知メールを送る。
 */
export async function postCustomerHelpMessage(
  input: PostCustomerMessageInput,
): Promise<PostCustomerMessageResult> {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const chatId = helpChatId(input.ownerUid, input.eventId);
  const existing = await getHelpChat(chatId);
  const keyAlive =
    existing?.keyExpiresAt != null &&
    Date.parse(existing.keyExpiresAt) > now.getTime();
  const needsNotification = !existing || !keyAlive;

  const sessionKey = needsNotification ? generateHelpKey() : null;
  const doc: HelpChatDoc = {
    ownerUid: input.ownerUid,
    eventId: input.eventId,
    projectName: input.projectName ?? existing?.projectName ?? null,
    organizerEmail: input.organizerEmail ?? existing?.organizerEmail ?? null,
    keyHash: sessionKey ? hashHelpKey(sessionKey) : (existing?.keyHash ?? null),
    keyExpiresAt: sessionKey
      ? helpKeyExpiresAt(now)
      : (existing?.keyExpiresAt ?? null),
    notifiedAt: existing?.notifiedAt ?? null,
    escalatedAt: existing?.escalatedAt ?? null,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
  await chatRef(chatId).set(doc);
  const message = await appendMessage(chatId, 'customer', input.body, nowIso);

  let notificationSent = false;
  if (needsNotification && sessionKey) {
    const to = process.env.HELP_CHAT_MAIL_TO?.trim();
    if (to) {
      const email = buildHelpNotificationEmail({
        chatId,
        projectName: doc.projectName,
        eventId: doc.eventId,
        organizerEmail: doc.organizerEmail,
        messageBody: input.body,
        replyApiUrl: `${resolveAppOrigin()}/api/help-chat/reply`,
        sessionKey,
        keyExpiresAt: doc.keyExpiresAt as string,
      });
      const result = await sendEmail({ to, ...email });
      notificationSent = result.success;
      if (result.success) {
        await chatRef(chatId).update({ notifiedAt: nowIso });
      }
    } else {
      console.error(
        '[help-chat] HELP_CHAT_MAIL_TO 未設定のため Muse 宛て通知メールを送れませんでした',
      );
    }
  }

  return {
    chatId,
    message,
    notified: needsNotification,
    notificationSent,
  };
}

/** Muse（キー認証済み）の返信を保存する。 */
export async function postSupportHelpMessage(
  chatId: string,
  body: string,
  now = new Date(),
): Promise<HelpChatMessage> {
  const nowIso = now.toISOString();
  const message = await appendMessage(chatId, 'support', body, nowIso);
  await chatRef(chatId).update({ updatedAt: nowIso });
  return message;
}

export interface EscalateResult {
  escalated: boolean;
  /** 担当者宛てメールの送信が成功したか（宛先未設定なら false）。 */
  mailSent: boolean;
  /** クールダウン中で再送しなかった場合 true。 */
  coolingDown: boolean;
}

/**
 * 「担当者から連絡が欲しい」: 相談内容を担当者宛てにメールし、
 * チャットにもシステムメッセージを残す。
 */
export async function escalateHelpChat(
  chatId: string,
  now = new Date(),
): Promise<EscalateResult> {
  const doc = await getHelpChat(chatId);
  if (!doc) return { escalated: false, mailSent: false, coolingDown: false };
  const nowIso = now.toISOString();
  if (
    doc.escalatedAt &&
    now.getTime() - Date.parse(doc.escalatedAt) < HELP_ESCALATION_COOLDOWN_MS
  ) {
    return { escalated: true, mailSent: false, coolingDown: true };
  }

  const messages = await listHelpMessages(chatId);
  let mailSent = false;
  const to = process.env.HELP_ESCALATION_MAIL_TO?.trim();
  if (to) {
    const email = buildHelpEscalationEmail({
      chatId,
      projectName: doc.projectName,
      eventId: doc.eventId,
      organizerEmail: doc.organizerEmail,
      messages,
    });
    const result = await sendEmail({
      to,
      ...email,
      ...(doc.organizerEmail ? { replyTo: doc.organizerEmail } : {}),
    });
    mailSent = result.success;
  } else {
    console.error(
      '[help-chat] HELP_ESCALATION_MAIL_TO 未設定のため担当者宛てメールを送れませんでした',
    );
  }

  await chatRef(chatId).update({ escalatedAt: nowIso, updatedAt: nowIso });
  await appendMessage(
    chatId,
    'system',
    '担当者への連絡希望を受け付けました。担当者からご連絡します。',
    nowIso,
  );
  return { escalated: true, mailSent, coolingDown: false };
}

export interface HelpCaller {
  uid: string;
  email: string | null;
  eventId: string | null;
  projectName: string | null;
}

/**
 * 管理人側 API の呼び出し元解決。Firebase ID トークンを検証し、
 * eventId がある場合はそのプロジェクトの所有者であることを確認する。
 * 初回パスワード変更ゲート中でも相談できるよう、そのブロックは掛けない。
 * 失敗時は HTTP ステータスとエラーメッセージを返す。
 */
export async function resolveHelpCaller(
  request: Request,
  eventId: string | null,
): Promise<
  | { caller: HelpCaller }
  | { status: number; error: string }
> {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return { status: 401, error: '認証が必要です' };
  }
  let uid: string;
  let email: string | null;
  try {
    const decoded = await authAdmin.verifyIdToken(authHeader.slice(7));
    uid = decoded.uid;
    email = typeof decoded.email === 'string' ? decoded.email : null;
  } catch {
    return { status: 401, error: '認証が必要です' };
  }
  let projectName: string | null = null;
  if (eventId) {
    const event = await getEvent(eventId);
    if (!event) return { status: 404, error: 'プロジェクトが見つかりません' };
    if (event.ownerUid !== uid) return { status: 403, error: '権限がありません' };
    projectName = event.name;
  }
  return { caller: { uid, email, eventId, projectName } };
}
