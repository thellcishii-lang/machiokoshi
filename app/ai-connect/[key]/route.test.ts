// app/ai-connect/[key]/route.test.ts
// AI連携URL（/ai-connect/{token}、1回限り・24時間期限）:
// - トークンの消費に成功した管理人では、接続メッセージそのまま
//   （ガイドURL・ベースURL・キー・最初の一手）だけが返る。見出し・
//   説明・ガイド全文は付かない。参加店・協賛も接続メッセージ
//   そのまま（お店用／広告用の文面）だけが返る
// - 消費済み・期限切れ・失効済み・無効（消費で引けない）は理由を
//   区別しない 404 で、提示されたトークンやプロジェクト情報を漏らさない
// - HEAD とプリフェッチ目的の GET では消費しない
// - noindex / no-store 等のヘッダが付く
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  consumeAiConnectToken: vi.fn(),
}));

vi.mock('@/lib/firebase-admin', () => ({ db: {} }));
vi.mock('@/lib/ai-connect-token', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('@/lib/ai-connect-token')>();
  return {
    ...original,
    consumeAiConnectToken: mocks.consumeAiConnectToken,
  };
});

import { GET, HEAD } from './route';
import { createAiConnectToken } from '@/lib/ai-connect-token';
import {
  buildAiConnectionMessage,
  buildExhibitorAiConnectionMessage,
} from '@/lib/event-ai-edit-guide';

const organizerToken = createAiConnectToken({
  kind: 'organizer',
  eventId: 'proj-1',
  keyId: 'aikey_0123456789abcdef01',
  key: 'organizer-key-plaintext',
}).token;
const exhibitorToken = createAiConnectToken({
  kind: 'exhibitor',
  eventId: 'proj-1',
  keyId: 'aikey_0123456789abcdef02',
  key: 'shop-key-plaintext',
}).token;

function requestFor(token: string, init?: RequestInit) {
  return new Request(`https://example.com/ai-connect/${token}`, init);
}

function paramsFor(token: string) {
  return { params: Promise.resolve({ key: token }) };
}

beforeEach(() => {
  mocks.consumeAiConnectToken.mockReset();
  mocks.consumeAiConnectToken.mockResolvedValue(null);
});

