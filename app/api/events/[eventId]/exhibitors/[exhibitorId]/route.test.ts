// app/api/events/[eventId]/exhibitors/[exhibitorId]/route.test.ts
// 主催者向け参加店の編集（PATCH）・削除（DELETE）のルートテスト。
// 所有者ガードを通らないリクエストが lib に届かないこと、lib の
// ExhibitorAccessError（409 など）がそのまま HTTP ステータスと理由文に
// なることを検証する。検証ロジック自体は lib 側の単体テストで担保する。
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireEventOwner: vi.fn(),
  listExhibitors: vi.fn(),
  updateExhibitorByOrganizer: vi.fn(),
  deleteExhibitorByOrganizer: vi.fn(),
}));

vi.mock('@/lib/event-auth', () => ({
  requireEventOwner: mocks.requireEventOwner,
}));
vi.mock('@/lib/event-coupon', () => ({
  listExhibitors: mocks.listExhibitors,
  // 実装と同じ規則（'advertiser' のみ協賛、それ以外は参加店）
  parseExhibitorKind: (value: unknown) =>
    value === 'advertiser' ? 'advertiser' : 'shop',
}));
vi.mock('@/lib/exhibitor-access', () => ({
  ExhibitorAccessError: class ExhibitorAccessError extends Error {
    status: number;
    constructor(message: string, status = 400) {
      super(message);
      this.status = status;
    }
  },
  updateExhibitorByOrganizer: mocks.updateExhibitorByOrganizer,
  deleteExhibitorByOrganizer: mocks.deleteExhibitorByOrganizer,
}));

import { ExhibitorAccessError } from '@/lib/exhibitor-access';
import { DELETE, PATCH } from './route';

const EVENT_ID = 'event-1';
const EXHIBITOR_ID = 'exh-1';

function params() {
  return { params: Promise.resolve({ eventId: EVENT_ID, exhibitorId: EXHIBITOR_ID }) };
}

function patchRequest(body: Record<string, unknown>) {
  return new Request(
    `http://localhost/api/events/${EVENT_ID}/exhibitors/${EXHIBITOR_ID}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
}

function deleteRequest() {
  return new Request(
    `http://localhost/api/events/${EVENT_ID}/exhibitors/${EXHIBITOR_ID}`,
    { method: 'DELETE' },
  );
}

function ownerGuard() {
  mocks.requireEventOwner.mockResolvedValue({
    uid: 'owner-1',
    event: { name: 'テストプロジェクト', defaultLocale: 'ja' },
  });
}

function nonOwnerGuard() {
  mocks.requireEventOwner.mockResolvedValue({
    error: new Response(JSON.stringify({ error: '権限がありません' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  ownerGuard();
});

describe('PATCH /api/events/[eventId]/exhibitors/[exhibitorId]', () => {
  it('名前・メール・種類を更新し、更新後の参加店を返す', async () => {
    mocks.updateExhibitorByOrganizer.mockResolvedValue({});
    mocks.listExhibitors.mockResolvedValue([
      { id: EXHIBITOR_ID, name: '店A改', email: 'new@example.com', kind: 'advertiser' },
    ]);
    const res = await PATCH(
      patchRequest({ name: '店A改', email: 'new@example.com', kind: 'advertiser' }),
      params(),
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { exhibitor: { name: string } };
    expect(data.exhibitor.name).toBe('店A改');
    expect(mocks.updateExhibitorByOrganizer).toHaveBeenCalledWith({
      eventId: EVENT_ID,
      exhibitorId: EXHIBITOR_ID,
      name: '店A改',
      email: 'new@example.com',
      kind: 'advertiser',
    });
  });

  it('メールの競合は 409 と理由をそのまま返す', async () => {
    mocks.updateExhibitorByOrganizer.mockRejectedValue(
      new ExhibitorAccessError(
        'そのメールアドレスはこのプロジェクトで既に登録されています',
        409,
      ),
    );
    const res = await PATCH(patchRequest({ email: 'other@example.com' }), params());
    expect(res.status).toBe(409);
    const data = (await res.json()) as { error: string };
    expect(data.error).toContain('既に登録されています');
  });

  it('所有者でなければ lib を呼ばずに拒否する', async () => {
    nonOwnerGuard();
    const res = await PATCH(patchRequest({ name: '店X' }), params());
    expect(res.status).toBe(403);
    expect(mocks.updateExhibitorByOrganizer).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/events/[eventId]/exhibitors/[exhibitorId]', () => {
  it('履歴が無ければ削除できる', async () => {
    mocks.deleteExhibitorByOrganizer.mockResolvedValue(undefined);
    const res = await DELETE(deleteRequest(), params());
    expect(res.status).toBe(200);
    const data = (await res.json()) as { ok: boolean };
    expect(data.ok).toBe(true);
    expect(mocks.deleteExhibitorByOrganizer).toHaveBeenCalledWith({
      eventId: EVENT_ID,
      exhibitorId: EXHIBITOR_ID,
    });
  });

  it('履歴があると 409 と理由をそのまま返す', async () => {
    mocks.deleteExhibitorByOrganizer.mockRejectedValue(
      new ExhibitorAccessError(
        'この参加店にはクーポンの履歴があるため削除できません',
        409,
      ),
    );
    const res = await DELETE(deleteRequest(), params());
    expect(res.status).toBe(409);
    const data = (await res.json()) as { error: string };
    expect(data.error).toContain('削除できません');
  });

  it('所有者でなければ lib を呼ばずに拒否する', async () => {
    nonOwnerGuard();
    const res = await DELETE(deleteRequest(), params());
    expect(res.status).toBe(403);
    expect(mocks.deleteExhibitorByOrganizer).not.toHaveBeenCalled();
  });
});
