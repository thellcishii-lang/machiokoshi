import { NextResponse } from 'next/server';

export async function GET() {
  const swCode = `
importScripts('https://www.gstatic.com/firebasejs/9.23.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/9.23.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "${process.env.NEXT_PUBLIC_FIREBASE_API_KEY}",
  authDomain: "${process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN}",
  projectId: "${process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID}",
  storageBucket: "${process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET}",
  messagingSenderId: "${process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID}",
  appId: "${process.env.NEXT_PUBLIC_FIREBASE_APP_ID}"
});

const messaging = firebase.messaging();

// 💾 IndexedDB への履歴保存処理（最大30件管理）
function saveNotificationToDB(data) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('PushTaroDB', 3);

    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      const upgradeTransaction = e.target.transaction;
      if (!db.objectStoreNames.contains('notifications')) {
        const store = db.createObjectStore('notifications', { keyPath: 'id', autoIncrement: true });
        store.createIndex('timestamp', 'timestamp', { unique: false });
      }
      if (!db.objectStoreNames.contains('history')) {
        const history = db.createObjectStore('history', { keyPath: 'id', autoIncrement: true });
        history.createIndex('sentAt', 'sentAt', { unique: false });
      } else if (!upgradeTransaction.objectStore('history').indexNames.contains('sentAt')) {
        upgradeTransaction.objectStore('history').createIndex('sentAt', 'sentAt', { unique: false });
      }
    };

    request.onerror = () => reject(request.error);
    request.onsuccess = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('notifications')) {
        db.close();
        resolve();
        return;
      }
      const tx = db.transaction('notifications', 'readwrite');
      const store = tx.objectStore('notifications');
      store.add({
        title: data.title,
        body: data.body,
        icon: data.icon,
        url: data.url,
        timestamp: Date.now()
      });
      const getAllReq = store.index('timestamp').getAll();
      getAllReq.onsuccess = () => {
        const items = getAllReq.result;
        if (items.length > 30) {
          items.sort((a, b) => a.timestamp - b.timestamp);
          for (let i = 0; i < items.length - 30; i++) store.delete(items[i].id);
        }
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}

// 🔔 バックグラウンド通知受信処理（iOS / Android / PC 対応）
messaging.onBackgroundMessage(async (payload) => {
  console.log('[SW] Push received:', payload);

  const title = payload.data?.title || payload.notification?.title || '新着通知';
  const body = payload.data?.body || payload.notification?.body || '';
  const icon = payload.data?.icon || payload.notification?.icon || '/icon-192x192.png';
  const rawLinkUrl = payload.data?.url || payload.data?.linkUrl || '/';
  const linkUrl = new URL(rawLinkUrl, self.location.origin).toString();
  const image = payload.data?.image || payload.notification?.image || '';
  const shopId = payload.data?.shopId || 'default';
  const notificationId = payload.data?.notificationId || '';
  const openToken = payload.data?.openToken || '';
  const openReceiptId = crypto.randomUUID();

  // 1. IndexedDB へ履歴保存（表示を止めないよう、失敗・遅延でも
  //    次へ進む。履歴より通知表示が先）
  const historySaved = saveNotificationToDB({
    title,
    body,
    icon,
    url: linkUrl,
  }).catch(() => undefined);

  // 2. OS別ポップアップ表示オプションの構築
  const options = {
    body: body,
    icon: icon,
    badge: icon,
    ...(image ? { image } : {}),
    tag: shopId,
    renotify: true,
    data: { url: linkUrl, notificationId, openToken, openReceiptId },
    vibrate: [200, 100, 200],
    silent: false,
    requireInteraction: true
  };

  await self.registration.showNotification(title, options);
  await historySaved;

  if (notificationId && openToken && openReceiptId) {
    await fetch(new URL('/api/notification-open', self.location.origin), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notificationId, openToken, openReceiptId, eventType: 'delivered' }),
    }).catch(() => undefined);
  }
});


// 🖼 画像・PDF の計測振り替え: Storage の公開 URL 直接読みは
// 転送量を数えられないため、プロジェクトの media 配信口へ振り替える。
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  let path = null;
  if (url.hostname === 'storage.googleapis.com') {
    const m = url.pathname.match(/^\/[^/]+\/((?:events|organizers)\/.+)$/);
    if (m) path = m[1];
  } else if (url.hostname === 'firebasestorage.googleapis.com') {
    const m = url.pathname.match(/^\/v0\/b\/[^/]+\/o\/(.+)$/);
    if (m) {
      try { path = decodeURIComponent(m[1]); } catch { path = null; }
      if (path && !/^(events|organizers)\//.test(path)) path = null;
    }
  }
  if (!path) return;
  const ev = path.match(/^(?:events|organizers\/[^/]+\/events)\/([^/]+)\//);
  if (!ev) return;
  const mediaUrl = new URL(
    '/api/events/' + ev[1] + '/media/' + path,
    self.location.origin,
  );
  event.respondWith(fetch(mediaUrl.toString(), { headers: event.request.headers }));
});

// 💾 低転送キャッシュ（TC）: 公開データは端末に置き、6時間は
// ネットワークに出ない。TC上限で転送が止まってもキャッシュで開く。
// 対象は認証なしの公開 GET だけ（個人データはキャッシュしない）。
const TC_CACHE = 'tc-public-v1';
const TC_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const TC_PUBLIC_PATH = /^\/api\/events\/[^/]+\/(public|coupons\/public|shops\/public|ads\/public|advertisers\/public|info-pdfs\/public)$/;
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    !TC_PUBLIC_PATH.test(url.pathname) ||
    url.searchParams.has('preview')
  ) {
    return;
  }
  event.respondWith(
    (async () => {
      const cache = await caches.open(TC_CACHE);
      const cached = await cache.match(event.request);
      if (cached) {
        const at = Number(cached.headers.get('x-tc-cached-at') || 0);
        if (Date.now() - at < TC_CACHE_TTL_MS) return cached;
      }
      try {
        const res = await fetch(event.request);
        if (res.ok) {
          const headers = new Headers(res.headers);
          headers.set('x-tc-cached-at', String(Date.now()));
          const body = await res.clone().arrayBuffer();
          await cache.put(
            event.request,
            new Response(body, { status: res.status, headers }),
          );
        }
        return res;
      } catch (err) {
        if (cached) return cached;
        throw err;
      }
    })(),
  );
});

// 📱 通知タップ時の画面遷移処理
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const urlToOpen = new URL(event.notification.data?.url || '/', self.location.origin).toString();
  const notificationId = event.notification.data?.notificationId;
  const openToken = event.notification.data?.openToken;
  const openReceiptId = event.notification.data?.openReceiptId;

  event.waitUntil(
    Promise.all([
      notificationId && openToken && openReceiptId ? fetch(new URL('/api/notification-open', self.location.origin), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notificationId, openToken, openReceiptId, eventType: 'opened' }),
      }).catch(() => undefined) : Promise.resolve(),
      clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      const sameOriginClient = windowClients.find((client) => {
        try {
          return new URL(client.url).origin === new URL(urlToOpen).origin;
        } catch {
          return false;
        }
      });
      if (sameOriginClient) {
        if ('navigate' in sameOriginClient) {
          return sameOriginClient.navigate(urlToOpen).then((client) => client?.focus());
        }
        return sameOriginClient.focus();
      }
      if (clients.openWindow) {
        return clients.openWindow(urlToOpen);
      }
      }),
    ])
  );
});
`;

  return new NextResponse(swCode, {
    headers: {
      'Content-Type': 'application/javascript',
      'Service-Worker-Allowed': '/',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    },
  });
}