describe('GET /ai-connect/[key]（連携URL）', () => {
  it('消費に成功した管理人では接続メッセージそのままだけが返る', async () => {
    mocks.consumeAiConnectToken.mockResolvedValue({
      kind: 'organizer',
      eventId: 'proj-1',
      keyId: 'aikey_0123456789abcdef01',
      key: 'organizer-key-plaintext',
    });

    const res = await GET(requestFor(organizerToken), paramsFor(organizerToken));
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    // 本文は接続メッセージと一字一句同じ（余分な見出し・説明・
    // ガイド全文は付かない）
    expect(body).toBe(
      buildAiConnectionMessage({
        origin: 'https://example.com',
        eventId: 'proj-1',
        key: 'organizer-key-plaintext',
      }),
    );
    expect(body).not.toContain('# Push-taro');
    expect(body).not.toContain('できること（エンドポイント）');
    // トークン自体は本文に映さない
    expect(body).not.toContain(organizerToken);
  });

  it('消費に成功した参加店ではお店用の接続メッセージそのままが返る', async () => {
    mocks.consumeAiConnectToken.mockResolvedValue({
      kind: 'exhibitor',
      eventId: 'proj-1',
      keyId: 'aikey_0123456789abcdef02',
      key: 'shop-key-plaintext',
      exhibitorKind: 'shop',
    });

    const res = await GET(requestFor(exhibitorToken), paramsFor(exhibitorToken));
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(body).toBe(
      buildExhibitorAiConnectionMessage({
        origin: 'https://example.com',
        kind: 'shop',
        key: 'shop-key-plaintext',
        eventId: 'proj-1',
      }),
    );
    expect(body).not.toContain('# Push-taro');
    expect(body).not.toContain(exhibitorToken);
  });

  it('消費に成功した協賛では広告用の接続メッセージそのままが返る', async () => {
    mocks.consumeAiConnectToken.mockResolvedValue({
      kind: 'exhibitor',
      eventId: 'proj-1',
      keyId: 'aikey_0123456789abcdef02',
      key: 'ad-key-plaintext',
      exhibitorKind: 'advertiser',
    });

    const res = await GET(requestFor(exhibitorToken), paramsFor(exhibitorToken));
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(body).toBe(
      buildExhibitorAiConnectionMessage({
        origin: 'https://example.com',
        kind: 'advertiser',
        key: 'ad-key-plaintext',
        eventId: 'proj-1',
      }),
    );
    expect(body).toContain('私の広告（Push-taro 町おこし）');
  });

  it('Accept: text/html では同じ本文がHTMLで返る（消費は1回だけ）', async () => {
    mocks.consumeAiConnectToken.mockResolvedValue({
      kind: 'organizer',
      eventId: 'proj-1',
      keyId: 'aikey_0123456789abcdef01',
      key: 'organizer-key-plaintext',
    });
    const res = await GET(
      requestFor(organizerToken, {
        headers: { accept: 'text/html,application/xhtml+xml' },
      }),
      paramsFor(organizerToken),
    );
    const body = await res.text();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    // <pre> の中身は接続メッセージそのまま（余分な見出しなし）
    const pre = body.match(/<pre>([\s\S]*)<\/pre>/)?.[1] ?? '';
    expect(
      pre
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&'),
    ).toBe(
      buildAiConnectionMessage({
        origin: 'https://example.com',
        eventId: 'proj-1',
        key: 'organizer-key-plaintext',
      }),
    );
    expect(body).not.toContain('<title');
    expect(body).not.toContain('AI接続ページ');
    expect(body).not.toContain(organizerToken);
    expect(mocks.consumeAiConnectToken).toHaveBeenCalledTimes(1);
  });

  it('Accept: text/html でも404は同じ平文で、理由を区別しない', async () => {
    const res = await GET(
      requestFor(organizerToken, { headers: { accept: 'text/html' } }),
      paramsFor(organizerToken),
    );
    const body = await res.text();
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('text/plain');
    expect(body).toContain('この連携URLは使えません');
    expect(body).not.toContain(organizerToken);
  });

  it('消費済み・期限切れ・失効済みは同じ404で、情報を漏らさない', async () => {
    const res = await GET(requestFor(organizerToken), paramsFor(organizerToken));
    const body = await res.text();

    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(body).toContain('この連携URLは使えません');
    expect(body).toContain('発行から24時間が過ぎた');
    expect(body).not.toContain(organizerToken);
    expect(body).not.toContain('X-AI-Key');
    expect(body).not.toContain('/api/ai/v1/events/');
  });

  it('形から外れる値（旧形式の生キー含む）は照合せず404になる', async () => {
    const res = await GET(
      requestFor('raw-key-plaintext'),
      paramsFor('raw-key-plaintext'),
    );
    expect(res.status).toBe(404);
    expect(mocks.consumeAiConnectToken).not.toHaveBeenCalled();
  });

  it('プリフェッチ目的のGETでは消費しない', async () => {
    const res = await GET(
      requestFor(organizerToken, {
        headers: { 'sec-purpose': 'prefetch;anonymous-client-ip' },
      }),
      paramsFor(organizerToken),
    );
    expect(res.status).toBe(404);
    expect(mocks.consumeAiConnectToken).not.toHaveBeenCalled();
  });

  it('消費で障害が起きても詳細やトークンを漏らさない', async () => {
    mocks.consumeAiConnectToken.mockRejectedValue(
      new Error('firestore down'),
    );
    const res = await GET(requestFor(organizerToken), paramsFor(organizerToken));
    const body = await res.text();
    expect(res.status).toBe(503);
    expect(body).not.toContain(organizerToken);
    expect(body).not.toContain('firestore down');
  });
});

describe('HEAD /ai-connect/[key]（連携URL）', () => {
  it('HEADでは消費せず、本文も返さない', async () => {
    const res = await HEAD(requestFor(organizerToken), paramsFor(organizerToken));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('');
    expect(mocks.consumeAiConnectToken).not.toHaveBeenCalled();
  });

  it('形から外れるトークンのHEADは404で、消費しない', async () => {
    const res = await HEAD(requestFor('nope'), paramsFor('nope'));
    expect(res.status).toBe(404);
    expect(mocks.consumeAiConnectToken).not.toHaveBeenCalled();
  });
});
