// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { TransferCreditIndicator } from './TransferCreditIndicator';
import { buildTransferCreditStatus } from '@/lib/transfer-credit';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe('TransferCreditIndicator', () => {
  it('ゲージと追加購入の場所に転送クレジットの説明を出す', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          transferCredit: buildTransferCreditStatus({
            month: '2026-12-01',
            usedTc: 2000,
            scope: 'contract',
          }),
          purchaseUrl: 'https://example.com/purchase',
        }),
      })),
    );
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <TransferCreditIndicator
          eventId="event-1"
          user={{ getIdToken: async () => 'token' } as any}
        />,
      );
    });
    expect(container.textContent).toContain('転送クレジットとは');
    expect(container.textContent).toContain('基本月額はできるだけ低くし');
    expect(container.textContent).toContain('約2,000転送クレジット');
    expect(container.textContent).toContain('転送クレジットを追加購入');
    expect(container.textContent).not.toContain('TC');
    await act(async () => root.unmount());
  });
});
