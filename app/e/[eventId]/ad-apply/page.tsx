'use client';

// app/e/[eventId]/ad-apply/page.tsx
// Push-taro 町おこし の広告 自己申込ページ（公開）。
// 外部の事業者が自分で申し込み、プロジェクトの広告料金を管理人
// 自身の Stripe で払うと、広告編集画面へのログイン情報がメールで
// 届く。広告の掲載は、ログイン後に内容を申請し管理人の承認を経る。
// 実体は components/ApplicationForm.tsx（参加店登録と共通）。
import { useParams } from 'next/navigation';
import ApplicationForm from '@/components/ApplicationForm';
import { GaEventOnMount } from '@/components/GaEventOnMount';
import { MEASUREMENT_EVENTS } from '@/lib/measurement-guide';

export default function AdApplyPage() {
  const params = useParams<{ eventId: string }>();
  return (
    <>
      <GaEventOnMount name={MEASUREMENT_EVENTS.applyOpen} />
      <ApplicationForm eventId={params.eventId} flow="ad" />
    </>
  );
}
