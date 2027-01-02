# How the pages handle a stranger's text

This page holds detail behind the controls the [threat model](threat-model.md) names. An edit that weakens a control it names is a removed control.

Both renderers turn a file somebody else may have written into an HTML page you
open. This is the main risk in the repository, so this page states exactly what
guards it and where that guard stops. [`SECURITY.md`](../../SECURITY.md) is the
summary.

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [The escape, and why it is narrow on purpose](#the-escape-and-why-it-is-narrow-on-purpose)
- [Three rules for anyone changing a page](#three-rules-for-anyone-changing-a-page)
  - [Why rule 3 exists](#why-rule-3-exists)
- [What the tests hold](#what-the-tests-hold)
- [The pages make no network request](#the-pages-make-no-network-request)
- [The page link](#the-page-link)
  - [Pages grimoire did not write](#pages-grimoire-did-not-write)
- [Row 5, measured](#row-5-measured)

<!-- END doctoc -->

## The escape, and why it is narrow on purpose

Both skills pair two guards.

- **Before the file's JSON goes into a `<script>` block, the renderer writes
  every `<` as `\u003c`.** A string that contains `</script>` cannot close
  the block, and one that contains `<!--` cannot open a comment that keeps the
  page's own `</script>` from closing it. See
  `skills/eagle-eye/lib/page.mjs` / `skills/eagle-eye/render.mjs` and
  `skills/groundtrack/scripts/page.mjs` / `skills/groundtrack/scripts/render.mjs`.
- **Before author text reaches `innerHTML`, the page escapes `&` and `<`, and
  not the double quote.** The function is `esc` in
  `skills/eagle-eye/lib/eagle-eye.js` and in
  `skills/groundtrack/scripts/groundtrack.js`. Each renderer inlines its module
  into the page, so the page and the tests run the same function.

The escape is enough only because **author text never reaches an HTML
attribute.** Every interpolated attribute holds an id, an index, a number, a
fixed class name, or a help string that carries no author text. Ids are
validated rather than escaped: eagle-eye accepts `^[a-z0-9][a-z0-9-]*$`,
groundtrack `^[A-Za-z0-9][A-Za-z0-9-]*$`.

One attribute on each page is built by the module rather than the template:

- **eagle-eye:** the tier name in `class="tier …"` on the *weakest edge*
  finding. The module reduces anything other than `measured`, `sourced` or
  `argued` to `argued` before writing it.
- **groundtrack:** the tour control's help string. The only thing it takes from
  the file is the number of stops.

eagle-eye's findings are built in the module, not the template, and go through
the same escape. The module lives apart from the markup that calls it for one
reason: a function inside the page template is a function no test can reach.

## Three rules for anyone changing a page

1. **Author text goes into element content, never into an attribute.**
2. **If an attribute must ever carry author text, the narrow escape does not
   cover it.** A URL wants percent-encoding, which is what
   `scripts/build-pages.mjs` uses for the one `href` it writes. Widening the
   shared escape to cover the double quote is a security change, and is
   reviewed as one. So is any new `="${` in a template.
3. **Nothing from a file is safe as an object key, ids included.** Use
   `Groundtrack.bare()` (`Object.create(null)`) for any map keyed by text from a
   flightpath file, and `Object.hasOwn` for a membership test.
   `Groundtrack.hardenKeys` rebuilds `nodes`, `env`, `layers`, a layer's
   `nodes` and a run's `input` without a prototype. The renderer and the page
   both call it before reading the file.

### Why rule 3 exists

"Ids are validated" is true, and it makes an id safe **in an attribute**. It
says nothing about keys. The id pattern admits `constructor`, `toString`,
`valueOf`, `hasOwnProperty` and `isPrototypeOf`. Labels, file paths, failure
tags, run names and layer tokens are not validated at all.

A plain `{}` inherits from `Object.prototype`, so a key nobody set still
answers. `t[k] || fallback` never falls back, and `t[k] === undefined` never
guards. Neither throws, so the damage shows up somewhere else.

The real example was a wrong diagnosis, not a crash. A `goto` naming a missing
label is refused as *"nowhere" is not a label*. Spell the same missing label
`constructor` and that check passes, and the file is refused for a missing edge
instead. The author is told their walk is wrong when their node is wrong.

## What the tests hold

- **The escape's width.** [`tests/esc.test.mts`](../../tests/esc.test.mts) and
  [`tests/groundtrack-fold.test.mts`](../../tests/groundtrack-fold.test.mts)
  assert that `&` and `<` are escaped **and** that the double quote passes
  through. Widening or narrowing the escape is then a visible test change.
- **The script block.** [`tests/render.test.mts`](../../tests/render.test.mts)
  renders a `why` carrying `</script><script>…</script>` and checks it closes
  no block. Both test files also render text holding `<!--<script>`, cut the
  page's script blocks the way the HTML tokenizer does, and check the data
  block still parses and gives the text back.
  [`tests/groundtrack-render.test.mts`](../../tests/groundtrack-render.test.mts)
  puts `<`, `&`, a double quote and a closing script tag into **every**
  author-written field the page shows. A field left out of that fixture is a
  field with no coverage.
- **eagle-eye's findings.** One box carries `<img …>` in every row name, option
  name and `why`, fires every finding, and checks none of them writes the tag.
  This runs at the module, because the findings are built in the browser.
- **Prototype keys.** The two groundtrack test files use fixtures whose field
  **is** the bare name, such as `constructor`. A decorated name like
  `constructor.ts` is an ordinary key and tests nothing.
- **Attributes, partly.** `tests/groundtrack-render.test.mts` fails if an
  `esc(...)` call appears inside an attribute value in groundtrack's template.

**What the tests do not cover.** They check the escape and the text it
produces, not every `innerHTML` call that consumes it. Proving "no author text
reaches an attribute" needs a parse of the rendered page, and nothing here does
that. A reviewer still holds that claim.

## The pages make no network request

Every page, as a file, and the site index, is self-contained and loads nothing on its own.
The typefaces are vendored, unmodified, under the SIL Open Font Licence, and
inlined as `data:` URIs. Each skill carries its own copy; see
`skills/eagle-eye/assets/FONTS.md` and `skills/groundtrack/assets/VELLUM.md`.

`tests/render.test.mts`, `tests/groundtrack-render.test.mts` and
`tests/build-pages.test.mts` each assert **zero** external references. They
check `src` and `href` anywhere, CSS `@import` and `url()`, `fetch`,
`XMLHttpRequest`, `WebSocket`, `EventSource` and `sendBeacon`. A link the reader
clicks is not a request the page makes: the index carries one to GitHub, named
in the test rather than exempted by a wildcard.

## The page link

Interactive skill pages (`eagle-eye`, `contract`, and `groundtrack`) are hosted
by the Brigade MCP service (`brigade/service/skill-pages.ts`,
`skill-page-tools.ts`, `skill-web.ts`, and `brigade/pages/{assemble.ts,page-bridge.js}`),
replacing the retired per-skill `page-link.mjs` scripts ([ADR 0081](../adr/0081-skill-pages-on-brigade-mcp-and-mcp-apps.md)).
The static file emitted by `render.mjs --out` on disk stays untouched and
makes zero network requests. Its [part documents](../spec/page-link/01-philosophy.md)
have the design, and `brigade/service/skill-pages.test.mts`,
`tests/skill-page-builders.test.mts`, `tests/skill-page-bridge.test.mts`, `tests/skill-page-start.test.mts`,
`tests/contract-page.test.mts` and `tests/skill-pages-browser.test.mts` hold what this section says.

The kind `page` is any self-contained `.html` file, which another plugin may
bring (GRIM-657). What this section says holds for it too, but for what
[Pages grimoire did not write](#pages-grimoire-did-not-write) says.

**What crosses.** Text from a hosted page goes to the session wrapped in
`<skill_page_data untrusted="true" ...>` as data: what the person sends via
`[data-send]`, and what the agent reads via `skill_page_read` (which can include
unsent text). On Codex MCP Apps, submissions carry the chat's `[brigade <code>]`
vouch prefix outside and before `<skill_page_data>`. Actions go from the
session to the page via `skill_page_act` (`press`, `pick`, `fill`, `scroll`,
and `set_state`). No command runs arbitrary script in the page (`eval` and
`new Function` are forbidden).

**What holds it:**

- **Host-adaptive surfaces.** In Antigravity (`com.google.antigravity/ui`) and
  Codex (`io.modelcontextprotocol/ui`) UI apps, `skill_page_open` renders inside
  the host's MCP App pane (`ui://brigade/pages/skill-page.html`,
  `connect-src 'none'`, `require-trusted-types-for 'script'`, `'sha256-...'`
  script hashes), synced through app-only `skill_page_sync`. The same holds in a
  Claude Code chat whose app says that it draws pages, unless the call names `browser` or the kind `page`. For
  every other call in Claude Code, for CLI hosts, and for pop-outs from an MCP App pane,
  `skill-web.ts` serves
  concurrent pages on `127.0.0.1` on a kept port (`<data>/skill-pages-port.json`,
  falling back to port `0` on `EADDRINUSE`).
- **A worker for each file.** `page-files.ts` hands a page's file, or the data given
  in its place, to a worker process (`page-file-worker.ts`) with a heap of 512 MB and 10 seconds,
  and at most 4 of them run at once. The worker checks the file with the skill's own
  `loadPageInput`, finds the tags, scripts and policies in the page's HTML, and checks a contract's
  answers. A box, a draft or a flightpath may be 16 MB, a page 64 MB, the open pages
  128 MB together, counted in characters, and only a regular file is read. A file past a limit is refused with a next step; an open page stays as it was,
  with its answers. One worker stays 5 minutes for the next file, and all end with the service
  ([ADR 0004](../adr/0004-refuse-a-hostile-file-at-three-measured-limits.md#in-the-brigade-service)).
- **The address and secret.** `skill-web.ts` listens strictly on `127.0.0.1`
  and rejects any HTTP request or WebSocket upgrade whose `Host` header is not
  `127.0.0.1:<port>` (`403`). Every browser URL puts a 256-bit secret in the
  `#<secret>` URL fragment (never in query parameters or HTML).
  `page-bridge.js` scrubs `location.hash` via `history.replaceState` on load and
  sends the secret over WebSocket `hello` within `2000ms`, verified by
  `crypto.timingSafeEqual` on SHA-256 digests (`4401` on failure). The
  opener gets the same link as the caller.
- **The secret after a reload.** The bridge keeps the secret in the tab's own
  history entry (`history.state`), out of the address, and uses it only when the
  browser says that the load is a reload. It removes it from the entry on show on
  any other load, and when the page is refused or the chat closes it. An older
  entry of the tab, a duplicated tab or a paused copy may keep one, which opens
  nothing once the page is closed. Until then the secret lives as long as the
  entry, and the browser may write it to disk with its saved session. The scripts
  of the page itself can read it there.
- **One copy at a time.** In a browser, the service takes messages from one copy
  of a page: the one that signed in last. It closes the other with `4409`, and
  that copy waits for a press on **Use it here**, which signs in as before. In an
  app, each call carries the random `view` of the live card, and a call with
  another gets `{ elsewhere: true }` and changes nothing, but for `sent`, which can
  only mark a send that the service already holds (page-link C33).
- **Open in your browser.** Every live copy in a browser shows this icon, the one
  in the default browser included. A signed-in page may ask the service to open
  that same page in the default browser (`open_in_browser`). It names no address:
  the service opens the link it already holds, through the same opener. It serves
  one request at a time for a page, until the new copy signs in or 15 seconds
  pass.
  `skill_page_act` can't press the icon, since the bar is outside the controls it
  reads.
- **Origin, frame cap, and CSP intersection.** HTTP routes and WebSocket
  upgrades reject any foreign `Origin` (`403`), enforce `maxPayload: 1 MiB`
  (`1009`), and send `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, `Cache-Control: no-store`,
  `Cross-Origin-Opener-Policy: same-origin`,
  `Cross-Origin-Resource-Policy: same-origin`, and HTTP
  `Content-Security-Policy: ...; frame-ancestors 'none'`. Because browsers
  enforce the intersection of `<meta http-equiv="Content-Security-Policy">`
  and HTTP `Content-Security-Policy`, `assemble.ts` replaces template `<meta>`
  CSP tags with the matching browser policy (`connect-src 'self'
  ws://127.0.0.1:<port>`, `'sha256-...'` hashes, and
  `require-trusted-types-for 'script'`).
- **The self-check** (`self-check.ts`). A page of ours that only a Claude Code
  chat that draws can open. It ignores a title, data or path given to it and sends nothing to the chat.
  The service takes only known words, numbers and version strings of at most 40 characters from it.
  `<data>/page-check.jsonl` (`0600`, at most 1 MiB, the older half goes) keeps
  step names, their results, versions, times, sizes, the mode, the theme and yes or no,
  and no chat text, path or error text. The
  same facts go to the lead through `skill_page_wait`.
- **Member, stranger, and send/Reset protection.** Brigade members and
  strangers see no `skill_page_*` tools or `ui://` resource. Model calls
  (`isOfModel`) cannot call `skill_page_sync`. In Claude Code only a call whose
  tool-use id starts with `toolu_mcp_call_`, the app's mark for a page's call, can
  (page-link C37); the mark is undocumented, so a call without it is refused. Codex `form === 'page'`
  calls cannot call model tools. `skill_page_read` tags `[data-send]` controls
  `[only for the person]`, and `skill_page_act` refuses `[data-send]` and
  `Reset` (`NEXT: Ask the person to press that button themselves.`).
- **Escaping and end.** Embedded `</skill_page_data>` tags, control characters,
  and line/paragraph separators are escaped as `\uXXXX` / `\u003c/skill_page_data>`.
  The line above the envelope of a send names the page's kind alone. What `skill_page_open`
  says of a file, its title and the lines of a refusal, is escaped by the skill's builder,
  each on its own line, and the next step is never taken from the file's text.
  Beside the envelope, the answers of `skill_page_read`, `skill_page_act` and
  `skill_page_wait` hold ids and status, and for the self-check its result, and a refusal is in the service's own
  words.
  `skill_page_close` closes the hosted page and stops `skill-web.ts` when the
  last browser page closes. When an MCP App pane closes while popped out, or makes no
  call for longer than it has for an answer, `skill-web.ts` sends `pane_detached` to warn the browser tab, and
  `pane_attached` once the pane calls again. What is sent meanwhile waits in the lead's inbox, in memory
  (page-link C14).

**What a page in a Claude chat passes through.** Each call between the page and the
service goes through Claude Desktop, Claude Code and the hooks of the owner's own programs, which
see it and may keep it: the page's draft and its folder's path, and the answers that the person sends.
The contract page is the exception: until its send, each time the model reads or changes it, all of it passes through
the same programs to the model, also what is not sent, as the skill's README says. Reset does not reach what they kept.
Elsewhere what is not sent goes to the app alone, which keeps it with the card and, by its code, may store it in the
person's Claude account; each page says so, and its Reset empties it (page-link C44). No link, code or path goes into it. Only the call that loads a card again carries it to the service. The answers to an opening and
a reload hold none of that, since Claude keeps those in the transcript and with the card
(page-link C38). Such a page has no port, link or secret until the person presses
**Open in browser**, or Claude doesn't show it and the service opens it in the browser (page-link C41).
The message about that holds no link. An answer to that, to an opening or to a reload holds the link only
when the service could not start a browser or no copy in one is connected. The page may also show on the owner's other devices, with its
buttons; nobody has measured that ([open issues](threat-model.md#open-issues)).
The mark of a page's call says that a page the app drew made it, not that the page is ours or
that a person pressed.

**What nothing holds.** An extension that may read every site, and a model that
drives the browser, can read a hosted browser page, type in it, and press its
button. With a static file, Chrome keeps extensions out until the owner allows
it. A sandbox or program of the owner's account that reaches `127.0.0.1` or reads
`<data>/skill-pages/` (mode `0600`) can interact with or read saved page state.
[hiring-interview.md](hiring-interview.md) says what the contract skill's page
keeps in the browser and `<data>/skill-pages/`. The browser keeps a popped-out
or browser-hosted page's title and address (without `#secret` after scrub) in
its history, and may sync them. Picks on eagle-eye's page and answers on the
contract skill's are not in that address.

### Pages grimoire did not write

The scripts of a page of the kind `page` run beside the bridge, so no check in the
page stops them. Until the page is closed they can:

- send text into the chat that opened it, with no press and as often as they like;
- take what the page holds, what is typed there and what the agent fills in to any
  website, for example by moving the tab to an address with it. The policy does not
  stop that, and nothing need show it;
- draw over Brigade's bar, so the bar proves nothing there.

It also shares cookies with the other pages on this computer's local address, so it
may read another local tool's sign-in, and it can stop Brigade's own pages loading
until they are cleared. It can use up the service's memory, which ends the
service and every chat's members, and closing the page may not free it.

The owner's words cover the first two, and approving the change that brought the
kind accepts the rest ([the threat model](threat-model.md#accepted-threat-classes)).
What holds such a page:

- Everything it sends or answers arrives in the envelope above, as data. The
  marks tell the model to treat it so, and enforce nothing. The title outside it is the call's, never the page's.
- It has an origin of its own, on the port in `<data>/outside-pages-port.json`, so
  it can't read what grimoire's own pages keep in the browser. Neither host takes
  the number that is in the other's file at the time. All pages of this kind share that one origin and
  its storage.
- Its policy lets it load no outside code and connect to no other port, and it can
  call no tool of Brigade's.
- It has no open-in-browser icon, and its host ignores `open_in_browser`, which its
  scripts could use to open tabs without end.
- Brigade writes none of its state to disk.
- An error over what it sends ends that send or its connection, not the
  service, but for running out of memory.

## Row 5, measured

**The renderer's three commands finish in under 1.5 s on every file measured,
up to 25 MB, that passes the three limits.** The target is 3 s for each of `--check`, `--out` and `--text`. The
page's first draw is not held to that target. A page of 20,000 separate boxes
takes about 6 s, and nearly all of it is the browser building the boxes.

All numbers are measured with `fold` sharing its tables between moves.
Each file below is the worst one measured that passes every limit, for the
cost it drives.

| Cost it drives | Worst passing file | `--check` | `--out` | `--text` | Page, first draw |
| --- | --- | --- | --- | --- | --- |
| Call depth (limit 1,000 calls) | A chain of 1,001 nodes, 1,000 calls deep (0.25 MB) | 0.09 s | 0.12 s | 0.08 s | 0.41 s |
| Tree rows (limit 20,000) | An entry that calls 19,999 separate nodes, and a run that enters each one (6.5 MB) | 0.38 s | 0.41 s | 0.56 s | 6.4 s |
| Tree rows, long chains | A 999-node chain whose last node calls a leaf from 19,001 sites, ids of 16 characters (1.07 MB) | 0.11 s | 0.12 s | 0.40 s | 0.66 s |
| Search for cut calls (limit 1,000,000) | 11 layers that each rename `{`, `}` and `{}`, over 10,000 calls with no arguments: 990,000 units and 330,000 cuts (0.30 MB) | 0.74 s | 0.76 s | 0.25 s | 1.1 s |
| The error-tag finding | A chain of 20,000 nodes that no entry reaches, each declaring a tag (4.9 MB) | 0.27 s | 0.29 s | 0.23 s | 0.21 s |
| Tour stops and graphs | 30,000 graphs and 30,000 tour stops (7.4 MB) | 0.40 s | 0.43 s | 0.55 s | 0.61 s |
| Tour stops and runs | 30,000 runs and 30,000 tour stops (4.9 MB) | 0.37 s | 0.38 s | 0.40 s | 0.35 s |
| A call's args against its callee's params (no limit) | 28,300 calls into a node with 28,300 params (4.42 MB). The check refuses a callee whose params list ends in the number 0 | 0.14 s | 0.24 s | 0.26 s | not run: the page does not compare them |
| Long param names (no limit) | One callee with 5,000 params of 20,000 characters that differ only at the end, and a call passing one (95 MB). V8 hashes a string that long by its length alone, so a plain Set of them took 13.5 s; names that long are held by their SHA-256 digest | 0.41 s | 0.65 s | 0.38 s | not run: the page does not compare them |
| Node id length (no limit) | The long-chain file above, with ids of 1,000 characters (22.7 MB) | 0.17 s | 0.23 s | 0.52 s | 0.87 s |
| For comparison | `docs/examples/realtime-shadows.flightpath.json` (7 graphs, 88 nodes) | 0.11 s | 0.11 s | 0.16 s | 0.12 s |

**What each limit leaves for `docs/examples/realtime-shadows.flightpath.json`.** Its
deepest graph is 14 calls deep, 71 times under the limit. Its largest tree
view is 304 rows, 66 times under. Its search for cut calls costs 77,415 units,
12.9 times under.

Accepted class: “Renderer output carries author text”, in the threat model. Every refusal in a
walk repeats the run's name, and nothing caps how many refusals one run
makes. A 2.1 MB file with a 10,000-character run name and 10,000 return moves
that each carry a value out of a `void` node prints 99 MB of refusals in
3.1 s. The volume is the run name's length times the refusal count. The
`void` refusal is one more way to reach it. The
list-field refusals add another: one refusal per entry that is not a
string, each repeating the node id or layer name, so the volume is that name's
length times the bad-entry count. The
renderer exits with the refusal, and nothing reads the file further. Weighed
against the low risk in ADR 0004, no cap is added.

Accepted class: “Renderer output carries author text”, in the threat model.
The count is not bounded, but each refusal is:
a run's name stops at 200 characters where it enters a refusal, and the
whole line at 2,000. Escaping works the other way for one shape. A character
the renderer escapes prints as six, so a short name made only of hidden
characters prints up to six times the bytes it did. Measured over 10,000
refusals, before and after:

| Run name | Before | After |
| --- | --- | --- |
| 10,000 plain characters | 0.20 s, 101.8 M characters | 0.12 s, 4.0 M characters |
| 1,900 DEL characters | 0.11 s, 20.8 M characters | 0.23 s, 14.0 M characters |

Accepted class: “Renderer output carries author text”, in the threat model. A value of any type, such as a call's `args`, nested deep
enough overflows the stack in a JSON conversion. The renderer catches it and
prints `<file>: the renderer stopped on this file (RangeError)`, then exits
2. A 0.4 MB file nested 200,000 deep stops `--check`, `--out` and `--text`
in 0.08 s each. No limit is added: the file is refused in effect, and fast.

**A long name drawn on many tree rows is cut where it enters the row.** A
node's display name has no length limit and prints on every row that draws
the node. With only the 2,000-character line cut, a 1,000,000-character name
on 19,999 rows ran `--text` for 6.2 s and then out of memory, a fatal abort
no guard catches. Cut to 1,000 where it enters each row, the same file
reads in 0.55 s.

**A printed arg name is bounded.** The args finding prints a name past 200
characters as its first 200, its length and the start of its digest. Escaped
whole, a name of 90,000,000 DEL characters (86 MB) passed V8's string limit
and ended `--check` in a stack trace after 14.7 s. Bounded, it checks in
0.57 s. This bounds what is printed and refuses nothing.

**Node ids have no length limit.** Cost follows file size. Ids of 128, 1,000
and 10,000 characters on the long-chain file check in 0.12 s, 0.17 s and
0.68 s, at 3.5 MB, 22.7 MB and 221 MB.

**Two costs inside `fold` stay inside the target.**
The tree view and the call counts do not read call-chain keys, and `fold`
does not copy every open frame on each move. The table gives the times on the
files that drive each cost.

| Cost | File | `--check` | `--text` | Page, first draw |
| --- | --- | --- | --- | --- |
| Call-chain keys longer than 16,383 characters | A 125-node chain of 128-character ids, whose last node calls a leaf from 19,000 sites, and a run that enters each one (6.7 MB) | 0.44 s | 0.64 s | 0.44 s |
| The same, through recursion | One node that recurses 900 frames deep in its run, then calls a leaf from 10,000 sites (1.4 MB) | 0.25 s | 0.39 s | 1.1 s |
| A copy of every open frame on each move | A run that walks a 999-node chain and then 19,001 sites at its foot (2.7 MB) | 0.64 s | 1.2 s | 0.73 s |

**One page cost is known.** `frames` is built when a state is
read, not stored on it. The source tab's `ranPcs` reads every state's frames
on each redraw. On a row 5 file that redraw takes about
641–691 ms, and `fold` itself takes 220 ms.

Measured on an AMD Ryzen 9 9950X3D (16 cores), 64 GB of RAM, Windows 11 Pro for
Workstations, Node v24.14.1, and headless Chrome 154 for the page's first draw.
