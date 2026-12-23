'use client';

// app/e/[eventId]/shop/[exhibitorId]/page.tsx
// お店の公開ページ。LP風（pageStyle: 'lp' でLPスロットに中身がある）
// お店は ShopLpPageView で描き、それ以外はプロフィール中心の
// ベーシック表示にする。クーポンの取得はプロジェクトトップ
// （/e/{eventId}）で行うため、クーポンのボタンはそこへのリンク。
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { normalizeLocale, type Locale, DEFAULT_LOCALE } from '@/lib/i18n';
import { uiText } from '@/lib/ui-text';
import { themeCssVars } from '@/lib/theme-color';
import type { PublicShop } from '@/lib/event-shop';

// lib/event-shop はサーバー側モジュール（Firestore）を引くため、
// クライアント側ではメイン画像の判定だけをここに持つ
// （lib/event-shop.ts の shopMainVisualUrl と同じ規則）。
function shopMainVisualUrl(profile: PublicShop['profile']): string | null {
  return profile.coverImageUrl ?? profile.photoUrls[0] ?? null;
}
import { hasShopLpContent } from '@/lib/event-lp-page';
import PoweredByFooter from '@/components/PoweredByFooter';
import ShopLpPageView, {
  type ShopLpChatInfo,
  type ShopLpCoupon,
} from '@/components/ShopLpPageView';

const containerStyle: React.CSSProperties = {
  padding: '16px 16px 32px',
  maxWidth: 640,
  margin: '0 auto',
  fontFamily: 'sans-serif',
  backgroundColor: '#f8fafc',
  minHeight: '100vh',
  boxSizing: 'border-box',
  color: '#0f172a',
};

