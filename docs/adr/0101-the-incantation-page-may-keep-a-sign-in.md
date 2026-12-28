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
the port opens with a link and closes with its page.

- **The key is 32 random bytes.** The browser has it in the `localStorage` of the page's
  address. A cookie would go to every port of `127.0.0.1`. The service has its SHA-256, the
  times it was made and last used, and the port it is for, in `page-keys.json`.
- **Four keys at most, each until 90 days unused.** A fifth takes the place of the one
  unused longest.
- **Sign out ends the key,** on a page opened by a link too. `/incantation browser sign-out`
  ends all of them and the open page. A changed port ends all too, and so does a file that
  does not read, which is set aside.
- **A page signed in by its key only shows, until a press.** A website can make a browser
  open this address, so such a page takes no mic, starts nothing and ends no other page. A
  link acts at once, since a person has just asked for it.
- **One page at a time.** While another page is signed in and still there, a key gets no
  token until **Use it here** is pressed.
- **The installed app picks the chat.** No chat opened it, so it lists the Claude Code chats
  that are open here, and starts voice in the one pressed and in no other. Each chat's mod
  tells the service that it is there. A page opened by a link still starts voice in its own chat.
  Once that chat has closed, and on a joined phone for which no chat is known, **Start
  listening** opens the same list (GRIM-847, incantation C175). A page of a link then has the
  lines and the room of the chat picked on it, and of no other. When that chat reconnects, a press
  on the page brings them back (incantation C176).
- **The app sees what a joined phone sees:** the heard lines of whichever Claude Code chat
  holds voice, and that chat's voice room, with **Add** and **Remove**.
- **The port is this page's alone.** The browser keeps the key by the address, port
  included. No other page that grimoire serves may listen there, so the pop-out of Codex and
  Antigravity has a kept port of its own.
- **A busy port is not moved from.** While it is busy, a link opens on a free port, and there no key
  is made and no **Install Incantation** is shown. The service tries the kept port again every 30 seconds.

**What it costs.**

- A website can find the port whenever the service runs, and not only while the page is open.
  The checks on each request still keep it from reading or doing anything.
- A sign-in has no end while it is used. Whatever acts in that browser's page can use it, as
  it can use a page that is open now, and can also make one, with no press.
- Removing the app from the browser tells the service nothing. Its key ends by one of the
  ways above.
- The app reaches further than a page opened by a link: the lines and the voice room of any chat that holds
  voice, with no pick. It starts voice in any open chat. The provider of the chat picked gets what is said, and the words can also reach claude.ai, the
  devices signed in there, and a Brigade member's lead.
- A page opened by a link can make a key, so whatever acts in one, the Browser pane's included, can come to that reach.
- With the browser's sync on, the browser saves the app's name and address, port included, to
  that browser account, and offers the app on the person's other computers, where nothing answers. The key
  is not part of it.

All of these but the app's removal wait for the owner's own word, at the merge that brings them.

**What was not chosen:**

- **Brigade's app opens the voice page.** It gives no app of its own, and needs the phone
  room on, with a name of the owner's own.
- **A port that always listens.** Whoever keeps no sign-in gets no open port.
- **Another port when the kept one is busy.** The app knows one address, and a key must not
  go to another.

## How this was decided

- 2026-12-28: until this decision the pop-out of Codex and Antigravity used the page's own
  port. With a port of its own, the browser asks for the mic there once more.
- 2026-12-28: the lead of this work chose that the app has the voice room's list with **Add** and **Remove**, as a
  joined phone has it, and that the Browser pane may make a key but shows no **Install Incantation**.
- 2026-12-28: at the owner's ask (GRIM-847), a joined phone and a page opened by a link open the app's list of chats
  when they know no chat. Until then **Start listening** there was refused, with no way to choose a chat.
