// lib/exhibitor-session-uid.ts
// 参加店セッション（カスタムトークン）の合成 uid の組み立てと分解。
//
// uid は `exhibitor:{eventId}:{exhibitorId}` で、そのプロジェクト配下だけを
// 指す一時的な ID（Auth のアカウントではない）。サーバー側
// （lib/exhibitor-access.ts が発行し、lib/event-auth.ts が検証する）と
// クライアント側（消込画面・店舗ページが「今のセッションはどの
// プロジェクトの参加店か」を判定する）で同じ形式を共有するための置き場所。
// サーバー専用コード（firebase-admin 等）は含めない。
//
// Firebase Auth のセッションはオリジンに1つだけなので、別プロジェクトの
// 参加店セッションが生きていると、そのままでは今のプロジェクトの参加店
// として認められない。画面側はこの分解を使って「別プロジェクトの
// セッション保持中」を検出し、今のプロジェクトのログイン導線を出す
// （セッションの正本は常にサーバーのクレーム検証）。

/** 参加店セッションの合成 uid を組み立てる。 */
export function exhibitorSessionUid(
  eventId: string,
  exhibitorId: string,
): string {
  return `exhibitor:${eventId}:${exhibitorId}`;
}

export interface ExhibitorSessionRef {
  eventId: string;
  exhibitorId: string;
}

/**
 * 合成 uid を所属（プロジェクト・参加店）に分解する。
 * 参加店セッションでない uid（管理人・来場者など）は null。
 */
export function parseExhibitorSessionUid(
  uid: string | null | undefined,
): ExhibitorSessionRef | null {
  if (!uid) return null;
  const parts = uid.split(':');
  if (parts.length !== 3 || parts[0] !== 'exhibitor') return null;
  if (!parts[1] || !parts[2]) return null;
  return { eventId: parts[1], exhibitorId: parts[2] };
}

/** その uid が、指定プロジェクトの参加店セッションかどうか。 */
export function isExhibitorSessionForEvent(
  uid: string | null | undefined,
  eventId: string,
): boolean {
  const ref = parseExhibitorSessionUid(uid);
  return ref !== null && ref.eventId === eventId;
}
