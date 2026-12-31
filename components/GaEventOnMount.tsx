'use client';

// components/GaEventOnMount.tsx
// 画面を開いたことを GA4 イベントとして送る（計測未設定なら何もしない）。
// イベント名の正本は lib/measurement-guide.ts の MEASUREMENT_EVENTS。
import { useEffect } from 'react';
import { trackGaEvent } from '@/lib/ga-events';

export function GaEventOnMount({ name }: { name: string }) {
  useEffect(() => {
    trackGaEvent(name);
  }, [name]);
  return null;
}
