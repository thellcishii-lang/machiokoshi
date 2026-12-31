'use client';

// app/event-admin/[eventId]/site/SeoSection.tsx
// 特設サイト編集ページ内の「SEO設定」セクション。
// 検索結果などに出るページタイトル・説明文・キーワードを項目ごとに
// 書き換える。未設定の項目は自動生成の文面が現在の表示として出て、
// 「現在は自動生成の文面です」と案内する。書き換えて保存すると
// その文面が使われ、「自動に戻す」で未設定（自動生成）に戻せる。
// 保存先は /api/events/{eventId}/site-seo（項目ごとに独立保存）。
// AI編集でも同じ項目を変更できる。
import { useCallback, useEffect, useState } from 'react';
import type { Locale } from '@/lib/i18n';
import { adminText } from '@/lib/ui-text';
import {
  MAX_SEO_DESCRIPTION_LENGTH,
  MAX_SEO_KEYWORDS_LENGTH,
  MAX_SEO_TITLE_LENGTH,
  type AutoSiteSeo,
  type SiteSeo,
} from '@/lib/event-site-seo';
import {
  ADMIN_CARD_BORDER,
  ADMIN_CARD_SHADOW,
  ADMIN_VIOLET,
  adminFeedbackStyle,
} from '@/components/AdminBrand';

type CallApi = (path: string, init?: RequestInit) => Promise<any>;

const VIOLET = ADMIN_VIOLET;

const cardStyle: React.CSSProperties = {
  backgroundColor: '#ffffff',
  border: `1px solid ${ADMIN_CARD_BORDER}`,
  borderRadius: 18,
  boxShadow: ADMIN_CARD_SHADOW,
  padding: '22px 22px 26px',
  marginTop: 28,
};

const sectionTitleStyle: React.CSSProperties = {
  fontSize: 18,
  fontWeight: 800,
  margin: 0,
};

const noteTextStyle: React.CSSProperties = {
  fontSize: 12.5,
  color: '#64748b',
  marginTop: 5,
  lineHeight: 1.6,
};

const itemBoxStyle: React.CSSProperties = {
  border: `1px solid ${ADMIN_CARD_BORDER}`,
  borderRadius: 14,
  padding: '16px 16px 18px',
  marginTop: 16,
};

const itemTitleStyle: React.CSSProperties = {
  fontSize: 15,
  fontWeight: 700,
  margin: 0,
};

const badgeStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  borderRadius: 999,
  padding: '3px 10px',
  backgroundColor: '#fef3c7',
  color: '#92400e',
  marginLeft: 10,
};

const editedBadgeStyle: React.CSSProperties = {
  ...badgeStyle,
  backgroundColor: '#dcfce7',
  color: '#166534',
};

const inputStyle: React.CSSProperties = {
  display: 'block',
  width: '100%',
  padding: '11px 12px',
  marginTop: 6,
  border: `1px solid ${ADMIN_CARD_BORDER}`,
  borderRadius: 12,
  fontSize: 14,
  backgroundColor: '#ffffff',
  boxSizing: 'border-box',
};

const textareaStyle: React.CSSProperties = {
  ...inputStyle,
  lineHeight: 1.7,
  resize: 'vertical',
};

const primaryButtonStyle: React.CSSProperties = {
  padding: '10px 20px',
  fontWeight: 700,
  fontSize: 14,
  backgroundColor: VIOLET,
  color: '#ffffff',
  border: 'none',
  borderRadius: 12,
  cursor: 'pointer',
  boxShadow: '0 4px 12px rgba(139, 94, 52, 0.25)',
};

const dangerButtonStyle: React.CSSProperties = {
  padding: '7px 14px',
  fontSize: 12.5,
  fontWeight: 700,
  borderRadius: 10,
  border: '1px solid #fca5a5',
  backgroundColor: '#ffffff',
  color: '#b91c1c',
  cursor: 'pointer',
};

const autoNoticeStyle: React.CSSProperties = {
  fontSize: 12.5,
  fontWeight: 700,
  color: '#92400e',
  backgroundColor: '#fef3c7',
  borderRadius: 10,
  padding: '8px 12px',
  marginTop: 12,
};

