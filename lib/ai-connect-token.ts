// lib/ai-connect-token.ts
// AI連携URL（/ai-connect/{token}）の1回限りトークン基盤。
//
// 仕様（2026-12-24 石井さん指定）:
// - 連携URLは「1度だけ開けるリンク」で、発行から24時間で期限切れ。
//   AI が最初に開いた1回で、説明・ベースURL・キーの全てを渡す。
//   2回目以降・期限切れ・失効済みは、理由を区別しない同じ404。
// - URLに入るのは生キーではなく、キーとは別の1回限りトークン。
//   トークンは「種別.プロジェクトID.キーID.秘密」の形で、秘密部分の
//   ハッシュ（connectTokenHash）だけをキーのドキュメントに保存する。
//   種別・プロジェクトID・キーIDは場所を示すだけの値（秘密ではない）
//   ため、コレクショングループ検索や索引追加なしに、対象ドキュメント
//   へ直接辿れる。
// - キー平文はサーバーに保存しない。代わりに、トークンの秘密部分から
//   導いた鍵で暗号化したキー（connectKeyCipher、AES-256-GCM）だけを
//   保存する。DBだけが漏れても秘密部分が無ければ復号できず、URLだけ
//   が消費後に漏れても、暗号文は消費時に消えているためキーは取り出せ
//   ない。開いた瞬間に復号してキーを見せ、同じトランザクションで
//   消費済み（connectConsumedAt）にして暗号文を消す。
// - 消費はトランザクション内の判定＋更新で行い、同時アクセスでも
//   1回だけ成功する。
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';

/** 連携URLの有効期間（発行から24時間）。 */
export const AI_CONNECT_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export type AiConnectKind = 'organizer' | 'exhibitor';

/** キーのドキュメントに保存する連携URLまわりの項目。 */
export interface AiConnectTokenFields {
  connectTokenHash: string;
  connectKeyCipher: string;
  connectExpiresAt: Date;
  connectConsumedAt: null;
}

export interface AiConnectTokenMaterial {
  /** 連携URLのパスに入れるトークン（発行直後に一度だけ画面へ出す）。 */
  token: string;
  /** 期限（ISO文字列）。 */
  expiresAt: string;
  /** キーのドキュメントへ保存する項目。 */
  fields: AiConnectTokenFields;
}

export interface ParsedAiConnectToken {
  kind: AiConnectKind;
  eventId: string;
  keyId: string;
  secret: string;
}

export interface ConsumedAiConnectToken {
  kind: AiConnectKind;
  eventId: string;
  keyId: string;
  /** 復号したキー平文（この1回の応答でのみ見せる）。 */
  key: string;
  /**
   * 参加店・協賛の区別（kind が 'exhibitor' のときだけ）。
   * 連携URLの本文（接続メッセージ）の文面を参加店用／協賛用に
   * 出し分けるために、消費と同じトランザクションで参加店ドキュ
   * メントの kind を読む。読めない場合は 'shop'（旧ドキュメントの
   * 既定と同じ）。
   */
  exhibitorKind?: 'shop' | 'advertiser';
}

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/** トークン秘密部分の検索・照合用ハッシュ（純粋関数）。 */
export function aiConnectTokenHash(secret: string): string {
  return sha256(secret).toString('hex');
}

function encryptKey(secret: string, key: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', sha256(secret), iv);
  const body = Buffer.concat([
    cipher.update(key, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    'v1',
    iv.toString('base64url'),
    tag.toString('base64url'),
    body.toString('base64url'),
  ].join('.');
}

/** 暗号化されたキーをトークンの秘密部分で復号する（純粋関数）。 */
export function decryptAiConnectKey(
  secret: string,
  cipherText: string,
): string | null {
  const parts = cipherText.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      sha256(secret),
      Buffer.from(parts[1], 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(parts[2], 'base64url'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(parts[3], 'base64url')),
      decipher.final(),
    ]).toString('utf8');
    return plain || null;
  } catch {
    return null;
  }
}

/**
 * 発行直後のキーに対する1回限りトークンを生成する（純粋関数）。
 * 戻り値の token は一度だけ画面へ出し、保存するのは fields だけ。
 */
export function createAiConnectToken(input: {
  kind: AiConnectKind;
  eventId: string;
  keyId: string;
  key: string;
  now?: Date;
}): AiConnectTokenMaterial {
  const now = input.now ?? new Date();
  const secret = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + AI_CONNECT_TOKEN_TTL_MS);
  const token = [
    input.kind === 'organizer' ? 'o' : 's',
    Buffer.from(input.eventId, 'utf8').toString('base64url'),
    input.keyId,
    secret,
  ].join('.');
  return {
    token,
    expiresAt: expiresAt.toISOString(),
    fields: {
      connectTokenHash: aiConnectTokenHash(secret),
      connectKeyCipher: encryptKey(secret, input.key),
      connectExpiresAt: expiresAt,
      connectConsumedAt: null,
    },
  };
}

