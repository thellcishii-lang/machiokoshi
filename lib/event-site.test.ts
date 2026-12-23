import { describe, expect, it } from 'vitest';
import {
  MAX_GOURMET_DEFINITION_LENGTH,
  MAX_ORGANIZER_CONTACT_LENGTH,
  MAX_ORGANIZER_NAME_LENGTH,
  MAX_ORGANIZER_PROFILE_LENGTH,
  MAX_SITE_DESCRIPTION_LENGTH,
  MAX_SITE_NOTES,
  MAX_TOP_VISUAL_IMAGES,
  normalizeGourmetDefinition,
  normalizeOrganizerContact,
  normalizeOrganizerName,
  normalizeOrganizerProfile,
  normalizeHeroImageUrl,
  normalizeSiteBlocks,
  normalizeSiteColorRequest,
  normalizeSiteColors,
  normalizeSiteDescription,
  normalizeSiteIconUrl,
  normalizeSiteNotes,
  normalizeSitePageInput,
  normalizeThemeColor,
  normalizeTopVisual,
  parseGourmetDefinition,
  parseOrganizerContact,
  parseOrganizerName,
  parseOrganizerProfile,
  parseHeroImageUrl,
  parseSiteIconUrl,
  parseSiteBlocks,
  parseSiteColorRequest,
  parseSiteColors,
  parseSiteNotes,
  parseSitePage,
  parseThemeColor,
  parseSiteSettings,
  parseTopVisual,
  appChatVisible,
  chatAnyFunctionOn,
  emptySiteChatSettings,
  normalizeSiteChatSettings,
  siteChatVisible,
  siteImageStoragePath,
} from './event-site';

describe('normalizeSiteDescription', () => {
  it('trims and returns the text', () => {
    expect(normalizeSiteDescription('  飯能カレーの祭典です  ')).toBe(
      '飯能カレーの祭典です',
    );
  });

  it('treats missing or blank as empty', () => {
    expect(normalizeSiteDescription(undefined)).toBe('');
    expect(normalizeSiteDescription(null)).toBe('');
    expect(normalizeSiteDescription('   ')).toBe('');
  });

  it('rejects non-strings and overlong text', () => {
    expect(() => normalizeSiteDescription(42)).toThrow();
    expect(() =>
      normalizeSiteDescription('あ'.repeat(MAX_SITE_DESCRIPTION_LENGTH + 1)),
    ).toThrow();
    expect(
      normalizeSiteDescription('あ'.repeat(MAX_SITE_DESCRIPTION_LENGTH)),
    ).toHaveLength(MAX_SITE_DESCRIPTION_LENGTH);
  });
});

describe('normalizeHeroImageUrl', () => {
  it('treats missing or blank as null', () => {
    expect(normalizeHeroImageUrl(undefined)).toBeNull();
    expect(normalizeHeroImageUrl(null)).toBeNull();
    expect(normalizeHeroImageUrl('  ')).toBeNull();
  });

  it('accepts https URLs and rejects others', () => {
    expect(normalizeHeroImageUrl('https://example.com/hero.jpg')).toBe(
      'https://example.com/hero.jpg',
    );
    expect(() => normalizeHeroImageUrl('http://example.com/hero.jpg')).toThrow();
    expect(() => normalizeHeroImageUrl(123)).toThrow();
  });
});

describe('parseHeroImageUrl', () => {
  it('returns null for anything that is not an https string', () => {
    expect(parseHeroImageUrl(undefined)).toBeNull();
    expect(parseHeroImageUrl('http://example.com/x.jpg')).toBeNull();
    expect(parseHeroImageUrl('https://example.com/x.jpg')).toBe(
      'https://example.com/x.jpg',
    );
  });
});

