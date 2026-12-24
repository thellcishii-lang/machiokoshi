// @vitest-environment jsdom
// app/event-admin/[eventId]/site/SitePreviewOverlay.test.tsx
// 全画面プレビュー編集の要（iframe 表示、左下の色ボタン→ポップアップ、
// カラーホイールの開閉、色変更の下書き保存、AI が下書きを書き換えた
// ときの自動再読み込み表示）を守る。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

// ThemeColorPopup 経由で site-admin-common が firebase-client を読むため、
// 実物の初期化（APIキー必須）を避ける。
vi.mock('@/lib/firebase-client', () => ({ auth: {} }));

import { SitePreviewOverlay } from './SitePreviewOverlay';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const EVENT_ID = 'event-1';
const PREVIEW_URL = `https://push-taro.com/machiokoshi/site/${EVENT_ID}?preview=token-1`;

let container: HTMLDivElement;
let root: Root;

async function renderOverlay(
  callApi: (path: string, init?: RequestInit) => Promise<unknown>,
) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <SitePreviewOverlay
        locale="ja"
        eventId={EVENT_ID}
        previewUrl={PREVIEW_URL}
        initialThemeColor="#8b5e34"
        initialUpdatedAt="2026-12-24T10:00:00.000Z"
        callApi={callApi}
        onClose={() => {}}
        onPublished={() => {}}
      />,
    );
  });
  return container;
}

function buttonByText(text: string): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find(
    (el) => el.textContent?.trim() === text,
  );
  if (!button) throw new Error(`button not found: ${text}`);
  return button as HTMLButtonElement;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.useRealTimers();
});

describe('SitePreviewOverlay', () => {
  it('プレビューURLの iframe と上部バー、左下の色ボタンを出す', async () => {
    const callApi = vi.fn(async () => ({
      hasDraft: true,
      updatedAt: '2026-12-24T10:00:00.000Z',
      themeColor: '#8b5e34',
    }));
    await renderOverlay(callApi);
    const iframe = container.querySelector('iframe');
    expect(iframe?.getAttribute('src')).toBe(PREVIEW_URL);
    expect(container.textContent).toContain('プレビュー中');
    expect(buttonByText('本番に反映')).toBeTruthy();
    expect(buttonByText('再読み込み')).toBeTruthy();
    expect(buttonByText('閉じる')).toBeTruthy();
    const colorButton = container.querySelector(
      'button[aria-label="テーマカラー"]',
    ) as HTMLButtonElement;
    expect(colorButton).not.toBeNull();
    expect(colorButton.style.backgroundColor).toBe('rgb(139, 94, 52)');
  });

  it('色ボタンでポップアップが開き、カラーホイールはボタンで開閉する', async () => {
    const callApi = vi.fn(async () => ({
      hasDraft: true,
      updatedAt: '2026-12-24T10:00:00.000Z',
      themeColor: '#8b5e34',
    }));
    await renderOverlay(callApi);
    const colorButton = container.querySelector(
      'button[aria-label="テーマカラー"]',
    ) as HTMLButtonElement;
    await act(async () => {
      colorButton.click();
    });
    // プリセットと「カラーホイール」ボタンは出るが、ホイール自体はまだ出ない
    expect(buttonByText('カラーホイール')).toBeTruthy();
    expect(
      container.querySelector('[aria-label="テーマカラーのホイール"]'),
    ).toBeNull();
    await act(async () => {
      buttonByText('カラーホイール').click();
    });
    expect(
      container.querySelector('[aria-label="テーマカラーのホイール"]'),
    ).not.toBeNull();
  });

  it('色を選ぶと少し待って下書きへ保存される（PATCH）', async () => {
    const callApi = vi.fn(async (_path: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        return { themeColor: '#c73e2c', updatedAt: '2026-12-24T10:01:00.000Z' };
      }
      return {
        hasDraft: true,
        updatedAt: '2026-12-24T10:00:00.000Z',
        themeColor: '#8b5e34',
      };
    });
    await renderOverlay(callApi);
    const colorButton = container.querySelector(
      'button[aria-label="テーマカラー"]',
    ) as HTMLButtonElement;
    await act(async () => {
      colorButton.click();
    });
    const preset = container.querySelector(
      'button[title="#c73e2c"]',
    ) as HTMLButtonElement;
    expect(preset).not.toBeNull();
    await act(async () => {
      preset.click();
    });
    // デバウンス中はまだ保存しない
    expect(
      callApi.mock.calls.some(([, init]) => init?.method === 'PATCH'),
    ).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    const patchCall = callApi.mock.calls.find(
      ([, init]) => init?.method === 'PATCH',
    );
    expect(patchCall?.[0]).toBe(`/api/events/${EVENT_ID}/site-preview`);
    expect(JSON.parse(String(patchCall?.[1]?.body))).toEqual({
      themeColor: '#c73e2c',
    });
  });

  it('AI が下書きを書き換えたら自動で再読み込みして「更新しました」を出す', async () => {
    let updatedAt = '2026-12-24T10:00:00.000Z';
    const callApi = vi.fn(async () => ({
      hasDraft: true,
      updatedAt,
      themeColor: '#2f4a67',
    }));
    await renderOverlay(callApi);
    expect(container.textContent).not.toContain('更新しました');
    // AI が ?target=preview で書き換えた想定
    updatedAt = '2026-12-24T10:02:00.000Z';
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(container.textContent).toContain('更新しました');
    // 色ボタンも新しい色に追随する
    const colorButton = container.querySelector(
      'button[aria-label="テーマカラー"]',
    ) as HTMLButtonElement;
    expect(colorButton.style.backgroundColor).toBe('rgb(47, 74, 103)');
  });
});
