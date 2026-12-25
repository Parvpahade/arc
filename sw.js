// Arc's offline worker. The build fills in the file list. A new version waits until the person taps Update.
const ID = '35e4a4826c69', BUILD = '2026-12-25 17:00', FILES = ["assets/excel-CeL9Dv7O.js","assets/excel.worker-BxLSBTbw.js","assets/gemini-CUjFXIuP.js","assets/index-BiUIYiVk.css","assets/index-ClVGO1hW.js","assets/pdf-Dtn7RWci.js","assets/pdf.worker.min-B5Yc7dP4.mjs","assets/pdf.worker.min-KjUCs6t_.js","icons/icon-180.png","icons/icon-192.png","icons/icon-48.png","icons/icon-512.png","icons/maskable-512.png","licenses.txt","manifest.webmanifest"];
const CACHE = 'arc-' + ID;
self.addEventListener('install', (e) => e.waitUntil((async () => {
  const c = await caches.open(CACHE); const fresh = (u) => new Request(u, { cache: 'reload' });
  const page = await fetch(fresh('./')); const html = await page.clone().text();
  // Right after publishing, a server can still hand out the old page. Then this version is not installed yet and is tried again later.
  if (!page.ok || !html.includes(BUILD)) throw new Error('The new page is not ready yet');
  await c.addAll(FILES.map(fresh)); await c.put('./', new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
})()));
self.addEventListener('activate', (e) => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('arc-') && k !== CACHE) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); const home = new URL('./', self.location.href);
  if (e.request.method !== 'GET' || u.origin !== home.origin || !u.pathname.startsWith(home.pathname) || /\.(?:ics|shortcut)$/.test(u.pathname)) return;
  const isPage = e.request.mode === 'navigate' && (u.pathname === home.pathname || u.pathname === home.pathname + 'index.html');
  e.respondWith((async () => { const c = await caches.open(CACHE); return (await c.match(isPage ? './' : e.request, { ignoreSearch: isPage, ignoreVary: true })) ?? fetch(e.request); })());
});