describe('normalizeSiteNotes', () => {
  it('keeps complete rows and drops fully empty rows', () => {
    expect(
      normalizeSiteNotes([
        { title: ' 開催日 ', body: ' 12月7日 ' },
        { title: '', body: '' },
        { title: '会場', body: '中央公園' },
      ]),
    ).toEqual([
      { title: '開催日', body: '12月7日' },
      { title: '会場', body: '中央公園' },
    ]);
  });

  it('treats missing as an empty list', () => {
    expect(normalizeSiteNotes(undefined)).toEqual([]);
    expect(normalizeSiteNotes(null)).toEqual([]);
  });

  it('rejects half-filled rows', () => {
    expect(() => normalizeSiteNotes([{ title: 'タイトルだけ', body: '' }])).toThrow();
    expect(() => normalizeSiteNotes([{ title: '', body: '本文だけ' }])).toThrow();
  });

  it('rejects overlong title and body', () => {
    expect(() =>
      normalizeSiteNotes([{ title: 'あ'.repeat(51), body: '本文' }]),
    ).toThrow();
    expect(() =>
      normalizeSiteNotes([{ title: '題', body: 'あ'.repeat(501) }]),
    ).toThrow();
  });

  it('rejects more than the maximum number of notes', () => {
    const rows = Array.from({ length: MAX_SITE_NOTES + 1 }, (_, i) => ({
      title: `題${i}`,
      body: `本文${i}`,
    }));
    expect(() => normalizeSiteNotes(rows)).toThrow();
  });

  it('rejects non-array input and non-object rows', () => {
    expect(() => normalizeSiteNotes('x')).toThrow();
    expect(() => normalizeSiteNotes(['x'])).toThrow();
    expect(() => normalizeSiteNotes([{ title: 1, body: '本文' }])).toThrow();
  });
});

describe('parseSiteNotes', () => {
  it('drops invalid rows and caps the list', () => {
    const rows = [
      { title: '題0', body: '本文0' },
      { title: '', body: '本文だけ' },
      'garbage',
      ...Array.from({ length: 6 }, (_, i) => ({
        title: `題${i + 1}`,
        body: `本文${i + 1}`,
      })),
    ];
    const parsed = parseSiteNotes(rows);
    expect(parsed).toHaveLength(MAX_SITE_NOTES);
    expect(parsed[0]).toEqual({ title: '題0', body: '本文0' });
  });

  it('returns an empty list for non-arrays', () => {
    expect(parseSiteNotes(undefined)).toEqual([]);
    expect(parseSiteNotes({})).toEqual([]);
  });
});

describe('normalizeSiteIconUrl / parseSiteIconUrl', () => {
  it('未指定・空は null、https 以外は保存時に例外・読み取り時は null', () => {
    expect(normalizeSiteIconUrl(undefined)).toBeNull();
    expect(normalizeSiteIconUrl(null)).toBeNull();
    expect(normalizeSiteIconUrl('  ')).toBeNull();
    expect(normalizeSiteIconUrl('https://example.com/icon.png')).toBe(
      'https://example.com/icon.png',
    );
    expect(() => normalizeSiteIconUrl('http://example.com/icon.png')).toThrow();
    expect(() => normalizeSiteIconUrl(123)).toThrow();
    expect(parseSiteIconUrl(undefined)).toBeNull();
    expect(parseSiteIconUrl('http://example.com/icon.png')).toBeNull();
    expect(parseSiteIconUrl('https://example.com/icon.png')).toBe(
      'https://example.com/icon.png',
    );
  });
});

describe('normalizeGourmetDefinition / parseGourmetDefinition', () => {
  it('改行を保持し、前後の空白だけ落とす', () => {
    expect(
      normalizeGourmetDefinition('  地元産野菜を使うこと。\n味噌ベースのルー。  '),
    ).toBe('地元産野菜を使うこと。\n味噌ベースのルー。');
  });

  it('未指定・空白のみは空文字', () => {
    expect(normalizeGourmetDefinition(undefined)).toBe('');
    expect(normalizeGourmetDefinition(null)).toBe('');
    expect(normalizeGourmetDefinition('   ')).toBe('');
    expect(parseGourmetDefinition(undefined)).toBe('');
    expect(parseGourmetDefinition(42)).toBe('');
  });

  it('1000文字は通り、1001文字は保存時に例外・読み取り時は切り詰める', () => {
    const at1000 = 'あ'.repeat(MAX_GOURMET_DEFINITION_LENGTH);
    expect(normalizeGourmetDefinition(at1000)).toHaveLength(
      MAX_GOURMET_DEFINITION_LENGTH,
    );
    expect(() =>
      normalizeGourmetDefinition('あ'.repeat(MAX_GOURMET_DEFINITION_LENGTH + 1)),
    ).toThrow();
    expect(() => normalizeGourmetDefinition(42)).toThrow();
    expect(
      parseGourmetDefinition('あ'.repeat(MAX_GOURMET_DEFINITION_LENGTH + 100)),
    ).toHaveLength(MAX_GOURMET_DEFINITION_LENGTH);
  });
});

