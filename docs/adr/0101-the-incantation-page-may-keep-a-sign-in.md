# The Incantation page on this computer may keep a sign-in

Decided in GRIM-842. It adds to
[ADR 0021](0021-the-brigade-service-may-listen-on-127-0-0-1.md) and
[ADR 0030](0030-incantation-uses-browser-echo-cancellation.md).

**The need.** The page opens by a one-time link, and its port closes with it. An app
installed from the page has only its address, so its icon would open nothing. The owner,
2026-12-28: "I wonder if we could make Incantation itself another web app, something I
could install directly the same way."

**Decision.** A browser may keep a key that signs this page in with no link. While a key is
kept, the Brigade service listens on the page's kept port for as long as it runs. With none,
the port opens with a link and closes with its page, as before.

- **The key is 32 random bytes.** The browser has it in the `localStorage` of the page's
  address. A cookie would go to every port of `127.0.0.1`. The service has its SHA-256, the
  times it was made and last used, and the port it is for, in `page-keys.json`.
- **Four keys at most, each until 90 days unused.** A fifth takes the place of the one
  unused longest.
- **Sign out ends the key,** on a page opened by a link too. `/incantation browser sign-out`
  ends all of them and the open page. A file that does not read is set aside.
- **A page signed in by its key only shows, until a press.** A website can make a browser
  open this address, so such a page takes no mic, starts nothing and ends no other page. A
  link acts at once, since a person has just asked for it.
- **One page at a time.** While another page is signed in and still there, a key gets no
  token until **Use it here** is pressed.
- **The port is this page's alone.** The browser keeps the key by the address, port
  included. No other page that grimoire serves may listen there. The pop-out of Codex and
  Antigravity, which used the same port, has one of its own now, so the browser asks for the
  mic there once more.
- **A busy port is not moved from.** The service tries it again every 30 seconds. A link
  then opens on a free port, as before, and no key is made there.

**What it costs.**

- A website can find the port whenever the service runs, where before it could only while
  the page was open. The checks on each request still keep it from reading or doing anything.
- A sign-in has no end while it is used. Whatever acts in that browser's page can use it, as
  it can use a page that is open now.
- Removing the app from the browser tells the service nothing. Its key ends by one of the
  ways above.

Both of the first two wait for the owner's own word, at the merge that brings them.

**What was not chosen:**

- **Brigade's app opens the voice page.** It gives no app of its own, and needs the phone
  room on, with a name of the owner's own.
- **A port that always listens.** Whoever keeps no sign-in gets no open port.
- **Another port when the kept one is busy.** The app knows one address, and a key must not
  go to another.
