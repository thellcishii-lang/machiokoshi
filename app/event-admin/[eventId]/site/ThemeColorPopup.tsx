'use client';

// app/event-admin/[eventId]/site/ThemeColorPopup.tsx
// テーマカラーの操作一式を、画面の上に重ねて出す浮動パネル。
// 開いた直後はプレビュー欄の右上に重ねて出し、ヘッダーを掴むと
// 画面（ビューポート）の中を自在にドラッグして動かせる
// （マウス・タッチ両対応、画面の外にはみ出さないよう制限）。
// 以前はプレビュー欄の中に閉じ込めていたが、パネルの高さが欄の
// 高さとほぼ同じで、縦にはほとんど動かせなかったため画面全体に広げた。
// パネルの高さは画面の高さに収まるよう制限し（maxHeight）、
// はみ出す分はパネル内側をスクロールさせる。
// 色を変えると親（特設サイト編集画面）の state が変わる。保存は従来どおり
// 画面下部の保存ボタン（themeColor = 16進1値）。
// 開閉と位置はこの部品内の state だけに持ち、保存はしない。
// 「AIに伝える」は、選んだ色を colorRequest に保存する
// 別経路。連携中の AI が色の変更を頼まれたときに、その色を読む。
// プレビュー編集画面（SitePreviewOverlay）でも使う。その場合は
// wheelInitiallyOpen=false（「カラーホイール」ボタンで開く）、
// showColorRequest=false、initialPosition='bottom-left' で開く。
// パネルは右下のつまみでリサイズもできる（画面内に収まる範囲）。
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { adminText } from '@/lib/ui-text';
import type { Locale } from '@/lib/i18n';
import type { SiteColorRequest } from '@/lib/event-site';
import { ThemeColorWheel } from './ThemeColorWheel';
import { siteInputStyle, siteLabelStyle } from './site-admin-common';

const smallButtonStyle: React.CSSProperties = {
  padding: '7px 14px',
  fontSize: 12.5,
  fontWeight: 700,
  borderRadius: 10,
  border: '1px solid #cbd5e1',
  backgroundColor: '#ffffff',
  cursor: 'pointer',
};

/**
 * テーマカラーのプリセット（グルメ系プロジェクトに合う色味。
 * 特設サイト編集画面のプリセットと同じ並び）。
 * 先頭の茶色がサイト既定色。表示ラベルは16進コードを使う。
 */
const SITE_THEME_COLOR_PRESETS = [
  '#8b5e34', // 茶（サイト既定）
  '#dd5e22', // 柿
  '#c73e2c', // トマト
  '#6f7d3c', // 抹茶
  '#2f4a67', // 藍
  '#d9a62e', // からし
  '#83406a', // 梅紫
  '#3a3a3a', // 炭
] as const;

/**
 * ホイール横の名前付きプリセット（サイトビルダーのカラーパレットに
 * 合わせた色味）。ホイールで回す前の当たりを付けるための色。
 */
const SITE_THEME_COLOR_NAMED_PRESETS = [
  { key: 'themeColorPresetBrown', hex: '#8a5a2b' },
  { key: 'themeColorPresetGreen', hex: '#5f7a38' },
  { key: 'themeColorPresetNavy', hex: '#1f3a5f' },
  { key: 'themeColorPresetWine', hex: '#7a2233' },
  { key: 'themeColorPresetLavender', hex: '#8a7fc4' },
] as const;

const PANEL_WIDTH = 344;
const PANEL_MIN_WIDTH = 280;
const PANEL_MIN_HEIGHT = 300;

