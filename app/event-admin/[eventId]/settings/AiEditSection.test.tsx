// @vitest-environment jsdom
// app/event-admin/[eventId]/settings/AiEditSection.test.tsx
// 接続URL・接続メッセージはキー発行前には出さず（プレースホルダを
// コピーさせない）、発行直後に実キー入りで出ることの確認。
// 主は接続URLの大きなコピーボタンで、接続メッセージは予備。
import { afterEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AiEditSection } from './AiEditSection';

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

describe('AiEditSection（AIへの接続URL）', () => {
  it('発行前は接続URLを出さず、発行後に実キー入りで出る', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const callApi = vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method === 'POST') return { key: 'issued-key-123' };
      if (path.endsWith('/ai-edit-keys')) return { keys: [] };
      return { logs: [] };
    });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <AiEditSection eventId="proj-1" locale="ja" callApi={callApi} />,
      );
    });

    // 発行前: プレースホルダ入りの接続URL・接続メッセージは出ない
    expect(container.textContent).not.toContain('AIへの接続URL');
    expect(container.textContent).not.toContain('/ai-connect/');
    expect(container.textContent).not.toContain('AIへの接続メッセージ');
    expect(container.textContent).not.toContain(
      '＜管理画面で発行したAI編集キー＞',
    );

    const issueButton = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('AI編集キーを発行する'),
    );
    expect(issueButton).toBeTruthy();
    await act(async () => {
      issueButton?.click();
    });

    // 発行後: 実キー入りの接続URLが主に出て、注意書きも出る
    expect(container.textContent).toContain('AIへの接続URL');
    expect(container.textContent).toContain('/ai-connect/issued-key-123');
    expect(container.textContent).toContain(
      'このURLはキーそのものです。他の人に渡さないでください',
    );
    // 予備の接続メッセージも実キー入りで出る
    expect(container.textContent).toContain('AIへの接続メッセージ');
    expect(container.textContent).toContain('X-AI-Key: issued-key-123');
    expect(container.textContent).toContain(
      '/api/ai/v1/events/proj-1',
    );
    expect(container.textContent).not.toContain(
      '＜管理画面で発行したAI編集キー＞',
    );

    // 大きなコピーボタンは接続URLだけをコピーする
    const copyUrlButton = [...container.querySelectorAll('button')].find(
      (b) => b.textContent?.includes('接続URLをコピー'),
    );
    expect(copyUrlButton).toBeTruthy();
    await act(async () => {
      copyUrlButton?.click();
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toMatch(
      /\/ai-connect\/issued-key-123$/,
    );

    // 予備の接続メッセージもコピーできる
    const copyButton = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('接続メッセージをコピー'),
    );
    expect(copyButton).toBeTruthy();
    await act(async () => {
      copyButton?.click();
    });
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(writeText.mock.calls[1][0]).toContain('issued-key-123');
    expect(writeText.mock.calls[1][0]).toContain('/api/ai/v1/events/proj-1');
  });
});
