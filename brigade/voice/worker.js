// The worker of the Incantation page on this computer (incantation C174, ADR 0102). The browser keeps it for as long as it
// keeps a sign-in, so that the installed app's icon opens a page of ours while the Brigade service is not running. It answers a
// page load, and only when the network has failed. It passes on every other request untouched, and keeps no answer.
//
// ./page.ts puts `NO_ANSWER` before it: that page and its policy, which only a header can hold whole.
addEventListener('install', () => skipWaiting());
addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => new Response(NO_ANSWER.html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': NO_ANSWER.policy, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  })));
});
