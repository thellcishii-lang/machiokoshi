// lib/exhibitor-access.test.ts
import { describe, expect, it, vi } from 'vitest';
import {
  ACCESS_CODE_ALPHABET,
  ACCESS_CODE_LENGTH,
  APP_ORIGIN,
  authenticateExhibitor,
  buildExhibitorPasswordEmail,
  buildExhibitorPasswordReissueEmail,
  deleteExhibitorByOrganizer,
  ExhibitorAccessError,
  exhibitorRedeemUrl,
  exhibitorSessionUid,
  generateAccessCode,
  hashAccessCode,
  isValidExhibitorEmail,
  normalizeAccessCode,
  normalizeExhibitorEmail,
  parseRegistrationAddress,
  registerExhibitor,
  reissueExhibitorPassword,
  requestExhibitorPasswordReset,
  resolveAppOrigin,
  updateExhibitorByOrganizer,
  verifyAccessCode,
  type ExhibitorAccessDeps,
  type ExhibitorDeletionBlocker,
  type StoredExhibitorAccess,
} from './exhibitor-access';
import {
  isExhibitorSessionForEvent,
  parseExhibitorSessionUid,
} from './exhibitor-session-uid';

const EVENT_ID = 'event-1';
const EMAIL = 'exhibitor@example.com';

interface FakeRecord extends StoredExhibitorAccess {
  lang: string;
  /** 削除ガードの履歴（fake 用）。未指定は履歴なし。 */
  blockers?: ExhibitorDeletionBlocker[];
}

function fakeDeps(seed: FakeRecord[] = []) {
  const records = new Map<string, FakeRecord>();
  for (const record of seed) records.set(record.id, { ...record });
  let nextId = seed.length + 1;
  const sent: Array<{ to: string; subject: string; html: string }> = [];

  const store: ExhibitorAccessDeps['store'] = {
    findByEmail: vi.fn(async (_eventId: string, email: string) => {
      for (const record of records.values()) {
        if (record.email === email) return { ...record };
      }
      return null;
    }),
    getById: vi.fn(async (_eventId: string, exhibitorId: string) => {
      const record = records.get(exhibitorId);
      return record ? { ...record } : null;
    }),
    createExhibitor: vi.fn(
      async (
        _eventId: string,
        input: {
          name: string;
          email: string;
          lang: 'ja';
          kind: 'shop' | 'advertiser';
        },
      ) => {
        const id = `exhibitor-${nextId++}`;
        records.set(id, {
          id,
          name: input.name,
          email: input.email,
          accessCodeHash: null,
          lang: input.lang,
          kind: input.kind,
          closed: false,
        });
        return { id };
      },
    ),
    setAccessCodeHash: vi.fn(
      async (_eventId: string, exhibitorId: string, encodedHash: string) => {
        const record = records.get(exhibitorId);
        if (record) record.accessCodeHash = encodedHash;
      },
    ),
    setEmail: vi.fn(
      async (_eventId: string, exhibitorId: string, email: string) => {
        const record = records.get(exhibitorId);
        if (record) record.email = email;
      },
    ),
    updateBasics: vi.fn(
      async (
        _eventId: string,
        exhibitorId: string,
        patch: { name?: string; email?: string; kind?: 'shop' | 'advertiser' },
      ) => {
        const record = records.get(exhibitorId);
        if (record) Object.assign(record, patch);
      },
    ),
    findDeletionBlockers: vi.fn(
      async (_eventId: string, exhibitorId: string) => {
        return records.get(exhibitorId)?.blockers ?? [];
      },
    ),
    deleteById: vi.fn(async (_eventId: string, exhibitorId: string) => {
      records.delete(exhibitorId);
    }),
  };
  const sendMail = vi.fn(
    async (args: { to: string; subject: string; html: string }) => {
      sent.push(args);
      return { success: true };
    },
  );
  return { deps: { store, sendMail } as ExhibitorAccessDeps, records, sent, store, sendMail };
}

