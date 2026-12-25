// lib/event-social-instructions.test.ts
// 連携URL本文（案内）の組み立てを検証する。案内は管理画面ではなく
// 連携URL本文へ移した（2026-12-25）。連携URL＝APIベースURL、
// MuseだけがInstagram投稿できること、朝昼夜の定期確認、完了報告が
// 欠けていないことを担保する。
import { describe, expect, it } from 'vitest';
import {
  buildSocialQueueInstructions,
  socialQueueEndpoints,
} from './event-social-instructions';

describe('socialQueueEndpoints', () => {
  it('origin と eventId から API の URL 群を作る（末尾スラッシュは正規化）', () => {
    const endpoints = socialQueueEndpoints('https://example.com/', 'event-1');
    expect(endpoints.queueUrl).toBe(
      'https://example.com/api/events/event-1/social-queue',
    );
    expect(endpoints.postedUrlTemplate).toBe(
      'https://example.com/api/events/event-1/social-queue/{postId}/posted',
    );
  });
});

describe('buildSocialQueueInstructions', () => {
  const endpoints = socialQueueEndpoints('https://example.com', 'event-1');
  const connectUrl = 'https://example.com/ai-connect/TOKEN';

  it('接続確認と現在の状態が冒頭に入る', () => {
    const text = buildSocialQueueInstructions({
      endpoints,
      connectUrl,
      currentState: ['Instagram投稿待ち: 2件'],
    });
    expect(text.startsWith('接続できています。')).toBe(true);
    expect(text).toContain('Instagram投稿待ち: 2件');
  });

  it('連携URL自体がAPIベースで、続きパスとClaudeだけの明記を含む', () => {
    const text = buildSocialQueueInstructions({ endpoints, connectUrl });
    expect(text).toContain(`APIベースURL: ${connectUrl}`);
    expect(text).toContain(`GET ${connectUrl}/queue`);
    expect(text).toContain(`POST ${connectUrl}/queue/{postId}/posted`);
    expect(text).toContain('Instagramへの実際の投稿ができるのは Muse だけです');
    expect(text).toContain('朝・昼・夜');
    expect(text).toContain('postedUrl');
    expect(text).toContain('30分');
  });

  it('キーがある場合は代替（ヘッダー形式）として入る', () => {
    const text = buildSocialQueueInstructions({
      endpoints,
      connectUrl,
      key: 'SECRET_KEY',
    });
    expect(text).toContain('X-Queue-Key: SECRET_KEY');
    expect(text).toContain('https://example.com/api/events/event-1/social-queue');
  });

  it('キーが無い場合はヘッダー形式を出さない', () => {
    const text = buildSocialQueueInstructions({ endpoints, connectUrl, key: null });
    expect(text).not.toContain('X-Queue-Key');
  });
});
