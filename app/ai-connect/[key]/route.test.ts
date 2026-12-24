// app/ai-connect/[key]/route.test.ts
// AI接続URL（/ai-connect/{key}）:
// - 有効な管理人キーでは、説明・ベースURL・キーが入ったページが返る
// - 有効な参加店・協賛キーでは、自分専用の接続ページが返る
// - 無効・失効済み（照合で引けない）キーは理由を区別しない 404 で、
//   提示されたキーやプロジェクト情報を本文に漏らさない
// - noindex / no-store 等のヘッダが付く
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findAiEditKey: vi.fn(),
  findExhibitorAiKey: vi.fn(),
}));

vi.mock('@/lib/firebase-admin', () => ({ db: {} }));
vi.mock('@/lib/event-ai-edit', () => ({
  findAiEditKey: mocks.findAiEditKey,
}));
vi.mock('@/lib/exhibitor-ai-key', () => ({
  findExhibitorAiKey: mocks.findExhibitorAiKey,
}));

import { GET } from './route';

function requestFor(key: string) {
  return new Request(`https://example.com/ai-connect/${key}`);
}

function paramsFor(key: string) {
  return { params: Promise.resolve({ key }) };
}

beforeEach(() => {
  mocks.findAiEditKey.mockReset();
  mocks.findExhibitorAiKey.mockReset();
  mocks.findAiEditKey.mockResolvedValue(null);
  mocks.findExhibitorAiKey.mockResolvedValue(null);
});

describe('GET /ai-connect/[key]', () => {
  it('有効な管理人キーでは接続ページ全文が返る', async () => {
    mocks.findAiEditKey.mockResolvedValue({
      eventId: 'proj-1',
      keyId: 'aikey_1',
      label: '自宅のClaude',
    });

    const res = await GET(requestFor('good-key'), paramsFor('good-key'));
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(body).toContain(
      '- APIのベースURL: https://example.com/api/ai/v1/events/proj-1',
    );
    expect(body).toContain('X-AI-Key: good-key');
    expect(body).toContain(
      'ベースURLには私のプロジェクトIDが入っています。ガイド中の {eventId} はこのベースURLのプロジェクトID部分です。プロジェクトIDやURLを推測したり組み立て直したりせず、このベースURLをそのまま使ってください。',
    );
    expect(body).toContain('/setup-status');
    expect(body).toContain('はじめの進め方（ガイド付きセットアップ）');
    // 参加店側の照合までは進まない
    expect(mocks.findExhibitorAiKey).not.toHaveBeenCalled();
  });

  it('有効な参加店・協賛キーでは自分専用の接続ページが返る', async () => {
    mocks.findExhibitorAiKey.mockResolvedValue({
      eventId: 'proj-1',
      exhibitorId: 'shop-1',
      keyId: 'aikey_2',
      label: '自分のAI',
    });

    const res = await GET(requestFor('shop-key'), paramsFor('shop-key'));
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(body).toContain('https://example.com/api/ai/v1/me');
    expect(body).toContain('X-AI-Key: shop-key');
    // 管理人用ベースURL（プロジェクトID入り）は出さない
    expect(body).not.toContain('/api/ai/v1/events/proj-1');
  });

  it('無効・失効済みのキーは同じ404で、キーや情報を漏らさない', async () => {
    const res = await GET(
      requestFor('revoked-or-wrong-key'),
      paramsFor('revoked-or-wrong-key'),
    );
    const body = await res.text();

    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(body).toContain('この接続URLは使えません');
    expect(body).not.toContain('revoked-or-wrong-key');
    expect(body).not.toContain('X-AI-Key');
    expect(body).not.toContain('/api/ai/v1/events/');
  });

  it('キーの形から外れる値は照合せず404になる', async () => {
    const res = await GET(requestFor('a%20b'), paramsFor('a b'));
    expect(res.status).toBe(404);
    expect(mocks.findAiEditKey).not.toHaveBeenCalled();
    expect(mocks.findExhibitorAiKey).not.toHaveBeenCalled();
  });

  it('照合で障害が起きても詳細やキーを漏らさない', async () => {
    mocks.findAiEditKey.mockRejectedValue(new Error('firestore down'));
    const res = await GET(requestFor('some-key'), paramsFor('some-key'));
    const body = await res.text();
    expect(res.status).toBe(503);
    expect(body).not.toContain('some-key');
    expect(body).not.toContain('firestore down');
  });
});