export function ThemeColorPopup({
  locale,
  color,
  savedColor,
  hexValue,
  onHexChange,
  onApply,
  onClose,
  boundsRef,
  colorRequest = null,
  onSendColorRequest,
  colorRequestBusy = false,
  colorRequestMessage = '',
  wheelInitiallyOpen = true,
  wheelNote,
  showColorRequest = true,
  initialPosition = 'bounds',
  zIndex = 40,
  onInteractChange,
}: {
  locale: Locale;
  /** 現在のテーマカラー（未設定は null） */
  color: string | null;
  /** 最後に読み込み／保存したテーマカラー（「元の色に戻す」の戻し先） */
  savedColor: string | null;
  /** 16進入力欄の表示値（入力途中の文字列もそのまま保持する） */
  hexValue: string;
  onHexChange: (raw: string) => void;
  onApply: (value: string | null) => void;
  onClose: () => void;
  /** 開いた直後の表示位置の基準になる要素（テーマカラー欄） */
  boundsRef: RefObject<HTMLElement | null>;
  /** AIへ伝えた色のリクエスト（未送信は null） */
  colorRequest?: SiteColorRequest | null;
  /** 「AIに伝える」押下（現在選んでいる色をリクエストとして保存する） */
  onSendColorRequest?: () => void;
  /** 色リクエストの保存中 */
  colorRequestBusy?: boolean;
  /** 色リクエストの保存結果の案内（成功・失敗の文面。無ければ空） */
  colorRequestMessage?: string;
  /**
   * カラーホイールを最初から開いておくか（既定 true = 編集画面の従来表示。
   * プレビュー編集では false で、「カラーホイール」ボタンで開く）。
   */
  wheelInitiallyOpen?: boolean;
  /** ホイール下の案内文（省略時は編集画面向けの既定文） */
  wheelNote?: string;
  /** 「AIに伝える」欄を出すか（プレビュー編集では出さない） */
  showColorRequest?: boolean;
  /** 開いた直後の位置（bounds = 基準要素の右上、bottom-left = 画面左下） */
  initialPosition?: 'bounds' | 'bottom-left';
  /** 重なり順（全画面プレビューの上に出す場合は大きくする） */
  zIndex?: number;
  /** ドラッグ／リサイズ中かどうか（親の自動再読み込みを止めるため） */
  onInteractChange?: (active: boolean) => void;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  /** パネルの左上位置（画面＝ビューポート基準）。null = 初期配置の前。 */
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  /** ドラッグ中の掴み位置とポインタのずれ。 */
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  /** 初期配置をしたかどうか（マウント時に1回だけ）。 */
  const placedRef = useRef(false);
  /** カラーホイールを開いているか。 */
  const [wheelOpen, setWheelOpen] = useState(wheelInitiallyOpen);
  /** リサイズ後の大きさ（null = 既定の幅・内容なりの高さ）。 */
  const [size, setSize] = useState<{ width: number; height: number } | null>(
    null,
  );
  /** リサイズ中の開始位置と開始時の大きさ。 */
  const resizeRef = useRef<{
    startX: number;
    startY: number;
    startWidth: number;
    startHeight: number;
  } | null>(null);

  /** 画面（ビューポート）の内側に収まるよう位置を丸める。 */
  const clampPos = (x: number, y: number) => {
    const panel = panelRef.current;
    if (!panel) return { x: Math.max(0, x), y: Math.max(0, y) };
    const maxX = Math.max(0, window.innerWidth - panel.offsetWidth);
    const maxY = Math.max(0, window.innerHeight - panel.offsetHeight);
    return {
      x: Math.min(Math.max(0, x), maxX),
      y: Math.min(Math.max(0, y), maxY),
    };
  };

  // 開いた直後はテーマカラー欄の右上に重ねる。パネルはこの部品が
  // 開かれたときにだけ描画される（サーバー描画には現れない）ため、
  // レイアウト確定直後の配置で問題ない。
  useLayoutEffect(() => {
    if (placedRef.current) return;
    placedRef.current = true;
    const panel = panelRef.current;
    if (!panel) return;
    if (initialPosition === 'bottom-left') {
      setPos(
        clampPos(16, window.innerHeight - panel.offsetHeight - 84),
      );
      return;
    }
    const boundsRect = boundsRef.current?.getBoundingClientRect();
    const x = boundsRect
      ? boundsRect.right - panel.offsetWidth - 12
      : window.innerWidth - panel.offsetWidth - 12;
    const y = boundsRect ? boundsRect.top + 12 : 12;
    setPos(clampPos(x, y));
    // 初期配置はマウント時に1回だけ。clampPos は ref と window しか
    // 使わないため、初回の定義で固定してよい。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 画面サイズが変わったら、パネルが画面の外に残らないよう寄せ直す。
  useEffect(() => {
    const onResize = () => {
      setPos((prev) => (prev ? clampPos(prev.x, prev.y) : prev));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // clampPos は ref と window しか使わないため、初回の定義で固定してよい。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    // 閉じるボタンなど、ヘッダー内のボタン操作ではドラッグを始めない。
    if ((e.target as HTMLElement).closest('button')) return;
    const panel = panelRef.current;
    if (!panel) return;
    const panelRect = panel.getBoundingClientRect();
    dragRef.current = {
      dx: e.clientX - panelRect.left,
      dy: e.clientY - panelRect.top,
    };
    // 掴んだ瞬間の見た目の位置（ビューポート基準）をそのまま引き継ぐ。
    setPos(clampPos(panelRect.left, panelRect.top));
    e.currentTarget.setPointerCapture(e.pointerId);
    onInteractChange?.(true);
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    setPos(clampPos(e.clientX - drag.dx, e.clientY - drag.dy));
  };

  const endDrag = () => {
    if (dragRef.current) onInteractChange?.(false);
    dragRef.current = null;
  };

  // 右下のつまみでリサイズする。画面（ビューポート）の内側に収まる
  // 範囲に制限し、最小の大きさも守る。
  const handleResizePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    const panel = panelRef.current;
    if (!panel) return;
    e.preventDefault();
    resizeRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startWidth: panel.offsetWidth,
      startHeight: panel.offsetHeight,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    onInteractChange?.(true);
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const resize = resizeRef.current;
    const panel = panelRef.current;
    if (!resize || !panel) return;
    const rect = panel.getBoundingClientRect();
    const maxWidth = Math.max(
      PANEL_MIN_WIDTH,
      window.innerWidth - rect.left - 8,
    );
    const maxHeight = Math.max(
      PANEL_MIN_HEIGHT,
      window.innerHeight - rect.top - 8,
    );
    setSize({
      width: Math.min(
        Math.max(PANEL_MIN_WIDTH, resize.startWidth + (e.clientX - resize.startX)),
        maxWidth,
      ),
      height: Math.min(
        Math.max(
          PANEL_MIN_HEIGHT,
          resize.startHeight + (e.clientY - resize.startY),
        ),
        maxHeight,
      ),
    });
  };

  const endResize = () => {
    if (resizeRef.current) onInteractChange?.(false);
    resizeRef.current = null;
  };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={adminText(locale, 'themeColorLabel')}
      style={{
        position: 'fixed',
        ...(pos ? { left: pos.x, top: pos.y } : { top: 12, right: 12 }),
        width: size?.width ?? PANEL_WIDTH,
        height: size?.height,
        maxWidth: 'calc(100vw - 16px)',
        maxHeight: 'calc(100dvh - 24px)',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: 16,
        boxShadow: '0 12px 32px rgba(15, 23, 42, 0.28)',
        zIndex,
        overflow: 'hidden',
      }}
    >
      <div
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        style={{
          display: 'flex',
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '9px 10px 9px 14px',
          backgroundColor: '#f8fafc',
          borderBottom: '1px solid #e2e8f0',
          cursor: 'move',
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        <span style={{ fontSize: 14, fontWeight: 800, color: '#0f172a' }}>
          {adminText(locale, 'themeColorLabel')}
        </span>
        <button
          type="button"
          aria-label={adminText(locale, 'themeColorPopupClose')}
          onClick={onClose}
          style={{
            ...smallButtonStyle,
            padding: '4px 10px',
            fontSize: 14,
            lineHeight: 1.4,
          }}
        >
          ×
        </button>
      </div>

      <div
        style={{
          padding: '14px 16px 16px',
          overflowY: 'auto',
          flex: '1 1 auto',
          minHeight: 0,
        }}
      >
        <button
          type="button"
          aria-expanded={wheelOpen}
          aria-pressed={wheelOpen}
          onClick={() => setWheelOpen((open) => !open)}
          style={{
            ...smallButtonStyle,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 7,
            backgroundColor: wheelOpen ? '#f1f5f9' : '#ffffff',
          }}
        >
          <span
            style={{
              width: 14,
              height: 14,
              borderRadius: '50%',
              background:
                'conic-gradient(#c73e2c, #d9a62e, #6f7d3c, #2f4a67, #83406a, #c73e2c)',
              border: '1px solid rgba(15, 23, 42, 0.25)',
            }}
          />
          {adminText(locale, 'themeColorWheelToggleButton')}
        </button>
        {wheelOpen && (
          <>
            <div
              style={{
                display: 'flex',
                justifyContent: 'center',
                marginTop: 12,
              }}
            >
              <ThemeColorWheel color={color} locale={locale} onPick={onApply} />
            </div>
            <p style={{ fontSize: 13, color: '#475569', marginTop: 12 }}>
              {wheelNote ?? adminText(locale, 'themeColorWheelNote')}
            </p>
          </>
        )}
        <div
          style={{
            display: 'flex',
            gap: 8,
            flexWrap: 'wrap',
            marginTop: 10,
          }}
        >
          {SITE_THEME_COLOR_NAMED_PRESETS.map((preset) => (
            <button
              key={preset.hex}
              type="button"
              onClick={() => onApply(preset.hex)}
              style={{
                ...smallButtonStyle,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
              }}
            >
              <span
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: '50%',
                  backgroundColor: preset.hex,
                  border: '1px solid rgba(15, 23, 42, 0.25)',
                }}
              />
              {adminText(locale, preset.key)}
            </button>
          ))}
        </div>
        {color !== savedColor && (
          <div style={{ marginTop: 12 }}>
            <button
              type="button"
              style={smallButtonStyle}
              onClick={() => onApply(savedColor)}
            >
              {adminText(locale, 'themeColorRestoreButton')}
            </button>
          </div>
        )}
        <div
          style={{
            display: 'flex',
            gap: 10,
            flexWrap: 'wrap',
            marginTop: 16,
          }}
        >
          {SITE_THEME_COLOR_PRESETS.map((preset) => {
            const selected = color === preset;
            return (
              <button
                key={preset}
                type="button"
                title={preset}
                aria-pressed={selected}
                onClick={() => onApply(preset)}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: '50%',
                  backgroundColor: preset,
                  border: selected
                    ? '3px solid #0f172a'
                    : '1px solid rgba(15, 23, 42, 0.25)',
                  boxShadow: selected ? '0 0 0 2px #ffffff inset' : undefined,
                  cursor: 'pointer',
                  padding: 0,
                }}
              />
            );
          })}
        </div>
        <div
          style={{
            display: 'flex',
            gap: 10,
            alignItems: 'flex-end',
            flexWrap: 'wrap',
            marginTop: 16,
          }}
        >
          <label style={{ ...siteLabelStyle, marginBottom: 0 }}>
            #RRGGBB
            <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                style={{ ...siteInputStyle, width: 150 }}
                value={hexValue}
                placeholder="#8b5e34"
                onChange={(e) => onHexChange(e.target.value)}
              />
              <input
                type="color"
                value={color ?? '#8b5e34'}
                onChange={(e) => onApply(e.target.value)}
                style={{
                  width: 48,
                  height: 44,
                  padding: 2,
                  border: '1px solid #cbd5e1',
                  borderRadius: 10,
                  backgroundColor: '#ffffff',
                  cursor: 'pointer',
                }}
              />
            </span>
          </label>
          {color && (
            <button
              type="button"
              style={smallButtonStyle}
              onClick={() => onApply(null)}
            >
              {adminText(locale, 'themeColorResetButton')}
            </button>
          )}
        </div>
        <p style={{ fontSize: 13, color: '#475569', marginTop: 12 }}>
          {color ?? adminText(locale, 'themeColorUnset')}
        </p>
        {showColorRequest && (
        <div
          style={{
            marginTop: 16,
            borderTop: '1px solid #e2e8f0',
            paddingTop: 14,
          }}
        >
          <button
            type="button"
            style={{
              ...smallButtonStyle,
              cursor: !color || colorRequestBusy ? 'default' : 'pointer',
              opacity: !color || colorRequestBusy ? 0.55 : 1,
            }}
            disabled={!color || colorRequestBusy}
            onClick={onSendColorRequest}
          >
            {adminText(locale, 'themeColorSendToAiButton')}
          </button>
          <p style={{ fontSize: 12.5, color: '#475569', marginTop: 8 }}>
            {adminText(locale, 'themeColorSendToAiNote')}
          </p>
          {colorRequest && (
            <p
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                fontSize: 13,
                color: '#0f172a',
                marginTop: 8,
              }}
            >
              <span
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: '50%',
                  backgroundColor: colorRequest.hex,
                  border: '1px solid rgba(15, 23, 42, 0.25)',
                  flexShrink: 0,
                }}
              />
              {adminText(locale, 'themeColorSentToAiLabel')}:{' '}
              {colorRequest.hex}
            </p>
          )}
          {colorRequestMessage && (
            <p style={{ fontSize: 12.5, color: '#475569', marginTop: 6 }}>
              {colorRequestMessage}
            </p>
          )}
        </div>
        )}
      </div>
      <div
        role="presentation"
        aria-hidden="true"
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={endResize}
        onPointerCancel={endResize}
        style={{
          position: 'absolute',
          right: 0,
          bottom: 0,
          width: 28,
          height: 28,
          cursor: 'nwse-resize',
          touchAction: 'none',
          background:
            'linear-gradient(135deg, transparent 55%, #cbd5e1 55%, #cbd5e1 65%, transparent 65%, transparent 75%, #cbd5e1 75%, #cbd5e1 85%, transparent 85%)',
          borderBottomRightRadius: 16,
        }}
      />
    </div>
  );
}
