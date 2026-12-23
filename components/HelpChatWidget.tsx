'use client';

// components/HelpChatWidget.tsx
// 管理画面右下のヘルプボタン＋チャットパネル（石井さん決定 2026-12-23:
// 「右下につけて、押すと右下にチャット画面出れば良いね」）。
// AdminShell に常設し、プロジェクト画面ではそのプロジェクトの相談として、
// 主催者トップではプロジェクト未指定の相談として送る。
// 返信はメール経由で Muse が対応するため即答ではなく、
// その旨の文言をパネル上部に出す（文言は要確認）。
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth } from '@/lib/firebase-client';
import { ADMIN_VIOLET } from './AdminBrand';

interface HelpMessage {
  id: string;
  sender: 'customer' | 'support' | 'system';
  body: string;
  createdAt: string;
}

function eventIdFromPathname(pathname: string | null): string | null {
  const match = pathname?.match(/^\/event-admin\/([^/]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

const buttonStyle: React.CSSProperties = {
  position: 'fixed',
  right: 20,
  bottom: 20,
  zIndex: 60,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
  padding: '12px 20px',
  borderRadius: 999,
  border: 'none',
  backgroundColor: ADMIN_VIOLET,
  color: '#ffffff',
  fontSize: 15,
  fontWeight: 800,
  cursor: 'pointer',
  boxShadow: '0 8px 24px rgba(101, 67, 33, 0.35)',
};

const panelStyle: React.CSSProperties = {
  position: 'fixed',
  right: 20,
  bottom: 20,
  zIndex: 61,
  width: 'min(380px, calc(100vw - 24px))',
  height: 'min(560px, calc(100dvh - 40px))',
  display: 'flex',
  flexDirection: 'column',
  backgroundColor: '#ffffff',
  border: '1px solid #E8DCC4',
  borderRadius: 20,
  boxShadow: '0 16px 48px rgba(101, 67, 33, 0.30)',
  overflow: 'hidden',
};

export function HelpChatWidget() {
  const pathname = usePathname();
  const eventId = eventIdFromPathname(pathname);
  const [user, setUser] = useState<User | null>(null);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<HelpMessage[]>([]);
  const [escalated, setEscalated] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  const callApi = useCallback(
    async (path: string, init?: RequestInit) => {
      if (!user) throw new Error('ログインが必要です');
      const token = await user.getIdToken();
      const response = await fetch(path, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(init?.headers ?? {}),
        },
      });
      const data = (await response.json().catch(() => ({}))) as {
        messages?: HelpMessage[];
        escalated?: boolean;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error ?? '送信に失敗しました');
      return data;
    },
    [user],
  );

  const load = useCallback(async () => {
    try {
      const query = eventId ? `?eventId=${encodeURIComponent(eventId)}` : '';
      const data = await callApi(`/api/help-chat${query}`);
      setMessages(data.messages ?? []);
      setEscalated(Boolean(data.escalated));
    } catch {
      // 履歴取得の失敗ではパネルを閉じない（送信時にエラーを出す）
    }
  }, [callApi, eventId]);

  useEffect(() => {
    if (!open || !user) return;
    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => clearInterval(timer);
  }, [open, user, load]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, open]);

  if (!user) return null;

  const send = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      const data = await callApi('/api/help-chat', {
        method: 'POST',
        body: JSON.stringify({ eventId, body }),
      });
      setMessages(data.messages ?? []);
      setDraft('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '送信に失敗しました');
    } finally {
      setSending(false);
    }
  };

  const escalate = async () => {
    if (sending || escalated) return;
    setSending(true);
    setError(null);
    try {
      const data = await callApi('/api/help-chat/escalate', {
        method: 'POST',
        body: JSON.stringify({ eventId }),
      });
      setMessages(data.messages ?? []);
      setEscalated(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : '送信に失敗しました');
    } finally {
      setSending(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        style={buttonStyle}
        onClick={() => setOpen(true)}
        aria-label="ヘルプチャットを開く"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5z" />
        </svg>
        ヘルプ
      </button>
    );
  }

  return (
    <section style={panelStyle} aria-label="ヘルプチャット">
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '14px 18px',
          backgroundColor: ADMIN_VIOLET,
          color: '#ffffff',
        }}
      >
        <div style={{ fontSize: 16, fontWeight: 800 }}>ヘルプ</div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="ヘルプチャットを閉じる"
          style={{
            background: 'none',
            border: 'none',
            color: '#ffffff',
            fontSize: 20,
            lineHeight: 1,
            cursor: 'pointer',
            padding: 4,
          }}
        >
          ×
        </button>
      </header>
      <p
        style={{
          margin: 0,
          padding: '10px 18px',
          fontSize: 12.5,
          color: '#8A7A63',
          backgroundColor: '#FBF7EE',
          borderBottom: '1px solid #E8DCC4',
        }}
      >
        使い方や困りごとを書いて送ってください。返信まで少しお時間をいただく場合があります。
      </p>
      <div
        ref={scrollRef}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '14px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        {messages.length === 0 && (
          <p style={{ margin: 0, fontSize: 13.5, color: '#8A7A63' }}>
            まだ相談はありません。下の欄から送れます。
          </p>
        )}
        {messages.map((message) =>
          message.sender === 'system' ? (
            <p
              key={message.id}
              style={{
                margin: 0,
                alignSelf: 'center',
                fontSize: 12.5,
                color: '#8A7A63',
                textAlign: 'center',
              }}
            >
              {message.body}
            </p>
          ) : (
            <div
              key={message.id}
              style={{
                alignSelf:
                  message.sender === 'customer' ? 'flex-end' : 'flex-start',
                maxWidth: '85%',
                padding: '10px 14px',
                borderRadius: 16,
                fontSize: 14,
                lineHeight: 1.55,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                backgroundColor:
                  message.sender === 'customer' ? ADMIN_VIOLET : '#F1EEFA',
                color: message.sender === 'customer' ? '#ffffff' : '#26233B',
              }}
            >
              {message.body}
            </div>
          ),
        )}
      </div>
      {error && (
        <p
          role="alert"
          style={{ margin: 0, padding: '8px 18px', fontSize: 13, color: '#b91c1c' }}
        >
          {error}
        </p>
      )}
      <div style={{ padding: '10px 14px 14px', borderTop: '1px solid #E8DCC4' }}>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="相談内容を入力"
          aria-label="相談内容"
          rows={3}
          style={{
            width: '100%',
            boxSizing: 'border-box',
            resize: 'none',
            border: '1px solid #E8DCC4',
            borderRadius: 12,
            padding: '10px 12px',
            fontSize: 14,
            fontFamily: 'inherit',
          }}
        />
        <div
          style={{
            display: 'flex',
            gap: 8,
            marginTop: 8,
            justifyContent: 'space-between',
          }}
        >
          <button
            type="button"
            onClick={() => void escalate()}
            disabled={sending || escalated || messages.length === 0}
            style={{
              padding: '10px 14px',
              borderRadius: 999,
              border: '1px solid #D9BE8C',
              backgroundColor: '#ffffff',
              color: '#4A3E30',
              fontSize: 13,
              fontWeight: 700,
              cursor: escalated ? 'default' : 'pointer',
              opacity: escalated || messages.length === 0 ? 0.55 : 1,
            }}
          >
            {escalated ? '担当者へ連絡済み' : '担当者から連絡が欲しい'}
          </button>
          <button
            type="button"
            onClick={() => void send()}
            disabled={sending || !draft.trim()}
            style={{
              padding: '10px 22px',
              borderRadius: 999,
              border: 'none',
              backgroundColor: ADMIN_VIOLET,
              color: '#ffffff',
              fontSize: 14,
              fontWeight: 800,
              cursor: 'pointer',
              opacity: sending || !draft.trim() ? 0.55 : 1,
            }}
          >
            送信
          </button>
        </div>
      </div>
    </section>
  );
}