describe('normalizeThemeColor / parseThemeColor', () => {
  it('未指定・空は null（サイト既定）', () => {
    expect(normalizeThemeColor(undefined)).toBeNull();
    expect(normalizeThemeColor(null)).toBeNull();
    expect(normalizeThemeColor('   ')).toBeNull();
    expect(parseThemeColor(undefined)).toBeNull();
    expect(parseThemeColor('')).toBeNull();
  });

  it('#RRGGBB を小文字に正規化する', () => {
    expect(normalizeThemeColor('#8B5E34')).toBe('#8b5e34');
    expect(normalizeThemeColor(' #DD5E22 ')).toBe('#dd5e22');
    expect(parseThemeColor('#C73E2C')).toBe('#c73e2c');
  });

  it('形式が違うものは保存時に例外・読み取り時は null', () => {
    expect(() => normalizeThemeColor('8b5e34')).toThrow();
    expect(() => normalizeThemeColor('#8b5e3')).toThrow();
    expect(() => normalizeThemeColor('#8b5e345')).toThrow();
    expect(() => normalizeThemeColor('#gggggg')).toThrow();
    expect(() => normalizeThemeColor(123)).toThrow();
    expect(parseThemeColor('red')).toBeNull();
    expect(parseThemeColor('#12345')).toBeNull();
    expect(parseThemeColor(42)).toBeNull();
  });
});

describe('normalizeOrganizerName / Profile / Contact（主催者ページ）', () => {
  it('名前は1行に潰し、前後の空白を落とす', () => {
    expect(normalizeOrganizerName('  森里\n商店会  ')).toBe('森里 商店会');
    expect(parseOrganizerName(' 森里\n商店会 ')).toBe('森里 商店会');
  });

  it('紹介文と連絡先は改行を保持し、前後の空白だけ落とす', () => {
    expect(normalizeOrganizerProfile('  1行目\n2行目  ')).toBe('1行目\n2行目');
    expect(normalizeOrganizerContact('  各参加店まで\nお願いします  ')).toBe(
      '各参加店まで\nお願いします',
    );
  });

  it('未指定・空白のみは空文字', () => {
    for (const normalize of [
      normalizeOrganizerName,
      normalizeOrganizerProfile,
      normalizeOrganizerContact,
    ]) {
      expect(normalize(undefined)).toBe('');
      expect(normalize(null)).toBe('');
      expect(normalize('   ')).toBe('');
    }
  });

  it('上限は通り、超過は保存時に例外・読み取り時は切り詰める', () => {
    expect(
      normalizeOrganizerName('あ'.repeat(MAX_ORGANIZER_NAME_LENGTH)),
    ).toHaveLength(MAX_ORGANIZER_NAME_LENGTH);
    expect(() =>
      normalizeOrganizerName('あ'.repeat(MAX_ORGANIZER_NAME_LENGTH + 1)),
    ).toThrow();
    expect(
      parseOrganizerName('あ'.repeat(MAX_ORGANIZER_NAME_LENGTH + 10)),
    ).toHaveLength(MAX_ORGANIZER_NAME_LENGTH);
    expect(() =>
      normalizeOrganizerProfile('あ'.repeat(MAX_ORGANIZER_PROFILE_LENGTH + 1)),
    ).toThrow();
    expect(
      parseOrganizerProfile('あ'.repeat(MAX_ORGANIZER_PROFILE_LENGTH + 10)),
    ).toHaveLength(MAX_ORGANIZER_PROFILE_LENGTH);
    expect(() =>
      normalizeOrganizerContact('あ'.repeat(MAX_ORGANIZER_CONTACT_LENGTH + 1)),
    ).toThrow();
    expect(
      parseOrganizerContact('あ'.repeat(MAX_ORGANIZER_CONTACT_LENGTH + 10)),
    ).toHaveLength(MAX_ORGANIZER_CONTACT_LENGTH);
  });

  it('文字列でないものは保存時に例外・読み取り時は空文字', () => {
    expect(() => normalizeOrganizerName(42)).toThrow();
    expect(() => normalizeOrganizerProfile(['x'])).toThrow();
    expect(() => normalizeOrganizerContact({})).toThrow();
    expect(parseOrganizerName(42)).toBe('');
    expect(parseOrganizerProfile(null)).toBe('');
    expect(parseOrganizerContact(undefined)).toBe('');
  });
});