/** メール本文から発行されたコードを取り出す（テスト専用）。 */
function codeFromMail(html: string): string {
  const match = html.match(/<strong>([A-Z0-9]+)<\/strong>/);
  if (!match) throw new Error('mail does not contain a code');
  return match[1];
}

describe('generateAccessCode', () => {
  it('指定の長さで、読み間違えやすい文字を含まない', () => {
    for (let i = 0; i < 50; i++) {
      const code = generateAccessCode();
      expect(code).toHaveLength(ACCESS_CODE_LENGTH);
      for (const ch of code) {
        expect(ACCESS_CODE_ALPHABET).toContain(ch);
      }
      expect(code).not.toMatch(/[01OIL]/);
    }
  });

  it('呼び出しごとに異なるコードになる', () => {
    const codes = new Set(Array.from({ length: 20 }, () => generateAccessCode()));
    expect(codes.size).toBe(20);
  });
});

describe('hashAccessCode / verifyAccessCode', () => {
  it('正しいコードだけ通る', async () => {
    const code = generateAccessCode();
    const stored = await hashAccessCode(code);
    await expect(verifyAccessCode(code, stored)).resolves.toBe(true);
    await expect(verifyAccessCode('ZZZZZZZZZZ', stored)).resolves.toBe(false);
  });

  it('同じコードでも salt でハッシュが変わり、どちらも照合できる', async () => {
    const code = generateAccessCode();
    const a = await hashAccessCode(code);
    const b = await hashAccessCode(code);
    expect(a).not.toBe(b);
    await expect(verifyAccessCode(code, a)).resolves.toBe(true);
    await expect(verifyAccessCode(code, b)).resolves.toBe(true);
  });

  it('保存値が無い・壊れている場合は false', async () => {
    await expect(verifyAccessCode('ABCDEFGHJK', null)).resolves.toBe(false);
    await expect(verifyAccessCode('ABCDEFGHJK', undefined)).resolves.toBe(false);
    await expect(verifyAccessCode('ABCDEFGHJK', 'not-a-hash')).resolves.toBe(false);
    await expect(verifyAccessCode('ABCDEFGHJK', 'scrypt$x$y$z')).resolves.toBe(false);
  });

  it('平文は保存されない（エンコード形式で持つ）', async () => {
    const code = generateAccessCode();
    const stored = await hashAccessCode(code);
    expect(stored.startsWith('scrypt$')).toBe(true);
    expect(stored).not.toContain(code);
  });
});

describe('メールアドレスの正規化と検証', () => {
  it('前後空白と大文字を正規化する', () => {
    expect(normalizeExhibitorEmail('  Foo@Example.COM ')).toBe('foo@example.com');
  });

  it('形式検証', () => {
    expect(isValidExhibitorEmail('a@example.com')).toBe(true);
    expect(isValidExhibitorEmail('a@example')).toBe(false);
    expect(isValidExhibitorEmail('a b@example.com')).toBe(false);
    expect(isValidExhibitorEmail('@example.com')).toBe(false);
    expect(isValidExhibitorEmail('')).toBe(false);
  });

  it('コード入力は大文字化して照合する', () => {
    expect(normalizeAccessCode(' abcd2345 ')).toBe('ABCD2345');
  });
});