const errorTextStyle: React.CSSProperties = {
  fontSize: 12.5,
  fontWeight: 700,
  color: '#b91c1c',
  marginTop: 10,
};

type ItemKey = 'title' | 'description' | 'keywords';

interface GoogleMeasurementStatus {
  available: boolean;
  connected: boolean;
  connection: {
    email: string | null;
    gaMeasurementId: string | null;
    gscVerified: boolean;
    needsGaAccount: boolean;
    steps: Array<{
      key: string;
      label: string;
      status: 'done' | 'pending' | 'failed' | 'skipped';
      detail: string;
    }>;
  } | null;
}

interface SiteSeoResponse {
  seo: SiteSeo;
  auto: AutoSiteSeo;
  gaMeasurementId: string | null;
  googleSiteVerification: string | null;
}

const MAX_LENGTH: Record<ItemKey, number> = {
  title: MAX_SEO_TITLE_LENGTH,
  description: MAX_SEO_DESCRIPTION_LENGTH,
  keywords: MAX_SEO_KEYWORDS_LENGTH,
};

export function SeoSection({
  eventId,
  locale,
  callApi,
}: {
  eventId: string;
  locale: Locale;
  callApi: CallApi;
}) {
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [stored, setStored] = useState<SiteSeo>({
    title: null,
    description: null,
    keywords: null,
  });
  const [auto, setAuto] = useState<AutoSiteSeo | null>(null);
  const [drafts, setDrafts] = useState<Record<ItemKey, string>>({
    title: '',
    description: '',
    keywords: '',
  });
  const [busyItem, setBusyItem] = useState<ItemKey | null>(null);
  const [feedback, setFeedback] = useState<Partial<Record<ItemKey, string>>>(
    {},
  );
  const [errors, setErrors] = useState<Partial<Record<ItemKey, string>>>({});
  const [gaStored, setGaStored] = useState<string | null>(null);
  const [gaDraft, setGaDraft] = useState('');
  const [gaBusy, setGaBusy] = useState(false);
  const [gaFeedback, setGaFeedback] = useState('');
  const [gaError, setGaError] = useState('');
  const [gscStored, setGscStored] = useState<string | null>(null);
  const [gscDraft, setGscDraft] = useState('');
  const [gscBusy, setGscBusy] = useState(false);
  const [gscFeedback, setGscFeedback] = useState('');
  const [gscError, setGscError] = useState('');
  const [googleStatus, setGoogleStatus] =
    useState<GoogleMeasurementStatus | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleError, setGoogleError] = useState('');
  const [googleNotice, setGoogleNotice] = useState('');

  const applyResponse = useCallback((data: SiteSeoResponse) => {
    setStored(data.seo);
    setAuto(data.auto);
    setDrafts({
      title: data.seo.title ?? data.auto.title,
      description: data.seo.description ?? data.auto.description,
      keywords: data.seo.keywords ?? data.auto.keywords,
    });
    setGaStored(data.gaMeasurementId ?? null);
    setGaDraft(data.gaMeasurementId ?? '');
    setGscStored(data.googleSiteVerification ?? null);
    setGscDraft(data.googleSiteVerification ?? '');
  }, []);

  const load = useCallback(async () => {
    try {
      const data = (await callApi(
        `/api/events/${eventId}/site-seo`,
      )) as SiteSeoResponse;
      applyResponse(data);
      setLoaded(true);
      setLoadError('');
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '読み込みに失敗しました');
    }
  }, [callApi, eventId, applyResponse]);

  const loadGoogle = useCallback(async () => {
    try {
      const data = (await callApi(
        `/api/events/${eventId}/google-measurement`,
      )) as GoogleMeasurementStatus;
      setGoogleStatus(data);
    } catch {
      setGoogleStatus(null);
    }
  }, [callApi, eventId]);

  useEffect(() => {
    void load();
    void loadGoogle();
    const result = new URLSearchParams(window.location.search).get(
      'googleMeasurement',
    );
    if (result === 'done') {
      setGoogleNotice(adminText(locale, 'siteGoogleConnectDone'));
    } else if (result === 'error') {
      setGoogleError(adminText(locale, 'siteGoogleConnectError'));
    }
  }, [load, loadGoogle, locale]);

  const connectGoogle = useCallback(async () => {
    setGoogleBusy(true);
    setGoogleError('');
    try {
      const data = (await callApi(
        `/api/events/${eventId}/google-measurement/connect`,
        { method: 'POST' },
      )) as { url: string };
      window.location.href = data.url;
    } catch (e) {
      setGoogleError(
        e instanceof Error ? e.message : '連携の開始に失敗しました',
      );
      setGoogleBusy(false);
    }
  }, [callApi, eventId]);

  const runGoogleSetup = useCallback(async () => {
    setGoogleBusy(true);
    setGoogleError('');
    try {
      await callApi(`/api/events/${eventId}/google-measurement/setup`, {
        method: 'POST',
      });
      await Promise.all([loadGoogle(), load()]);
    } catch (e) {
      setGoogleError(
        e instanceof Error ? e.message : '設定の実行に失敗しました',
      );
    } finally {
      setGoogleBusy(false);
    }
  }, [callApi, eventId, loadGoogle, load]);

  const disconnectGoogle = useCallback(async () => {
    setGoogleBusy(true);
    setGoogleError('');
    try {
      await callApi(`/api/events/${eventId}/google-measurement`, {
        method: 'DELETE',
      });
      await loadGoogle();
    } catch (e) {
      setGoogleError(
        e instanceof Error ? e.message : '連携の解除に失敗しました',
      );
    } finally {
      setGoogleBusy(false);
    }
  }, [callApi, eventId, loadGoogle]);

  const saveItem = useCallback(
    async (item: ItemKey, value: string | null) => {
      setBusyItem(item);
      setErrors((prev) => ({ ...prev, [item]: '' }));
      setFeedback((prev) => ({ ...prev, [item]: '' }));
      try {
        const data = (await callApi(`/api/events/${eventId}/site-seo`, {
          method: 'PUT',
          body: JSON.stringify({ [item]: value }),
        })) as SiteSeoResponse;
        applyResponse(data);
        setFeedback((prev) => ({
          ...prev,
          [item]: adminText(locale, 'savedMessage'),
        }));
      } catch (e) {
        setErrors((prev) => ({
          ...prev,
          [item]: e instanceof Error ? e.message : '保存に失敗しました',
        }));
      } finally {
        setBusyItem(null);
      }
    },
    [callApi, eventId, applyResponse, locale],
  );

  const saveGa = useCallback(
    async (value: string | null) => {
      setGaBusy(true);
      setGaError('');
      setGaFeedback('');
      try {
        const data = (await callApi(`/api/events/${eventId}/site-seo`, {
          method: 'PUT',
          body: JSON.stringify({ gaMeasurementId: value }),
        })) as SiteSeoResponse;
        applyResponse(data);
        setGaFeedback(adminText(locale, 'savedMessage'));
      } catch (e) {
        setGaError(e instanceof Error ? e.message : '保存に失敗しました');
      } finally {
        setGaBusy(false);
      }
    },
    [callApi, eventId, applyResponse, locale],
  );

  const saveGsc = useCallback(
    async (value: string | null) => {
      setGscBusy(true);
      setGscError('');
      setGscFeedback('');
      try {
        const data = (await callApi(`/api/events/${eventId}/site-seo`, {
          method: 'PUT',
          body: JSON.stringify({ googleSiteVerification: value }),
        })) as SiteSeoResponse;
        applyResponse(data);
        setGscFeedback(adminText(locale, 'savedMessage'));
      } catch (e) {
        setGscError(e instanceof Error ? e.message : '保存に失敗しました');
      } finally {
        setGscBusy(false);
      }
    },
    [callApi, eventId, applyResponse, locale],
  );

  const renderItem = (
    item: ItemKey,
    label: string,
    note?: string,
    multiline?: boolean,
  ) => (
    <div style={itemBoxStyle}>
      <p style={itemTitleStyle}>
        {label}
        {stored[item] === null ? (
          <span style={badgeStyle}>{adminText(locale, 'siteSeoAutoBadge')}</span>
        ) : (
          <span style={editedBadgeStyle}>
            {adminText(locale, 'siteLegalEditedBadge')}
          </span>
        )}
      </p>
      {stored[item] === null && (
        <p style={autoNoticeStyle}>{adminText(locale, 'siteSeoAutoNote')}</p>
      )}
      {multiline ? (
        <textarea
          style={{ ...textareaStyle, marginTop: 12 }}
          rows={3}
          value={drafts[item]}
          maxLength={MAX_LENGTH[item]}
          onChange={(e) =>
            setDrafts((prev) => ({ ...prev, [item]: e.target.value }))
          }
        />
      ) : (
        <input
          style={{ ...inputStyle, marginTop: 12 }}
          type="text"
          value={drafts[item]}
          maxLength={MAX_LENGTH[item]}
          onChange={(e) =>
            setDrafts((prev) => ({ ...prev, [item]: e.target.value }))
          }
        />
      )}
      <p style={noteTextStyle}>
        {adminText(locale, 'siteCharCount', {
          count: String(drafts[item].length),
          max: String(MAX_LENGTH[item]),
        })}
        {note ? ` ${note}` : ''}
      </p>
      <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
        <button
          type="button"
          style={primaryButtonStyle}
          disabled={busyItem === item}
          onClick={() => void saveItem(item, drafts[item])}
        >
          {adminText(locale, 'saveButton')}
        </button>
        {stored[item] !== null && (
          <button
            type="button"
            style={dangerButtonStyle}
            disabled={busyItem === item}
            onClick={() => void saveItem(item, null)}
          >
            {adminText(locale, 'siteSeoResetAuto')}
          </button>
        )}
      </div>
      {errors[item] && <p style={errorTextStyle}>{errors[item]}</p>}
      {feedback[item] && <p style={adminFeedbackStyle}>{feedback[item]}</p>}
    </div>
  );

  return (
    <section style={cardStyle}>
      <h2 style={sectionTitleStyle}>{adminText(locale, 'siteSeoTitle')}</h2>
      <p style={noteTextStyle}>{adminText(locale, 'siteSeoIntro')}</p>
      {loadError && <p style={errorTextStyle}>{loadError}</p>}
      {!loaded && !loadError && <p style={noteTextStyle}>読み込み中…</p>}
      {loaded && auto && (
        <>
          {renderItem('title', adminText(locale, 'siteSeoPageTitleLabel'))}
          {renderItem(
            'description',
            adminText(locale, 'siteSeoDescriptionLabel'),
            undefined,
            true,
          )}
          {renderItem(
            'keywords',
            adminText(locale, 'siteSeoKeywordsLabel'),
            adminText(locale, 'siteSeoKeywordsNote'),
          )}
          {googleStatus?.available && (
            <div style={itemBoxStyle}>
              <p style={itemTitleStyle}>
                {adminText(locale, 'siteGoogleConnectLabel')}
                {googleStatus.connected ? (
                  <span style={editedBadgeStyle}>
                    {adminText(locale, 'siteGoogleConnectedBadge')}
                  </span>
                ) : (
                  <span style={badgeStyle}>
                    {adminText(locale, 'siteGaUnsetBadge')}
                  </span>
                )}
              </p>
              <p style={noteTextStyle}>
                {adminText(locale, 'siteGoogleConnectNote')}
              </p>
              {googleStatus.connection?.email && (
                <p style={noteTextStyle}>
                  {googleStatus.connection.email}
                </p>
              )}
              {googleStatus.connection?.steps.map((step) => (
                <p key={step.key} style={noteTextStyle}>
                  {step.status === 'done'
                    ? '✓'
                    : step.status === 'pending'
                      ? '…'
                      : '✗'}{' '}
                  {step.label}: {step.detail}
                </p>
              ))}
              <div
                style={{
                  display: 'flex',
                  gap: 10,
                  marginTop: 14,
                  flexWrap: 'wrap',
                }}
              >
                {!googleStatus.connected && (
                  <button
                    type="button"
                    style={primaryButtonStyle}
                    disabled={googleBusy}
                    onClick={() => void connectGoogle()}
                  >
                    {adminText(locale, 'siteGoogleConnectButton')}
                  </button>
                )}
                {googleStatus.connected && (
                  <>
                    <button
                      type="button"
                      style={primaryButtonStyle}
                      disabled={googleBusy}
                      onClick={() => void runGoogleSetup()}
                    >
                      {adminText(locale, 'siteGoogleSetupRun')}
                    </button>
                    <button
                      type="button"
                      style={dangerButtonStyle}
                      disabled={googleBusy}
                      onClick={() => void disconnectGoogle()}
                    >
                      {adminText(locale, 'siteGoogleDisconnect')}
                    </button>
                  </>
                )}
              </div>
              {googleError && <p style={errorTextStyle}>{googleError}</p>}
              {googleNotice && (
                <p style={adminFeedbackStyle}>{googleNotice}</p>
              )}
            </div>
          )}
          <div style={itemBoxStyle}>
            <p style={itemTitleStyle}>
              {adminText(locale, 'siteGaLabel')}
              {gaStored === null ? (
                <span style={badgeStyle}>
                  {adminText(locale, 'siteGaUnsetBadge')}
                </span>
              ) : (
                <span style={editedBadgeStyle}>
                  {adminText(locale, 'siteLegalEditedBadge')}
                </span>
              )}
            </p>
            <input
              style={{ ...inputStyle, marginTop: 12 }}
              type="text"
              value={gaDraft}
              placeholder="G-XXXXXXXXXX"
              onChange={(e) => setGaDraft(e.target.value)}
            />
            <p style={noteTextStyle}>{adminText(locale, 'siteGaNote')}</p>
            <div
              style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}
            >
              <button
                type="button"
                style={primaryButtonStyle}
                disabled={gaBusy}
                onClick={() => void saveGa(gaDraft)}
              >
                {adminText(locale, 'saveButton')}
              </button>
              {gaStored !== null && (
                <button
                  type="button"
                  style={dangerButtonStyle}
                  disabled={gaBusy}
                  onClick={() => void saveGa(null)}
                >
                  {adminText(locale, 'siteGaClear')}
                </button>
              )}
            </div>
            {gaError && <p style={errorTextStyle}>{gaError}</p>}
            {gaFeedback && <p style={adminFeedbackStyle}>{gaFeedback}</p>}
          </div>
          <div style={itemBoxStyle}>
            <p style={itemTitleStyle}>
              {adminText(locale, 'siteGscLabel')}
              {gscStored === null ? (
                <span style={badgeStyle}>
                  {adminText(locale, 'siteGaUnsetBadge')}
                </span>
              ) : (
                <span style={editedBadgeStyle}>
                  {adminText(locale, 'siteLegalEditedBadge')}
                </span>
              )}
            </p>
            <input
              style={{ ...inputStyle, marginTop: 12 }}
              type="text"
              value={gscDraft}
              placeholder="google-site-verification の content の値"
              onChange={(e) => setGscDraft(e.target.value)}
            />
            <p style={noteTextStyle}>{adminText(locale, 'siteGscNote')}</p>
            <div
              style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}
            >
              <button
                type="button"
                style={primaryButtonStyle}
                disabled={gscBusy}
                onClick={() => void saveGsc(gscDraft)}
              >
                {adminText(locale, 'saveButton')}
              </button>
              {gscStored !== null && (
                <button
                  type="button"
                  style={dangerButtonStyle}
                  disabled={gscBusy}
                  onClick={() => void saveGsc(null)}
                >
                  {adminText(locale, 'siteGaClear')}
                </button>
              )}
            </div>
            {gscError && <p style={errorTextStyle}>{gscError}</p>}
            {gscFeedback && <p style={adminFeedbackStyle}>{gscFeedback}</p>}
          </div>
        </>
      )}
    </section>
  );
}