describe('normalizeSiteColors / parseSiteColors（エリア別の色）', () => {
  it('colors 自体が無い・null・オブジェクトでない場合は null（全エリア既定）', () => {
    expect(normalizeSiteColors(undefined)).toBeNull();
    expect(normalizeSiteColors(null)).toBeNull();
    expect(normalizeSiteColors('red')).toBeNull();
    expect(parseSiteColors(undefined)).toBeNull();
    expect(parseSiteColors(null)).toBeNull();
  });

  it('空オブジェクトは全キー null のオブジェクトになる', () => {
    expect(normalizeSiteColors({})).toEqual({
      registerButton: null,
      pageBackground: null,
      themeBox: null,
      chatBox: null,
      couponButton: null,
    });
  });

  it('有効なキーは小文字化して残り、無効・型違い・未指定は null（全体を弾かない）', () => {
    expect(
      normalizeSiteColors({
        registerButton: '#FF4500',
        pageBackground: '変な色',
        themeBox: null,
        chatBox: 123,
        couponButton: '#19B8A6',
      }),
    ).toEqual({
      registerButton: '#ff4500',
      pageBackground: null,
      themeBox: null,
      chatBox: null,
      couponButton: '#19b8a6',
    });
    expect(parseSiteColors({ registerButton: '#FF4500' })).toEqual({
      registerButton: '#ff4500',
      pageBackground: null,
      themeBox: null,
      chatBox: null,
      couponButton: null,
    });
  });

  it('parseSiteSettings の往復でも落ちず、未設定は null', () => {
    const settings = parseSiteSettings({
      colors: { pageBackground: '#FFF8EE', themeBox: '#8A5A2B' },
    });
    expect(settings.colors).toEqual({
      registerButton: null,
      pageBackground: '#fff8ee',
      themeBox: '#8a5a2b',
      chatBox: null,
      couponButton: null,
    });
    expect(parseSiteSettings({ ...settings })).toEqual(settings);
    expect(parseSiteSettings({}).colors).toBeNull();
  });
});

