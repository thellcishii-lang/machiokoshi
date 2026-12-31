// app/api/events/[eventId]/public/route.ts
// 来場者向けの公開情報。登録前の来場者が見るため認証なしで返すが、
//返すのは表示に必要な最小項目だけ（所有者uidなどは出さない）。
import { NextResponse } from 'next/server';
import { getEvent } from '@/lib/event-store';
import { getEventSmsAuthEnabled } from '@/lib/event-member-auth';
import { listSitePages } from '@/lib/event-site-pages';
import { buildSiteLegal } from '@/lib/event-site-legal';
import { buildSiteSeo } from '@/lib/event-site-seo';
import { appChatVisible, siteChatVisible } from '@/lib/event-site';
import {
  MAX_PUBLIC_OPEN_CHAT_MESSAGES,
  SITE_OPEN_ROOM_ID,
} from '@/lib/event-chat';
import { listOpenChatMessages } from '@/lib/event-chat-store';
import {
  mergeDraftOverEvent,
  resolvePreviewDraft,
} from '@/lib/site-preview';
import { rewriteStorageUrls, TC_PUBLIC_CACHE_CONTROL } from '@/lib/transfer-credit';
import { meterTransferCreditResponse } from '@/lib/transfer-credit-store';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;
  const productionEvent = await getEvent(eventId);
  if (!productionEvent) {
    return NextResponse.json({ error: 'イベントが見つかりません' }, { status: 404 });
  }
  // プレビュー編集（下書き）: ?preview=<token> が有効なときだけ、
  // 下書きを表示設定に重ねて返し event.preview=true を付ける。
  // トークンが無効・期限切れ・下書きが無いときはエラーにせず、
  // 本番の内容をそのまま返す（本家は preview の有無で表示を切り替える。
  // ページ移動時のトークン引き継ぎは本家が Referer から行う）。
  const previewToken = new URL(request.url).searchParams.get('preview');
  const draft = previewToken
    ? await resolvePreviewDraft(eventId, previewToken)
    : null;
  const event = draft
    ? mergeDraftOverEvent(productionEvent, draft)
    : productionEvent;
  // 登録の本人確認方式（契約のデータ上のスイッチ）。来場者画面は
  // これで電話入力フローと端末認証フローを出し分ける。画面に
  // 切り替え UI は無く、契約レコードの値がそのまま効く。
  const smsAuthEnabled = await getEventSmsAuthEnabled(event);
  // 説明ページ（ルールページ等）は公開済みのものだけを、タグ表示の
  // 可否つきで返す。本文は /api/events/{eventId}/site/pages/{pageId} で返す。
  const sitePages = await listSitePages(eventId, { publishedOnly: true });
  // オープンチャット枠（特設サイトのトップ表示用）。サイト全体
  // ルーム（'site'）の発言だけを出す。参加店ルームの発言は混ぜない。
  // 有効判定はアプリ側ルームの利用可否（マスター＋オープンチャット）
  // に、特設サイトの表示トグル（displaySite）を重ねたもの:
  // サイトに出さない設定なら発言そのものを公開データに載せない。
  const chat = event.chat;
  const openChatEnabled =
    chat.enabled && chat.displaySite && chat.openEnabled;
  const openChatMessages = openChatEnabled
    ? await listOpenChatMessages(eventId, SITE_OPEN_ROOM_ID, {
        limit: MAX_PUBLIC_OPEN_CHAT_MESSAGES,
      })
    : [];
  // 主催者ページ（特設サイト左カラム「主催者」）の表示データ。
  // 名前・紹介文・連絡先は特設サイト編集の「主催者ページ」で設定する
  // 項目、ひとこととアイコンはチャット設定の既存項目
  // （chat.organizerComment / chat.organizerIconUrl）をそのまま出す。
  // 未設定は '' / null で、表示側（本家）は空の行を出さない想定。
  const organizer = {
    name: event.organizerName,
    profile: event.organizerProfile,
    contact: event.organizerContact,
    comment: chat.organizerComment,
    iconUrl: chat.organizerIconUrl,
  };
  const response = NextResponse.json(rewriteStorageUrls({
    // 本家との契約（payload トップレベルの organizer）。event.organizer
    // と同じ値を両方に出す（既存項目はすべて event 配下のため）。
    organizer,
    event: {
      // プレビュー下書きを表示しているときだけ true（本番表示では出さない）
      ...(draft ? { preview: true } : {}),
      name: event.name,
      startDate: event.startDate,
      endDate: event.endDate,
      status: event.status,
      resetMode: event.resetMode,
      defaultLocale: event.defaultLocale,
      smsAuthEnabled,
      // 入場用QRの取り込みが有効かどうか（来場者画面の表示制御に使う）
      admissionQrEnabled: event.admissionQrEnabled,
      // スタンプ達成特典の種類と内容（特設サイトの達成特典の表示に使う。
      // 未設定のプロジェクトでは 'free-dish' / '' になる）
      stampRewardType: event.stampRewardType,
      stampBenefitText: event.stampBenefitText,
      // レビューの項目別評価の項目（来場者画面の書き込みフォームに使う。
      // 未設定のプロジェクトでは既定の4項目（味・接客・雰囲気・盛り付け）になる）
      reviewCategories: event.reviewCategories,
      // 主催者リンク（最大3件、タイトル付きで来場者画面に表示する）
      links: event.links,
      // お客さんトップの表示名（未設定は null で、来場者画面は
      // プロジェクト名に倒す。帯が空になることはない）
      bandDisplayName: event.bandDisplayName,
      // ホーム画面アイコンの画像URL（未設定は null で既定アイコン。
      // 来場者画面の apple-touch-icon 差し替えに使う）
      appIconUrl: event.appIconUrl,
      // 特設サイト（本家）の表示内容。読み取り時に正規化済みの値を返す
      // （未設定のプロジェクトでは '' / null / [] になる）
      siteDescription: event.siteDescription,
      // ご当地グルメの定義（未設定は空文字）
      gourmetDefinition: event.gourmetDefinition,
      // 主催者ページの表示データ（トップレベルの organizer と同じ値）
      organizer,
      heroImageUrl: event.heroImageUrl,
      // トップ画像の見せ方と画像（スクラブ用。未設定のプロジェクトでは
      // { mode: 'single', images: [] } になり、表示側は heroImageUrl に倒す）
      topVisual: event.topVisual,
      // ヘッダーに表示する正方形アイコン（未設定は null）
      siteIconUrl: event.siteIconUrl,
      // テーマカラー（#rrggbb、未設定は null で表示側の既定色）
      themeColor: event.themeColor,
      // エリア別の色（ベースカラーのみ。未設定は null で全エリア既定。
      // 文字色・濃淡は表示側がベースカラーから計算する）。
      // colorRequest（AIへの伝言）は公開しない。
      colors: event.colors,
      siteNotes: event.siteNotes,
      // トップの説明エリアに出すブロック列（リンクブロックを含む。
      // 未設定のプロジェクトでは空配列で、トップは従来表示のまま）
      topBlocks: event.topBlocks,
      // 説明ページの一覧（公開済みのみ）。showTag が true のページは
      // 特設サイトのトップにタグ（リンク）が出る
      sitePages: sitePages.map((page) => ({
        id: page.id,
        title: page.title,
        showTag: page.showTag,
      })),
      // トップ掲載（先頭5枠）課金の設定。本家は enabled が false の間は
      // 各店の topFeatured を無視し、true の間は優先表示に使う。
      // 料金は店舗ページの申込表示にも使う（未設定は null）。
      // 料金 0 は無料: topFeatured は参加表明ベースで算出済みのため、
      // 本家は従来どおり topFeatured だけを見ればよい。
      topPlacementEnabled: event.topPlacementEnabled,
      topPlacementPrice: event.topPlacementPrice,
      // 毎日ログインボーナスの設定（特設サイトの案内表示に使う。
      // 未設定のプロジェクトでは false / 7 になる）
      loginBonusEnabled: event.loginBonusEnabled,
      loginBonusDays: event.loginBonusDays,
      // ガチャが有効かどうか（お客さん画面のタイル表示制御に使う。
      // 等位・確率は出さない）
      gachaEnabled: event.gachaEnabled,
      // 特設サイトの広告ページの設定。広告そのものは
      // /api/events/{eventId}/ads/public が返す（枠数まで・承認順）。
      // 料金 0 は無料（承認だけで掲載される。未設定は null）。
      adsEnabled: event.adsEnabled,
      adsSlots: event.adsSlots,
      adsPrice: event.adsPrice,
      // 公開の広告申込フォームを出すかどうか。特設サイト（本家）は
      // これが true の間だけ「広告掲載について」ボタンを出す
      // （申込先は /e/{eventId}/ad-apply）。
      adsApplicationEnabled: event.adsApplicationEnabled,
      // 法務ページ（利用規約・プライバシーポリシー・FAQ・特商法表記）。
      // 管理人が保存した値だけを出し、未設定（null）の項目は本家が
      // デフォルトで表示する（null = 本家デフォルトを使う、が契約。
      // 特商法は管理人名義で、必須項目が揃った値だけが保存されている）
      siteLegal: buildSiteLegal(event),
      // SEO 設定（タイトル・説明文・キーワード）。管理人が保存した
      // 生の値をそのまま出し、未設定（null）の項目は表示側（本家）が
      // 自動生成の文面に倒す（null = 自動生成を使う、が契約）
      siteSeo: buildSiteSeo(event),
      // GA4 測定 ID（管理人が設定した値。未設定は null = 計測しない。
      // 特設サイト側で同じ ID のタグを出すための契約。お客さん画面側は
      // 町おこし自身がタグを出す）
      gaMeasurementId: event.gaMeasurementId ?? null,
      googleSiteVerification: event.googleSiteVerification ?? null,
      // チャットの出し方（マスター・表示・機能オンオフ）。
      // お客さんアプリは visible（アプリ表示）の間だけチャット
      // タイルとフローティングボタンを出し、特設サイト（本家）は
      // siteVisible の間だけチャットの入口を出す。会話の取得・投稿は
      // /api/events/{eventId}/chat 配下で行う。
      chat: {
        visible: appChatVisible(chat),
        siteVisible: siteChatVisible(chat),
        enabled: chat.enabled,
        displayApp: chat.displayApp,
        displaySite: chat.displaySite,
        inquiryEnabled: chat.inquiryEnabled,
        openEnabled: chat.openEnabled,
        shopMode: chat.shopMode,
        shopOpenEnabled: chat.shopOpenEnabled,
        organizerShopEnabled: chat.organizerShopEnabled,
      },
      // オープンチャット枠の表示データ（特設サイトのトップ表示用）。
      // - enabled: サイト全体のオープンチャットをサイトに出せるか
      //   （チャットのマスター＋特設サイト表示＋オープンチャット機能）。
      // - messages: サイト全体ルームの発言（非表示を除く・新しい順・
      //   最大50件）。name は投稿時の表示名（空なら本家側が
      //   「お客さん」に倒す）。発言の画像はアプリ側では imageUrl
      //   （単一）で持つため、公開契約の photoUrls（配列）には
      //   その1枚を詰める。画像の無い発言は空配列。
      //   memberId など身元に繋がる項目は出さない。
      //   enabled が false のときは空配列で、発言は取得もしない。
      openChat: {
        enabled: openChatEnabled,
        messages: openChatMessages.map((message) => ({
          id: message.id,
          name: message.name,
          // 投稿者のチャットアイコン（公開表示用に本人が設定した画像）
          posterIconUrl: message.posterIconUrl,
          text: message.text,
          // 投稿時に保存された言語別翻訳（本家側が閲覧者の言語で出すため）
          translations: message.translations,
          photoUrls: message.imageUrl ? [message.imageUrl] : [],
          createdAt: message.createdAt,
        })),
      },
    },
  }, new URL(request.url).origin, eventId));
  // 低転送: 公開データは CDN／端末キャッシュに寄せる
  // （プレビュー下書き表示のときだけキャッシュしない）。
  response.headers.set(
    'Cache-Control',
    draft ? 'no-store' : TC_PUBLIC_CACHE_CONTROL,
  );
  return meterTransferCreditResponse(eventId, 'public', response);
}

