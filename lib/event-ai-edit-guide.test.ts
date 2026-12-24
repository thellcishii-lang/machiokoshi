// lib/event-ai-edit-guide.test.ts
import { describe, expect, it } from 'vitest';

import {
  aiEditEndpoints,
  buildAiConnectUrl,
  buildAiConnectionMessage,
  buildAiEditGuide,
  buildExhibitorAiConnectionMessage,
  wrapAiConnectPageHtml,
} from './event-ai-edit-guide';

describe('buildAiConnectionMessage（連携URLの本文）', () => {
  it('実プロジェクトID入りのベースURL・ガイドURL・キーが1つの文に入る', () => {
    const message = buildAiConnectionMessage({
      origin: 'https://example.com/',
      eventId: 'proj-1',
      key: 'ai-key-123',
    });
    expect(message).toContain('Push-taro 町おこし');
    expect(message).toContain('https://example.com/ai-edit-guide');
    expect(message).toContain(
      '- APIのベースURL: https://example.com/api/ai/v1/events/proj-1',
    );
    expect(message).toContain('- プロジェクトID: proj-1');
    expect(message).toContain('X-AI-Key: ai-key-123');
    expect(message).toContain(
      'GET https://example.com/api/ai/v1/events/proj-1/setup-status',
    );
    expect(message).toContain('ガイド付きセットアップ');
    expect(message).toContain('推測したり組み立て直したりせず');
    expect(message).not.toContain('{eventId} は、管理人に確認');
  });


  it('連携URL形式ではURL自体がベースURLで、ヘッダー不要・30分猶予が入る', () => {
    const connectUrl = 'https://example.com/ai-connect/TOKEN';
    const message = buildAiConnectionMessage({
      origin: 'https://example.com',
      eventId: 'proj-1',
      key: 'ai-key-123',
      connectUrl,
    });
    expect(message).toContain('接続できています');
    expect(message).toContain(`- APIベースURL: ${connectUrl}`);
    expect(message).toContain('認証ヘッダーは不要です（URL自体が鍵です）');
    expect(message).toContain(`GET ${connectUrl}/setup-status`);
    expect(message).toContain(`${connectUrl}/summary`);
    // ヘッダー形式の代替も併記する
    expect(message).toContain(
      'APIベースURL https://example.com/api/ai/v1/events/proj-1 に認証ヘッダー X-AI-Key: ai-key-123',
    );
    expect(message).toContain('最初に開いてから30分以内なら何度でも開けます');
    expect(message).toContain('キーが失効するまで使えます');
  });

  it('プロジェクトIDはURLエンコードされる', () => {
    const message = buildAiConnectionMessage({
      origin: 'https://example.com',
      eventId: 'a/b',
      key: 'k',
    });
    expect(message).toContain('/api/ai/v1/events/a%2Fb');
  });

  it('ガイドの接続方法は連携URLページのベースURLを正とし、実在地名を含まない', () => {
    const guide = buildAiEditGuide('https://example.com');
    expect(guide).toContain('連携URL自体が API のベースURL');
    expect(guide).toContain('認証ヘッダーは不要です');
    expect(guide).toContain('30分以内なら何度でも開けます');
    expect(guide).toContain('推測・組み立て直さないでください');
    expect(guide).toContain('404');
    expect(guide).not.toContain('管理人に確認してください');
    expect(guide).not.toContain('飯能');
    expect(guide).toContain('森里駅から徒歩5分');
  });
});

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

  it('includes the expanded operations and their confirmation rules', () => {
    expect(aiEditEndpoints('https://example.com/', 'event-1')).toMatchObject({
      pushSend: 'https://example.com/api/ai/v1/events/event-1/push/send',
      pushCampaign:
        'https://example.com/api/ai/v1/events/event-1/push/{campaignId}',
      exhibitors: 'https://example.com/api/ai/v1/events/event-1/exhibitors',
      exhibitor:
        'https://example.com/api/ai/v1/events/event-1/exhibitors/{exhibitorId}',
      shopBillingIssue:
        'https://example.com/api/ai/v1/events/event-1/shop-billings/{exhibitorId}',
      shopBillingCancel:
        'https://example.com/api/ai/v1/events/event-1/shop-billings/{exhibitorId}/cancel',
    });
    const guide = buildAiEditGuide('https://example.com');
    expect(guide).toContain('プッシュの即時送信');
    expect(guide).toContain('参加店（exhibitors）');
    expect(guide).toContain('店舗課金の発行');
    expect(guide).toContain('チャット設定（site-settings の `chat`）');
    expect(guide).toContain('契約・オプションの申込・変更・解約・支払い');
    expect(guide).not.toContain('即時送信はできません');
  });

  it('サイトの色（colors）と色のリクエスト（colorRequest）の説明がある', () => {
    const guide = buildAiEditGuide('https://example.com');
    expect(guide).toContain('サイトの色（site-settings の `colors` 項目）');
    expect(guide).toContain('registerButton');
    expect(guide).toContain('色のリクエスト（site-settings の `colorRequest` 項目）');
    expect(guide).toContain('まずサイト設定を取得して `colorRequest` を確認');
  });

  it('プレビュー編集（?target=preview と本番反映）の説明がある', () => {
    const guide = buildAiEditGuide('https://example.com');
    const endpoints = aiEditEndpoints('https://example.com/', 'evt-1');
    expect(endpoints.sitePreviewPublish).toBe(
      'https://example.com/api/ai/v1/events/evt-1/site-preview/publish',
    );
    expect(guide).toContain('プレビュー編集（site-settings の `?target=preview`）');
    expect(guide).toContain('その場で（数秒以内に）自動で反映されます');
    expect(guide).toContain('本番への反映は、管理人が「本番に反映して」などと明示したときだけ');
  });

  it('ガイド付きセットアップの章があり、画像の受け渡しまで書かれている', () => {
    const guide = buildAiEditGuide('https://example.com');
    const endpoints = aiEditEndpoints('https://example.com/', 'evt-1');
    expect(endpoints.setupStatus).toBe(
      'https://example.com/api/ai/v1/events/evt-1/setup-status',
    );
    expect(endpoints.images).toBe(
      'https://example.com/api/ai/v1/events/evt-1/images',
    );
    expect(guide).toContain('はじめの進め方（ガイド付きセットアップ）');
    expect(guide).toContain('/setup-status');
    expect(guide).toContain('質問に答えること');
    expect(guide).toContain('画像を渡すこと');
    expect(guide).toContain('このチャットに送ってください');
    expect(guide).toContain('残りは');
    expect(guide).toContain('コンシェルジュ');
    expect(guide).toContain('この案でどうですか');
    expect(guide).toContain('特設サイトづくりも同じ進め方');
    expect(guide).toContain('申し込み');
    expect(guide).toContain('画像のアップロード（images）');
  });

  it('LP風ページのスロット章があり、不足は質問して埋める規則が書かれている', () => {
    const guide = buildAiEditGuide('https://example.com');
    expect(guide).toContain('LP風ページのスロット（lpPage）');
    expect(guide).toContain('shop.menuItems[]');
    expect(guide).toContain('advertiser.benefits[]');
    expect(guide).toContain('lpMissing');
    expect(guide).toContain('推測で作らず');
    expect(guide).toContain('元価格・有効期間・条件');
    expect(guide).toContain('空の任意スロットは自動で非表示');
    expect(guide).toContain('お店の場所');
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

describe('buildAiEditGuide（参加店・協賛の自分専用キー章）', () => {
  it('本文が指す自分専用キー章があり、実装と合う入口が書かれている', () => {
    const guide = buildAiEditGuide('https://example.com');
    expect(guide).toContain(
      '# 参加店・協賛の自分専用キーで接続した AI へ',
    );
    expect(guide).toContain('GET https://example.com/api/ai/v1/me/setup-status');
    expect(guide).toContain('GET https://example.com/api/ai/v1/me/summary');
    expect(guide).toContain('GET / PATCH https://example.com/api/ai/v1/me/profile');
    expect(guide).toContain('POST https://example.com/api/ai/v1/me/images');
    expect(guide).toContain('PUT https://example.com/api/ai/v1/me/ad');
    expect(guide).toContain('GET / POST https://example.com/api/ai/v1/me/coupons');
    // クーポンに画像は無いこと、確認カードの規則
    expect(guide).toContain('町おこしのクーポンに画像はありません');
    expect(guide).toContain('confirmed: true');
    // LP風は必須スロットがそろった後でだけ
    expect(guide).toContain('LP風は必須スロットがそろった後でだけ設定できます');
    // ガイド付きセットアップ（本人の仕事は答えることと画像だけ）
    expect(guide).toContain('本人の仕事は「AIの質問に答えること」と「画像を渡すこと」だけ');
  });
});

describe('buildExhibitorAiConnectionMessage', () => {
  it('参加店向けに発見入口・ガイドURL・キーを含む', () => {
    const message = buildExhibitorAiConnectionMessage({
      origin: 'https://example.com/',
      kind: 'shop',
      key: 'test-key',
    });
    expect(message).toContain('Push-taro 町おこし');
    expect(message).toContain('https://example.com/ai-edit-guide');
    expect(message).toContain('https://example.com/api/ai/v1/me');
    expect(message).toContain('X-AI-Key: test-key');
  });

  it('プロジェクトIDを渡すと明示行が入る', () => {
    const message = buildExhibitorAiConnectionMessage({
      origin: 'https://example.com',
      kind: 'advertiser',
      key: 'test-key',
      eventId: 'proj-9',
    });
    expect(message).toContain('- プロジェクトID: proj-9');
  });

});

describe('buildAiConnectUrl / wrapAiConnectPageHtml（連携URL形式）', () => {
  it('連携URLは {origin}/ai-connect/{token} で、トークンはURLエンコードされる', () => {
    expect(buildAiConnectUrl('https://example.com/', 'ai-key-123')).toBe(
      'https://example.com/ai-connect/ai-key-123',
    );
    expect(buildAiConnectUrl('https://example.com', 'a/b c')).toBe(
      'https://example.com/ai-connect/a%2Fb%20c',
    );
  });

  it('HTML包みは本文をそのまま <pre> に入れ、余分な見出しを足さない', () => {
    const message = buildAiConnectionMessage({
      origin: 'https://example.com',
      eventId: 'proj-1',
      key: 'ai-key-123',
    });
    const html = wrapAiConnectPageHtml(message);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
    // <pre> の中身は平文の接続メッセージと完全に同じ（見出し・説明なし）
    const pre = html.match(/<pre>([\s\S]*)<\/pre>/)?.[1] ?? '';
    expect(
      pre
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&'),
    ).toBe(message);
    expect(html).not.toContain('<title');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('AI接続ページ');
  });

  it('HTML特殊文字は逃がす', () => {
    const html = wrapAiConnectPageHtml('# 見出し\n- キー: a<b>&"c"\n');
    expect(html).toContain('<pre># 見出し\n- キー: a&lt;b&gt;&amp;"c"\n</pre>');
  });
});