describe('normalizeSiteColorRequest / parseSiteColorRequest（色リクエスト）', () => {
  it('未指定・null・オブジェクトでない場合は null（未送信）', () => {
    expect(normalizeSiteColorRequest(undefined)).toBeNull();
    expect(normalizeSiteColorRequest(null)).toBeNull();
    expect(normalizeSiteColorRequest('#ff4500')).toBeNull();
    expect(parseSiteColorRequest(undefined)).toBeNull();
    expect(parseSiteColorRequest(null)).toBeNull();
  });

  it('正常系: 色は小文字化、日時は ISO 8601 に正規化される', () => {
    expect(
      normalizeSiteColorRequest({
        hex: '#FF4500',
        area: 'theme',
        updatedAt: '2026-12-07T11:03:00+09:00',
      }),
    ).toEqual({
      hex: '#ff4500',
      area: 'theme',
      updatedAt: '2026-12-07T02:03:00.000Z',
    });
    // colors のキーも対象にできる
    expect(
      parseSiteColorRequest({
        hex: '#8a5a2b',
        area: 'themeBox',
        updatedAt: '2026-12-07T02:03:00.000Z',
      }),
    ).toEqual({
      hex: '#8a5a2b',
      area: 'themeBox',
      updatedAt: '2026-12-07T02:03:00.000Z',
    });
  });

  it('どれか1つでも形式が合わなければ、リクエスト自体を null に倒す', () => {
    expect(
      normalizeSiteColorRequest({
        hex: '変な色',
        area: 'theme',
        updatedAt: '2026-12-07T02:03:00.000Z',
      }),
    ).toBeNull();
    expect(
      normalizeSiteColorRequest({
        hex: '#ff4500',
        area: '背景ぜんぶ',
        updatedAt: '2026-12-07T02:03:00.000Z',
      }),
    ).toBeNull();
    expect(
      normalizeSiteColorRequest({
        hex: '#ff4500',
        area: 'theme',
        updatedAt: '2026年12月7日',
      }),
    ).toBeNull();
    expect(parseSiteColorRequest({ hex: '#ff4500', area: 'theme' })).toBeNull();
  });

  it('parseSiteSettings の往復でも落ちず、未設定は null', () => {
    const settings = parseSiteSettings({
      colorRequest: {
        hex: '#FF4500',
        area: 'theme',
        updatedAt: '2026-12-07T11:03:00+09:00',
      },
    });
    expect(settings.colorRequest).toEqual({
      hex: '#ff4500',
      area: 'theme',
      updatedAt: '2026-12-07T02:03:00.000Z',
    });
    expect(parseSiteSettings({ ...settings })).toEqual(settings);
    expect(parseSiteSettings({}).colorRequest).toBeNull();
  });
});

describe('parseSiteSettings', () => {
  it('falls back to defaults when fields are absent (pre-feature projects)', () => {
    expect(parseSiteSettings(undefined)).toEqual({
      siteDescription: '',
      gourmetDefinition: '',
      organizerName: '',
      organizerProfile: '',
      organizerContact: '',
      heroImageUrl: null,
      topVisual: { mode: 'single', images: [] },
      siteIconUrl: null,
      themeColor: null,
      colors: null,
      colorRequest: null,
      siteNotes: [],
      topBlocks: [],
      chat: emptySiteChatSettings(),
    });
    expect(parseSiteSettings({})).toEqual({
      siteDescription: '',
      gourmetDefinition: '',
      organizerName: '',
      organizerProfile: '',
      organizerContact: '',
      heroImageUrl: null,
      topVisual: { mode: 'single', images: [] },
      siteIconUrl: null,
      themeColor: null,
      colors: null,
      colorRequest: null,
      siteNotes: [],
      topBlocks: [],
      chat: emptySiteChatSettings(),
    });
  });

  it('reads stored values', () => {
    expect(
      parseSiteSettings({
        siteDescription: '紹介文',
        gourmetDefinition: '地元産野菜を使うこと。\n味噌ベースのルー。',
        organizerName: ' 森里商店会 ',
        organizerProfile: '地元のお店と一緒に活動しています。\nよろしくお願いします。',
        organizerContact: 'お問い合わせは各参加店まで',
        heroImageUrl: 'https://example.com/hero.jpg',
        topVisual: {
          mode: 'scrub',
          images: ['https://example.com/top-1.jpg'],
        },
        siteIconUrl: 'https://example.com/icon.png',
        themeColor: '#DD5E22',
        siteNotes: [{ title: '題', body: '本文' }],
        topBlocks: [{ type: 'text', text: '説明文' }],
      }),
    ).toEqual({
      siteDescription: '紹介文',
      gourmetDefinition: '地元産野菜を使うこと。\n味噌ベースのルー。',
      organizerName: '森里商店会',
      organizerProfile: '地元のお店と一緒に活動しています。\nよろしくお願いします。',
      organizerContact: 'お問い合わせは各参加店まで',
      heroImageUrl: 'https://example.com/hero.jpg',
      topVisual: {
        mode: 'scrub',
        images: ['https://example.com/top-1.jpg'],
      },
      siteIconUrl: 'https://example.com/icon.png',
      themeColor: '#dd5e22',
      colors: null,
      colorRequest: null,
      siteNotes: [{ title: '題', body: '本文' }],
      topBlocks: [{ type: 'text', text: '説明文' }],
      chat: emptySiteChatSettings(),
    });
  });

  it('reads stored chat settings and falls back to off on broken values', () => {
    expect(
      parseSiteSettings({
        chat: {
          enabled: true,
          displayApp: true,
          inquiryEnabled: true,
          shopMode: 'paid',
          shopChatPrice: 3000,
          organizerComment: ' よろしくお願いします ',
        },
      }).chat,
    ).toEqual({
      ...emptySiteChatSettings(),
      enabled: true,
      displayApp: true,
      inquiryEnabled: true,
      shopMode: 'paid',
      shopChatPrice: 3000,
      organizerComment: 'よろしくお願いします',
    });
    expect(parseSiteSettings({ chat: 'broken' }).chat).toEqual(
      emptySiteChatSettings(),
    );
    expect(
      parseSiteSettings({ chat: { shopMode: 'bogus', shopChatPrice: 10 } })
        .chat,
    ).toEqual(emptySiteChatSettings());
  });
});