export default function ShopPage() {
  const params = useParams<{ eventId: string; exhibitorId: string }>();
  const { eventId, exhibitorId } = params;
  const [locale, setLocale] = useState<Locale>(DEFAULT_LOCALE);
  const [themeColor, setThemeColor] = useState<string | null>(null);
  const [eventName, setEventName] = useState('');
  const [shop, setShop] = useState<PublicShop | null>(null);
  const [coupons, setCoupons] = useState<ShopLpCoupon[]>([]);
  const [chatInfo, setChatInfo] = useState<ShopLpChatInfo | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'failed'>(
    'loading',
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [publicRes, shopsRes, couponsRes] = await Promise.all([
          fetch(`/api/events/${eventId}/public`),
          fetch(`/api/events/${eventId}/shops/public`),
          fetch(`/api/events/${eventId}/coupons/public`),
        ]);
        if (!active) return;
        if (publicRes.ok) {
          const data = await publicRes.json().catch(() => ({}));
          setLocale(normalizeLocale(data.event?.defaultLocale));
          if (typeof data.event?.name === 'string') {
            setEventName(data.event.name);
          }
          if (typeof data.event?.themeColor === 'string') {
            setThemeColor(data.event.themeColor);
          }
          const chat = data.event?.chat;
          if (chat && typeof chat === 'object') {
            setChatInfo({
              inquiryAvailable: Boolean(chat.visible && chat.inquiryEnabled),
              openAvailable: Boolean(
                chat.visible && chat.openEnabled && chat.shopOpenEnabled,
              ),
            });
          }
        }
        if (!shopsRes.ok) throw new Error('shops load failed');
        const shopsData = await shopsRes.json().catch(() => ({}));
        const found = ((shopsData.shops as PublicShop[]) ?? []).find(
          (item) => item.exhibitorId === exhibitorId,
        );
        if (!active) return;
        if (!found) {
          setState('missing');
          return;
        }
        setShop(found);
        if (couponsRes.ok) {
          const couponsData = await couponsRes.json().catch(() => ({}));
          const mine = (
            (couponsData.coupons as (ShopLpCoupon & {
              exhibitorId: string;
            })[]) ?? []
          )
            .filter((coupon) => coupon.exhibitorId === exhibitorId)
            .map((coupon) => ({
              id: coupon.id,
              title: coupon.title,
              description: coupon.description,
              imageUrl: coupon.imageUrl ?? null,
            }));
          if (active) setCoupons(mine);
        }
        setState('ready');
      } catch {
        if (active) setState('failed');
      }
    })();
    return () => {
      active = false;
    };
  }, [eventId, exhibitorId]);

  const isLp =
    shop !== null &&
    shop.pageStyle === 'lp' &&
    hasShopLpContent(shop.lpPage);

  return (
    <main
      style={{ ...containerStyle, ...themeCssVars(themeColor) } as React.CSSProperties}
    >
      {state === 'loading' && (
        <p style={{ fontSize: 14, color: '#64748b' }}>
          {uiText(locale, 'loading')}
        </p>
      )}
      {state === 'failed' && (
        <p style={{ fontSize: 14, color: '#b91c1c', fontWeight: 600 }}>
          {uiText(locale, 'adsLoadFailed')}
        </p>
      )}
      {state === 'missing' && (
        <>
          <p style={{ fontSize: 14, color: '#64748b' }}>
            {uiText(locale, 'adsListEmpty')}
          </p>
          <p style={{ marginTop: 12 }}>
            <a
              href={`/e/${eventId}`}
              style={{ fontSize: 14, fontWeight: 700, color: '#6d28d9' }}
            >
              ← {uiText(locale, 'backToShopList')}
            </a>
          </p>
        </>
      )}
      {state === 'ready' && shop && isLp && (
        <ShopLpPageView
          eventId={eventId}
          locale={locale}
          eventName={eventName}
          shop={shop}
          coupons={coupons}
          chatInfo={chatInfo}
        />
      )}
      {state === 'ready' && shop && !isLp && (
        <div>
          <p style={{ margin: 0 }}>
            <a
              href={`/e/${eventId}`}
              style={{ fontSize: 13.5, fontWeight: 700, color: '#6d28d9' }}
            >
              ← {uiText(locale, 'backToShopList')}
            </a>
          </p>
          <article
            style={{
              backgroundColor: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: 18,
              overflow: 'hidden',
              marginTop: 14,
            }}
          >
            {shopMainVisualUrl(shop.profile) && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={shopMainVisualUrl(shop.profile) ?? ''}
                alt={shop.profile.displayName}
                style={{
                  width: '100%',
                  maxHeight: 320,
                  objectFit: 'cover',
                  display: 'block',
                }}
              />
            )}
            <div style={{ padding: '18px 18px 20px' }}>
              <h1 style={{ fontSize: 21, fontWeight: 800, margin: 0 }}>
                {shop.profile.displayName}
              </h1>
              {shop.profile.menuName && (
                <p
                  style={{
                    fontSize: 15,
                    fontWeight: 700,
                    margin: '10px 0 0',
                  }}
                >
                  {shop.profile.menuName}
                </p>
              )}
              {shop.profile.menuDescription && (
                <p style={{ fontSize: 14, lineHeight: 1.7, margin: '6px 0 0' }}>
                  {shop.profile.menuDescription}
                </p>
              )}
              {shop.profile.description && (
                <p
                  style={{
                    fontSize: 15,
                    lineHeight: 1.8,
                    margin: '12px 0 0',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {shop.profile.description}
                </p>
              )}
              {shop.profile.hoursText && (
                <p style={{ fontSize: 14, margin: '12px 0 0' }}>
                  {uiText(locale, 'lpHours')}: {shop.profile.hoursText}
                </p>
              )}
              {shop.profile.address && (
                <p style={{ fontSize: 14, margin: '6px 0 0' }}>
                  {uiText(locale, 'lpLocation')}: {shop.profile.address}
                </p>
              )}
              {shop.profile.links.map((link, index) => (
                <p key={index} style={{ margin: '10px 0 0' }}>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    style={{ fontSize: 14, fontWeight: 700, color: '#6d28d9' }}
                  >
                    {link.label}
                  </a>
                </p>
              ))}
              {coupons.length > 0 && (
                <p style={{ margin: '16px 0 0' }}>
                  <a
                    href={`/e/${eventId}`}
                    style={{
                      display: 'inline-block',
                      backgroundColor: '#ff4500',
                      color: '#ffffff',
                      fontSize: 14,
                      fontWeight: 800,
                      borderRadius: 12,
                      padding: '10px 18px',
                      textDecoration: 'none',
                    }}
                  >
                    {uiText(locale, 'lpCouponUse')}
                  </a>
                </p>
              )}
            </div>
          </article>
        </div>
      )}
      <PoweredByFooter />
    </main>
  );
}
