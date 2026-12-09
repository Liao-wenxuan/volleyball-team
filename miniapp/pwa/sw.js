/* 队员端 PWA Service Worker。
 *
 * 独立部署在 player.bscjs.top，作用域是根（/）——这是这个站点的唯一 SW，
 * 不存在和教练端抢缓存的问题（不同域名，浏览器按 origin 隔离 SW 和 CacheStorage）。
 *
 * 策略：
 * - 页面导航：网络优先，断网回缓存的 index.html
 * - 同源静态资源：网络优先，失败回缓存
 * - /api/*：不缓存，请假和通知必须实时
 *
 * 改前端后必须 bump VERSION，否则用户一直拿旧壳。
 */
const VERSION = 'p11';
const CACHE = `vb-player-${VERSION}`;
const SHELL = ['/', '/index.html', '/assets/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('vb-player-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // 数据实时性优先，永不缓存
  if (e.request.method !== 'GET') return;

  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request)
        .then((r) => {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put('/index.html', copy));
          return r;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok && r.type === 'basic') {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return r;
      })
      .catch(() => caches.match(e.request))
  );
});