describe('normalizeSiteChatSettings（チャット設定の保存時検証）', () => {
  it('未指定は全オフ', () => {
    expect(normalizeSiteChatSettings(undefined)).toEqual(
      emptySiteChatSettings(),
    );
    expect(normalizeSiteChatSettings(null)).toEqual(emptySiteChatSettings());
  });

  it('paid は金額必須で、金額の範囲も検証する', () => {
    expect(() =>
      normalizeSiteChatSettings({ shopMode: 'paid' }),
    ).toThrow('有料チャットの金額を入力してください');
    expect(() =>
      normalizeSiteChatSettings({ shopMode: 'paid', shopChatPrice: 10 }),
    ).toThrow('チャットの金額は50円〜1000000円の整数で指定してください');
    expect(
      normalizeSiteChatSettings({ shopMode: 'paid', shopChatPrice: 3000 })
        .shopChatPrice,
    ).toBe(3000);
  });

  it('不正な shopMode・boolean でないトグルはエラー', () => {
    expect(() => normalizeSiteChatSettings({ shopMode: 'x' })).toThrow(
      '参加店チャットの設定が不正です',
    );
    expect(() => normalizeSiteChatSettings({ enabled: 'yes' })).toThrow(
      'チャットのオンオフの形式が不正です',
    );
  });

  it('表示判定: マスター＋表示＋機能のどれか', () => {
    const base = {
      ...emptySiteChatSettings(),
      enabled: true,
      displaySite: true,
      displayApp: true,
    };
    expect(siteChatVisible(base)).toBe(false);
    expect(appChatVisible(base)).toBe(false);
    expect(siteChatVisible({ ...base, inquiryEnabled: true })).toBe(true);
    expect(appChatVisible({ ...base, openEnabled: true })).toBe(true);
    expect(siteChatVisible({ ...base, displaySite: false, inquiryEnabled: true })).toBe(false);
    expect(appChatVisible({ ...base, enabled: false, inquiryEnabled: true })).toBe(false);
    expect(chatAnyFunctionOn({ ...base, shopMode: 'free' })).toBe(true);
    expect(chatAnyFunctionOn({ ...base, organizerShopEnabled: true })).toBe(true);
  });
});

