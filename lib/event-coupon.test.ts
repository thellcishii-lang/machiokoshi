// lib/event-coupon.test.ts
import { describe, expect, it } from 'vitest';
import {
  EventClaim,
  EventCoupon,
  claimIdFor,
  evaluateCouponApproval,
  evaluateRedemption,
  evaluateShopCouponSubmission,
  filterCoupons,
  isCouponCapReached,
  isCouponPublished,
  memberIdForDevice,
  memberIdForPhone,
  normalizeCouponImageUrl,
  couponPhotoStoragePath,
  validateCouponPhoto,
  parseCouponApprovalStatus,
  parseCouponIssuedBy,
  parseExhibitorKind,
  tallyClaimsByCoupon,
} from './event-coupon';

const couponA: EventCoupon = {
  id: 'coupon-a',
  exhibitorId: 'exhibitor-a',
  exhibitorName: '株式会社アルファ',
  title: 'ドリンク1杯無料',
  description: 'ブースで使える',
  titleI18n: {},
  descriptionI18n: {},
  keywords: ['飲み物', '無料'],
  active: true,
  imageUrl: null,
  issuedBy: 'admin',
  paymentPending: false,
  feeAmount: null,
  approvalStatus: 'approved',
};
const couponB: EventCoupon = {
  id: 'coupon-b',
  exhibitorId: 'exhibitor-b',
  exhibitorName: 'ベータ商会',
  title: 'ノベルティ進呈',
  description: '',
  titleI18n: {},
  descriptionI18n: {},
  keywords: ['グッズ'],
  active: true,
  imageUrl: 'https://example.com/coupon-b.jpg',
  issuedBy: 'admin',
  paymentPending: false,
  feeAmount: null,
  approvalStatus: 'approved',
};
const claimedClaim: Pick<EventClaim, 'status'> = { status: 'claimed' };
const redeemedClaim: Pick<EventClaim, 'status'> = { status: 'redeemed' };

describe('evaluateRedemption（消込の権限）', () => {
  it('出店者は自社クーポンを消込できる', () => {
    expect(
      evaluateRedemption({ type: 'exhibitor', exhibitorId: 'exhibitor-a' }, couponA, claimedClaim),
    ).toEqual({ allowed: true });
  });
  it('出店者は他社のクーポンを消込できない', () => {
    expect(
      evaluateRedemption({ type: 'exhibitor', exhibitorId: 'exhibitor-b' }, couponA, claimedClaim),
    ).toEqual({ allowed: false, reason: 'not-owner' });
  });
  it('主催者はどの出店者のクーポンも消込できる', () => {
    expect(evaluateRedemption({ type: 'organizer' }, couponA, claimedClaim)).toEqual({ allowed: true });
    expect(evaluateRedemption({ type: 'organizer' }, couponB, claimedClaim)).toEqual({ allowed: true });
  });
  it('消込済みは二度消しできない（自社でも主催者でも）', () => {
    expect(
      evaluateRedemption({ type: 'exhibitor', exhibitorId: 'exhibitor-a' }, couponA, redeemedClaim),
    ).toEqual({ allowed: false, reason: 'already-redeemed' });
    expect(evaluateRedemption({ type: 'organizer' }, couponA, redeemedClaim)).toEqual({
      allowed: false,
      reason: 'already-redeemed',
    });
  });
  it('無効化されたクーポンは消込できない', () => {
    expect(
      evaluateRedemption(
        { type: 'exhibitor', exhibitorId: 'exhibitor-a' },
        { ...couponA, active: false },
        claimedClaim,
      ),
    ).toEqual({ allowed: false, reason: 'coupon-inactive' });
  });
  it('他社チェックが最優先（他社の消込済みを持ってきても not-owner）', () => {
    expect(
      evaluateRedemption({ type: 'exhibitor', exhibitorId: 'exhibitor-b' }, couponA, redeemedClaim),
    ).toEqual({ allowed: false, reason: 'not-owner' });
  });
});

