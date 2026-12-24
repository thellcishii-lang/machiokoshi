// app/api/ai/v1/me/summary/route.ts
// 参加店・協賛の自分専用キー: 現状まとめ（読み取り専用）。
// setup-status と同じ応答（所属・プロフィール要約・未完了項目）。
// 連携URLの続きパス {連携URL}/summary も中継でここへ届く。
import { exhibitorSetupStatusResponse } from '@/lib/exhibitor-ai-setup-status';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return exhibitorSetupStatusResponse(request);
}
