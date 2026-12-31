import { describe, expect, it } from 'vitest';
import {
  MEASUREMENT_PROMPT,
  buildMeasurementGuide,
} from './measurement-guide';
import {
  normalizeGoogleSiteVerification,
  parseGoogleSiteVerification,
} from './google-search-console';

describe('measurement guide', () => {
  it('促し文にGSC・GA4と連携の説明が入る', () => {
    expect(MEASUREMENT_PROMPT).toContain('GSCの設定');
    expect(MEASUREMENT_PROMPT).toContain('GA4');
    expect(MEASUREMENT_PROMPT).toContain('Googleと連携する');
    expect(MEASUREMENT_PROMPT).toContain('許可していただくだけ');
    expect(MEASUREMENT_PROMPT).toContain('敏腕エンジニア');
  });
  it('深さの選択肢に行動イベントが入る', () => {
    const guide = buildMeasurementGuide({
      gaMeasurementId: null,
      googleSiteVerification: null,
    });
    expect(guide.gaConfigured).toBe(false);
    expect(guide.depthQuestion).toContain('どこまで入れますか');
    const actions = guide.depthOptions.find((o) => o.key === 'actions');
    expect(actions?.events).toContain('inquiry_open');
    expect(actions?.events).toContain('signup_open');
  });
});

describe('google site verification', () => {
  it('メタタグ全体から content を取り出す', () => {
    expect(
      normalizeGoogleSiteVerification(
        '<meta name="google-site-verification" content="abcDEF123_-xyz" />',
      ),
    ).toBe('abcDEF123_-xyz');
  });
  it('空は null、不正はエラー', () => {
    expect(normalizeGoogleSiteVerification('')).toBeNull();
    expect(() => normalizeGoogleSiteVerification('a b')).toThrow();
    expect(parseGoogleSiteVerification('bad value')).toBeNull();
  });
});
