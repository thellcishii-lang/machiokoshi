// @vitest-environment jsdom
// components/HelpChatWidget.test.tsx
// 右下ヘルプボタン→右下パネルの開閉と、相談送信・担当者連絡の確認。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const fakeUser = {
  uid: 'owner-1',
  getIdToken: async () => 'test-token',
};

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth: unknown, cb: (u: unknown) => void) => {
    cb(fakeUser);
    return () => {};
  },
}));

vi.mock('@/lib/firebase-client', () => ({
  auth: {},
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/event-admin/event-1/coupons',
}));

const fetchCalls = vi.hoisted(() => [] as Array<{ url: string; method: string; body: any }>);

beforeEach(() => {
  fetchCalls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      fetchCalls.push({ url, method, body });
      const payload =
        method === 'POST' && url === '/api/help-chat'
          ? {
              messages: [
                {
                  id: 'm1',
                  sender: 'customer',
                  body: body.body,
                  createdAt: '2026-12-23T04:00:00.000Z',
                },
              ],
            }
          : method === 'POST' && url === '/api/help-chat/escalate'
            ? {
                messages: [
                  {
                    id: 'm1',
                    sender: 'customer',
                    body: '相談です',
                    createdAt: '2026-12-23T04:00:00.000Z',
                  },
                  {
                    id: 'm2',
                    sender: 'system',
                    body: '担当者への連絡希望を受け付けました。担当者からご連絡します。',
                    createdAt: '2026-12-23T04:01:00.000Z',
                  },
                ],
                escalated: true,
              }
            : { messages: [], escalated: false };
      return {
        ok: true,
        status: 200,
        json: async () => payload,
      } as Response;
    }),
  );
});

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  vi.unstubAllGlobals();
});

async function render() {
  const { HelpChatWidget } = await import('./HelpChatWidget');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<HelpChatWidget />);
  });
  return container;
}

function buttonByText(el: HTMLElement, text: string): HTMLButtonElement {
  const found = [...el.querySelectorAll('button')].find((b) =>
    b.textContent?.includes(text),
  );
  if (!found) throw new Error(`button not found: ${text}`);
  return found as HTMLButtonElement;
}

describe('HelpChatWidget', () => {
  it('右下にヘルプボタンを出し、押すと右下にパネルが開く', async () => {
    const el = await render();
    const button = buttonByText(el, 'ヘルプ');
    expect(button.style.position).toBe('fixed');
    expect(button.style.bottom).toBe('20px');
    expect(button.style.right).toBe('20px');
    await act(async () => {
      button.click();
    });
    const panel = el.querySelector('section[aria-label="ヘルプチャット"]');
    expect(panel).not.toBeNull();
    expect((panel as HTMLElement).style.position).toBe('fixed');
    expect(el.textContent).toContain('返信まで少しお時間をいただく場合があります');
    // 履歴取得はプロジェクトID付き
    expect(
      fetchCalls.some(
        (c) => c.method === 'GET' && c.url === '/api/help-chat?eventId=event-1',
      ),
    ).toBe(true);
  });

  it('相談を送ると eventId 付きで POST し、自分のメッセージが出る', async () => {
    const el = await render();
    await act(async () => {
      buttonByText(el, 'ヘルプ').click();
    });
    const textarea = el.querySelector('textarea') as HTMLTextAreaElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value',
      )?.set;
      setter?.call(textarea, 'クーポンの作り方が分かりません');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      buttonByText(el, '送信').click();
    });
    const post = fetchCalls.find(
      (c) => c.method === 'POST' && c.url === '/api/help-chat',
    );
    expect(post?.body).toEqual({
      eventId: 'event-1',
      body: 'クーポンの作り方が分かりません',
    });
    expect(el.textContent).toContain('クーポンの作り方が分かりません');
  });

  it('担当者から連絡が欲しいボタンで escalate を呼ぶ', async () => {
    const el = await render();
    await act(async () => {
      buttonByText(el, 'ヘルプ').click();
    });
    const textarea = el.querySelector('textarea') as HTMLTextAreaElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value',
      )?.set;
      setter?.call(textarea, '相談です');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      buttonByText(el, '送信').click();
    });
    await act(async () => {
      buttonByText(el, '担当者から連絡が欲しい').click();
    });
    expect(
      fetchCalls.some(
        (c) => c.method === 'POST' && c.url === '/api/help-chat/escalate',
      ),
    ).toBe(true);
    expect(el.textContent).toContain('担当者へ連絡済み');
  });
});
