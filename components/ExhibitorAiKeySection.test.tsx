// @vitest-environment jsdom
// components/ExhibitorAiKeySection.test.tsx
// 自分専用AIキーの発行・失効エリアの表示確認:
// - 発行済みキーが無いときは空の案内が出る
// - 「AI連携URLを発行する」で発行すると連携URLと接続メッセージ
//   （実キー入り、連携URLを開けない AI 向けの予備）が一度だけ出て、
//   ワンタップでコピーできる（発行前は出ない。コピーしたら消える）
// - 失効ボタンで失効APIが呼ばれる
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

import ExhibitorAiKeySection from './ExhibitorAiKeySection';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function renderSection(callApi: (path: string, init?: RequestInit) => Promise<unknown>) {
  await act(async () => {
    root.render(
      <ExhibitorAiKeySection
        eventId="event-1"
        locale="ja"
        callApi={callApi}
        kind="shop"
      />,
    );
  });
}

function findButton(text: string): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find((b) =>
    b.textContent?.includes(text),
  );
  if (!button) throw new Error(`button not found: ${text}`);
  return button as HTMLButtonElement;
}

describe('ExhibitorAiKeySection', () => {
  it('発行済みキーが無いときは空の案内が出る', async () => {
    const callApi = vi.fn(async () => ({ keys: [] }));
    await renderSection(callApi);
    expect(container.textContent).toContain('発行済みのキーはありません');
    expect(callApi).toHaveBeenCalledWith(
      '/api/events/event-1/exhibitor-ai-keys',
    );
  });

  it('発行すると連携URLと接続メッセージが表示され、コピーで消える', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const callApi = vi.fn(async (_path: string, init?: RequestInit) => {
      if (init?.method === 'POST')
        return { keyId: 'k1', key: 'shop-key-plaintext', connectToken: 'o.cHJvai0x.aikey_0123456789abcdef01.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' };
      return { keys: [] };
    });
    await renderSection(callApi);
    // 発行前は連携URLを出さない
    expect(container.textContent).not.toContain('/ai-connect/');
    await act(async () => {
      findButton('AI連携URLを発行する').click();
    });
    // トークン入りの連携URLと注意書き（原文）
    expect(container.textContent).toContain('AIへの連携URL');
    expect(container.textContent).toContain('/ai-connect/o.cHJvai0x.aikey_0123456789abcdef01.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(container.textContent).toContain(
      '連携するAIにこのURLをコピーして渡して下さい。連携用URLは1度だけ開けるリンクで、発行から24時間で期限切れになります。コピーしたら表示されなくなります。くれぐれも、他の人には渡さないで下さい。',
    );
    // 接続メッセージの予備表示も出る（実キー・プロジェクトID入り）。
    expect(container.textContent).toContain(
      'URLを開けないAIには、下の接続メッセージをコピーして貼ってください。',
    );
    expect(container.textContent).toContain('文章をすべてコピー');
    const textarea = container.querySelector('textarea');
    expect(textarea).not.toBeNull();
    expect(textarea?.value).toContain('- プロジェクトID: event-1');
    expect(textarea?.value).toContain('X-AI-Key: shop-key-plaintext');
    expect(textarea?.value).toContain('/api/ai/v1/me');
    expect(textarea?.value).toContain('/ai-edit-guide');
    // コピーボタンは連携URLだけをコピーする
    await act(async () => {
      findButton('連携URLをコピー').click();
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toMatch(
      /\/ai-connect\/o\.cHJvai0x\.aikey_0123456789abcdef01\.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa$/,
    );
    // コピーしたら連携URLの表示は消えるが、接続メッセージは残る
    expect(container.textContent).not.toContain('/ai-connect/');
    expect(container.textContent).not.toContain('AIへの連携URL');
    expect(container.querySelector('textarea')).not.toBeNull();
    // 接続メッセージをコピーすると実キー入りの全文がコピーされ、表示が消える
    await act(async () => {
      findButton('文章をすべてコピー').click();
    });
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(writeText.mock.calls[1][0]).toContain(
      'X-AI-Key: shop-key-plaintext',
    );
    expect(container.querySelector('textarea')).toBeNull();
    expect(container.textContent).toContain('コピーしました');
  });

  it('失効ボタンで失効APIが呼ばれる', async () => {
    const callApi = vi.fn(async (_path: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') return { ok: true };
      return {
        keys: [
          {
            id: 'k1',
            label: '自分のAI',
            createdAt: '2026-12-13T00:00:00.000Z',
            lastUsedAt: null,
            revokedAt: null,
            revoked: false,
          },
        ],
      };
    });
    await renderSection(callApi);
    expect(container.textContent).toContain('自分のAI');
    await act(async () => {
      findButton('失効する').click();
    });
    expect(callApi).toHaveBeenCalledWith(
      '/api/events/event-1/exhibitor-ai-keys/k1',
      { method: 'DELETE' },
    );
  });
});
