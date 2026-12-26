/* =========================================================
   sw.js — Service Worker สำหรับใช้งานแบบ Offline (PWA)
   Network-First สำหรับไฟล์แอป + Cache-First สำหรับไอคอนและ CDN
   ========================================================= */

const CACHE_NAME = 'han-spending-v16';
const APP_SHELL = [
    './',
    './index.html',
    './styles.css',
    './db.js',
    './reports.js',
    './records.js',
    './manifest.json',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/apple-touch-icon.png',
    './icons/favicon-32.png'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(APP_SHELL))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys
                    .filter((key) => key !== CACHE_NAME)
                    .map((oldKey) => caches.delete(oldKey))
            )
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);

    // ห้ามแคชคำขอไป Gemini API
    if (url.hostname.includes('generativelanguage.googleapis.com')) {
        return;
    }

    // Cache-First สำหรับไอคอน, ฟอนต์ และ Chart.js CDN
    const isStaticAsset =
        url.pathname.includes('/icons/') ||
        url.hostname.includes('fonts.googleapis.com') ||
        url.hostname.includes('fonts.gstatic.com') ||
        url.hostname.includes('cdn.jsdelivr.net');

    if (isStaticAsset) {
        event.respondWith(
            caches.match(req).then((cached) => {
                if (cached) return cached;
                return fetch(req).then((res) => {
                    if (res && res.status === 200) {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
                    }
                    return res;
                }).catch(() => cached);
            })
        );
        return;
    }

    // Network-First สำหรับไฟล์แอป (HTML/CSS/JS/manifest) เพื่อให้ได้เวอร์ชันล่าสุดเสมอเมื่อมีเน็ต และเปิดได้ตอน Offline
    event.respondWith(
        fetch(req)
            .then((res) => {
                if (res && res.status === 200) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
                }
                return res;
            })
            .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
    );
});
