// Bibliotecario service worker: makes the web installable (iPhone / Android) without caching app code
// (the app always loads fresh from the network; data is private and lives in Firestore).
// Offline, a navigation gets a short notice instead of the browser's error page.
// Same colors as styles.css / light.css (this page is served by the worker, outside the app's stylesheets) and it follows the system theme.
// The English edition registers it as /sw.js?lang=en (app.js, CONFIG.lang): the offline notice then speaks English.
const EN = new URL(self.location.href).searchParams.get('lang') === 'en';
const OFFLINE = `<!doctype html><html lang="${EN ? 'en' : 'es'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><title>Bibliotecario</title>
<style>
body{background:#0b0c10;color:#eceef4;font:1.0625rem/1.4 -apple-system,BlinkMacSystemFont,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:1rem}
span{color:#b7bccb}
@media (prefers-color-scheme:light){body{background:#f2f3f6;color:#171b28}span{color:#434a5e}}
</style>
<body><p>${EN ? 'Offline.<br><span>Bibliotecario needs the internet. Try again in a moment.</span>' : 'Sin conexión.<br><span>El Bibliotecario necesita internet. Vuelve a intentar en un momento.</span>'}</p></body></html>`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return; // everything else goes straight to the network
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
