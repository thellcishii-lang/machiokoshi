// @vitest-environment jsdom
// app/event-admin/[eventId]/settings/AiEditSection.test.tsx
// 連携URLは発行前には出さず（プレースホルダをコピーさせない）、
// 「AI連携URLを発行する」の直後に1回限りトークン入りで出ることの確認。
// 連携URLの下に接続メッセージ（実キー入り）の予備表示も出す
// （連携URLを開けない AI 向け。2026-12-24 Dola 対策で復活）。
// どちらもコピーしたらその表示が消える。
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

describe('AiEditSection（AIへの連携URL）', () => {
  it('発行前は連携URLを出さず、発行後にトークン入りで出て、コピーで消える', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const callApi = vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method === 'POST')
        return { key: 'issued-key-plaintext', connectToken: 'o.cHJvai0x.aikey_0123456789abcdef01.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' };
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

    // 発行前: プレースホルダ入りの連携URLは出ない
    expect(container.textContent).not.toContain('AIへの連携URL');
    expect(container.textContent).not.toContain('/ai-connect/');
    expect(container.textContent).not.toContain('AIへの接続メッセージ');
    expect(container.textContent).not.toContain(
      '＜管理画面で発行したAI編集キー＞',
    );

    const issueButton = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('AI連携URLを発行する'),
    );
    expect(issueButton).toBeTruthy();
    await act(async () => {
      issueButton?.click();
    });

    // 発行後: トークン入りの連携URLが出て、注意書き（原文）も出る
    expect(container.textContent).toContain('AIへの連携URL');
    expect(container.textContent).toContain('/ai-connect/o.cHJvai0x.aikey_0123456789abcdef01.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(container.textContent).toContain(
      '連携するAIにこのURLをコピーして渡して下さい。連携用URLは1度だけ開けるリンクで、発行から24時間で期限切れになります。コピーしたら表示されなくなります。くれぐれも、他の人には渡さないで下さい。',
    );
    // 接続メッセージの予備表示も出る（実キー・実プロジェクトID入り）。
    expect(container.textContent).toContain(
      'URLを開けないAIには、下の接続メッセージをコピーして貼ってください。',
    );
    expect(container.textContent).toContain('AIへの接続メッセージ');
    expect(container.textContent).toContain('- プロジェクトID: proj-1');
    expect(container.textContent).toContain('X-AI-Key: issued-key-plaintext');
    expect(container.textContent).toContain('/api/ai/v1/events/proj-1');
    expect(container.textContent).toContain('/ai-edit-guide');
    expect(container.textContent).toContain('/setup-status');
    expect(container.textContent).not.toContain(
      '＜管理画面で発行したAI編集キー＞',
    );

    // コピーボタンは連携URLだけをコピーする
    const copyUrlButton = [...container.querySelectorAll('button')].find(
      (b) => b.textContent?.includes('連携URLをコピー'),
    );
    expect(copyUrlButton).toBeTruthy();
    await act(async () => {
      copyUrlButton?.click();
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toMatch(
      /\/ai-connect\/o\.cHJvai0x\.aikey_0123456789abcdef01\.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa$/,
    );
    // コピーしたら連携URLの表示は消えるが、接続メッセージは残る
    expect(container.textContent).not.toContain('/ai-connect/');
    expect(container.textContent).not.toContain('AIへの連携URL');
    expect(container.textContent).toContain('コピーしました');
    expect(container.textContent).toContain('AIへの接続メッセージ');

    // 接続メッセージをコピーすると実キー入りの全文がコピーされ、表示が消える
    const copyMessageButton = [...container.querySelectorAll('button')].find(
      (b) => b.textContent?.includes('接続メッセージをコピー'),
    );
    expect(copyMessageButton).toBeTruthy();
    await act(async () => {
      copyMessageButton?.click();
    });
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(writeText.mock.calls[1][0]).toContain('- プロジェクトID: proj-1');
    expect(writeText.mock.calls[1][0]).toContain(
      'X-AI-Key: issued-key-plaintext',
    );
    expect(writeText.mock.calls[1][0]).toContain('/ai-edit-guide');
    expect(container.textContent).not.toContain('AIへの接続メッセージ');
    expect(container.textContent).not.toContain('issued-key-plaintext');
  });

  it('発行が失敗したらサーバーの理由をそのまま出す', async () => {
    const callApi = vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method === 'POST') throw new Error('権限がありません');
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
    const issueButton = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('AI連携URLを発行する'),
    );
    await act(async () => {
      issueButton?.click();
    });
    expect(container.textContent).toContain('権限がありません');
    expect(container.textContent).not.toContain('操作に失敗しました');
  });
});
