import { describe, expect, it, vi } from 'vitest';
import {
  buildGoogleAuthorizeUrl,
  decryptRefreshToken,
  encryptRefreshToken,
  googleOAuthConfig,
  runGoogleMeasurementSetup,
  signOAuthState,
  verifyOAuthState,
  type GoogleOAuthConfig,
} from './google-measurement';

const config: GoogleOAuthConfig = {
  clientId: 'client-id',
  clientSecret: 'client-secret',
  tokenSecret: 'token-secret-for-test',
  redirectUri: null,
};

describe('google oauth config', () => {
  it('環境変数が揃わなければ無効', () => {
    expect(googleOAuthConfig({})).toBeNull();
    expect(
      googleOAuthConfig({
        GOOGLE_OAUTH_CLIENT_ID: 'a',
        GOOGLE_OAUTH_CLIENT_SECRET: 'b',
        GOOGLE_OAUTH_TOKEN_SECRET: 'c',
      }),
    ).toMatchObject({ clientId: 'a' });
  });

  it('承認URLに offline と consent と必要スコープが入る', () => {
    const url = new URL(
      buildGoogleAuthorizeUrl(config, {
        redirectUri: 'https://example.com/api/google-measurement/callback',
        state: 'state-value',
      }),
    );
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    const scope = url.searchParams.get('scope') ?? '';
    expect(scope).toContain('auth/webmasters');
    expect(scope).toContain('auth/siteverification');
    expect(scope).toContain('auth/analytics.edit');
    expect(scope).toContain('auth/analytics.readonly');
  });

  it('state は署名検証と期限切れで弾く', () => {
    const state = signOAuthState(
      config,
      { eventId: 'ev1', uid: 'uid1' },
      1_000_000,
    );
    expect(verifyOAuthState(config, state, 1_000_001)).toEqual({
      eventId: 'ev1',
      uid: 'uid1',
    });
    expect(verifyOAuthState(config, `${state}x`, 1_000_001)).toBeNull();
    expect(
      verifyOAuthState(config, state, 1_000_000 + 11 * 60 * 1000),
    ).toBeNull();
  });

  it('refresh token は暗号化して往復できる', () => {
    const stored = encryptRefreshToken(config, 'refresh-token-value');
    expect(stored).not.toContain('refresh-token-value');
    expect(decryptRefreshToken(config, stored)).toBe('refresh-token-value');
    expect(
      decryptRefreshToken({ ...config, tokenSecret: 'other' }, stored),
    ).toBeNull();
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('runGoogleMeasurementSetup', () => {
  it('承認後にGSCとGA4の設定を一式行う', async () => {
    const calls: string[] = [];
    const fetchFn = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      calls.push(`${init?.method ?? 'GET'} ${u}`);
      if (u.includes('siteVerification/v1/token')) {
        return jsonResponse({
          token:
            '<meta name="google-site-verification" content="abcDEF123_-xyz" />',
        });
      }
      if (u.includes('siteVerification/v1/webResource')) {
        return jsonResponse({ id: 'x' });
      }
      if (u.includes('webmasters/v3/sites')) {
        return jsonResponse({});
      }
      if (u.endsWith('/v1beta/accounts')) {
        return jsonResponse({ accounts: [{ name: 'accounts/123' }] });
      }
      if (u.endsWith('/v1beta/properties')) {
        return jsonResponse({ name: 'properties/456' });
      }
      if (u.includes('/dataStreams') && init?.method === 'GET') {
        return jsonResponse({ dataStreams: [] });
      }
      if (u.includes('/dataStreams')) {
        return jsonResponse({
          name: 'properties/456/dataStreams/789',
          type: 'WEB_DATA_STREAM',
          webStreamData: { measurementId: 'G-ABC123XYZ' },
        });
      }
      if (u.includes('/keyEvents') && init?.method === 'GET') {
        return jsonResponse({ keyEvents: [{ eventName: 'inquiry_open' }] });
      }
      if (u.includes('/keyEvents')) {
        return jsonResponse({});
      }
      throw new Error(`unexpected ${u}`);
    });

    const result = await runGoogleMeasurementSetup(
      {
        accessToken: 'access',
        siteUrl: 'https://push-taro.com/machiokoshi/site/ev1',
        displayName: 'テスト町',
        existingGaPropertyId: null,
        sitemapUrl: 'https://push-taro.com/sitemap-index.xml',
      },
      fetchFn as unknown as typeof fetch,
    );

    expect(result.googleSiteVerification).toBe('abcDEF123_-xyz');
    expect(result.gscVerified).toBe(true);
    expect(result.gaPropertyId).toBe('properties/456');
    expect(result.gaMeasurementId).toBe('G-ABC123XYZ');
    expect(result.needsGaAccount).toBe(false);
    expect(result.steps.every((s) => s.status === 'done')).toBe(true);
    // 既存の inquiry_open は再登録しない（キーイベント作成は4件）
    expect(
      calls.filter((c) => c.startsWith('POST') && c.includes('/keyEvents')),
    ).toHaveLength(4);
  });

  it('GAアカウントが無ければ止めて案内を残す', async () => {
    const fetchFn = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.includes('siteVerification/v1/token')) {
        return jsonResponse({
          token:
            '<meta name="google-site-verification" content="abcDEF123_-xyz" />',
        });
      }
      if (u.includes('siteVerification/v1/webResource')) {
        return jsonResponse({}, 400);
      }
      if (u.includes('webmasters/v3/sites')) return jsonResponse({});
      if (u.endsWith('/v1beta/accounts')) return jsonResponse({});
      throw new Error(`unexpected ${u}`);
    });
    const result = await runGoogleMeasurementSetup(
      {
        accessToken: 'access',
        siteUrl: 'https://push-taro.com/machiokoshi/site/ev1',
        displayName: 'テスト町',
        existingGaPropertyId: null,
        sitemapUrl: 'https://push-taro.com/sitemap-index.xml',
      },
      fetchFn as unknown as typeof fetch,
    );
    expect(result.needsGaAccount).toBe(true);
    expect(result.gaMeasurementId).toBeNull();
    expect(
      result.steps.find((s) => s.key === 'gsc-verify')?.status,
    ).toBe('pending');
  });
});
