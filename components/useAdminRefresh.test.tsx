// @vitest-environment jsdom
// components/useAdminRefresh.test.tsx
// 管理画面へ戻った時点（表示復帰・フォーカス復帰）で再取得し、
// 続けて発火する visibilitychange と focus は1回に寄せることの確認。
import { describe, it, vi, beforeEach, afterEach, expect } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useAdminRefresh } from './useAdminRefresh';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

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
  vi.restoreAllMocks();
});

function Probe({ refresh }: { refresh: () => void }) {
  useAdminRefresh(refresh);
  return null;
}

describe('useAdminRefresh', () => {
  it('表示復帰で再取得し、直後のフォーカス復帰とは重複しない', async () => {
    const refresh = vi.fn();
    await act(async () => {
      root.render(<Probe refresh={refresh} />);
    });
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    // 1秒以内の重複は1回に寄せる
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('1秒以上空いたフォーカス復帰では再度取得する', async () => {
    const refresh = vi.fn();
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    await act(async () => {
      root.render(<Probe refresh={refresh} />);
    });
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    now += 1001;
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('アンマウント後は再取得しない', async () => {
    const refresh = vi.fn();
    await act(async () => {
      root.render(<Probe refresh={refresh} />);
    });
    act(() => root.unmount());
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(refresh).not.toHaveBeenCalled();
    // afterEach の unmount が二重にならないよう作り直す
    root = createRoot(container);
  });
});