describe('normalizeTopVisual', () => {
  it('treats missing as the default (single, no images)', () => {
    expect(normalizeTopVisual(undefined)).toEqual({
      mode: 'single',
      images: [],
    });
    expect(normalizeTopVisual(null)).toEqual({ mode: 'single', images: [] });
  });

  it('keeps scrub mode and trims image URLs, dropping blanks', () => {
    expect(
      normalizeTopVisual({
        mode: 'scrub',
        images: [' https://example.com/a.jpg ', '', 'https://example.com/b.jpg'],
      }),
    ).toEqual({
      mode: 'scrub',
      images: ['https://example.com/a.jpg', 'https://example.com/b.jpg'],
    });
  });

  it('rejects unknown modes, non-https URLs and too many images', () => {
    expect(() => normalizeTopVisual({ mode: 'fade', images: [] })).toThrow();
    expect(() =>
      normalizeTopVisual({ mode: 'single', images: ['http://example.com/a.jpg'] }),
    ).toThrow();
    expect(() =>
      normalizeTopVisual({
        mode: 'scrub',
        images: Array.from(
          { length: MAX_TOP_VISUAL_IMAGES + 1 },
          (_, i) => `https://example.com/${i}.jpg`,
        ),
      }),
    ).toThrow();
    expect(normalizeTopVisual({ mode: 'scrub', images: [] })).toEqual({
      mode: 'scrub',
      images: [],
    });
  });
});

describe('parseTopVisual', () => {
  it('falls back to the default for absent or malformed values', () => {
    expect(parseTopVisual(undefined)).toEqual({ mode: 'single', images: [] });
    expect(parseTopVisual('scrub')).toEqual({ mode: 'single', images: [] });
    expect(parseTopVisual({ mode: 'scrub' })).toEqual({
      mode: 'single',
      images: [],
    });
  });

  it('drops non-https entries and caps the count', () => {
    expect(
      parseTopVisual({
        mode: 'scrub',
        images: [
          'https://example.com/a.jpg',
          'http://example.com/b.jpg',
          42,
          ...Array.from(
            { length: MAX_TOP_VISUAL_IMAGES },
            (_, i) => `https://example.com/${i}.jpg`,
          ),
        ],
      }),
    ).toEqual({
      mode: 'scrub',
      images: [
        'https://example.com/a.jpg',
        ...Array.from(
          { length: MAX_TOP_VISUAL_IMAGES - 1 },
          (_, i) => `https://example.com/${i}.jpg`,
        ),
      ],
    });
  });
});

describe('siteImageStoragePath', () => {
  it('stores under events/{eventId}/site-images/', () => {
    expect(siteImageStoragePath('ev-1', 'abc.jpg')).toBe(
      'events/ev-1/site-images/abc.jpg',
    );
  });
});