describe('registerExhibitor', () => {
  it('登録するとコードが発行され、メールで送られ、ハッシュで保存される', async () => {
    const { deps, records, sent } = fakeDeps();
    const result = await registerExhibitor(
      { eventId: EVENT_ID, name: 'テスト出店者', email: '  Exhibitor@Example.com ' },
      deps,
    );
    expect(result.email).toBe(EMAIL);
    expect(result.mailSent).toBe(true);
    expect(result).not.toHaveProperty('code');

    const record = records.get(result.exhibitorId);
    expect(record?.email).toBe(EMAIL);
    expect(record?.accessCodeHash).toMatch(/^scrypt\$/);

    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe(EMAIL);
    const code = codeFromMail(sent[0].html);
    await expect(verifyAccessCode(code, record!.accessCodeHash)).resolves.toBe(true);
  });

  it('種類を指定しなければ参加店（shop）として作成される', async () => {
    const { deps, records } = fakeDeps();
    const result = await registerExhibitor(
      { eventId: EVENT_ID, name: 'テスト出店者', email: EMAIL },
      deps,
    );
    expect(records.get(result.exhibitorId)?.kind).toBe('shop');
  });

  it('協賛（advertiser）として作成でき、招待メールは広告主ログイン画面へ案内する', async () => {
    const { deps, records, sent } = fakeDeps();
    const result = await registerExhibitor(
      {
        eventId: EVENT_ID,
        name: '協賛企業',
        email: EMAIL,
        kind: 'advertiser',
      },
      deps,
    );
    expect(records.get(result.exhibitorId)?.kind).toBe('advertiser');
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toContain('広告主ログイン');
    expect(sent[0].html).toContain(`/e/${EVENT_ID}/advertiser-login`);
    expect(sent[0].html).toContain('広告主として登録');
    expect(sent[0].html).not.toContain('参加店ログイン');
    expect(sent[0].html).not.toContain(`/e/${EVENT_ID}/redeem`);
  });

  it('同一イベント内で同じメールは重複登録できない（大文字小文字を問わない）', async () => {
    const { deps, sent } = fakeDeps();
    await registerExhibitor(
      { eventId: EVENT_ID, name: 'テスト出店者', email: EMAIL },
      deps,
    );
    await expect(
      registerExhibitor(
        { eventId: EVENT_ID, name: '別の名前', email: 'EXHIBITOR@EXAMPLE.COM' },
        deps,
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(sent).toHaveLength(1);
  });

  it('メール形式が不正なら 400 で、作成も送信もしない', async () => {
    const { deps, store, sendMail } = fakeDeps();
    await expect(
      registerExhibitor(
        { eventId: EVENT_ID, name: 'テスト出店者', email: 'not-an-email' },
        deps,
      ),
    ).rejects.toBeInstanceOf(ExhibitorAccessError);
    expect(store.createExhibitor).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('メールが空なら 400', async () => {
    const { deps } = fakeDeps();
    await expect(
      registerExhibitor({ eventId: EVENT_ID, name: 'テスト出店者', email: ' ' }, deps),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('メール送信に失敗しても登録は成立し、mailSent=false で返る', async () => {
    const { deps, records } = fakeDeps();
    deps.sendMail = vi.fn(async () => ({ success: false, error: 'smtp down' }));
    const result = await registerExhibitor(
      { eventId: EVENT_ID, name: 'テスト出店者', email: EMAIL },
      deps,
    );
    expect(result.mailSent).toBe(false);
    expect(records.get(result.exhibitorId)?.accessCodeHash).toMatch(/^scrypt\$/);
  });
});

describe('消込ページ URL', () => {
  it('既定では本番 origin の /e/{eventId}/redeem になる', () => {
    expect(resolveAppOrigin()).toBe(APP_ORIGIN);
    expect(exhibitorRedeemUrl(EVENT_ID)).toBe(`${APP_ORIGIN}/e/${EVENT_ID}/redeem`);
  });

  it('NEXT_PUBLIC_APP_ORIGIN があればそちらを優先し、末尾スラッシュを除く', () => {
    const original = process.env.NEXT_PUBLIC_APP_ORIGIN;
    process.env.NEXT_PUBLIC_APP_ORIGIN = 'https://example.com/';
    try {
      expect(resolveAppOrigin()).toBe('https://example.com');
      expect(exhibitorRedeemUrl(EVENT_ID)).toBe(
        `https://example.com/e/${EVENT_ID}/redeem`,
      );
    } finally {
      if (original === undefined) delete process.env.NEXT_PUBLIC_APP_ORIGIN;
      else process.env.NEXT_PUBLIC_APP_ORIGIN = original;
    }
  });

  it('登録・再発行メールの本文にログインURLが含まれる', async () => {
    const { deps, sent } = fakeDeps();
    const registered = await registerExhibitor(
      { eventId: EVENT_ID, name: 'テスト出店者', email: EMAIL },
      deps,
    );
    expect(sent[0].html).toContain(
      `ログインURL: ${APP_ORIGIN}/e/${EVENT_ID}/redeem`,
    );

    await reissueExhibitorPassword(
      { eventId: EVENT_ID, exhibitorId: registered.exhibitorId },
      deps,
    );
    expect(sent[1].html).toContain(
      `ログインURL: ${APP_ORIGIN}/e/${EVENT_ID}/redeem`,
    );
  });

  it('メール本文は ログインIDの説明 → パスワード → ログインURL の順に並ぶ', async () => {
    const { deps, sent } = fakeDeps();
    await registerExhibitor(
      { eventId: EVENT_ID, name: 'テスト出店者', email: EMAIL },
      deps,
    );
    const html = sent[0].html;
    const idIndex = html.indexOf('ログインIDは ご登録のメールアドレスです');
    const codeIndex = html.indexOf('パスワード:');
    const urlIndex = html.indexOf('ログインURL:');
    expect(idIndex).toBeGreaterThanOrEqual(0);
    expect(codeIndex).toBeGreaterThan(idIndex);
    expect(urlIndex).toBeGreaterThan(codeIndex);
  });

  it('メールビルダーは eventId からログインURLを組み立てる', () => {
    const registered = buildExhibitorPasswordEmail({
      exhibitorName: 'テスト出店者',
      eventId: EVENT_ID,
      code: 'ABCDEFGHJK',
    });
    expect(registered.html).toContain(`${APP_ORIGIN}/e/${EVENT_ID}/redeem`);
    expect(registered.html).toContain('ログインIDは ご登録のメールアドレスです');
    const reissued = buildExhibitorPasswordReissueEmail({
      exhibitorName: 'テスト出店者',
      eventId: EVENT_ID,
      code: 'ABCDEFGHJK',
    });
    expect(reissued.html).toContain(`${APP_ORIGIN}/e/${EVENT_ID}/redeem`);
    expect(reissued.html).toContain('ログインIDは ご登録のメールアドレスです');
  });
});

describe('authenticateExhibitor', () => {
  it('発行されたコードでログインできる（小文字入力も可）', async () => {
    const { deps, sent } = fakeDeps();
    const result = await registerExhibitor(
      { eventId: EVENT_ID, name: 'テスト出店者', email: EMAIL },
      deps,
    );
    const code = codeFromMail(sent[0].html);
    const authed = await authenticateExhibitor(
      { eventId: EVENT_ID, email: EMAIL, code: code.toLowerCase() },
      deps,
    );
    expect(authed?.exhibitorId).toBe(result.exhibitorId);
  });

  it('間違ったコード・未登録メール・コード未発行では null', async () => {
    const { deps } = fakeDeps([
      {
        id: 'exhibitor-legacy',
        name: '旧出店者',
        email: 'legacy@example.com',
        accessCodeHash: null,
        lang: 'ja',
        kind: 'shop',
        closed: false,
      },
    ]);
    await registerExhibitor(
      { eventId: EVENT_ID, name: 'テスト出店者', email: EMAIL },
      deps,
    );
    await expect(
      authenticateExhibitor({ eventId: EVENT_ID, email: EMAIL, code: 'ZZZZZZZZZZ' }, deps),
    ).resolves.toBeNull();
    await expect(
      authenticateExhibitor(
        { eventId: EVENT_ID, email: 'nobody@example.com', code: 'ABCDEFGHJK' },
        deps,
      ),
    ).resolves.toBeNull();
    await expect(
      authenticateExhibitor(
        { eventId: EVENT_ID, email: 'legacy@example.com', code: 'ABCDEFGHJK' },
        deps,
      ),
    ).resolves.toBeNull();
  });
});

describe('reissueExhibitorPassword', () => {
  it('再発行すると旧コードが失効し、新コードがメールで届く', async () => {
    const { deps, sent } = fakeDeps();
    const registered = await registerExhibitor(
      { eventId: EVENT_ID, name: 'テスト出店者', email: EMAIL },
      deps,
    );
    const oldCode = codeFromMail(sent[0].html);

    const result = await reissueExhibitorPassword(
      { eventId: EVENT_ID, exhibitorId: registered.exhibitorId },
      deps,
    );
    expect(result.email).toBe(EMAIL);
    expect(sent).toHaveLength(2);
    const newCode = codeFromMail(sent[1].html);
    expect(newCode).not.toBe(oldCode);
    await expect(
      authenticateExhibitor({ eventId: EVENT_ID, email: EMAIL, code: oldCode }, deps),
    ).resolves.toBeNull();
    await expect(
      authenticateExhibitor({ eventId: EVENT_ID, email: EMAIL, code: newCode }, deps),
    ).resolves.toMatchObject({ exhibitorId: registered.exhibitorId });
  });

  it('メール未登録の旧出店者は、メールを設定して発行できる', async () => {
    const { deps, sent } = fakeDeps([
      {
        id: 'exhibitor-legacy',
        name: '旧出店者',
        email: null,
        accessCodeHash: null,
        lang: 'ja',
        kind: 'shop',
        closed: false,
      },
    ]);
    const result = await reissueExhibitorPassword(
      { eventId: EVENT_ID, exhibitorId: 'exhibitor-legacy', email: 'legacy@example.com' },
      deps,
    );
    expect(result.email).toBe('legacy@example.com');
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('legacy@example.com');
  });

  it('メール未登録でメールも渡されなければ 400', async () => {
    const { deps } = fakeDeps([
      {
        id: 'exhibitor-legacy',
        name: '旧出店者',
        email: null,
        accessCodeHash: null,
        lang: 'ja',
        kind: 'shop',
        closed: false,
      },
    ]);
    await expect(
      reissueExhibitorPassword({ eventId: EVENT_ID, exhibitorId: 'exhibitor-legacy' }, deps),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('存在しない出店者は 404', async () => {
    const { deps } = fakeDeps();
    await expect(
      reissueExhibitorPassword({ eventId: EVENT_ID, exhibitorId: 'nope' }, deps),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('requestExhibitorPasswordReset', () => {
  it('登録済みメールなら再発行して送る', async () => {
    const { deps, sent } = fakeDeps();
    await registerExhibitor(
      { eventId: EVENT_ID, name: 'テスト出店者', email: EMAIL },
      deps,
    );
    await requestExhibitorPasswordReset({ eventId: EVENT_ID, email: EMAIL }, deps);
    expect(sent).toHaveLength(2);
  });

  it('未登録メール・不正な形式でも例外なく終わり、メールは送らない', async () => {
    const { deps, sent } = fakeDeps();
    await expect(
      requestExhibitorPasswordReset({ eventId: EVENT_ID, email: 'nobody@example.com' }, deps),
    ).resolves.toBeUndefined();
    await expect(
      requestExhibitorPasswordReset({ eventId: EVENT_ID, email: 'broken' }, deps),
    ).resolves.toBeUndefined();
    expect(sent).toHaveLength(0);
  });
});

describe('parseRegistrationAddress', () => {
  it('必須のときは未入力・空文字をエラーにする', () => {
    expect(parseRegistrationAddress(undefined, true).ok).toBe(false);
    expect(parseRegistrationAddress(null, true).ok).toBe(false);
    expect(parseRegistrationAddress('   ', true).ok).toBe(false);
  });

  it('任意のときは未入力でも空文字で通す', () => {
    expect(parseRegistrationAddress(undefined, false)).toEqual({ ok: true, value: '' });
    expect(parseRegistrationAddress('', false)).toEqual({ ok: true, value: '' });
  });

  it('値は trim して返し、上限文字数を超えたらエラー', () => {
    expect(parseRegistrationAddress('  埼玉県飯能市1-2-3 ', true)).toEqual({
      ok: true,
      value: '埼玉県飯能市1-2-3',
    });
    expect(parseRegistrationAddress('あ'.repeat(121), true).ok).toBe(false);
    expect(parseRegistrationAddress('あ'.repeat(120), true).ok).toBe(true);
  });

  it('文字列でなければ形式エラー', () => {
    expect(parseRegistrationAddress(123, true).ok).toBe(false);
    expect(parseRegistrationAddress({ address: 'x' }, false).ok).toBe(false);
  });
});

describe('registerExhibitor の住所受け渡し', () => {
  it('住所があれば store の作成に渡す（trim 済み）', async () => {
    const { deps, store } = fakeDeps();
    await registerExhibitor(
      {
        eventId: EVENT_ID,
        name: 'テスト出店者',
        email: EMAIL,
        address: '  埼玉県飯能市1-2-3 ',
      },
      deps,
    );
    expect(store.createExhibitor).toHaveBeenCalledWith(
      EVENT_ID,
      expect.objectContaining({ address: '埼玉県飯能市1-2-3' }),
    );
  });

  it('住所が無ければ store へ渡さない', async () => {
    const { deps, store } = fakeDeps();
    await registerExhibitor(
      { eventId: EVENT_ID, name: 'テスト出店者', email: EMAIL },
      deps,
    );
    const call = (store.createExhibitor as ReturnType<typeof vi.fn>).mock
      .calls[0][1] as Record<string, unknown>;
    expect(call).not.toHaveProperty('address');
  });

  it('長すぎる住所は 400 で、作成しない', async () => {
    const { deps, store } = fakeDeps();
    await expect(
      registerExhibitor(
        {
          eventId: EVENT_ID,
          name: 'テスト出店者',
          email: EMAIL,
          address: 'あ'.repeat(121),
        },
        deps,
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(store.createExhibitor).not.toHaveBeenCalled();
  });
});

describe('updateExhibitorByOrganizer', () => {
  const seed: FakeRecord[] = [
    {
      id: 'exh-1',
      name: '店A',
      email: EMAIL,
      accessCodeHash: 'hash-1',
      kind: 'shop',
      closed: false,
      lang: 'ja',
    },
    {
      id: 'exh-2',
      name: '店B',
      email: 'other@example.com',
      accessCodeHash: 'hash-2',
      kind: 'shop',
      closed: false,
      lang: 'ja',
    },
  ];

  it('名前・メール・種類を更新でき、アクセスコードには触れない', async () => {
    const { deps, records, store } = fakeDeps(seed);
    const updated = await updateExhibitorByOrganizer(
      {
        eventId: EVENT_ID,
        exhibitorId: 'exh-1',
        name: '店A改',
        email: 'new@example.com',
        kind: 'advertiser',
      },
      deps,
    );
    expect(updated.name).toBe('店A改');
    expect(updated.email).toBe('new@example.com');
    expect(updated.kind).toBe('advertiser');
    expect(records.get('exh-1')?.name).toBe('店A改');
    // パスワード（アクセスコード）は編集では一切触らない。
    expect(records.get('exh-1')?.accessCodeHash).toBe('hash-1');
    expect(store.setAccessCodeHash).not.toHaveBeenCalled();
  });

  it('指定した項目だけが変わる', async () => {
    const { deps, records } = fakeDeps(seed);
    await updateExhibitorByOrganizer(
      { eventId: EVENT_ID, exhibitorId: 'exh-1', name: '店A改' },
      deps,
    );
    expect(records.get('exh-1')?.name).toBe('店A改');
    expect(records.get('exh-1')?.email).toBe(EMAIL);
    expect(records.get('exh-1')?.kind).toBe('shop');
  });

  it('他の参加店が使っているメールへの変更は 409', async () => {
    const { deps } = fakeDeps(seed);
    await expect(
      updateExhibitorByOrganizer(
        { eventId: EVENT_ID, exhibitorId: 'exh-1', email: 'other@example.com' },
        deps,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('自分のメール（大文字小文字の違いだけ）は競合にしない', async () => {
    const { deps, records } = fakeDeps(seed);
    await updateExhibitorByOrganizer(
      { eventId: EVENT_ID, exhibitorId: 'exh-1', email: EMAIL.toUpperCase() },
      deps,
    );
    expect(records.get('exh-1')?.email).toBe(EMAIL);
  });

  it('名前が空なら 400、メール形式が不正なら 400', async () => {
    const { deps } = fakeDeps(seed);
    await expect(
      updateExhibitorByOrganizer(
        { eventId: EVENT_ID, exhibitorId: 'exh-1', name: '  ' },
        deps,
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      updateExhibitorByOrganizer(
        { eventId: EVENT_ID, exhibitorId: 'exh-1', email: 'not-an-email' },
        deps,
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('存在しない参加店は 404', async () => {
    const { deps } = fakeDeps(seed);
    await expect(
      updateExhibitorByOrganizer(
        { eventId: EVENT_ID, exhibitorId: 'missing', name: '店X' },
        deps,
      ),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('deleteExhibitorByOrganizer', () => {
  const fresh: FakeRecord = {
    id: 'exh-1',
    name: '店A',
    email: EMAIL,
    accessCodeHash: 'hash-1',
    kind: 'shop',
    closed: false,
    lang: 'ja',
  };

  it('履歴が無ければ削除できる', async () => {
    const { deps, records, store } = fakeDeps([fresh]);
    await deleteExhibitorByOrganizer(
      { eventId: EVENT_ID, exhibitorId: 'exh-1' },
      deps,
    );
    expect(records.has('exh-1')).toBe(false);
    expect(store.deleteById).toHaveBeenCalledTimes(1);
  });

  const blockerCases: Array<[ExhibitorDeletionBlocker, string]> = [
    ['coupons', 'クーポン'],
    ['shop-billing', '店舗課金の契約記録'],
    ['billing-payments', '店舗課金の支払い記録'],
    ['reviews', 'レビュー'],
    ['stamps', 'スタンプ'],
    ['ad-placement', '広告の掲載記録'],
    ['push-requests', 'プッシュ依頼'],
  ];

  it.each(blockerCases)(
    '%s の履歴があると 409 で理由（%s）を返し、削除しない',
    async (blocker, label) => {
      const { deps, records, store } = fakeDeps([
        { ...fresh, blockers: [blocker] },
      ]);
      const error: unknown = await deleteExhibitorByOrganizer(
        { eventId: EVENT_ID, exhibitorId: 'exh-1' },
        deps,
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ExhibitorAccessError);
      expect((error as ExhibitorAccessError).status).toBe(409);
      expect((error as Error).message).toContain(label);
      expect(records.has('exh-1')).toBe(true);
      expect(store.deleteById).not.toHaveBeenCalled();
    },
  );

  it('存在しない参加店は 404', async () => {
    const { deps } = fakeDeps([fresh]);
    await expect(
      deleteExhibitorByOrganizer(
        { eventId: EVENT_ID, exhibitorId: 'missing' },
        deps,
      ),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('同一メールの2プロジェクト登録（セッションはプロジェクトごとに分かれる）', () => {
  // eventId でスコープされた fake store。本番の Firestore 実装
  // （events/{eventId}/exhibitors 配下だけを見る）と同じ範囲で引く。
  function scopedDeps() {
    const events = new Map<string, Map<string, FakeRecord>>();
    let seq = 0;
    const sent: Array<{ to: string; subject: string; html: string }> = [];
    const table = (eventId: string) => {
      let t = events.get(eventId);
      if (!t) {
        t = new Map();
        events.set(eventId, t);
      }
      return t;
    };
    const store: ExhibitorAccessDeps['store'] = {
      findByEmail: vi.fn(async (eventId: string, email: string) => {
        for (const record of table(eventId).values()) {
          if (record.email === email && !record.closed) return { ...record };
        }
        return null;
      }),
      getById: vi.fn(async (eventId: string, exhibitorId: string) => {
        const record = table(eventId).get(exhibitorId);
        return record ? { ...record } : null;
      }),
      createExhibitor: vi.fn(
        async (
          eventId: string,
          input: {
            name: string;
            email: string;
            lang: 'ja';
            kind: 'shop' | 'advertiser';
          },
        ) => {
          const id = `exhibitor-${++seq}`;
          table(eventId).set(id, {
            id,
            name: input.name,
            email: input.email,
            accessCodeHash: null,
            lang: input.lang,
            kind: input.kind,
            closed: false,
          });
          return { id };
        },
      ),
      setAccessCodeHash: vi.fn(
        async (eventId: string, exhibitorId: string, encodedHash: string) => {
          const record = table(eventId).get(exhibitorId);
          if (record) record.accessCodeHash = encodedHash;
        },
      ),
      setEmail: vi.fn(
        async (eventId: string, exhibitorId: string, email: string) => {
          const record = table(eventId).get(exhibitorId);
          if (record) record.email = email;
        },
      ),
      updateBasics: vi.fn(
        async (
          eventId: string,
          exhibitorId: string,
          patch: { name?: string; email?: string; kind?: 'shop' | 'advertiser' },
        ) => {
          const record = table(eventId).get(exhibitorId);
          if (record) Object.assign(record, patch);
        },
      ),
      findDeletionBlockers: vi.fn(async () => []),
      deleteById: vi.fn(async (eventId: string, exhibitorId: string) => {
        table(eventId).delete(exhibitorId);
      }),
    };
    const sendMail = vi.fn(
      async (args: { to: string; subject: string; html: string }) => {
        sent.push(args);
        return { success: true };
      },
    );
    return { deps: { store, sendMail } as ExhibitorAccessDeps, sent };
  }

  it('同じメールでも、コードは自分のプロジェクトでしか通らず、セッション uid もプロジェクトごとに分かれる', async () => {
    const { deps, sent } = scopedDeps();
    const EVENT_A = 'event-a';
    const EVENT_B = 'event-b';
    const a = await registerExhibitor(
      { eventId: EVENT_A, name: 'Aの参加店', email: EMAIL },
      deps,
    );
    const b = await registerExhibitor(
      { eventId: EVENT_B, name: 'Bの参加店', email: EMAIL },
      deps,
    );
    const codeA = codeFromMail(sent[0].html);
    const codeB = codeFromMail(sent[1].html);

    // 自分のプロジェクトのコードでは入れる
    await expect(
      authenticateExhibitor({ eventId: EVENT_A, email: EMAIL, code: codeA }, deps),
    ).resolves.toMatchObject({ exhibitorId: a.exhibitorId });
    await expect(
      authenticateExhibitor({ eventId: EVENT_B, email: EMAIL, code: codeB }, deps),
    ).resolves.toMatchObject({ exhibitorId: b.exhibitorId });
    // 相手のプロジェクトのコードでは入れない（引っ張られない）
    await expect(
      authenticateExhibitor({ eventId: EVENT_A, email: EMAIL, code: codeB }, deps),
    ).resolves.toBeNull();
    await expect(
      authenticateExhibitor({ eventId: EVENT_B, email: EMAIL, code: codeA }, deps),
    ).resolves.toBeNull();

    // セッションの合成 uid はプロジェクトごとに別物で、画面側の判定でも
    // 相手のプロジェクトのセッションと区別できる
    const uidA = exhibitorSessionUid(EVENT_A, a.exhibitorId);
    const uidB = exhibitorSessionUid(EVENT_B, b.exhibitorId);
    expect(uidA).not.toBe(uidB);
    expect(parseExhibitorSessionUid(uidA)).toEqual({
      eventId: EVENT_A,
      exhibitorId: a.exhibitorId,
    });
    expect(isExhibitorSessionForEvent(uidA, EVENT_A)).toBe(true);
    expect(isExhibitorSessionForEvent(uidA, EVENT_B)).toBe(false);
    expect(isExhibitorSessionForEvent(uidB, EVENT_A)).toBe(false);
  });
});