/** トークンの形を読み解く（純粋関数）。形から外れるものは null。 */
export function parseAiConnectToken(
  raw: string | null | undefined,
): ParsedAiConnectToken | null {
  const token = typeof raw === 'string' ? raw.trim() : '';
  if (!token || token.length > 400 || /\s/.test(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [kindPart, eventPart, keyId, secret] = parts;
  if (kindPart !== 'o' && kindPart !== 's') return null;
  if (!/^aikey_[0-9a-f]{18}$/.test(keyId)) return null;
  if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) return null;
  let eventId = '';
  try {
    eventId = Buffer.from(eventPart, 'base64url').toString('utf8');
  } catch {
    return null;
  }
  // プロジェクトIDはドキュメントIDとして安全な形だけ受ける
  // （スラッシュや空・長すぎる値は場所として使わない）。
  if (
    !eventId ||
    eventId.length > 200 ||
    eventId.includes('/') ||
    Buffer.from(eventId, 'utf8').toString('base64url') !== eventPart
  ) {
    return null;
  }
  return {
    kind: kindPart === 'o' ? 'organizer' : 'exhibitor',
    eventId,
    keyId,
    secret,
  };
}

function toDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  const timestamp = value as { toDate?: () => Date } | undefined;
  if (typeof timestamp?.toDate === 'function') {
    const date = timestamp.toDate();
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === 'string') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

/**
 * キーのドキュメントに対して、提示された秘密部分で連携URLを
 * 開けるかを判定する（純粋関数）。開ける場合だけ復号したキーを返す。
 * 失効済み・消費済み・期限切れ・ハッシュ不一致・暗号文なしは
 * すべて null（理由を区別しない）。
 */
export function evaluateAiConnectAccess(
  data: FirebaseFirestore.DocumentData | undefined,
  secret: string,
  now: Date = new Date(),
): string | null {
  if (!data) return null;
  if (data.revokedAt) return null;
  if (data.connectConsumedAt) return null;
  const expiresAt = toDate(data.connectExpiresAt);
  if (!expiresAt || expiresAt.getTime() <= now.getTime()) return null;
  const storedHash =
    typeof data.connectTokenHash === 'string' ? data.connectTokenHash : '';
  const presentedHash = aiConnectTokenHash(secret);
  const stored = Buffer.from(storedHash, 'utf8');
  const presented = Buffer.from(presentedHash, 'utf8');
  if (stored.length !== presented.length || !timingSafeEqual(stored, presented)) {
    return null;
  }
  const cipherText =
    typeof data.connectKeyCipher === 'string' ? data.connectKeyCipher : '';
  if (!cipherText) return null;
  return decryptAiConnectKey(secret, cipherText);
}

const COLLECTION_BY_KIND: Record<AiConnectKind, string> = {
  organizer: 'aiEditKeys',
  exhibitor: 'exhibitorAiKeys',
};

/**
 * 連携URLのトークンを消費する。判定と消費済み記録＋暗号文削除を
 * 1つのトランザクションで行うため、同時アクセスでも成功は1回だけ。
 * 成功した場合だけ、復号したキー平文を返す。
 */
export async function consumeAiConnectToken(
  db: Firestore,
  rawToken: string | null | undefined,
  now: Date = new Date(),
): Promise<ConsumedAiConnectToken | null> {
  const parsed = parseAiConnectToken(rawToken);
  if (!parsed) return null;
  const ref = db
    .collection('events')
    .doc(parsed.eventId)
    .collection(COLLECTION_BY_KIND[parsed.kind])
    .doc(parsed.keyId);
  return db.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    if (!snap.exists) return null;
    const data = snap.data();
    const key = evaluateAiConnectAccess(data, parsed.secret, now);
    if (!key) return null;
    // 参加店・協賛は、本文の文面（「私のお店」／「私の広告」）を
    // 出し分けるため、消費前に参加店ドキュメントの kind も読む
    // （トランザクション内なので読みは書きより先に行う）。
    let exhibitorKind: 'shop' | 'advertiser' | undefined;
    if (parsed.kind === 'exhibitor') {
      exhibitorKind = 'shop';
      const exhibitorId =
        typeof data?.exhibitorId === 'string' ? data.exhibitorId : '';
      if (exhibitorId) {
        const exhibitorSnap = await transaction.get(
          db
            .collection('events')
            .doc(parsed.eventId)
            .collection('exhibitors')
            .doc(exhibitorId),
        );
        if (exhibitorSnap.exists && exhibitorSnap.data()?.kind === 'advertiser') {
          exhibitorKind = 'advertiser';
        }
      }
    }
    transaction.update(ref, {
      connectConsumedAt: now,
      connectKeyCipher: null,
    });
    return {
      kind: parsed.kind,
      eventId: parsed.eventId,
      keyId: parsed.keyId,
      key,
      ...(exhibitorKind ? { exhibitorKind } : {}),
    };
  });
}
