/* 삼국지 III 리메이크 — 오프라인 우선 Service Worker (상대 경로: /rtk3/ 하위 경로 지원) */
const VERSION = 'v1.1.0';
const CACHE = 'rtk3-remake-' + VERSION;
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './js/data.js',
  './js/core.js',
  './js/battle-core.js',
  './js/audio.js',
  './js/battle-ui.js',
  './js/app.js',
  './assets/map-china.jpg',
  './assets/caocao.jpg',
  './assets/liubei.jpg',
  './assets/sunce.jpg',
  './assets/lvbu.jpg',
  './assets/yuanshao.jpg',
  './assets/guanyu.jpg',
  './assets/zhangfei.jpg',
  './assets/zhouyu.jpg',
  './assets/zhaoyun.jpg',
  './assets/xunyu.jpg',
  './assets/xiahoudun.jpg',
  './assets/xiahouyuan.jpg',
  './assets/xuchu.jpg',
  './assets/zhangliao.jpg',
  './assets/dianwei.jpg',
  './assets/machao.jpg',
  './assets/huangzhong.jpg',
  './assets/taishici.jpg',
  './assets/yanliang.jpg',
  './assets/wenchou.jpg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 페이지 이동 요청: 오프라인에서도 index.html 반환
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then((cached) => cached || fetch(req).catch(() => caches.match('./')))
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok && url.origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match('./index.html'));
    })
  );
});
