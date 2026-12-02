'use client';

// app/event-admin/[eventId]/site/CustomDomainSection.tsx
// 特設サイト編集ページ内の「独自ドメイン」セクション。
// 主催者が自分のドメインを申請し、本家から返る DNS レコードの案内と
// 接続状態を確認し、解除するための画面部品。
// 正本は本家のレジストリで、状態はこの画面を開くたびに
// /api/events/{eventId}/custom-domain 経由で本家に問い合わせて表示する。
import { useCallback, useEffect, useState } from 'react';
import type { Locale } from '@/lib/i18n';
import { adminText } from '@/lib/ui-text';
import {
  ADMIN_CARD_BORDER,
  ADMIN_CARD_SHADOW,
  ADMIN_VIOLET,
  adminFeedbackStyle,
} from '@/components/AdminBrand';
import {
  customDomainDisplayState,
  customDomainDisplayStateFromMirror,
  validateCustomDomainInput,
  type CustomDomainDisplayState,
  type CustomDomainDnsRecord,
  type CustomDomainInfo,
  type CustomDomainStatus,
} from '@/lib/custom-domain';

type CallApi = (path: string, init?: RequestInit) => Promise<any>;

const VIOLET = ADMIN_VIOLET;

const cardStyle: React.CSSProperties = {
  backgroundColor: '#ffffff',
  border: `1px solid ${ADMIN_CARD_BORDER}`,
  borderRadius: 18,
  boxShadow: ADMIN_CARD_SHADOW,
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

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 13,
  fontWeight: 600,
  marginBottom: 12,
};

const primaryButtonStyle: React.CSSProperties = {
  padding: '12px 22px',
  fontWeight: 700,
  fontSize: 15,
  backgroundColor: VIOLET,
  color: '#ffffff',
  border: 'none',
  borderRadius: 12,
  cursor: 'pointer',
  boxShadow: '0 4px 12px rgba(139, 94, 52, 0.25)',
};

const smallButtonStyle: React.CSSProperties = {
  padding: '7px 14px',
  fontSize: 12.5,
  fontWeight: 700,
  borderRadius: 10,
  border: '1px solid #cbd5e1',
  backgroundColor: '#ffffff',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const dangerButtonStyle: React.CSSProperties = {
  ...smallButtonStyle,
  border: '1px solid #fca5a5',
  color: '#b91c1c',
};

const badgeStyle = (state: CustomDomainDisplayState): React.CSSProperties => {
  const colors: Record<CustomDomainDisplayState, [string, string]> = {
    active: ['#dcfce7', '#166534'],
    dns: ['#fef9c3', '#854d0e'],
    applying: ['#e0e7ff', '#3730a3'],
    error: ['#fee2e2', '#991b1b'],
    disabled: ['#e2e8f0', '#475569'],
  };
  const [bg, fg] = colors[state];
  return {
    fontSize: 11,
    fontWeight: 700,
    padding: '3px 9px',
    borderRadius: 999,
    backgroundColor: bg,
    color: fg,
  };
};

function statusLabel(
  locale: Locale,
  state: CustomDomainDisplayState,
): string {
  switch (state) {
    case 'active':
      return adminText(locale, 'customDomainStatusActive');
    case 'dns':
      return adminText(locale, 'customDomainStatusDns');
    case 'error':
      return adminText(locale, 'customDomainStatusError');
    case 'disabled':
      return adminText(locale, 'customDomainStatusDisabled');
    default:
      return adminText(locale, 'customDomainStatusApplying');
  }
}

function DnsRecordRow({
  locale,
  record,
}: {
  locale: Locale;
  record: CustomDomainDnsRecord;
}) {
  const [copied, setCopied] = useState('');
  const copy = async (kind: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      window.setTimeout(() => setCopied(''), 2000);
    } catch {
      // コピーできない環境では表示から手動でコピーしてもらう
    }
  };
  const cell: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    fontSize: 13,
    padding: '6px 0',
  };
  const valueStyle: React.CSSProperties = {
    fontFamily: 'monospace',
    wordBreak: 'break-all',
    flex: 1,
  };
  return (
    <div style={{ borderTop: '1px solid #e2e8f0', padding: '6px 0' }}>
      <div style={cell}>
        <span style={{ width: 44, color: '#64748b', flexShrink: 0 }}>
          {adminText(locale, 'customDomainDnsTypeLabel')}
        </span>
        <span style={valueStyle}>{record.type}</span>
      </div>
      <div style={cell}>
        <span style={{ width: 44, color: '#64748b', flexShrink: 0 }}>
          {adminText(locale, 'customDomainDnsNameLabel')}
        </span>
        <span style={valueStyle}>{record.domainName}</span>
        <button
          onClick={() => void copy('name', record.domainName)}
          style={smallButtonStyle}
        >
          {copied === 'name'
            ? adminText(locale, 'customDomainCopied')
            : adminText(locale, 'customDomainCopyButton')}
        </button>
      </div>
      <div style={cell}>
        <span style={{ width: 44, color: '#64748b', flexShrink: 0 }}>
          {adminText(locale, 'customDomainDnsValueLabel')}
        </span>
        <span style={valueStyle}>{record.rdata}</span>
        <button
          onClick={() => void copy('value', record.rdata)}
          style={smallButtonStyle}
        >
          {copied === 'value'
            ? adminText(locale, 'customDomainCopied')
            : adminText(locale, 'customDomainCopyButton')}
        </button>
      </div>
    </div>
  );
}

