// app/e/[eventId]/layout.tsx
// お客さん画面（/e/{eventId} 配下）の共通レイアウト。
// 管理人が GA4 測定 ID を設定しているプロジェクトだけ、
// Google アナリティクス（gtag.js）のタグを出す。未設定なら何も出さない。
// 特設サイト（本家）側は /public の gaMeasurementId を読んで同じ ID を使う。
import Script from 'next/script';
import type { Metadata } from 'next';
import { getEvent } from '@/lib/event-store';

export const dynamic = 'force-dynamic';

/** GSC 所有権確認メタタグ（設定しているプロジェクトだけ）。 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ eventId: string }>;
}): Promise<Metadata> {
  const { eventId } = await params;
  try {
    const event = await getEvent(eventId);
    const token = event?.googleSiteVerification ?? null;
    if (token) {
      return { verification: { google: token } };
    }
  } catch {
    // 確認タグの取得失敗でお客さん画面を止めない
  }
  return {};
}

export default async function EventVisitorLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  let gaMeasurementId: string | null = null;
  try {
    const event = await getEvent(eventId);
    gaMeasurementId = event?.gaMeasurementId ?? null;
  } catch {
    // 計測タグの取得失敗でお客さん画面を止めない
    gaMeasurementId = null;
  }
  return (
    <>
      {children}
      {gaMeasurementId && (
        <>
          {/* Google Analytics 4（プロジェクトごとの測定 ID） */}
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${gaMeasurementId}`}
            strategy="afterInteractive"
          />
          <Script id="ga4-init" strategy="afterInteractive">
            {`
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              gtag('js', new Date());
              gtag('config', '${gaMeasurementId}');
            `}
          </Script>
        </>
      )}
    </>
  );
}