describe('normalizeSiteBlocks / parseSiteBlocks', () => {
  it('未指定は空配列', () => {
    expect(normalizeSiteBlocks(undefined)).toEqual([]);
    expect(normalizeSiteBlocks(null)).toEqual([]);
    expect(parseSiteBlocks(undefined)).toEqual([]);
    expect(parseSiteBlocks('x')).toEqual([]);
  });

  it('基本ブロックを正規化する（前後空白の除去・既定値）', () => {
    expect(
      normalizeSiteBlocks([
        { type: 'text', text: ' 本文 ' },
        { type: 'heading-text', heading: ' 見出し ', text: '本文' },
        { type: 'image', imageUrl: ' https://example.com/a.jpg ' },
        {
          type: 'text-image',
          heading: '',
          text: '本文',
          imageUrl: 'https://example.com/b.jpg',
        },
        {
          type: 'images-row',
          imageUrls: [
            'https://example.com/1.jpg',
            'https://example.com/2.jpg',
            'https://example.com/3.jpg',
          ],
        },
      ]),
    ).toEqual([
      { type: 'text', text: '本文' },
      { type: 'heading-text', level: 2, heading: '見出し', text: '本文' },
      { type: 'image', imageUrl: 'https://example.com/a.jpg' },
      {
        type: 'text-image',
        level: 2,
        heading: '',
        text: '本文',
        imageUrl: 'https://example.com/b.jpg',
        imageSide: 'right',
      },
      {
        type: 'images-row',
        imageUrls: [
          'https://example.com/1.jpg',
          'https://example.com/2.jpg',
          'https://example.com/3.jpg',
        ],
      },
    ]);
  });

  it('不正なブロックは保存時に例外、読み取り時は捨てる', () => {
    expect(() =>
      normalizeSiteBlocks([{ type: 'image', imageUrl: 'http://example.com/a.jpg' }]),
    ).toThrow();
    expect(() => normalizeSiteBlocks([{ type: 'unknown' }])).toThrow();
    expect(() => normalizeSiteBlocks([{ type: 'text', text: ' ' }])).toThrow();
    expect(
      parseSiteBlocks([
        { type: 'image', imageUrl: 'http://example.com/a.jpg' },
        { type: 'unknown' },
        { type: 'text', text: '残る' },
      ]),
    ).toEqual([{ type: 'text', text: '残る' }]);
  });

  it('リンクブロック（ページ）は pageId だけを持つ', () => {
    expect(
      normalizeSiteBlocks([
        { type: 'link', label: ' ルールはこちら ', pageId: ' page-1 ' },
      ]),
    ).toEqual([{ type: 'link', label: 'ルールはこちら', pageId: 'page-1' }]);
    expect(
      parseSiteBlocks([
        { type: 'link', label: 'ルールはこちら', pageId: 'page-1' },
      ]),
    ).toEqual([{ type: 'link', label: 'ルールはこちら', pageId: 'page-1' }]);
  });

  it('リンクブロック（外部URL）は https のときだけ通る', () => {
    expect(
      normalizeSiteBlocks([
        { type: 'link', label: '公式サイト', url: ' https://example.com/ ' },
      ]),
    ).toEqual([
      { type: 'link', label: '公式サイト', url: 'https://example.com/' },
    ]);
    expect(() =>
      normalizeSiteBlocks([
        { type: 'link', label: '公式サイト', url: 'http://example.com/' },
      ]),
    ).toThrow();
    expect(
      parseSiteBlocks([
        { type: 'link', label: '公式サイト', url: 'http://example.com/' },
      ]),
    ).toEqual([]);
  });

  it('リンクブロックは pageId と url の両方・どちらも無しを弾く', () => {
    expect(() =>
      normalizeSiteBlocks([
        {
          type: 'link',
          label: 'リンク',
          pageId: 'page-1',
          url: 'https://example.com/',
        },
      ]),
    ).toThrow();
    expect(() =>
      normalizeSiteBlocks([{ type: 'link', label: 'リンク' }]),
    ).toThrow();
    expect(() =>
      normalizeSiteBlocks([{ type: 'link', label: ' ', pageId: 'page-1' }]),
    ).toThrow();
    // 読み取り時は pageId を優先し、どちらも無ければ捨てる
    expect(
      parseSiteBlocks([
        {
          type: 'link',
          label: 'リンク',
          pageId: 'page-1',
          url: 'https://example.com/',
        },
        { type: 'link', label: 'リンク2' },
      ]),
    ).toEqual([{ type: 'link', label: 'リンク', pageId: 'page-1' }]);
  });
});

describe('normalizeSitePageInput / parseSitePage', () => {
  it('タグ表示は未指定なら出す（true）、明示 false はそのまま', () => {
    expect(
      normalizeSitePageInput({ title: 'ルール', blocks: [] }),
    ).toMatchObject({ published: false, showTag: true, sortOrder: 0 });
    expect(
      normalizeSitePageInput({ title: 'ルール', blocks: [], showTag: false }),
    ).toMatchObject({ showTag: false });
    expect(parseSitePage('p1', { title: 'ルール' }).showTag).toBe(true);
    expect(
      parseSitePage('p1', { title: 'ルール', showTag: false }).showTag,
    ).toBe(false);
  });

  it('タイトル必須・長さ上限を検証する', () => {
    expect(() => normalizeSitePageInput({ title: ' ', blocks: [] })).toThrow();
    expect(() =>
      normalizeSitePageInput({ title: 'あ'.repeat(61), blocks: [] }),
    ).toThrow();
  });

  it('parseSitePage は不正な項目を既定値に倒す', () => {
    expect(
      parseSitePage('p1', {
        title: ' ルール ',
        topImageUrl: 'http://example.com/x.jpg',
        blocks: [{ type: 'text', text: '本文' }],
        published: true,
        sortOrder: 3,
      }),
    ).toMatchObject({
      id: 'p1',
      title: 'ルール',
      topImageUrl: null,
      published: true,
      sortOrder: 3,
    });
  });
});
