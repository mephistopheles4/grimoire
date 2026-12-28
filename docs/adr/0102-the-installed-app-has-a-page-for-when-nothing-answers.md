# The installed app has a page for when nothing answers

Decided in GRIM-842. It adds to
[ADR 0101](0101-the-incantation-page-may-keep-a-sign-in.md).

**The need.** The Brigade service ends ten minutes after the last chat, so pressing the
Incantation app's icon with nothing running is an everyday case. The browser then says that
`127.0.0.1` refused to connect, which names neither the app nor the way on.

**Decision.** While a browser keeps a sign-in for the page on this computer, it also keeps
one small service worker for that address.

- **It answers a page load, and only when the network has failed,** with one fixed page. That
  page says that Brigade is not running and what to do. It looks every 2 seconds and loads the
  real page once it is there.
- **It stores nothing.** It has no cache, reads no key and passes on every call untouched.
- **It goes with the sign-in.** The page registers it once a key is kept, and removes it at
  **Sign out** and when the service refuses the key.
- **The page's policy lets it have this one worker,** by its address. The fixed page has a
  policy of its own: its script and its style by their hashes, and no framing.

**What it costs.**

- A worker stays in the browser when its file is gone, so taking this back needs the step below.
- When the sign-ins end and the port closes before a page has heard of it, the worker stays
  until a page reaches the service again and the ended key is refused. Until then it shows
  only the fixed page, whose words name that case too.

**To take it back,** `/worker.js` serves this for one release, and the page no longer
registers a worker. A browser fetches a worker's file again when it opens the page, takes the
new one, and that one removes itself:

```js
addEventListener('install', () => skipWaiting());
addEventListener('activate', () => registration.unregister());
```

The file may go in the release after that. A browser that did not open the page in between
keeps the old worker, which goes on showing the fixed page while nothing answers.

**What was not chosen:**

- **The browser's own error page.** It costs nothing, and leaves the person with no way on.
- **A copy of the real page in the worker.** It could show old controls that reach nothing.
- **The same on a phone.** The browser's page there goes on by itself, and a worker would
  stay on every guest's phone.
