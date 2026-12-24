'use client';

// app/event-admin/[eventId]/site/SitePreviewOverlay.tsx
// 特設サイトの全画面プレビュー編集（石井さん設計 2026-12-24）。
// 本家上の特設サイトをトークン付きプレビューURLで iframe に開き、
// 下書き（本番とは別）の内容を表示する。ページ移動してもプレビューは
// 続く（トークンの引き継ぎは本家が Referer から行う）。
// - 左下の丸い色ボタン → テーマカラーのポップアップ（ドラッグ・
//   リサイズ可。「カラーホイール」ボタンでホイールを開く）。
//   色を変えると下書きに保存され、プレビューが再読み込みされる。
// - AI が下書きを書き換えたら、その場でプレビューに反映する:
//   約3秒ごとに下書きの updatedAt を見て、変わっていたら iframe を
//   再読み込みし「更新しました」を出す。ポップアップのドラッグ／
//   リサイズ中と色保存の待ち時間中は再読み込みしない。
// - 「本番に反映」で下書きを本番へ入れて閉じる。閉じるだけなら
//   下書きは残り、次に開いたとき続きから編集できる。
import { useCallback, useEffect, useRef, useState } from 'react';
import { adminText } from '@/lib/ui-text';
import type { Locale } from '@/lib/i18n';
import { ThemeColorPopup } from './ThemeColorPopup';

const THEME_COLOR_HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;
/** 下書きの更新確認の間隔（AI の書き換えを即座に見せるため短く）。 */
const POLL_INTERVAL_MS = 3000;
/** 色変更を下書きへ保存するまでの待ち（ホイールを回している間の連打防止）。 */
const COLOR_SAVE_DEBOUNCE_MS = 400;

const barButtonStyle: React.CSSProperties = {
  padding: '8px 14px',
  fontSize: 13,
  fontWeight: 700,
  borderRadius: 10,
  border: '1px solid #cbd5e1',
  backgroundColor: '#ffffff',
  color: '#0f172a',
  cursor: 'pointer',
  flexShrink: 0,
};

