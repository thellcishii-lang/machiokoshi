// app/api/ai/v1/events/[eventId]/site-preview/publish/route.test.ts
// AI編集のプレビュー本番反映: 管理人の確認（confirmed: true）が
// 無ければ 409 で断り、下書きが無ければ 409、反映できたら履歴が残る
// ことを検証する。
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireAiEditKey: vi.fn(),
  publishSitePreview: vi.fn(),
  recordAiEditLog: vi.fn(),
}));

vi.mock('@/lib/firebase-admin', () => ({ db: {} }));
vi.mock('@/lib/event-auth', () => ({
  requireAiEditKey: mocks.requireAiEditKey,
}));
vi.mock('@/lib/site-preview', () => ({
  publishSitePreview: mocks.publishSitePreview,
}));
vi.mock('@/lib/event-ai-edit', () => ({
  recordAiEditLog: mocks.recordAiEditLog,
}));

import { POST } from './route';

const EVENT_ID = 'event-1';
const params = { params: Promise.resolve({ eventId: EVENT_ID }) };

function request(body: unknown) {
  return new Request(
    `http://localhost/api/ai/v1/events/${EVENT_ID}/site-preview/publish`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-AI-Key': 'secret' },
      body: JSON.stringify(body),
    },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAiEditKey.mockResolvedValue({
    keyId: 'aikey_1',
    keyLabel: '自宅のClaude',
    event: { id: EVENT_ID, ownerUid: 'owner-1' },
  });
  mocks.publishSitePreview.mockResolvedValue(true);
  mocks.recordAiEditLog.mockResolvedValue(undefined);
});

describe('POST /api/ai/v1/events/[eventId]/site-preview/publish', () => {
  it('confirmed が無ければ 409 で断り、反映しない', async () => {
    const response = await POST(request({}), params);
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.confirmationRequired).toBe(true);
    expect(mocks.publishSitePreview).not.toHaveBeenCalled();
    expect(mocks.recordAiEditLog).not.toHaveBeenCalled();
  });

  it('confirmed: true で反映し、履歴を残す', async () => {
    const response = await POST(request({ confirmed: true }), params);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.published).toBe(true);
    expect(mocks.publishSitePreview).toHaveBeenCalledWith(EVENT_ID);
    expect(mocks.recordAiEditLog).toHaveBeenCalledWith(
      {},
      EVENT_ID,
      expect.objectContaining({
        keyId: 'aikey_1',
        action: 'publish',
        target: 'site-preview',
      }),
    );
  });

  it('下書きが無ければ 409 で断る', async () => {
    mocks.publishSitePreview.mockResolvedValue(false);
    const response = await POST(request({ confirmed: true }), params);
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.code).toBe('no_draft');
    expect(mocks.recordAiEditLog).not.toHaveBeenCalled();
  });
});
