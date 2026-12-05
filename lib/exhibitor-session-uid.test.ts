// lib/exhibitor-session-uid.test.ts
import { describe, expect, it } from 'vitest';
import {
  exhibitorSessionUid,
  isExhibitorSessionForEvent,
  parseExhibitorSessionUid,
} from './exhibitor-session-uid';

describe('exhibitorSessionUid / parseExhibitorSessionUid', () => {
  it('組み立てた uid を所属に分解できる', () => {
    const uid = exhibitorSessionUid('event-a', 'exhibitor-1');
    expect(uid).toBe('exhibitor:event-a:exhibitor-1');
    expect(parseExhibitorSessionUid(uid)).toEqual({
      eventId: 'event-a',
      exhibitorId: 'exhibitor-1',
    });
  });

  it('参加店セッションでない uid は null', () => {
    expect(parseExhibitorSessionUid(null)).toBeNull();
    expect(parseExhibitorSessionUid(undefined)).toBeNull();
    expect(parseExhibitorSessionUid('')).toBeNull();
    // 管理人（通常の Auth アカウント）の uid
    expect(parseExhibitorSessionUid('AbC123xYz')).toBeNull();
    // 形が壊れているもの
    expect(parseExhibitorSessionUid('exhibitor:event-a')).toBeNull();
    expect(parseExhibitorSessionUid('exhibitor::exhibitor-1')).toBeNull();
    expect(parseExhibitorSessionUid('exhibitor:event-a:')).toBeNull();
    expect(parseExhibitorSessionUid('exhibitor:event-a:exhibitor-1:extra')).toBeNull();
  });
});

describe('isExhibitorSessionForEvent', () => {
  it('同じプロジェクトのセッションだけ true', () => {
    const uid = exhibitorSessionUid('event-a', 'exhibitor-1');
    expect(isExhibitorSessionForEvent(uid, 'event-a')).toBe(true);
    expect(isExhibitorSessionForEvent(uid, 'event-b')).toBe(false);
  });

  it('別プロジェクトのセッション・非参加店セッションは false', () => {
    expect(
      isExhibitorSessionForEvent(
        exhibitorSessionUid('event-b', 'exhibitor-9'),
        'event-a',
      ),
    ).toBe(false);
    expect(isExhibitorSessionForEvent('some-owner-uid', 'event-a')).toBe(false);
    expect(isExhibitorSessionForEvent(null, 'event-a')).toBe(false);
  });
});
