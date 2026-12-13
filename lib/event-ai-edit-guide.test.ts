// lib/event-ai-edit-guide.test.ts
import { describe, expect, it } from 'vitest';

import { aiEditEndpoints, buildAiEditGuide } from './event-ai-edit-guide';

describe('event-ai-edit-guide', () => {
  it('includes the inquiry chat auto-reply endpoints', () => {
    expect(aiEditEndpoints('https://example.com/', 'event-1')).toMatchObject({
      chatThreads: 'https://example.com/api/ai/v1/events/event-1/chat/threads',
      chatThread:
        'https://example.com/api/ai/v1/events/event-1/chat/threads/{threadId}',
      chatReply:
        'https://example.com/api/ai/v1/events/event-1/chat/threads/{threadId}/reply',
    });
  });

  it('includes the gacha settings endpoint and confirmation rule', () => {
    expect(aiEditEndpoints('https://example.com/', 'event-1')).toMatchObject({
      gacha: 'https://example.com/api/ai/v1/events/event-1/gacha',
    });
    const guide = buildAiEditGuide('https://example.com');
    expect(guide).toContain('ガチャ設定（gacha）');
    expect(guide).toContain('confirmed: true');
    expect(guide).toContain('スタンプ達成の無料クーポンとは別');
  });

  it('guides the AI to escalate questions it cannot answer from site data', () => {
    const guide = buildAiEditGuide('https://example.com');

    expect(guide).toContain('問い合わせチャットの自動返信（chat）');
    expect(guide).toContain('答えられないもの・判断が要るもの');
    expect(guide).toContain('返信せずに残してください');
    expect(guide).toContain('そのまま管理人が管理画面で対応します');
    expect(guide).toContain('サイトの情報に無いことは推測で答えないでください');
  });
});
