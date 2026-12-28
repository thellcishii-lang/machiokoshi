import { describe, expect, it } from 'vitest';
import { resolveEffectiveCaps, shouldBlockForPasswordChange } from './organizers';

describe('shouldBlockForPasswordChange', () => {
  it('レコードが無いユーザー（運営等）はブロックしない', () => {
    expect(shouldBlockForPasswordChange(null)).toBe(false);
  });
  it('mustChangePassword が立っていればブロックする', () => {
    expect(shouldBlockForPasswordChange({ mustChangePassword: true })).toBe(true);
  });
  it('mustChangePassword が下りていればブロックしない', () => {
    expect(shouldBlockForPasswordChange({ mustChangePassword: false })).toBe(false);
  });
});

describe('resolveEffectiveCaps', () => {
  it('契約者レコードがあれば契約枠を使う（イベント作成時の継承）', () => {
    expect(resolveEffectiveCaps({ subscriberCap: 200000, couponCap: 100 })).toEqual({
      subscriberCap: null,
      couponCap: 100,
    });
  });
  it('契約者レコードが無ければ既定値（購読者無制限 / クーポン100）', () => {
    expect(resolveEffectiveCaps(null)).toEqual({
      subscriberCap: null,
      couponCap: 100,
    });
  });
});
