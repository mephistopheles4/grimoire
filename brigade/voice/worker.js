// The worker of the Incantation page and of the Brigade page on this computer, each at its own address (incantation C174, ADR 0102, ADR 0103). The browser keeps it for as long as it
// keeps a sign-in, so that the installed app's icon opens a page of ours while the Brigade service is not running. It answers a
// page load, and only when the network has failed. It passes on every other request untouched, and keeps no answer.
//
// ../panel/assemble.ts puts `NO_ANSWER` before it: that page and its policy, sent as a header because a policy in the page itself can't forbid framing.
addEventListener('install', () => skipWaiting());
addEventListener('fetch', event => {
  // A form that another website sends here is a page load too. Sent on from here, it could pass for our own page's.
  if (event.request.mode !== 'navigate' || event.request.method !== 'GET') return;
  event.respondWith(fetch(event.request).catch(() => new Response(NO_ANSWER.html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': NO_ANSWER.policy, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  })));
});
