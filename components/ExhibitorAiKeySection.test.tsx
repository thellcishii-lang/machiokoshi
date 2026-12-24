// @vitest-environment jsdom
// components/ExhibitorAiKeySection.test.tsx
// 接続URL・接続メッセージはキー発行前には出さず、発行直後に実キー入りで
// 出ることの確認。主は接続URLの大きなコピーボタンで、接続メッセージは予備。
import { afterEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import ExhibitorAiKeySection from './ExhibitorAiKeySection';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.restoreAllMocks();
});

describe('ExhibitorAiKeySection（AIへの接続URL）', () => {
  it('発行前は接続URLを出さず、発行後に実キー入りで出てコピーできる', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const callApi = vi.fn(async (_path: string, init?: RequestInit) => {
      if (init?.method === 'POST') return { key: 'shop-key-456' };
      return { keys: [] };
    });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <ExhibitorAiKeySection
          eventId="proj-1"
          locale="ja"
          callApi={callApi}
          kind="shop"
        />,
      );
    });

    expect(container.textContent).not.toContain('/ai-connect/');

    const issueButton = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('キーを発行する'),
    );
    expect(issueButton).toBeTruthy();
    await act(async () => {
      issueButton?.click();
    });

    expect(container.textContent).toContain('AIへの接続URL');
    expect(container.textContent).toContain('/ai-connect/shop-key-456');
    expect(container.textContent).toContain(
      'このURLはキーそのものです。他の人に渡さないでください',
    );
    // 予備の接続メッセージも出る
    expect(container.textContent).toContain('接続メッセージ');

    const copyUrlButton = [...container.querySelectorAll('button')].find(
      (b) => b.textContent?.includes('接続URLをコピー'),
    );
    expect(copyUrlButton).toBeTruthy();
    await act(async () => {
      copyUrlButton?.click();
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toMatch(/\/ai-connect\/shop-key-456$/);
  });
});