describe('filterCoupons（検索）', () => {
  const all = [couponA, couponB];
  it('空のクエリは全件返す', () => {
    expect(filterCoupons(all, '')).toHaveLength(2);
    expect(filterCoupons(all, '  ')).toHaveLength(2);
  });
  it('会社名で検索できる', () => {
    expect(filterCoupons(all, 'ベータ').map((c) => c.id)).toEqual(['coupon-b']);
  });
  it('キーワードで検索できる', () => {
    expect(filterCoupons(all, '飲み物').map((c) => c.id)).toEqual(['coupon-a']);
  });
  it('タイトルで検索できる', () => {
    expect(filterCoupons(all, 'ノベルティ').map((c) => c.id)).toEqual(['coupon-b']);
  });
});

describe('isCouponCapReached（クーポン上限）', () => {
  it('上限未満は登録できる', () => {
    expect(isCouponCapReached(99, 100)).toBe(false);
    expect(isCouponCapReached(0, 100)).toBe(false);
  });
  it('上限に達したら登録できない', () => {
    expect(isCouponCapReached(100, 100)).toBe(true);
    expect(isCouponCapReached(101, 100)).toBe(true);
  });
  it('上限はイベントごとに変えられる前提で判定する', () => {
    expect(isCouponCapReached(100, 200)).toBe(false);
    expect(isCouponCapReached(200, 200)).toBe(true);
  });
});

describe('tallyClaimsByCoupon（取得・消込件数の集計）', () => {
  it('記録がなければ空の Map', () => {
    expect(tallyClaimsByCoupon([]).size).toBe(0);
  });
  it('クーポンごとに取得総数と消込数を数える', () => {
    const tally = tallyClaimsByCoupon([
      { couponId: 'coupon-a', status: 'claimed' },
      { couponId: 'coupon-a', status: 'redeemed' },
      { couponId: 'coupon-a', status: 'redeemed' },
      { couponId: 'coupon-b', status: 'claimed' },
    ]);
    expect(tally.get('coupon-a')).toEqual({ claimedCount: 3, redeemedCount: 2 });
    expect(tally.get('coupon-b')).toEqual({ claimedCount: 1, redeemedCount: 0 });
    expect(tally.get('coupon-c')).toBeUndefined();
  });
  it('全件消込済みなら取得数と消込数が一致する', () => {
    const tally = tallyClaimsByCoupon([
      { couponId: 'coupon-a', status: 'redeemed' },
      { couponId: 'coupon-a', status: 'redeemed' },
    ]);
    expect(tally.get('coupon-a')).toEqual({ claimedCount: 2, redeemedCount: 2 });
  });
});

describe('ID生成', () => {
  it('memberIdForPhone は決定的で電話番号そのものを含まない', () => {
    expect(memberIdForPhone('+819012345678')).toBe(memberIdForPhone('+819012345678'));
    expect(memberIdForPhone('+819012345678')).not.toContain('9012345678');
  });
  it('memberIdForDevice は決定的で、uid そのものを含まない64桁ハッシュ', () => {
    const uid = 'device-uid-abc123';
    expect(memberIdForDevice(uid)).toBe(memberIdForDevice(uid));
    expect(memberIdForDevice(uid)).toMatch(/^[0-9a-f]{64}$/);
    expect(memberIdForDevice(uid)).not.toContain(uid);
    // 前後の空白は取り除いてから導く（電話番号側と同じ作法）
    expect(memberIdForDevice(` ${uid} `)).toBe(memberIdForDevice(uid));
  });
  it('memberIdForDevice は電話番号の memberId と衝突しない', () => {
    // 同じ文字列でも、端末キーと電話キーでは別の本人として扱う
    expect(memberIdForDevice('+819012345678')).not.toBe(
      memberIdForPhone('+819012345678'),
    );
    expect(memberIdForDevice('uid-a')).not.toBe(memberIdForDevice('uid-b'));
  });
  it('claimId は memberId と couponId の組み合わせ', () => {
    expect(claimIdFor('m1', 'c1')).toBe('m1_c1');
  });
});

describe('parseExhibitorKind（アカウントの種類）', () => {
  it("'advertiser' だけを協賛とし、それ以外は参加店に倒す", () => {
    expect(parseExhibitorKind('advertiser')).toBe('advertiser');
    expect(parseExhibitorKind('shop')).toBe('shop');
    // 旧ドキュメント（項目なし）は参加店
    expect(parseExhibitorKind(undefined)).toBe('shop');
    expect(parseExhibitorKind(null)).toBe('shop');
    expect(parseExhibitorKind('other')).toBe('shop');
    expect(parseExhibitorKind(1)).toBe('shop');
  });
});

