// @vitest-environment jsdom
// 管理画面ナビ（AdminNav）の出し分けテスト。
// 2026-12-22 の町おこしE2E指摘: プロジェクト設定（主催者トップ）の
// 左カラムに AI連携 が無く、辿り着けなかった。トップではプロジェクト
// 設定の直下に AI連携の導線を出す（AI連携はプロジェクト単位: 1つなら
// 直行、複数ならプロジェクト名付きで1行ずつ）。
// プロジェクト内メニューは初詣と同じ形（AI連携は番号なしで
// ダッシュボードの直下に1つだけ、二重に出ない）。
import { describe, it, afterEach, expect } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AdminNav } from './AdminNav';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function renderNav(el: React.ReactElement): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(el);
  });
  return container;
}

afterEach(() => {
  if (root) act(() => root!.unmount());
  root = null;
  container?.remove();
  container = null;
});

function links(c: HTMLDivElement): Array<{ href: string; text: string }> {
  return Array.from(c.querySelectorAll('a')).map((a) => ({
    href: a.getAttribute('href') ?? '',
    text: (a.textContent ?? '').trim(),
  }));
}

describe('AdminNav（主催者トップ＝プロジェクト設定）', () => {
  it('プロジェクトが無い場合はプロジェクト設定のみで、AI連携の行は出ない', () => {
    const c = renderNav(<AdminNav current="設定" locale="ja" aiEvents={[]} />);
    expect(c.textContent).toContain('プロジェクト設定');
    expect(c.textContent).not.toContain('AI連携');
    expect(links(c).filter((l) => l.href.endsWith('/ai-settings'))).toHaveLength(0);
  });

  it('プロジェクトが1つなら、プロジェクト設定の直下に「AI連携」がそのプロジェクトのAI連携へ直行する', () => {
    const c = renderNav(
      <AdminNav
        current="設定"
        locale="ja"
        aiEvents={[{ id: 'ev1', name: '森里カレープロジェクト' }]}
      />,
    );
    const ai = links(c).filter((l) => l.href === '/event-admin/ev1/ai-settings');
    expect(ai).toHaveLength(1);
    expect(ai[0].text).toBe('AI連携');
    // 並び順: プロジェクト設定（現在地）の次が AI連携
    const rows = Array.from(c.querySelectorAll('nav > *')).map((n) =>
      (n.textContent ?? '').trim(),
    );
    expect(rows[0]).toBe('プロジェクト設定');
    expect(rows[1]).toBe('AI連携');
  });

  it('プロジェクトが複数なら、プロジェクト名付きで1行ずつ並ぶ', () => {
    const c = renderNav(
      <AdminNav
        current="設定"
        locale="ja"
        aiEvents={[
          { id: 'evA', name: '森里カレープロジェクト' },
          { id: 'evB', name: '森里商店街' },
        ]}
      />,
    );
    const ai = links(c).filter((l) => l.href.endsWith('/ai-settings'));
    expect(ai).toEqual([
      { href: '/event-admin/evA/ai-settings', text: 'AI連携（森里カレープロジェクト）' },
      { href: '/event-admin/evB/ai-settings', text: 'AI連携（森里商店街）' },
    ]);
  });
});

describe('AdminNav（プロジェクト内）', () => {
  it('AI連携は番号なしでダッシュボードの直下に1つだけ出て、トップ用の行は混ざらない', () => {
    const c = renderNav(
      <AdminNav
        eventId="ev1"
        eventName="森里カレープロジェクト"
        current="ダッシュボード"
        locale="ja"
      />,
    );
    const ai = links(c).filter((l) => l.href === '/event-admin/ev1/ai-settings');
    expect(ai).toHaveLength(1);
    expect(ai[0].text).toBe('AI連携');
    // トップ専用の「プロジェクト設定」行は出ない（戻りリンクは「プロジェクト一覧」）
    expect(links(c).filter((l) => l.text === 'プロジェクト設定')).toHaveLength(0);
  });

  it('メニューの並びは初詣と同じ形（ダッシュボード→AI連携→①〜⑪→特設サイト）', () => {
    const c = renderNav(
      <AdminNav
        eventId="ev1"
        eventName="森里カレープロジェクト"
        current="ダッシュボード"
        locale="ja"
      />,
    );
    const rows = Array.from(c.querySelectorAll('nav > *')).map((n) =>
      (n.textContent ?? '').trim(),
    );
    // 先頭2行は「← プロジェクト一覧」の戻りリンクとプロジェクト名見出し。
    expect(rows.slice(2, -1)).toEqual([
      'ダッシュボード',
      'AI連携',
      '① プッシュ＋消込',
      '② 予約配信',
      '③ クーポン管理',
      '④ レビュー管理',
      '⑤ 設定',
      '⑥ チャット',
      '⑦ 特設サイト編集',
      '⑧ 広告管理',
      '⑨ 課金',
      '⑩ 投稿',
      '⑪ プッシュ申請',
    ]);
    // 末尾は外部リンクの特設サイト（↗ 付き）
    expect(rows[rows.length - 1]).toContain('特設サイト');
  });
});
