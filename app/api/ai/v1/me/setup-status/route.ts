// app/api/ai/v1/me/setup-status/route.ts
// 参加店・協賛の自分専用キー: セットアップ状況（読み取り専用）。
// 管理人の setup-status と同じ形（items / next / progress / summary）で、
// 自分のページの未完了項目を返す。連携URLの続きパス
// {連携URL}/setup-status（および /me/setup-status）も中継でここへ届く。
import { exhibitorSetupStatusResponse } from '@/lib/exhibitor-ai-setup-status';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return exhibitorSetupStatusResponse(request);
}