describe('parseCouponIssuedBy（クーポンの発行元）', () => {
  it("'shop' だけを店舗発行とし、それ以外は管理人発行に倒す", () => {
    expect(parseCouponIssuedBy('shop')).toBe('shop');
    expect(parseCouponIssuedBy('admin')).toBe('admin');
    // 旧ドキュメント（項目なし）は管理人発行
    expect(parseCouponIssuedBy(undefined)).toBe('admin');
    expect(parseCouponIssuedBy(null)).toBe('admin');
    expect(parseCouponIssuedBy('other')).toBe('admin');
  });
});

describe('evaluateShopCouponSubmission（参加店の投稿可否と承認待ち判定）', () => {
  const paidShop = { couponPaid: true };
  const unpaidShop = { couponPaid: false };

  it('投稿オフでは方式によらず投稿できない', () => {
    expect(
      evaluateShopCouponSubmission({ enabled: false, mode: 'immediate' }, paidShop),
    ).toEqual({ allowed: false, reason: 'coupons-disabled' });
    expect(
      evaluateShopCouponSubmission({ enabled: false, mode: 'paid' }, paidShop),
    ).toEqual({ allowed: false, reason: 'coupons-disabled' });
  });

  it('そのまま公開は承認なしで投稿できる（未入金でも方式が課金でなければ可）', () => {
    expect(
      evaluateShopCouponSubmission({ enabled: true, mode: 'immediate' }, unpaidShop),
    ).toEqual({ allowed: true, pendingApproval: false });
  });

  it('承認制は承認待ちになる', () => {
    expect(
      evaluateShopCouponSubmission({ enabled: true, mode: 'approval' }, unpaidShop),
    ).toEqual({ allowed: true, pendingApproval: true });
  });

  it('課金はクーポン可の参加店だけが投稿でき、承認待ちになる', () => {
    expect(
      evaluateShopCouponSubmission({ enabled: true, mode: 'paid' }, paidShop),
    ).toEqual({ allowed: true, pendingApproval: true });
    expect(
      evaluateShopCouponSubmission({ enabled: true, mode: 'paid' }, unpaidShop),
    ).toEqual({ allowed: false, reason: 'coupon-not-paid' });
  });
});

describe('isCouponPublished（公開条件）', () => {
  const shopApproved = {
    issuedBy: 'shop' as const,
    approvalStatus: 'approved' as const,
    paymentPending: false,
  };

  it('承認済み・支払い済みは公開できる', () => {
    expect(
      isCouponPublished(shopApproved, { enabled: true, mode: 'approval' }, false),
    ).toBe(true);
  });

  it('承認待ち・却下は公開できない', () => {
    expect(
      isCouponPublished(
        { ...shopApproved, approvalStatus: 'pending' },
        { enabled: true, mode: 'approval' },
        false,
      ),
    ).toBe(false);
    expect(
      isCouponPublished(
        { ...shopApproved, approvalStatus: 'rejected' },
        { enabled: true, mode: 'approval' },
        false,
      ),
    ).toBe(false);
  });

  it('発行手数料の支払い待ちは公開できない', () => {
    expect(
      isCouponPublished(
        { ...shopApproved, paymentPending: true },
        { enabled: true, mode: 'immediate' },
        true,
      ),
    ).toBe(false);
  });

  it('方式「課金」では未入金の参加店発行は公開できず、クーポン可で公開できる', () => {
    expect(
      isCouponPublished(shopApproved, { enabled: true, mode: 'paid' }, false),
    ).toBe(false);
    expect(
      isCouponPublished(shopApproved, { enabled: true, mode: 'paid' }, true),
    ).toBe(true);
  });

  it('投稿オフでも公開済みクーポンの公開条件は変わらない', () => {
    expect(
      isCouponPublished(shopApproved, { enabled: false, mode: 'approval' }, false),
    ).toBe(true);
  });

  it('管理人・AI編集の作成は設定・クーポン可の影響を受けない', () => {
    const adminCoupon = {
      issuedBy: 'admin' as const,
      approvalStatus: 'approved' as const,
      paymentPending: false,
    };
    expect(
      isCouponPublished(adminCoupon, { enabled: false, mode: 'paid' }, false),
    ).toBe(true);
  });
});

