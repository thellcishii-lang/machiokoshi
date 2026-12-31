// lib/ga-events.ts
// GA4 計測イベントの発火口（クライアント側）。
// gtag.js は app/e/[eventId]/layout.tsx が gaMeasurementId 設定時だけ出す。
// 未設定（gtag 無し）なら何もしない。イベント名の正本は
// lib/measurement-guide.ts の MEASUREMENT_EVENTS。

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

export function trackGaEvent(
  name: string,
  params?: Record<string, string | number | boolean>,
): void {
  if (typeof window === 'undefined') return;
  if (typeof window.gtag !== 'function') return;
  window.gtag('event', name, params ?? {});
}
