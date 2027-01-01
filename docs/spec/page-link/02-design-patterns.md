# Skill-page channel design patterns

<!-- toc -->

- [One shared MCP host, per-skill pure builders](#one-shared-mcp-host-per-skill-pure-builders)
- [Any self-contained page](#any-self-contained-page)
- [Host-adaptive surface and delivery](#host-adaptive-surface-and-delivery)
- [Strict CSP intersection and Trusted Types](#strict-csp-intersection-and-trusted-types)
- [State persistence across opaque and browser origins](#state-persistence-across-opaque-and-browser-origins)
- [The address secret and strict isolation](#the-address-secret-and-strict-isolation)
- [One copy at a time](#one-copy-at-a-time)
- [The way to the default browser](#the-way-to-the-default-browser)
- [Untrusted data envelopes and refusals](#untrusted-data-envelopes-and-refusals)

<!-- /toc -->

## One shared MCP host, per-skill pure builders

Each skill keeps its unconditional CLI `render.mjs` entrypoint and extracts pure
validation, static rendering, and answer validation into a non-CLI `page.mjs`
module (`skills/eagle-eye/lib/page.mjs`, `skills/contract/scripts/page.mjs`,
`skills/groundtrack/scripts/page.mjs`). The Brigade service loads those builders
in a worker process, `page-file-worker.ts`, so validation and rendering stay
identical between CLI and MCP hosting. The worker also finds where the page's own
tags, scripts and policies stand (`brigade/pages/page-parts.ts`), and the service
only joins the page. `page-files.ts` holds the worker to a memory limit, a deadline
and a file size, and keeps one for the next file.

## Any self-contained page

`skill_page_open` with `skill: "page"` and `path`, the full path of an `.html`
or `.htm` file, serves that file through the same host, policy, bridge and bar.
No skill has a builder for it: the worker reads the file with
`outside-page.ts` when the page opens.
Its title is the call's `title`, or `Page`, and the call's answer holds nothing
from the file.

- **Always in the browser.** A pane runs only the scripts built into it. On a
  host with one, the page opens popped out: in Codex and Antigravity the pane shows the
  "open in your browser" card and passes each send into the chat. In a Claude chat the card
  says where the page is and passes nothing on: a send goes into the lead's queue.
- **An origin of its own.** These pages have a second `skill-web.ts` host, with
  its port in `<data>/outside-pages-port.json`. Browsers keep storage by origin,
  so such a page can't read what `contract` stores. Neither host takes the number
  in the other's file. A page can't change its origin, so a `pageId` is not
  reused to or from this kind.
- **Nothing kept.** Brigade holds the page's state in memory for the next copy of
  it, and writes none to disk.
- **No open-in-browser icon.** The page is in the browser already, and its host
  ignores `open_in_browser`.

**What a page's author can rely on:**

- The page carries its scripts, styles, fonts and images inline. The policy
  blocks everything else, inline event handlers (`onclick="..."`) and
  `eval` too, and `innerHTML` takes only a Trusted Types value. A policy that the
  page brings is taken out.
- `window.pageLink.on` is `true` on a hosted page, and `window.pageLink` is
  missing when the same file is opened from disk. It is there once the body's
  scripts run, so look for it when you send, not in a script in the head.
- `window.pageLink.send(text)` answers a promise: `true` once the send was taken,
  `false` when it was not. The limit is 1 MiB.
- `data-send` on a control keeps the agent from pressing it.
- A reload connects the page again. The bridge keeps the page's secret in
  `history.state.skillPageSecret`. A script that replaces that state, or anything
  that moves to a new entry, a plain `#section` link included, leaves it behind,
  and the next reload is refused.
- All pages of this kind share one storage: keep nothing private in it.

## Host-adaptive surface and delivery

- **Antigravity and Codex UI Apps (`hasPanel`):** `skill_page_open` attaches
  `_meta.ui.resourceUri = 'ui://brigade/pages/skill-page.html'` and opens inside
  the host's MCP App pane. `page-bridge.js` communicates with the service via
  app-only `skill_page_sync` (`init`, held `poll` via `openHolds`, `claim`, `ack`,
  `state`, `submit`, `sent`, `popout`, `detach`, and `check` for the self-check alone) and delivers submissions via
  `ui/message` (with `[brigade <code>]` vouching on Codex). It speaks to the
  host through the `App` class of `@modelcontextprotocol/ext-apps`, whose
  browser build goes inline before it (`brigade/panel/app-library.ts`), and ends
  its page on the host's `ui/resource-teardown`. A page learns its id from
  the data of its opening, or from the line `page_id: <id>` in the opening's text
  when the host passes on the text alone. Where the host gives a card id, it can ask
  by that. It then asks the service with `init`, and draws from that answer alone. An answer
  whose data the host took out is read from its text (GRIM-719).
- **A page in a Claude chat** sends no `poll` and no `state` for a change: each call
  there may ask the person or take seconds. It gives the draft to the app with
  `ui/set-view-state`, at most once a second, gets it back as `hostContext.viewState`,
  and sends all of it with `submit` (page-link C44). The contract's page holds a `poll` as
  well, while the skill fills it in with the person: an `ack` with `hold` is the next one.
- **A page in a Claude Code chat:** where Claude Code says that it draws pages,
  the same page opens in the chat, unless the call names `browser` or the kind `page`. Its sends go into the lead's
  queue as from a browser copy, never by `ui/message`, for which Claude would ask each
  time. Claude draws a card for each opening, also for one in the browser. So a card with an id
  waits a moment for the opening's result, and when that says `inBrowser` it asks
  for nothing. Claude may ask the person at each call of a page, so a call that the app held
  is made again only at a press. Claude can say that it draws pages and then draw none, so the
  service watches for its request for the page and opens the browser when none comes (C41). A page's
  missing call can't tell that, since it may wait for the person.
- **Pop-out and browser hosts (CLI hosts, and `claude-code` but for the pages above):** `skill-web.ts`
  serves `http://127.0.0.1:<keptPort>/p/<pageId>#<secret>` over HTTP and `ws`
  (`maxPayload: 1 MiB`), keeping the port in `<data>/skill-pages-port.json`
  (falling back to port `0` on `EADDRINUSE`) so `contract`'s `localStorage`
  origin persists across reloads and restarts. Unlike `web.ts`, `skill-web.ts`
  allows multiple concurrent skill pages without closing one another.
- **Sends in Claude Code:** they enqueue via
  `members.enqueueLeadNotice` (`[brigade]`) and wake the session immediately
  through `brigade/lead-relay.ts`. CLI hosts without a pane or relay fall back
  to `skill_page_wait`.

## Strict CSP intersection and Trusted Types

Browsers enforce the intersection of `<meta http-equiv="Content-Security-Policy">`
and the HTTP `Content-Security-Policy` response header. `assemble.ts` strips
template `<meta>` CSP tags and emits a matching `<meta>` + HTTP header
(`frame-ancestors 'none'`, `require-trusted-types-for 'script'`, `'sha256-...'`
script hashes, and `connect-src 'self' ws://127.0.0.1:<port>` for browser mode;
`connect-src 'none'` for `ui://brigade/pages/skill-page.html`).

## State persistence across opaque and browser origins

In a browser tab, `contract` uses synchronous `window.localStorage`. Inside an
opaque sandboxed MCP App iframe where `window.localStorage` throws,
`page-bridge.js` hydrates an in-memory `Storage`-compatible shim from
`skill_page_sync({ op: 'init' })` and persists changes immediately via
`skill_page_sync({ op: 'state' })` to `<data>/skill-pages/<stateKey>.json`
(`0600`), clearing immediately on `Reset` and restoring immediately on `Undo`.

## The address secret and strict isolation

Browser URLs carry a 256-bit secret in `#<secret>` (never in query parameters
or HTML). `page-bridge.js` scrubs `location.hash` via `history.replaceState` on
load and presents the secret over WebSocket `hello` within `2000ms`, verified
by `timingSafeEqual` on SHA-256 digests alongside strict `Host` and `Origin`
checks ([the page link](../../security/rendering.md#the-page-link)).

A reload finds the secret in the tab's own history entry, where the bridge put it.
Session storage would share it with every page of the same origin that
the tab opens later, and pages of the kind `page` all have one origin. The bridge
uses it only when the browser says that the load is a reload. Any other load
without the secret in the address, such as through the back button, is refused and
loses its copy, and so does a page that the chat closes. Each says how to open it
again. A browser may call a restored or duplicated tab a reload: that tab signs
in, and the other copy waits. Only the entry on show loses its copy: an older
entry, a duplicated tab or a paused copy may keep one, which opens nothing once
the page is closed. The host stops with its last page,
and a reload after that shows the browser's own error.

## One copy at a time

A browser page has one live copy. The service gives the page to the copy that
was loaded last, or whose **Use it here** was pressed last, and closes the
other's WebSocket with `4409`. That copy then waits for the person: it does not
reconnect, and its body is `inert`, because nothing changed in it could be kept.
A reconnect says so in its `hello` (`resume`), and takes the page from no other
copy, so two copies never take it from each other in turn (GRIM-473).

A copy that takes the page over shows the service's saved state, not what its
own browser had kept.

In an app, `init` answers a random `view`, and every later call carries it. A
call with another view gets `{ elsewhere: true }` and changes nothing, and its card
pauses as a paused browser copy does. The one exception is `sent`, for a send that the
app took after the page had moved: the service hands it to the live card. The newest card of the page gets the view when
it starts, and an older one only at a press of **Use it here**. The service knows the
cards by the id of the call that drew them (`claudecode/toolUseId`, the page's
`toolInfo.id`). Codex and Antigravity give none, so there each start takes the page.

A command that a card took and did not finish may have been done in part. The next
card does not run it again, and the model is told to read the page.

## The way to the default browser

Every live copy in a browser shows the icon, the one in the default browser
included (GRIM-480). The page does not know which browser it is in, and the link
the service gives the opener is the one a tool call returns. Only a press opens
a new copy.

A press sends `open_in_browser` over the page's WebSocket, with no link and no
other input. The service opens the page's own link through the opener it already
uses. That opener says only that it started, so the new copy's sign-in is what
tells the press worked, and the handover above does the rest (GRIM-478).

## Light and dark

A skill's page follows the app's theme, or the system's in a browser and in an app
that names none, also when it changes (GRIM-717). A press of the page's own button
wins from then on. In a browser the choice is kept, as before; in an app's pane, which
has no storage, it lasts until the pane is loaded again. A page of the kind `page`
keeps its own look.

## Untrusted data envelopes and refusals

All `skill_page_read` and submission outputs are wrapped in
`<skill_page_data untrusted="true" ...>` with control/ignorable characters and
embedded `</skill_page_data>` escaped. `[data-send]` controls are tagged
`[only for the person]`, and `skill_page_act` refuses `[data-send]` and `Reset`.
Every refusal comes from `SKILL_PAGE_REFUSALS` (or the skill builder) with a
`NEXT:` line. The bridge words the end of its own connection itself, and in an
app what stands in the card until the page is drawn: that it is opening, that it
is still waiting for the app, that it can't reach grimoire, or that it has closed. A refused opening shows the service's
own words. A page knows that it is gone by the words of two refusals, `noPage` and
`notForLead`; after any other refusal it asks again (GRIM-719).

A page says "Sent to chat." only once the app took the message (GRIM-716). When the
app refuses it, or says nothing in time, the page says so and what to do. The
service keeps the submission unread, so `skill_page_wait` still gives it to the
agent.
