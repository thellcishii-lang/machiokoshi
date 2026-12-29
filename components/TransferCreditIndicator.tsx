// components/TransferCreditIndicator.tsx
// 管理画面ダッシュボードの転送クレジット（TC）インジケーター。
// 50%超で黄色、75%超で赤、100%で「転送停止中」を出す。
// 購入導線は TC_PURCHASE_URL 設定時のみボタンになる
// （100万TC = ¥2,500/月のサブスク想定。リンク未設定は要確認表示）。
'use client';

import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import type { TransferCreditStatus } from '@/lib/transfer-credit';

const LEVEL_COLORS: Record<TransferCreditStatus['level'], string> = {
  ok: '#B07B45',
  yellow: '#EAB308',
  red: '#DC2626',
  blocked: '#DC2626',
};

export function TransferCreditIndicator({
  eventId,
  user,
}: {
  eventId: string;
  user: User;
}) {
  const [status, setStatus] = useState<TransferCreditStatus | null>(null);
  const [purchaseUrl, setPurchaseUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const idToken = await user.getIdToken();
        const res = await fetch(`/api/events/${eventId}/transfer-credit`, {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled || !res.ok) return;
        setStatus(data.transferCredit ?? null);
        setPurchaseUrl(data.purchaseUrl ?? null);
      } catch {
        // インジケーターが出ないだけ（ダッシュボードは止めない）
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [eventId, user]);

  if (!status) return null;
  const color = LEVEL_COLORS[status.level];
  return (
    <div style={{ marginTop: 18 }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: 8,
          fontSize: 14,
          color: '#475569',
          flexWrap: 'wrap',
        }}
      >
        <span style={{ fontWeight: 600 }}>
          転送クレジット
          {status.blocked && (
            <span style={{ color: '#DC2626', fontWeight: 800 }}>
              {' '}— 上限到達・お客さんへの転送停止中
            </span>
          )}
        </span>
        <span>
          {status.usedTc.toLocaleString('ja-JP')} /{' '}
          {status.allowanceTc.toLocaleString('ja-JP')} 転送クレジット（{status.percent}%）
        </span>
      </div>
      <div
        style={{
          height: 8,
          borderRadius: 999,
          backgroundColor: '#F3E8D2',
          overflow: 'hidden',
          marginTop: 8,
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${status.percent}%`,
            backgroundColor: color,
            borderRadius: 999,
          }}
        />
      </div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
          marginTop: 8,
          fontSize: 12.5,
          color: '#64748b',
          flexWrap: 'wrap',
        }}
      >
        <span>
          基本{status.includedPacks}パック＋購入{status.purchasedPacks}パック
          （1パック = {status.tcPerPack.toLocaleString('ja-JP')} 転送クレジット / ¥
          {status.priceYenPerPack.toLocaleString('ja-JP')}・月
          {status.scope === 'contract'
            ? `、${status.pooledProjectLimit}プロジェクトで共有`
            : ''}
          {status.periodEnd ? `、${status.periodEnd}にリセット` : ''}）
        </span>
        {purchaseUrl ? (
          <a
            href={purchaseUrl}
            target="_blank"
            rel="noreferrer"
            style={{ fontWeight: 700, color: '#8B5E34' }}
          >
            転送クレジットを追加購入（途中は日割り・枠は即時満額）→
          </a>
        ) : (
          <span>購入リンク未設定（要確認）</span>
        )}
      </div>
      <div
        style={{
          marginTop: 10,
          padding: '10px 12px',
          borderRadius: 10,
          backgroundColor: '#FFFBF2',
          border: '1px solid #F3E8D2',
          fontSize: 12.5,
          lineHeight: 1.7,
          color: '#64748b',
        }}
      >
        <div style={{ fontWeight: 700, color: '#475569' }}>
          転送クレジットとは
        </div>
        <div>
          お客さんが画面を操作するたび、データの転送料金が少しずつ発生します。
          これを想定される最大まで月額に含めると、基本月額が高くなってしまいます。
          そのため基本月額はできるだけ低くし、実際に使う分だけ
          転送クレジットを追加できる形にしています。
        </div>
        <div>
          目安として、1,000人が1日で全員クーポンを取得しても、
          消費は約2,000転送クレジット（基本枠100万の0.2%）です。
          表示する内容や画像の量によって変わります。
        </div>
      </div>
    </div>
  );
}