describe('evaluateCouponApproval（承認してよいかの判定）', () => {
  const shopCoupon = { issuedBy: 'shop' as const, paymentPending: false };

  it('支払い待ちは承認できない', () => {
    expect(
      evaluateCouponApproval(
        { ...shopCoupon, paymentPending: true },
        { enabled: true, mode: 'approval' },
        true,
      ),
    ).toEqual({ allowed: false, reason: 'payment-pending' });
  });

  it('方式「課金」で未入金は承認できない', () => {
    expect(
      evaluateCouponApproval(shopCoupon, { enabled: true, mode: 'paid' }, false),
    ).toEqual({ allowed: false, reason: 'coupon-not-paid' });
  });

  it('入金確認済み・支払い待ちでなければ承認できる', () => {
    expect(
      evaluateCouponApproval(shopCoupon, { enabled: true, mode: 'paid' }, true),
    ).toEqual({ allowed: true });
    expect(
      evaluateCouponApproval(shopCoupon, { enabled: true, mode: 'approval' }, false),
    ).toEqual({ allowed: true });
  });

  it('管理人発行はクーポン可によらず承認できる', () => {
    expect(
      evaluateCouponApproval(
        { issuedBy: 'admin', paymentPending: false },
        { enabled: true, mode: 'paid' },
        false,
      ),
    ).toEqual({ allowed: true });
  });
});

describe('parseCouponApprovalStatus（クーポンの承認状態）', () => {
  it("'pending' / 'rejected' を読み、それ以外は承認済みに倒す", () => {
    expect(parseCouponApprovalStatus('pending')).toBe('pending');
    expect(parseCouponApprovalStatus('rejected')).toBe('rejected');
    expect(parseCouponApprovalStatus('approved')).toBe('approved');
    // 旧ドキュメント（項目なし）は承認済み（従来どおり公開されていた）
    expect(parseCouponApprovalStatus(undefined)).toBe('approved');
    expect(parseCouponApprovalStatus(null)).toBe('approved');
    expect(parseCouponApprovalStatus('other')).toBe('approved');
  });
});

describe('normalizeCouponImageUrl（クーポン画像URLの検証）', () => {
  it('https の URL はそのまま（前後の空白は除く）', () => {
    expect(normalizeCouponImageUrl(' https://example.com/a.jpg ')).toBe(
      'https://example.com/a.jpg',
    );
  });
  it('空・未指定・文字列以外は画像なし（null）', () => {
    expect(normalizeCouponImageUrl('')).toBeNull();
    expect(normalizeCouponImageUrl(null)).toBeNull();
    expect(normalizeCouponImageUrl(undefined)).toBeNull();
    expect(normalizeCouponImageUrl(123)).toBeNull();
  });
  it('https でなければエラー', () => {
    expect(() => normalizeCouponImageUrl('http://example.com/a.jpg')).toThrow(
      'https://',
    );
  });
});

describe('validateCouponPhoto（クーポン画像のアップロード検証）', () => {
  it('jpg/png/webp は拡張子を返す', () => {
    expect(validateCouponPhoto({ contentType: 'image/jpeg', size: 10 })).toEqual({
      ok: true,
      extension: 'jpg',
    });
    expect(validateCouponPhoto({ contentType: 'image/png', size: 10 })).toEqual({
      ok: true,
      extension: 'png',
    });
    expect(validateCouponPhoto({ contentType: 'image/webp', size: 10 })).toEqual({
      ok: true,
      extension: 'webp',
    });
  });
  it('対応外の形式・空・5MB超はエラー', () => {
    expect(validateCouponPhoto({ contentType: 'image/gif', size: 10 }).ok).toBe(false);
    expect(validateCouponPhoto({ contentType: 'image/png', size: 0 }).ok).toBe(false);
    expect(
      validateCouponPhoto({ contentType: 'image/png', size: 5 * 1024 * 1024 + 1 }).ok,
    ).toBe(false);
  });
  it('保存先パスは coupon-photos 配下', () => {
    expect(couponPhotoStoragePath('event-1', 'a.jpg')).toBe(
      'events/event-1/coupon-photos/a.jpg',
    );
  });
});
