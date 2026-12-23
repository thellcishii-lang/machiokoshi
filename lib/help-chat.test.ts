// lib/help-chat.test.ts
import { describe, expect, it, vi } from 'vitest';

vi.mock('./firebase-admin', () => ({
  db: {},
  authAdmin: {},
}));
vi.mock('./mailer', () => ({
  sendEmail: vi.fn(async () => ({ success: true })),
}));
vi.mock('./event-store', () => ({
  getEvent: vi.fn(async () => null),
}));

import {
  buildHelpEscalationEmail,
  buildHelpNotificationEmail,
  generateHelpKey,
  hashHelpKey,
  helpChatId,
  helpKeyExpiresAt,
  isHelpKeyValid,
  validateHelpMessageBody,
  HELP_KEY_TTL_MS,
} from './help-chat';

describe('helpChatId', () => {
  it('ownerUid と eventId で決定的に決まり、プロジェクトごとに分かれる', () => {
    expect(helpChatId('uid-1', 'event-1')).toBe(helpChatId('uid-1', 'event-1'));
    expect(helpChatId('uid-1', 'event-1')).not.toBe(
      helpChatId('uid-1', 'event-2'),
    );
    expect(helpChatId('uid-1', null)).not.toBe(helpChatId('uid-2', null));
  });
});

describe('セッションキー', () => {
  const now = new Date('2026-12-23T04:00:00.000Z');

  it('有効期限は発行から24時間（翌日には切れる）', () => {
    const expiresAt = helpKeyExpiresAt(now);
    expect(Date.parse(expiresAt) - now.getTime()).toBe(HELP_KEY_TTL_MS);
    expect(HELP_KEY_TTL_MS).toBe(24 * 60 * 60 * 1000);
  });

  it('正しいキーだけが通り、期限切れ・不一致・未提示は通らない', () => {
    const key = generateHelpKey();
    const doc = { keyHash: hashHelpKey(key), keyExpiresAt: helpKeyExpiresAt(now) };
    expect(isHelpKeyValid(doc, key, now)).toBe(true);
    expect(isHelpKeyValid(doc, 'help_wrong', now)).toBe(false);
    expect(isHelpKeyValid(doc, null, now)).toBe(false);
    const afterExpiry = new Date(now.getTime() + HELP_KEY_TTL_MS + 1);
    expect(isHelpKeyValid(doc, key, afterExpiry)).toBe(false);
  });

  it('保存するのはハッシュで、キーそのものではない', () => {
    const key = generateHelpKey();
    expect(hashHelpKey(key)).not.toContain(key);
    expect(key.startsWith('help_')).toBe(true);
  });
});

describe('validateHelpMessageBody', () => {
  it('空・長すぎを弾き、前後の空白を落とす', () => {
    expect(validateHelpMessageBody('').ok).toBe(false);
    expect(validateHelpMessageBody('   ').ok).toBe(false);
    expect(validateHelpMessageBody('あ'.repeat(4001)).ok).toBe(false);
    expect(validateHelpMessageBody('  相談です  ')).toEqual({
      ok: true,
      body: '相談です',
    });
  });
});

describe('通知メール（Muse 宛て）', () => {
  it('相談内容・プロジェクト・接続情報（エンドポイントとキー）を載せる', () => {
    const email = buildHelpNotificationEmail({
      chatId: 'chat-1',
      projectName: '森里商店街',
      eventId: 'event-1',
      organizerEmail: 'owner@example.com',
      messageBody: 'クーポンの作り方が分かりません',
      replyApiUrl: 'https://example.hosted.app/api/help-chat/reply',
      sessionKey: 'help_testkey',
      keyExpiresAt: '2026-12-24T04:00:00.000Z',
    });
    expect(email.subject).toContain('森里商店街');
    expect(email.html).toContain('クーポンの作り方が分かりません');
    expect(email.html).toContain(
      'https://example.hosted.app/api/help-chat/reply?chatId=chat-1',
    );
    expect(email.html).toContain('X-Help-Key: help_testkey');
    expect(email.html).toContain('owner@example.com');
  });

  it('相談内容の HTML はエスケープする', () => {
    const email = buildHelpNotificationEmail({
      chatId: 'chat-1',
      projectName: null,
      eventId: null,
      organizerEmail: null,
      messageBody: '<script>alert(1)</script>',
      replyApiUrl: 'https://example.hosted.app/api/help-chat/reply',
      sessionKey: 'help_testkey',
      keyExpiresAt: '2026-12-24T04:00:00.000Z',
    });
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
  });
});

describe('担当者連絡メール', () => {
  it('やり取り全文と連絡先を載せる', () => {
    const email = buildHelpEscalationEmail({
      chatId: 'chat-1',
      projectName: '森里商店街',
      eventId: 'event-1',
      organizerEmail: 'owner@example.com',
      messages: [
        {
          id: 'm1',
          sender: 'customer',
          body: '困っています',
          createdAt: '2026-12-23T04:00:00.000Z',
        },
        {
          id: 'm2',
          sender: 'support',
          body: '確認します',
          createdAt: '2026-12-23T04:05:00.000Z',
        },
      ],
    });
    expect(email.subject).toContain('担当者連絡希望');
    expect(email.html).toContain('困っています');
    expect(email.html).toContain('確認します');
    expect(email.html).toContain('owner@example.com');
  });
});
