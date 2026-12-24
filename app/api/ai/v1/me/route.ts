// app/api/ai/v1/me/route.ts
// 参加店・協賛の自分専用キー: キーだけで自分の所属を返す発見入口。
// キーが指す本人（プロジェクト・種類・名前）と、そのキーでできる
// ことの範囲だけを返す。他店やプロジェクト設定は一切出さない。
// セットアップ状況・現状まとめは /me/setup-status・/me/summary。
import { NextResponse } from 'next/server';
import { requireExhibitorAiKey } from '@/lib/event-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const guard = await requireExhibitorAiKey(request);
  if ('error' in guard) return guard.error;
  const { exhibitor, event } = guard;
  return NextResponse.json({
    event: { id: guard.eventId, name: event.name },
    exhibitor: {
      id: exhibitor.id,
      kind: exhibitor.kind,
      name: exhibitor.name,
      // ページの形（ベーシック／LP風）。参加店・協賛とも返す
      // （本人の選択が正本。LP風の必須不足は profile の lpMissing）。
      pageStyle: exhibitor.pageStyle,
    },
    // このキーでできること（自分のレコードだけ）。
    // 自店クーポンの作成・編集・削除もこのキーで扱う（参加店のみ。
    // 投稿方式の判定は店舗専用ページと同じ lib の判定を通す）。
    scope:
      exhibitor.kind === 'advertiser'
        ? ['setupStatus', 'advertiserPage', 'pageStyle', 'lpPage', 'adDraft']
        : ['setupStatus', 'shopProfile', 'pageStyle', 'lpPage', 'coupons'],
  });
}
