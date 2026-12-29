# The Brigade service may listen on 127.0.0.1 for pages that the owner opens

Built in GRIM-120, from [spec
0021](https://github.com/mephistopheles4/grimoire/blob/e43976a9/docs/spec/0021-brigade-panel-browser.md).

Sessions reach the service on a local pipe, which no website can reach. For the Brigade
panel in a browser it may also listen on `127.0.0.1`: on one kept port for the pages in the
default browser ([ADR 0103](0103-brigades-pages-in-the-browser-share-a-kept-port.md)), and on
a port the system picks for each other page. This ADR covers that panel. Two other kinds of browser page have a port on this
machine under decisions of their own: Incantation's (below) and a skill's page ([ADR
0081](0081-skill-pages-on-brigade-mcp-and-mcp-apps.md)). The phone room, which listens on a
private network, is [ADR 0029](0029-incantation-admits-phones-on-a-private-network.md).

**When it listens.** From the moment a page is opened until it is signed out, its link goes
unused for 60 seconds, another page takes its place, or the service ends. A page has no age
limit. The owner opens one, and so can a lead's model, through `status` or
`panel_open_browser`. It opens in the default browser on Windows, macOS and Linux, through
the system's own opener, by its full path and with a fixed environment, or in Claude
Desktop's Browser pane.

**How many.** At most 8 pages, signed in or waiting on their link, one for each chat. A page
in Claude Desktop's Browser pane may also have one popped out beside it in the default
browser. A new page is never refused: the same chat opening again ends its own earlier
pages, a second pop-out ends the first, and a ninth page ends the signed-in one used longest
ago, or the oldest waiting link when none is signed in. Each has its own sign-in, and one on
a port the system picked has its own connections. No page says that others are open, and none can end another except as
above, since the owner wants no such line or button.

**What holds in place of the pipe.** A link works once, for 60 seconds. The service hands it
to the default browser itself, so there no model and no transcript has it; for Claude
Desktop's Browser pane it passes through the mod, or comes in the answer to a model's
`status` call. The page's token is kept for its tab and sent in a header, with no cookie.
`Host` and `Origin` are checked exactly, and no answer lets another site read it. [The
Brigade page](../security/brigade.md#the-brigade-panel-in-a-browser) has each with what it
stops.

**What the page may do.** It acts as the panel in an app does: it sets the autonomy level
and the goal, marks decisions, allows and denies a member's request
([ADR 0036](0036-only-the-owner-allows-a-members-request.md)), stops or takes over a member,
writes to one, and puts a line in the lead's chat. It cannot switch the microphone.

**Incantation's page** for a Claude Code chat has a port and a sign-in of its own. It can
switch the microphone, and only one is open at a time. Its link passes through the mod when
it opens beside the chat.

**Why a port at all.** A browser reaches nothing else. The other ways were a window of
Claude Desktop, which shows one lead and no other app's, and a hosted page, which
would send what the panel shows off the machine.

## What it costs

Whoever can act in the owner's browser can read and press in a signed-in page: an extension
with access to every site, and a model that drives the browser. A program, an account or an
extension on the owner's machine is outside the
[threat model](../security/threat-model.md)'s scope.

A new link ends no other chat's page, so an old sign-in lasts until one of the ends above.

Anything else that wants a page of its own on this machine needs the owner's word for its
own port, and can take `brigade/service/web.ts`, which knows nothing of the panel.

## How this was decided

- **GRIM-120.** The owner approved spec 0021 as drafted: one page at a time, 12 hours at
  most, on Windows alone, and no level or goal set from it.
- **2026-12-04.** The owner approved rows 2 to 6 of the audit on GRIM-164, and GRIM-165
  built them: no end after 12 hours, a token kept for the tab so that a reload goes on, and
  the level and goal set from the page.
- **GRIM-176.** The owner asked for Incantation's page and said yes to [spec
  0028](https://github.com/mephistopheles4/grimoire/blob/90aed2d0/docs/spec/0028-voice-page-in-a-browser.md)
  as drafted.
- **GRIM-269.** The opener for macOS and Linux.
- **2026-12-14.** GRIM-479 let several pages be signed in at once, because the owner leads
  from several chats and each new page ended the last. The owner accepted, through the
  oracle session, that a new link no longer ends other chats' sign-ins.
- **2026-12-23.** GRIM-613 rewrote the page to what holds, and added what later work
  changed: the page may allow (GRIM-369) and write to a member and to the lead's chat
  (GRIM-566), and a page in the Browser pane keeps its sign-in beside its pop-out
  (GRIM-567).
- **2026-12-25.** GRIM-678 took the Brigade pane out, and its words here with it.
- **2026-12-25.** GRIM-680 put the same page behind the phone room's door for a phone
  that joined. That is not this listener: it stays on 127.0.0.1
  ([ADR 0097](0097-the-brigade-page-goes-through-the-phone-room.md)).
- **2026-12-29.** GRIM-850 put the pages in the default browser on one kept port, so they no
  longer have a port and a connection limit each
  ([ADR 0103](0103-brigades-pages-in-the-browser-share-a-kept-port.md)).
