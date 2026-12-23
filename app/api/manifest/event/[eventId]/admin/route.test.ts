// app/api/manifest/event/[eventId]/admin/route.test.ts
// admin 用 manifest route が lib/event-manifest の対応する入り口で
// 組み立てた manifest を返すことを検証する。
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getEvent: vi.fn(),
}));

vi.mock('@/lib/event-store', () => ({
  getEvent: mocks.getEvent,
}));

import { GET } from './route';

const EVENT_ID = 'event-1';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getEvent.mockResolvedValue({ name: 'テスト町', appIconUrl: null });
});

describe('GET /api/manifest/event/[eventId]/admin', () => {
  it('入り口専用の manifest を返す', async () => {
    const response = await GET(
      new Request(`http://localhost/api/manifest/event/${EVENT_ID}/admin`),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain(
      'application/manifest+json',
    );
    const body = await response.json();
    expect(body.name).toBe('テスト町｜管理画面');
    expect(body.start_url).toBe(`/event-admin/${EVENT_ID}`);
    expect(body.scope).toBe(`/event-admin/${EVENT_ID}`);
  });
});
