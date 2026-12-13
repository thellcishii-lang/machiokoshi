// app/api/billing/connect-webhook/route.test.ts
// Connect Webhook 受信口: 署名検証の失敗は 400、接続アカウントから
// 管理人を特定して振り分け、不明なアカウントは 200 で流すことを検証する。
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  constructEvent: vi.fn(),
  findContractIdByConnectAccount: vi.fn(),
  applyStripeWebhookEffect: vi.fn(),
  applyAdWebhookEffect: vi.fn(),
  applyApplicationWebhookEffect: vi.fn(),
  applyChargeWebhookEffect: vi.fn(),
  applyTopPlacementWebhookEffect: vi.fn(),
  stripeEventKind: vi.fn(),
}));

vi.mock('@/lib/firebase-admin', () => ({ db: { __db: true } }));
vi.mock('@/lib/stripe-connect', () => ({
  isConnectAvailable: () => true,
  asConnectClient: (client: unknown) => client,
  createConnectClient: () => ({
    webhooks: { constructEvent: mocks.constructEvent },
  }),
  findContractIdByConnectAccount: mocks.findContractIdByConnectAccount,
}));
vi.mock('@/lib/event-billing', () => ({
  applyStripeWebhookEffect: mocks.applyStripeWebhookEffect,
}));
vi.mock('@/lib/event-placement', () => ({
  TOP_PLACEMENT_KIND: 'top-placement',
  stripeEventKind: mocks.stripeEventKind,
  applyTopPlacementWebhookEffect: mocks.applyTopPlacementWebhookEffect,
}));
vi.mock('@/lib/event-ads', () => ({
  AD_PLACEMENT_KIND: 'ad-placement',
  applyAdWebhookEffect: mocks.applyAdWebhookEffect,
}));
vi.mock('@/lib/event-apply', () => ({
  isApplicationKind: (kind: string) => kind === 'application',
  applyApplicationWebhookEffect: mocks.applyApplicationWebhookEffect,
}));
vi.mock('@/lib/event-charges', () => ({
  isChargeKind: (kind: string) => kind === 'shop-charge',
  applyChargeWebhookEffect: mocks.applyChargeWebhookEffect,
}));

import { POST } from './route';

function callPost(body = '{}') {
  return POST(
    new Request('http://localhost/api/billing/connect-webhook', {
      method: 'POST',
      body,
      headers: { 'stripe-signature': 'sig_test' },
    }),
  );
}

function stripeEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: 'evt_1',
    type: 'invoice.paid',
    created: 1_762_000_000,
    account: 'acct_1',
    data: {
      object: {
        id: 'in_1',
        status: 'paid',
        amount_paid: 3000,
        customer: 'cus_1',
        subscription: 'sub_1',
        metadata: { eventId: 'event-1', exhibitorId: 'shop-1' },
      },
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('STRIPE_CONNECT_WEBHOOK_SECRET', 'whsec_test');
  mocks.findContractIdByConnectAccount.mockResolvedValue('contract-1');
  mocks.stripeEventKind.mockReturnValue('shop-billing');
  mocks.applyStripeWebhookEffect.mockResolvedValue({
    applied: true,
    duplicate: false,
  });
  mocks.applyAdWebhookEffect.mockResolvedValue({
    applied: true,
    duplicate: false,
  });
  mocks.applyApplicationWebhookEffect.mockResolvedValue({
    applied: true,
    duplicate: false,
  });
  mocks.applyChargeWebhookEffect.mockResolvedValue({
    applied: true,
    duplicate: false,
  });
  mocks.applyTopPlacementWebhookEffect.mockResolvedValue({
    applied: true,
    duplicate: false,
  });
});

describe('POST /api/billing/connect-webhook', () => {
  it('署名検証に失敗したら 400', async () => {
    mocks.constructEvent.mockImplementation(() => {
      throw new Error('bad signature');
    });
    const response = await callPost();
    expect(response.status).toBe(400);
    expect(mocks.applyStripeWebhookEffect).not.toHaveBeenCalled();
  });

  it('接続アカウントから管理人を特定して店舗課金へ振り分ける', async () => {
    mocks.constructEvent.mockReturnValue(stripeEvent());
    const response = await callPost();
    expect(response.status).toBe(200);
    expect(mocks.findContractIdByConnectAccount).toHaveBeenCalledWith(
      { __db: true },
      'acct_1',
    );
    expect(mocks.applyStripeWebhookEffect).toHaveBeenCalledWith(
      { __db: true },
      'contract-1',
      expect.objectContaining({ id: 'evt_1', type: 'invoice.paid' }),
    );
  });

  it('申込は申込の適用経路へ振り分ける', async () => {
    mocks.stripeEventKind.mockReturnValue('application');
    mocks.constructEvent.mockReturnValue(stripeEvent());
    const response = await callPost();
    expect(response.status).toBe(200);
    expect(mocks.applyApplicationWebhookEffect).toHaveBeenCalled();
    expect(mocks.applyStripeWebhookEffect).not.toHaveBeenCalled();
  });

  it('対応表に無いアカウントは 200 で流し、適用しない', async () => {
    mocks.findContractIdByConnectAccount.mockResolvedValue(null);
    mocks.constructEvent.mockReturnValue(stripeEvent());
    const response = await callPost();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.applied).toBe(false);
    expect(mocks.applyStripeWebhookEffect).not.toHaveBeenCalled();
  });
});
