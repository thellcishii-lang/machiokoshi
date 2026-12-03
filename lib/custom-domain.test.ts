// lib/custom-domain.test.ts
// 独自ドメイン申請の純粋ロジック: hostname 検証は本家
// lib/custom-domains.ts のミラーであること、表示状態への対応付け、
// ミラー項目の防御的読み取りを検証する。
import { describe, expect, it } from 'vitest';
import {
  customDomainDisplayState,
  customDomainDisplayStateFromMirror,
  isReservedHostname,
  isValidHostname,
  normalizeHostname,
  parseCustomDomainHostname,
  parseCustomDomainStatus,
  validateCustomDomainInput,
  type CustomDomainInfo,
} from './custom-domain';

describe('normalizeHostname（本家ミラー）', () => {
  it('trim・小文字化・末尾ドット除去をする', () => {
    expect(normalizeHostname('  Example.COM. ')).toBe('example.com');
  });

  it('ポートを除去する', () => {
    expect(normalizeHostname('example.com:8443')).toBe('example.com');
  });

  it('空・未指定は null', () => {
    expect(normalizeHostname('')).toBeNull();
    expect(normalizeHostname('   ')).toBeNull();
    expect(normalizeHostname(null)).toBeNull();
    expect(normalizeHostname(undefined)).toBeNull();
  });
});

describe('isValidHostname（本家ミラー）', () => {
  it('通常の FQDN を通す', () => {
    expect(isValidHostname('example.com')).toBe(true);
    expect(isValidHostname('shop.example.co.jp')).toBe(true);
    expect(isValidHostname('a.b')).toBe(true);
    expect(isValidHostname('my-shop1.example.com')).toBe(true);
  });

  it('ドット無し・空ラベル・不正文字を弾く', () => {
    expect(isValidHostname('example')).toBe(false);
    expect(isValidHostname('example..com')).toBe(false);
    expect(isValidHostname('-example.com')).toBe(false);
    expect(isValidHostname('example-.com')).toBe(false);
    expect(isValidHostname('exam ple.com')).toBe(false);
    expect(isValidHostname('example.com/path')).toBe(false);
    expect(isValidHostname('')).toBe(false);
  });

  it('254文字以上を弾く', () => {
    expect(isValidHostname(`${'a'.repeat(250)}.com`)).toBe(false);
  });
});

describe('isReservedHostname（本家ミラー）', () => {
  it('push-taro.com とそのサブドメインは予約済み', () => {
    expect(isReservedHostname('push-taro.com')).toBe(true);
    expect(isReservedHostname('www.push-taro.com')).toBe(true);
    expect(isReservedHostname('shop.push-taro.com')).toBe(true);
  });

  it('既定ホスト（hosted.app / localhost 等）は予約済み', () => {
    expect(isReservedHostname('foo.hosted.app')).toBe(true);
    expect(isReservedHostname('localhost')).toBe(true);
  });

  it('通常のドメインは予約済みでない', () => {
    expect(isReservedHostname('example.com')).toBe(false);
    expect(isReservedHostname('push-taro.com.example.com')).toBe(false);
    expect(isReservedHostname('notpush-taro.com')).toBe(false);
  });
});

describe('validateCustomDomainInput', () => {
  it('正規化して通す', () => {
    expect(validateCustomDomainInput(' Example.COM ')).toEqual({
      ok: true,
      hostname: 'example.com',
    });
  });

  it('形式不正は invalid', () => {
    expect(validateCustomDomainInput('example')).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(validateCustomDomainInput('https://example.com')).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(validateCustomDomainInput(123)).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(validateCustomDomainInput('')).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('予約済みは reserved', () => {
    expect(validateCustomDomainInput('push-taro.com')).toEqual({
      ok: false,
      reason: 'reserved',
    });
    expect(validateCustomDomainInput('foo.hosted.app')).toEqual({
      ok: false,
      reason: 'reserved',
    });
  });
});

function domain(partial: Partial<CustomDomainInfo>): Pick<
  CustomDomainInfo,
  'status' | 'dnsRecords' | 'lastError'
> {
  return {
    status: 'pending',
    dnsRecords: [],
    lastError: null,
    ...partial,
  };
}

describe('customDomainDisplayState', () => {
  it('pending + DNSレコードあり は dns（DNS設定待ち）', () => {
    expect(
      customDomainDisplayState(
        domain({
          dnsRecords: [
            { domainName: 'example.com', type: 'A', rdata: '1.2.3.4', requiredAction: 'ADD' },
          ],
        }),
      ),
    ).toBe('dns');
  });

  it('pending + レコード無し は applying（申請中）', () => {
    expect(customDomainDisplayState(domain({}))).toBe('applying');
  });

  it('active は active（接続完了）。lastError が残っていても優先する', () => {
    expect(
      customDomainDisplayState(domain({ status: 'active', lastError: 'x' })),
    ).toBe('active');
  });

  it('lastError ありは error（dns より先に出す）', () => {
    expect(
      customDomainDisplayState(
        domain({
          lastError: '登録に失敗しました',
          dnsRecords: [
            { domainName: 'example.com', type: 'A', rdata: '1.2.3.4', requiredAction: 'ADD' },
          ],
        }),
      ),
    ).toBe('error');
  });

  it('disabled は disabled（解除済み）', () => {
    expect(customDomainDisplayState(domain({ status: 'disabled' }))).toBe(
      'disabled',
    );
  });
});

describe('customDomainDisplayStateFromMirror', () => {
  it('ミラーの状態文字列を表示状態に対応付ける', () => {
    expect(customDomainDisplayStateFromMirror('active')).toBe('active');
    expect(customDomainDisplayStateFromMirror('disabled')).toBe('disabled');
    expect(customDomainDisplayStateFromMirror('pending')).toBe('applying');
    expect(customDomainDisplayStateFromMirror(null)).toBeNull();
  });
});

describe('ミラー項目の防御的読み取り', () => {
  it('parseCustomDomainHostname は正規化して通し、不正値は null', () => {
    expect(parseCustomDomainHostname('Example.com')).toBe('example.com');
    expect(parseCustomDomainHostname('not a host')).toBeNull();
    expect(parseCustomDomainHostname(123)).toBeNull();
    expect(parseCustomDomainHostname(null)).toBeNull();
    expect(parseCustomDomainHostname(undefined)).toBeNull();
  });

  it('parseCustomDomainStatus は3状態だけを通す', () => {
    expect(parseCustomDomainStatus('pending')).toBe('pending');
    expect(parseCustomDomainStatus('active')).toBe('active');
    expect(parseCustomDomainStatus('disabled')).toBe('disabled');
    expect(parseCustomDomainStatus('connected')).toBeNull();
    expect(parseCustomDomainStatus(null)).toBeNull();
  });
});
