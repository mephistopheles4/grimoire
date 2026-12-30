# Brigade's pages in the browser share a kept port

Decided in GRIM-850. It adds to
[ADR 0021](0021-the-brigade-service-may-listen-on-127-0-0-1.md), and gives Brigade's page what
[ADR 0101](0101-the-incantation-page-may-keep-a-sign-in.md) and
[ADR 0102](0102-the-installed-app-has-a-page-for-when-nothing-answers.md) give Incantation's.

**The need.** The owner, 2026-12-29: "brigade browser doesnt use the app url so i cant install
it". A browser installs a page as an app by its address, and Brigade's page had another port
each time.

**Decision.** The pages in the default browser stand side by side on one port, kept in
`brigade-port.json`. A browser may keep a sign-in there, with every rule of ADR 0101 for its
key, in `brigade-keys.json`. The app is that page, installed.

- **A page is a link's or a key's.** A link's page belongs to the chat that opened it, and only
  that chat's next link, **Sign out**, a ninth page or the service's end ends it. A page that a
  key signed in, or that made one, belongs to that key and to no chat. It is not one of the 8.
- **One page for each key.** A second window of the same key waits for **Use it here**. The
  first counts as there until its window says that it closed: a hidden page asks nothing,
  so its silence says nothing. After a browser crash, **Use it here** frees the place.
- **At most 4 links' pages on the kept port.** A browser opens 6 connections to one address,
  and a page in sight holds one. With the key's page that is 5, so a press has one left. A closed
  tab that comes back can take that one, and a press then waits up to 20 seconds. The next page gets
  a free port, as do a page in Claude Desktop's Browser pane and every page while another program
  holds the kept port. Those pages can keep no sign-in.
- **A window that closes says so.** It counts as open for 30 seconds more, so one that loads
  again keeps its Claude Code lead's seat. The page is not ended, and goes on when it comes back.
- **A link's tab never signs in by the key.** Once ended, it would else come back by itself and take
  the place of the app's window.
- **The app picks no lead.** A website can make a browser open this address, so a page that a key signed in
  shows the list of leads and asks for nothing more before a pick, also with one lead. A press, Enter
  included, counts from half a second after the page loads, shows or gets the focus. The one that itself
  brings the focus counts at once, unless it is a double click's second.
- **A pick asks for the seat.** The list has each Claude Code chat that leads, from what its mod reports, on every
  page and joined phone. When one is opened there, its mod takes a seat, as `/brigade` typed in that chat does.
- **The three kept ports stay apart.** Incantation's, Brigade's and the pop-out's are never one
  number. When two files clash, the first in that order keeps it. No other page that grimoire
  serves listens on any of them.

**What it costs.**

- The port normally has the same number, so a website can find it and know this computer by it, from
  when a page opens until it is signed out or the service ends. While a sign-in is kept, that holds
  for as long as the service runs.
- The pages on the kept port have one limit of 32 connections together. Whoever fills it keeps
  them all from loading and answering, **Sign out** included. A page in the Browser pane, the panels
  in the apps and the phones are not touched.
- A closed tab leaves its page signed in, as before, so the port stays open until **Sign out** or
  the service's end.
- The sign-in has no end while it is used, and lasts 90 days when it is not. Each opening of the page that signs
  in by it counts as use, also one that a website caused; the website gets nothing of it. Whatever acts in that
  browser's page can use it, or make one, for all that the person can do there.
- Every page and joined phone lists the chats that lead in which nobody typed `/brigade`.
- A website may tell that this browser has the app, also while Brigade is not running, and after
  `/brigade browser sign-out` until the app next reaches the Brigade service, which takes a Brigade page opened
  in the browser from a chat.
- With the browser's sync on, the app's name and address go to that browser account.

The owner accepts these at the merge that brings them.

**What was not chosen:**

- **Incantation's port for both.** Its app has the whole address as its scope, and a browser
  offers no second app inside it. Each installed Incantation would have to be removed and
  installed again, and each page's script could read the other's key.
- **One page at a time, as Incantation has it.** The owner leads from several chats at once.

**To take it back,** `/worker.js` serves the self-removing worker of ADR 0102 for one release, and that release deletes
`brigade-keys.json`, so that no old sign-in counts again later.

## How this was decided

- 2026-12-30: until GRIM-859 only the installed app listed a chat that leads with no `/brigade` typed, and a pick
  there put it on the other pages. Every page lists them now, so that a chat made a lead on one page shows on all.