export function SitePreviewOverlay({
  locale,
  eventId,
  previewUrl,
  initialThemeColor,
  initialUpdatedAt,
  callApi,
  onClose,
  onPublished,
}: {
  locale: Locale;
  eventId: string;
  /** トークン付きプレビューURL（本家の特設サイト） */
  previewUrl: string;
  /** 開いた時点の下書きテーマカラー（未設定は null） */
  initialThemeColor: string | null;
  /** 開いた時点の下書き最終更新（自動再読み込みの基準） */
  initialUpdatedAt: string | null;
  /** 認証付き API 呼び出し（親画面の callApi） */
  callApi: (path: string, init?: RequestInit) => Promise<unknown>;
  onClose: () => void;
  /** 本番へ反映できたとき（親が閉じて設定を読み直す） */
  onPublished: () => void;
}) {
  const [themeColor, setThemeColor] = useState<string | null>(
    initialThemeColor,
  );
  const [hexValue, setHexValue] = useState(initialThemeColor ?? '');
  const [colorPopupOpen, setColorPopupOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [message, setMessage] = useState('');
  const [showUpdated, setShowUpdated] = useState(false);
  /** iframe の再マウント用（src リセットでの再読み込み）。 */
  const [iframeKey, setIframeKey] = useState(0);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const popupAnchorRef = useRef<HTMLButtonElement | null>(null);
  /** 最後に見た下書きの updatedAt（変わったら自動再読み込み）。 */
  const updatedAtRef = useRef<string | null>(initialUpdatedAt);
  /** ポップアップのドラッグ／リサイズ中は自動再読み込みを止める。 */
  const interactingRef = useRef(false);
  const colorSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 保存待ちの色（閉じるときに取りこぼさないよう保持する）。 */
  const pendingColorRef = useRef<{ value: string | null } | null>(null);
  const updatedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * iframe を再読み込みする。まず今開いているページのまま再読み込みを
   * 試み（ページ移動先でもそのページを保つ）、クロスオリジンで
   * できない場合は初期のプレビューURLに戻して読み直す。
   */
  const reloadIframe = useCallback(() => {
    try {
      const win = iframeRef.current?.contentWindow;
      if (!win) throw new Error('no iframe');
      win.location.reload();
    } catch {
      setIframeKey((key) => key + 1);
    }
  }, []);

  const flashUpdated = useCallback(() => {
    setShowUpdated(true);
    if (updatedTimerRef.current) clearTimeout(updatedTimerRef.current);
    updatedTimerRef.current = setTimeout(() => setShowUpdated(false), 2500);
  }, []);

  // AI（または別の画面）が下書きを書き換えたら自動で再読み込みする。
  useEffect(() => {
    let cancelled = false;
    const timer = setInterval(() => {
      void (async () => {
        try {
          const data = (await callApi(
            `/api/events/${eventId}/site-preview`,
          )) as {
            hasDraft?: unknown;
            updatedAt?: unknown;
            themeColor?: unknown;
          };
          if (cancelled) return;
          const nextUpdatedAt =
            data.hasDraft === true && typeof data.updatedAt === 'string'
              ? data.updatedAt
              : null;
          if (nextUpdatedAt === updatedAtRef.current) return;
          // ドラッグ／リサイズ中・色保存の待ち時間中は見送る
          // （updatedAtRef を進めないので、次の確認で再読み込みされる）。
          if (interactingRef.current || pendingColorRef.current) return;
          updatedAtRef.current = nextUpdatedAt;
          if (typeof data.themeColor === 'string' || data.themeColor === null) {
            setThemeColor(data.themeColor);
            setHexValue(data.themeColor ?? '');
          }
          reloadIframe();
          flashUpdated();
        } catch {
          // 一時的な失敗は次の確認で取り直す（画面には出さない）。
        }
      })();
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [callApi, eventId, reloadIframe, flashUpdated]);

  useEffect(
    () => () => {
      if (colorSaveTimerRef.current) clearTimeout(colorSaveTimerRef.current);
      if (updatedTimerRef.current) clearTimeout(updatedTimerRef.current);
    },
    [],
  );

  const saveColor = useCallback(
    async (value: string | null) => {
      try {
        const data = (await callApi(`/api/events/${eventId}/site-preview`, {
          method: 'PATCH',
          body: JSON.stringify({ themeColor: value }),
        })) as { updatedAt?: unknown };
        // 自分の保存で自動再読み込みが二重に走らないよう基準を進める。
        if (typeof data.updatedAt === 'string') {
          updatedAtRef.current = data.updatedAt;
        }
        setMessage('');
        reloadIframe();
      } catch {
        setMessage(adminText(locale, 'sitePreviewColorSaveFailed'));
      }
    },
    [callApi, eventId, locale, reloadIframe],
  );

  const applyColor = useCallback(
    (value: string | null) => {
      setThemeColor(value);
      setHexValue(value ?? '');
      pendingColorRef.current = { value };
      if (colorSaveTimerRef.current) clearTimeout(colorSaveTimerRef.current);
      colorSaveTimerRef.current = setTimeout(() => {
        const pending = pendingColorRef.current;
        pendingColorRef.current = null;
        if (pending) void saveColor(pending.value);
      }, COLOR_SAVE_DEBOUNCE_MS);
    },
    [saveColor],
  );

  const handleHexChange = (raw: string) => {
    setHexValue(raw);
    const trimmed = raw.trim();
    if (THEME_COLOR_HEX_PATTERN.test(trimmed)) {
      applyColor(trimmed.toLowerCase());
    }
  };

  const handleClose = () => {
    // 色保存の待ち時間中に閉じても、選んだ色は下書きへ入れておく。
    if (colorSaveTimerRef.current) clearTimeout(colorSaveTimerRef.current);
    const pending = pendingColorRef.current;
    pendingColorRef.current = null;
    if (pending) void saveColor(pending.value);
    onClose();
  };

  const handlePublish = async () => {
    if (!window.confirm(adminText(locale, 'sitePreviewPublishConfirm'))) {
      return;
    }
    setPublishing(true);
    setMessage('');
    try {
      await callApi(`/api/events/${eventId}/site-preview`, {
        method: 'POST',
        body: JSON.stringify({ action: 'publish' }),
      });
      onPublished();
    } catch {
      setMessage(adminText(locale, 'sitePreviewPublishFailed'));
      setPublishing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label={adminText(locale, 'sitePreviewingLabel')}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: '#ffffff',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '8px 12px',
          backgroundColor: '#0f172a',
          color: '#ffffff',
          flexShrink: 0,
          flexWrap: 'wrap',
        }}
      >
        <span style={{ fontSize: 14, fontWeight: 800 }}>
          {adminText(locale, 'sitePreviewingLabel')}
        </span>
        <span style={{ fontSize: 12, color: '#cbd5e1' }}>
          {adminText(locale, 'sitePreviewNotLiveNote')}
        </span>
        {showUpdated && (
          <span
            role="status"
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: '#0f172a',
              backgroundColor: '#a7f3d0',
              borderRadius: 999,
              padding: '3px 10px',
            }}
          >
            {adminText(locale, 'sitePreviewUpdated')}
          </span>
        )}
        {message && (
          <span role="alert" style={{ fontSize: 12.5, color: '#fca5a5' }}>
            {message}
          </span>
        )}
        <span style={{ flex: 1 }} />
        <button type="button" style={barButtonStyle} onClick={reloadIframe}>
          {adminText(locale, 'sitePreviewReloadButton')}
        </button>
        <button
          type="button"
          style={{
            ...barButtonStyle,
            backgroundColor: '#ff4500',
            borderColor: '#ff4500',
            color: '#ffffff',
            opacity: publishing ? 0.6 : 1,
          }}
          disabled={publishing}
          onClick={() => void handlePublish()}
        >
          {adminText(locale, 'sitePreviewPublishButton')}
        </button>
        <button type="button" style={barButtonStyle} onClick={handleClose}>
          {adminText(locale, 'sitePreviewCloseButton')}
        </button>
      </div>

      <iframe
        key={iframeKey}
        ref={iframeRef}
        src={previewUrl}
        title={adminText(locale, 'sitePreviewingLabel')}
        style={{ flex: 1, width: '100%', border: 'none', minHeight: 0 }}
      />

      <button
        ref={popupAnchorRef}
        type="button"
        aria-label={adminText(locale, 'themeColorLabel')}
        aria-expanded={colorPopupOpen}
        onClick={() => setColorPopupOpen((open) => !open)}
        style={{
          position: 'absolute',
          left: 16,
          bottom: 16,
          width: 56,
          height: 56,
          borderRadius: '50%',
          backgroundColor: themeColor ?? '#8b5e34',
          border: '3px solid #ffffff',
          boxShadow: '0 6px 20px rgba(15, 23, 42, 0.35)',
          cursor: 'pointer',
          padding: 0,
          zIndex: 65,
        }}
      />

      {colorPopupOpen && (
        <ThemeColorPopup
          locale={locale}
          color={themeColor}
          savedColor={themeColor}
          hexValue={hexValue}
          onHexChange={handleHexChange}
          onApply={applyColor}
          onClose={() => setColorPopupOpen(false)}
          boundsRef={popupAnchorRef}
          wheelInitiallyOpen={false}
          wheelNote={adminText(locale, 'sitePreviewWheelNote')}
          showColorRequest={false}
          initialPosition="bottom-left"
          zIndex={70}
          onInteractChange={(active) => {
            interactingRef.current = active;
          }}
        />
      )}
    </div>
  );
}