export function CustomDomainSection({
  eventId,
  locale,
  callApi,
}: {
  eventId: string;
  locale: Locale;
  callApi: CallApi;
}) {
  const [domain, setDomain] = useState<CustomDomainInfo | null>(null);
  const [mirrorHostname, setMirrorHostname] = useState<string | null>(null);
  const [mirrorStatus, setMirrorStatus] =
    useState<CustomDomainStatus | null>(null);
  const [stale, setStale] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [input, setInput] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await callApi(`/api/events/${eventId}/custom-domain`);
      setDomain((data.domain as CustomDomainInfo | null) ?? null);
      setMirrorHostname(data.mirror?.hostname ?? null);
      setMirrorStatus(data.mirror?.status ?? null);
      setStale(data.stale === true);
    } catch {
      // 取得できない間は未申請の表示のままにする（ページ本体は止めない）
    } finally {
      setLoaded(true);
    }
  }, [callApi, eventId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleApply = async () => {
    const validation = validateCustomDomainInput(input);
    if (!validation.ok) {
      setError(
        adminText(
          locale,
          validation.reason === 'reserved'
            ? 'customDomainReservedError'
            : 'customDomainInvalidError',
        ),
      );
      return;
    }
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const data = await callApi(`/api/events/${eventId}/custom-domain`, {
        method: 'POST',
        body: JSON.stringify({ hostname: validation.hostname }),
      });
      setDomain((data.domain as CustomDomainInfo | null) ?? null);
      setInput('');
      setFeedback(adminText(locale, 'customDomainApplied'));
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : adminText(locale, 'customDomainActionFailed'),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    if (!window.confirm(adminText(locale, 'customDomainConfirmRemove'))) return;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const data = await callApi(`/api/events/${eventId}/custom-domain`, {
        method: 'DELETE',
      });
      setDomain((data.domain as CustomDomainInfo | null) ?? null);
      setFeedback(adminText(locale, 'customDomainRemoved'));
      void load();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : adminText(locale, 'customDomainActionFailed'),
      );
    } finally {
      setBusy(false);
    }
  };

  const displayState: CustomDomainDisplayState | null = domain
    ? customDomainDisplayState(domain)
    : customDomainDisplayStateFromMirror(mirrorStatus);
  const shownHostname = domain?.hostname ?? mirrorHostname;
  const addRecords = (domain?.dnsRecords ?? []).filter(
    (r) => r.requiredAction === 'ADD',
  );
  const removeRecords = (domain?.dnsRecords ?? []).filter(
    (r) => r.requiredAction === 'REMOVE',
  );
  const hasActiveApplication =
    displayState !== null && displayState !== 'disabled';

  return (
    <div style={{ ...cardStyle, marginTop: 12, padding: 24 }}>
      <p style={{ fontSize: 12.5, color: '#64748b', marginTop: 0 }}>
        {adminText(locale, 'customDomainNote')}
      </p>

      {!loaded ? null : hasActiveApplication && shownHostname ? (
        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontSize: 15, fontWeight: 700, wordBreak: 'break-all' }}>
              {shownHostname}
            </span>
            {displayState && (
              <span style={badgeStyle(displayState)}>
                {statusLabel(locale, displayState)}
              </span>
            )}
          </div>
          {stale && (
            <p style={{ fontSize: 12.5, color: '#92400e', marginTop: 8 }}>
              {adminText(locale, 'customDomainStaleNote')}
            </p>
          )}
          {domain?.lastError && displayState === 'error' && (
            <p style={{ fontSize: 13, color: '#b91c1c', marginTop: 8 }}>
              {domain.lastError}
            </p>
          )}
          {addRecords.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <p style={{ fontSize: 13, margin: 0 }}>
                {adminText(locale, 'customDomainDnsNote')}
              </p>
              <div style={{ marginTop: 8 }}>
                {addRecords.map((record, i) => (
                  <DnsRecordRow
                    key={`${record.type}-${record.domainName}-${record.rdata}-${i}`}
                    locale={locale}
                    record={record}
                  />
                ))}
              </div>
            </div>
          )}
          {removeRecords.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <p style={{ fontSize: 13, margin: 0 }}>
                {adminText(locale, 'customDomainDnsRemoveNote')}
              </p>
              <div style={{ marginTop: 8 }}>
                {removeRecords.map((record, i) => (
                  <DnsRecordRow
                    key={`rm-${record.type}-${record.domainName}-${record.rdata}-${i}`}
                    locale={locale}
                    record={record}
                  />
                ))}
              </div>
            </div>
          )}
          <button
            onClick={() => void handleRemove()}
            disabled={busy}
            style={{ ...dangerButtonStyle, marginTop: 20 }}
          >
            {adminText(locale, 'customDomainRemoveButton')}
          </button>
        </div>
      ) : (
        <div>
          {displayState === 'disabled' && shownHostname && (
            <p style={{ fontSize: 13, color: '#64748b', marginTop: 0 }}>
              {shownHostname}{' '}
              <span style={badgeStyle('disabled')}>
                {statusLabel(locale, 'disabled')}
              </span>
            </p>
          )}
          <label style={{ ...labelStyle, marginBottom: 0 }}>
            {adminText(locale, 'customDomainLabel')}
            <input
              style={inputStyle}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="example.com"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
            />
          </label>
          <button
            onClick={() => void handleApply()}
            disabled={busy || !input.trim()}
            style={{ ...primaryButtonStyle, marginTop: 16 }}
          >
            {adminText(locale, 'customDomainApplyButton')}
          </button>
        </div>
      )}
      {feedback && <p style={adminFeedbackStyle}>{feedback}</p>}
      {error && <p style={{ ...adminFeedbackStyle, color: '#b91c1c' }}>{error}</p>}
    </div>
  );
}
