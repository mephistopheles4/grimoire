# Spec: the Brigade panel in a browser, version 1

Status: Draft, revision 1. In force when the owner merges it. Nothing here is built.

Request: GRIM-120, which follows `docs/spec/0020-brigade-panel-antigravity.md` (S12 left it out).

Route: sensitive, for it adds a sign-in. Thorough, with the security pair on this spec and on each ticket's diff.

<!-- toc -->

- [S1. Objective, driver and trade-offs](#s1-objective-driver-and-trade-offs)
- [S2. Capability map](#s2-capability-map)
- [S3. `web-door`](#s3-web-door)
  - [S3.1 When it listens](#s31-when-it-listens)
  - [S3.2 The sign-in](#s32-the-sign-in)
  - [S3.3 Each request](#s33-each-request)
  - [S3.4 What is written to disk](#s34-what-is-written-to-disk)
- [S4. `web-panel`](#s4-web-panel)
  - [S4.1 One page, two hosts](#s41-one-page-two-hosts)
  - [S4.2 Which lead](#s42-which-lead)
  - [S4.3 What a page may do](#s43-what-a-page-may-do)
  - [S4.4 The level only goes down](#s44-the-level-only-goes-down)
  - [S4.5 Lines for the lead's chat](#s45-lines-for-the-leads-chat)
- [S5. `claude-lead`](#s5-claude-lead)
  - [S5.1 What is in the way](#s51-what-is-in-the-way)
  - [S5.2 The command](#s52-the-command)
  - [S5.3 The seat](#s53-the-seat)
  - [S5.4 The two calls](#s54-the-two-calls)
  - [S5.5 The other ways](#s55-the-other-ways)
  - [S5.6 What the lead can read](#s56-what-the-lead-can-read)
- [S6. Who could reach it](#s6-who-could-reach-it)
- [S7. GRIM-63: grimoire's other pages](#s7-grim-63-grimoires-other-pages)
- [S8. GRIM-125: the panel in Codex](#s8-grim-125-the-panel-in-codex)
- [S9. Threat-model changes](#s9-threat-model-changes)
- [S10. If the owner wants a phone](#s10-if-the-owner-wants-a-phone)
- [S11. How it is built](#s11-how-it-is-built)
- [S12. Claims](#s12-claims)
- [S13. Out of scope](#s13-out-of-scope)
- [S14. Questions for the owner](#s14-questions-for-the-owner)

<!-- /toc -->

## S1. Objective, driver and trade-offs

**Objective.** The owner opens the Brigade panel of any lead on this machine in an ordinary browser. A lead in Claude Code is included, which no panel of the Brigade service shows today.

The owner's words on the item: "Claude would be able to use it too, right? I mean, right when we finish this stack, both anti-gravity and Claude could use it. I could even open it in my browser, right?" and "Yeah, let's file it."

**What the owner does.**

1. In Claude Code the owner types `/brigade browser`. In the Antigravity app the owner presses **Open in browser** on the Brigade panel.
2. The default browser opens the panel on that lead. It asks for no password.
3. The panel shows what the panel in Antigravity shows: Sessions, Decisions, Pull requests and the autonomy level. The owner answers a permission request, marks decisions, ticks to-dos, stops or takes over a member and lowers the level.
4. With more than one lead at work, **Change** shows the list of them, and the owner picks another.
5. **Sign out** ends the page. So does the end of the service.

**Done when** S12's claims hold, and the owner has led one Claude Code session and one Antigravity conversation from the same browser page.

**Driver.** `AGENTS.md` names none. The request sets two: one owner leads across harnesses, and the panel the owner already has is used again. Open choices lean to the smaller security surface, then to what is cheaper to reverse.

**Picks.** The owner settled the first. The others are drafted and marked; S14 asks about those that need the owner.

| # | Pick | Whose | If the owner picks otherwise |
| --- | --- | --- | --- |
| K1 | The browser panel stands beside Brigade's pane in Claude Code | Owner's decision, 2026-12-03: "Beside it" | Settled |
| K2 | It works on this machine only | The lead's pick | S10 says what a phone would need. It is a spec of its own |
| K3 | The browser lowers the autonomy level and never raises it | This spec's | S4.4 says what changes |
| K4 | The panel copies a line for the lead's chat and never sends one | This spec's | S4.5 says what changes |
| K5 | The mod stays the only writer of a Claude Code lead's files, and the pane must be open | This spec's | S5.5 says what the other ways cost |

**Trade-off points.**

- **Security against ease.** A port is easier to reach than a pipe, so the page gets less power than the owner has in the lead's own app (K3, K4). Side taken: security.
- **Maintainability against one store.** Two kinds of lead keep their state in two places. Moving Claude's into the service would make one, and would rewrite much of the mod. Side taken: leave each where it is (K5).
- **Ease against a short sign-in.** A page stays signed in until it has made no call for 12 hours, so a page left open over lunch still works. Side taken: ease, as the token lives in one browser tab.

**Stop conditions.** Stop and ask when probe P1 fails (S11), when a check of S3.3 has to be weakened for a browser to work, when an npm dependency seems needed, or when the mod would have to accept an act from anything but its own commands, its pane and S5.4's list.

**Target.** Windows 11 first. macOS and Linux through CI and the same code. Current Chrome, Edge, Firefox and Safari.

**Rollback.** Nothing listens until the owner asks for it. Removing the command and the button leaves the code with no way in, and no file needs migrating.

## S2. Capability map

| Module | Responsibility | Depends on |
| --- | --- | --- |
| `web-door` | The local web server, the sign-in, the checks on each request, its life | the service's pipe |
| `web-panel` | The page in a browser, the list of leads, what a page may do | `web-door` |
| `claude-lead` | A Claude Code lead's data in the panel, and the owner's presses on their way to the mod | `web-panel` |

```mermaid
flowchart LR
  owner(["The owner"]) -->|"/brigade browser"| mod["Mod in a Claude Code lead"]
  owner -->|"Open in browser"| ag["Panel in the Antigravity app"]
  mod -->|pipe| service["Brigade service"]
  ag -->|pipe| service
  service -->|"opens, with a one-time link"| page["Panel in the browser"]
  page -->|"127.0.0.1, with a token"| service
  service -->|"presses, held in memory"| mod
  mod -->|writes| files["The Claude Code lead's own files"]
  service -->|writes| leads["An Antigravity lead's files"]
```

**Words.** A *page* is one tab that runs the panel in a browser. A *link* is the address that signs one page in, once. A *token* is what the page then shows with every call. A *seat* is a Claude Code lead's place in the list, held by its mod.

## S3. `web-door`

New file `brigade/service/web.ts`, on Node's own `http` and `crypto`. No dependency.

### S3.1 When it listens

1. The service listens on no port until it makes a link. It then listens on `127.0.0.1` alone, on a port the system picks.
2. It stops listening when no page is signed in and no link waits, and when the service ends.
3. A page never keeps the service alive. The service ends after ten minutes with no connection and no member that needs it, as today, and restarts for a newer shim as today. A call that is being answered is counted in `answering`, so a restart waits for it.
4. The port is in no file, no log and no answer on the pipe.

### S3.2 The sign-in

1. **Who asks.** The mod, for `/brigade browser`, over the pipe (S5.2); or the panel in the Antigravity app, with a new app-only tool `panel_open_browser`. That tool has the same guards as the panel's other tools: a page key, and a refusal of any call marked as the model's.
2. **The link.** The service makes a random 256-bit code and the address `http://127.0.0.1:<port>/#<code>`. The code works once, for 60 seconds. One link waits at a time, and a new one ends the one before.
3. **Who opens it.** The service itself starts the system's opener with the address as one argument and no shell: the openers of `openerArgv` in `brigade/roster.ts`. The address is in no answer on the pipe, so no model, transcript or tool result has it. The opener runs in the service's data folder, for at most 15 seconds, with these variables only, where they are set: `PATH`, `HOME`, `USER`, `LANG`, `DISPLAY`, `WAYLAND_DISPLAY`, `XAUTHORITY`, `DBUS_SESSION_BUS_ADDRESS`, `BROWSER` and those that start with `XDG_`; on Windows `PATH`, `SystemRoot`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `TEMP` and `TMP`. The keys in the service's own environment do not reach the browser through it.
4. **The exchange.** The page takes the code out of its address with `history.replaceState` before anything else, then sends `POST /sign-in` with it. The answer is a new random 256-bit token and the lead that asked. The service keeps only the SHA-256 of codes and tokens, in memory, and compares them with `timingSafeEqual`.
5. **A code used twice.** The second use is refused and also ends the page that the first use signed in. So when another program was faster than the owner's browser, the owner's page says so, and the other one is out.
6. **Where the token lives.** In `sessionStorage` of that tab, so a reload keeps the page signed in. It goes with each call in the `Authorization` header. It is no cookie, because a browser sends a cookie to every port of `127.0.0.1`, other programs' servers included.
7. **When a token ends.** At **Sign out**, when the service ends, after 12 hours with no call, by point 5, and when a sixth page signs in, which ends the one that has gone longest without a call.
8. **What it says.** The mod's command answers `Opened the Brigade panel in your browser.`, or `The browser could not be opened on this machine.` The link is shown nowhere, also when the opener fails.

### S3.3 Each request

| Request | Needs | Answers |
| --- | --- | --- |
| `GET /` | nothing but the `Host` | the page: the same bytes for everyone, with no data and no secret |
| `POST /sign-in` | a code | a token and a lead |
| `POST /call` | a token | one panel tool's answer |
| `POST /sign-out` | a token | nothing |

Checks, in this order:

1. `Host` is exactly `127.0.0.1:<port>`. This stops a website that points its own name at this machine (DNS rebinding). `localhost` is refused too.
2. The path and the method are one of the four rows. `OPTIONS` is not, and no answer has an `Access-Control-` header, so a browser lets no other site read or send here.
3. For a `POST`: `Origin` is there and is exactly `http://127.0.0.1:<port>`; `Sec-Fetch-Site`, when it is there, is `same-origin`; `Content-Type` is `application/json`; and the body is at most 64 KiB, read whole before it is used.
4. For `/call` and `/sign-out`: the token belongs to a page that is signed in.

A failure of 1 to 3 is a `403`, `404`, `405`, `413` or `415` with an empty body. A failure of 4, and a code that is refused, is a `401` with an empty body. Every answer has `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Resource-Policy: same-origin`. A request has 10 seconds to arrive, and 32 connections may be open.

Checks 1 to 3 hold browsers. A program can send any header it likes, so against a program only the token counts.

### S3.4 What is written to disk

| By | What |
| --- | --- |
| The service | No code, token, port or address. Its log gets fixed words on a failure, as today. An answered permission request is recorded as the owner's, as today |
| The mod | What a press in the pane writes today: a mark, or an Owner entry for a lower level |
| The browser | Its history keeps the address, perhaps with the used code, and may sync it to the browser's maker. Its profile may keep the tab's `sessionStorage`, with the token, until the tab is closed. Both are dead once the page is signed out or the service ends. The panel's data is in neither, because no answer may be stored and the page stores none |

## S4. `web-panel`

### S4.1 One page, two hosts

1. `brigade/panel/panel.js` and `panel.css` stay one copy. A new `brigade/panel/browser.js` has the one function that `bridge.js` has, `connectHost()`, with the same answers. `assemble.ts` takes the host's file and its policy.
2. `connectHost()` gains three things. `words`, in both files, holds the sentences that name the app: the end of a page, the list of leads, and no lead. `canRaise`, in both, says whether the level may go up here. `leave`, only in the browser, signs the page out.
3. In the browser the policy is a response header: `default-src 'none'; script-src 'sha256-…'; style-src 'sha256-…'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'`. The page in the Antigravity app keeps its own policy as it is, with no `connect-src`.
4. `browser.js` keeps `bridge.js`'s four calls at once and its 30 seconds of patience. After two failed connections in a row, or one `401`, it forgets the token and the page ends. It never tries that port again by itself, because another program may get it later.
5. A link opens with `target="_blank"` and `rel="noopener noreferrer"`, and only to `https://github.com/` and `https://linear.app/`.
6. The wide layouts W1 to W5 of `brigade/panel/DESIGN.md` are there already. `DESIGN.md` gains one section for what a browser adds: the end of a page in each of its cases, the harness in the list of leads, the level that only goes down, **Sign out**, and the sentence for no lead: `Type /brigade browser in the lead's chat, or press Open in browser in the Antigravity app.`

### S4.2 Which lead

A browser names no conversation, so the panel runs as it does in fallback mode today.

1. The page starts on the lead that asked for the link.
2. The list holds **live** leads only, each with its name, its harness and the first 8 characters of its id. An Antigravity lead is live while an open connection that shows the panel has called for that conversation; after a restart of the service that is from its next call on. A Claude Code lead is live while it has a seat (S5.3).
3. The panel shows one lead at a time. Nothing of one lead is drawn beside another's, so the Decisions tab still draws only the current lead's own log (ADR 0017): the lead that the owner chose.
4. Each call names its lead, and the service looks again, at each call, whether it is live. One that has gone is refused with the words the panel already knows, and the panel shows the list.
5. A page never holds a lead. It is no reason for a level to stay up, and closing it puts no level down.

### S4.3 What a page may do

`panel.ts` splits in two what `callOfPage` does now: finding out who asks and for which lead, and doing it. A page in the app and a page in a browser differ in the first part only.

1. `POST /call` takes `{ tool, inputs }`. `tool` is one of `panel_snapshot`, `panel_request_detail`, `panel_set_autonomy`, `panel_mark_decision`, `panel_toggle_todo`, `panel_answer_request`, `panel_stop_member`, `panel_take_over` and `panel_mic_command`. Every other name is refused, the service's own tools for leads and `panel_open_browser` included. The inputs are checked as they are for the app.
2. An act runs as the owner, on the connection of the chosen lead, so a member of another lead is out of its reach.
3. "The whole input was loaded before **Allow once**" is kept for each page by itself. One page's loading does not let another allow.
4. The panel's own guards stay: the half second before a new request's buttons work, the two presses for **Stop**, the digest for **Mark all as read**.

### S4.4 The level only goes down

1. `panel_set_autonomy` from a browser is refused unless the level asked for is lower than the one in force at that moment. A goal is refused.
2. Higher choices are off, and the foot says how to raise it. For a Claude Code lead: `To raise it, type this in the lead's chat:` with `/brigade auto` or `/brigade turbo ` and **Copy**. For an Antigravity lead: `To raise it, use the Brigade panel in the Antigravity app.`
3. After a lower level the panel shows its warning that the lead was not told, with the line to copy, as it does in fallback mode today.

**Why.** Turbo lets a lead decide everything toward its goal. Most of what a browser page can do, a lead can do already with its own tools: it answers its own members' requests and stops them. Raising a level is what no model can do today. A model that drives the owner's browser could do it there with two presses.

**If the owner wants raising too:** point 1 goes, `canRaise` is true, and the mod takes a raise from S5.4's list through the pane's own path, logged first. S9's third point then covers Turbo as well.

### S4.5 Lines for the lead's chat

**Ask**, **Merge**, **Clean up** and the line after a lower level are shown with **Copy**. The owner pastes them in the lead's chat and sends them there, so they are the owner's own message. `canSend()` is false, which the panel handles today.

**If the owner wants sending:** for a Claude Code lead the mod could put the line in the prompt box, as its quick actions do, and the owner would press Enter there. For an Antigravity lead there is no such way from outside the app.

## S5. `claude-lead`

### S5.1 What is in the way

A Claude Code lead's roster, decision log and marks are files that its mod writes. Its ticks and its level are in the mod's own state, and the pull requests and the members' states are in its memory. The service has none of it. The mod already calls the service through the plugin's MCP server, with an `engine` input that no tool declares (`askService` in `brigade/register.tsx`).

The mod stays the only writer, and the only one to enforce the level. It tells the service what the pane shows, and fetches the owner's presses.

### S5.2 The command

1. `/brigade browser` counts only when the owner typed it at the prompt of this machine: the run's origin is `composer`. A message through Remote Control is refused with `Type it on the computer: it opens a browser there.`, because it would leave a signed-in page on a screen nobody is at.
2. It opens the pane first when it is closed, as `/brigade` does. When the pane is not placed, it says so and opens no browser.
3. The mod calls `status` with `engine: { config, browser: { open: { session } } }`. The service makes a seat, then a link, and opens the browser. Its answer is a random 128-bit seat key, which the mod keeps in module memory.
4. A session that has a seat sends its key with the next `/brigade browser`, and gets another page on the same seat.

### S5.3 The seat

1. A seat belongs to one connection and one session id. While it is in use, another claim to it without its key is refused with `This session still has an earlier seat. Try again in 15 seconds.` A seat is in use while a call of S5.4 is held, and for 15 seconds after the last.
2. The mod gives the seat up when the pane closes, and loses it on a module reload. On a clear or a resume that gives the session another id, the mod asks for a seat for the new id with the same key, and the lead with the old id leaves the list.
3. When no page is signed in and no link waits, the service answers `over` and the mod stops its calls. Nothing runs in a session where the owner never typed the command.

### S5.4 The two calls

Both are `status` with `engine: { config, browser: { seat, … } }`, and they pass the service's check on the config folder like the mod's other calls. A member's connection is refused.

**`state`** tells the service what the pane knows. The mod looks for a change on the pane's own ticks (every 5 and 10 seconds) and after each press, and calls when there is one. The answer comes at once. It holds:

- the session's name, the roster (`{ cards, todos }`), the ticks (`{ ticking, done }`), the level with its time and goal;
- the session's own decision log and marks;
- the members' moves, by card title, and the answers of `gh` that the pane has. The service runs no `gh` for a Claude Code lead.

Each part has the cap and the check that its file has in the mod (`checkRoster`, `checkLog`, `checkMarks`), and the whole is at most 1 MiB. A part that fails its check is an error in its view, as a damaged file is. The service keeps the newest state of each seat in memory, writes it nowhere, and drops it with the seat. `panel-view.ts` draws it by the same rules as an Antigravity lead's.

The members in the panel are those of the seat's connection, and one that was left behind whose job is on a card of the roster. A Claude Code member's own permission prompt is not there, because the service never sees it: it shows in that session, as today.

**`listen`** fetches presses. The service holds it for up to 10 seconds and answers at once when there is one. The mod calls it again after each answer, at least a second after the call before. It carries the results of the presses the mod applied.

| Press in the browser | What the mod does |
| --- | --- |
| Lower the level | `pressLevel`, and only when the level asked for is lower than the one in force when it is applied. It sets the level at once and then logs the Owner entry |
| **Read**, **Flag**, **Unflag**, **Mark all as read** | Finds the entries in this session's own log again by id and time, or the digest, and writes the marks in the marks file's own queue |
| Tick or untick a to-do | What a press on the box in the pane does |

That is the whole list. The mod refuses every other act and every unknown input. No press carries text that reaches the conversation.

**When nobody answers.** A press that the mod has not fetched after 5 seconds is withdrawn, and the panel says `The lead's session did not answer, so nothing changed.` One that was fetched and has no result after 15 seconds gets the panel's words for no answer, and the next snapshot shows what is so. Each press has an id, and the mod applies an id once.

Answering a permission request, **Stop** and **Take over** do not pass through the mod. The service does them, as for any lead.

### S5.5 The other ways

| Way | Why not |
| --- | --- |
| The service reads and writes the mod's files itself | Two writers on one marks file, with a queue in each. The ticks and the level are in no file, so it could set neither |
| Claude's lead state moves into the service, as Antigravity's is | One store, and the cleanest end state. It rewrites much of `brigade/register.tsx`, moves logs that exist, and makes the pane need the service. It is worth its own spec when the pane itself moves |
| The panel reads only, for a Claude Code lead | Much smaller. The owner could not clear a review or lower a level from the browser, which is most of its use |

### S5.6 What the lead can read

This adds no tool, and no data that a lead's tool reads, so the head-chef contract and its `SKILL.md` stay as they are. A lead that calls `status` with an `engine` input of its own meets S5.3's key. `docs/security/brigade.md` gets a row for it.

## S6. Who could reach it

| Who | What stops them | What is left |
| --- | --- | --- |
| A website in the owner's browser | `Host`, `Origin`, no cookie, no CORS, a token it cannot read, `frame-ancestors 'none'` | It can find out that something listens on the port |
| Another account on this computer, or a container or virtual machine that can reach its `127.0.0.1` | The token. The page it can fetch is empty | On Linux and macOS another account can see the opener's command line, so it can race the browser for the link. S3.2's point 5 makes the owner notice and puts it out. The pipe has no such reader |
| Another program of the owner's account | Nothing new | It can already use the service's pipe, claim to be a panel, press everything, and edit a level's file. `docs/security/brigade.md` says so, and the machine is out of the threat model's scope |
| A browser extension that may read every site, or a model that drives the owner's browser | Nothing: it sees the page and its presses look like the owner's | It can do what S4.3 lists for every live lead. It cannot raise a level (S4.4), send a line (S4.5) or reach the service's other tools |
| A model in a lead's session, over the pipe | It never gets a link, a code or a token. A seat's key keeps it from a seat that is in use | With an undeclared input it can make the service open a page on the owner's screen, or take a seat first and tell the page false data. The pane and the files are right, and the mod enforces the level |
| Text from a member, a pull request or a log | Text stays text: hashes for script and style, Trusted Types, links rebuilt from parsed parts | The wording itself, as in the pane today |

## S7. GRIM-63: grimoire's other pages

GRIM-63 wants a local channel between an agent and the pages of skills such as eagle-eye. Could this server serve them? **Its code could. The running server should not.**

- The same: the address, the one-time link, the token, the checks of S3.3 and their tests. `web.ts` therefore keeps them apart from the panel's calls, so another server can use them.
- Different: there, text from a page is data for an agent. Here, a press is the owner's act. One origin for both would let a script on a skill's page read the panel's token from `sessionStorage`.
- So such a channel needs its own port, its own tokens and its own spec. Nothing of it is designed or built here.

## S8. GRIM-125: the panel in Codex

It is being specified at the same time, in `docs/spec/0022-brigade-panel-codex.md`. Both need the same of the service, and neither designs it for the other:

| Both need | Here it is |
| --- | --- |
| A lead's id that does not depend on Antigravity's names for it | the seat's session id, and the chosen lead |
| A rule for each host of what counts as the owner's press | the token |
| A way from a lead to its open connection | S4.2 |
| A host file beside `bridge.js`, and the sentences that name the app in it | S4.1 |
| `panel.ts` split into who asks and what is done | S4.3 |
| A list of leads that says the harness | S4.2 |

Whichever is built first makes the split of `panel.ts` and the host's `words`, and the other uses them. With Codex's panel built, its conversations are live leads here with no further work in the browser. How a level is raised there is that spec's matter.

## S9. Threat-model changes

These need the owner's yes, and go into the same pull requests as the code. `docs/security/threat-model.md` says today that the service "answers on a local pipe and never on a network port", and `SECURITY.md` that it "opens no network port".

1. **Changed control.** The service may listen on `127.0.0.1`, on a port the system picks, from the owner's command or press until the last page is signed out. Spec 0020's "Never: open a localhost HTTP port" (S9) then stands for the panel in the Antigravity app only. An ADR records the change.
2. **New boundary: a request to the local web server.** Crosses: the owner's acts of S4.3. Controls: S3.2 and S3.3.
3. **Residual, no class covers it:** whoever can act in the owner's browser can act in a signed-in page. That is an extension with access to every site, and a model that drives the browser.
4. **Residual, no class covers it:** another account on a Linux or macOS computer can take a link before the browser does, and then read and press until the owner's page ends it.
5. **Widened:** the list of the owner's acts (R7, and **Merges and acts**) gains the browser panel: a lower level, a permission request's answer, a stop, a takeover, a mark and a tick.
6. **Data off the machine.** A press of a link opens `github.com` or `linear.app` in the browser, as from the Antigravity panel. The browser may sync its history, with the address of the page. Nothing else leaves.

## S10. If the owner wants a phone

K2 keeps the server on `127.0.0.1`. A phone is another device, so every answer in S6 changes:

- The service would listen on a network, or go through a tunnel or a relay that somebody runs. Each needs encryption, which a browser accepts only with a certificate it trusts.
- A one-time link that the service opens by itself no longer works. It would need a real sign-in: a device that is paired, and a way to see and end it.
- A stolen phone, a shared network and the relay itself become part of the threat model.

All of S3.2 and S3.3 would still be needed, and it would not be enough. Claude's Remote Control already reaches a Claude Code lead from a phone, with its chat and not its pane. Version 1 stays on this machine, and a phone gets a spec of its own.

## S11. How it is built

**Commands.** `athanor run check`, `athanor run plugin-test` and `athanor run validate`; `node --test brigade/service/<name>.test.mjs`; `node scripts/toc.mjs`. Each ticket raises the version in both plugin manifests.

**Always:** Node's own modules; `textContent` for every untrusted string; the docs of S9 in the pull request that makes them true.

**Ask first:** a change to a file that `brigade/register.tsx` imports, beyond the mod's own new code; a dependency; a listener on any address but `127.0.0.1`.

**Never:** a link, code or token in an answer on the pipe, a log, a file or a command's reply; a cookie; a CORS header; a raise of a level from a browser; a `gh` run for a Claude Code lead.

**Probes,** before the tickets that rest on them. Each is a throwaway in a test copy of the plugin, with its result written on the ticket.

| Probe | Question | If not |
| --- | --- | --- |
| P1, blocks `claude-lead` | Does `$.mcp.call` work from a timer of the mod, beside a call of the model's on the same server, held for 10 seconds, with 1 MiB, with no row in the transcript and no permission prompt? | Stop and ask. With no held call, the mod could ask every 2 seconds. With rows in the transcript, the panel could read only (S5.5) or wait |
| P2, blocks `web-door` | Does `explorer.exe` open an `http://127.0.0.1` address with a fragment in the default browser, whole, in Chrome, Edge and Firefox? And `open` and `xdg-open`, where someone can run them? | On Windows: `rundll32.exe url.dll,FileProtocolHandler`, with the same one argument |

**Tickets I would cut,** each one session, in this order:

| # | Ticket | It ends with | Tests |
| --- | --- | --- | --- |
| 1 | Probes P1 and P2 | Two answers on the item, and no code kept | none |
| 2 | `web-door`: the server, the link, the checks and its life (S3), with a page that says only that it is signed in | Claims 1 to 6 | `brigade/service/web.test.mjs` |
| 3 | `web-panel`: the panel in the browser for Antigravity leads (S4), **Open in browser**, `DESIGN.md`'s section, the ADR and S9's docs | Claims 7 to 11; the owner looks at the page before the merge | `brigade/service/panel.test.mjs`, `tests/brigade-panel.test.mjs` |
| 4 | `claude-lead`: `/brigade browser`, the seat, the state and the presses (S5) | Claims 12 to 16, and the owner's live run (17) | `brigade/service/members.test.mjs`, `brigade/set-roster.test.ts` |

Ticket 2 has no command and no button, so nothing can start the server until ticket 3. That is why S9's docs change there. Tickets 2 to 4 take the security pair on their diffs.

## S12. Claims

1. The service listens on no port before a link is made. Then it listens on `127.0.0.1` only, and stops when the last page is signed out or has ended and no link waits, and when the service ends.
2. A code signs in one page, once, within 60 seconds. Its second use is refused and ends the page that it signed in. A wrong, old or replaced code gets a `401`.
3. No code, token, port or address is in any answer on the pipe, in any file of the service's data folder or in its log, over a whole run of open, sign in, call and sign out. The opener gets the address as one argument with no shell, and no variable that S3.2 does not name.
4. A request with another `Host` (`localhost:<port>`, a name, another port), a `POST` with a missing or other `Origin`, with `Sec-Fetch-Site: cross-site`, with another content type or with more than 64 KiB, an `OPTIONS` and an unknown path are each refused with an empty body, with a right token too. No answer has an `Access-Control-` header or sets a cookie.
5. A token ends at sign-out, after 12 hours with no call, when a sixth page signs in (the one longest without a call), and with the service. Each later call with it gets a `401`.
6. A signed-in page does not keep the service alive and does not hold up a restart. A call that is being answered holds up a restart.
7. `GET /` gives the same bytes to everyone, with S4.1's policy as a header. In a real browser the page runs, a script that is added to it does not, and a page of another origin can neither frame it nor read it.
8. The list has live leads only, with their harness. A call for a lead that is not live is refused, and so is every tool that S4.3 does not name. An act reaches members of the chosen lead only.
9. A page opens and closes with no change of any lead's level. `panel_set_autonomy` from a page is refused for the level in force and for a higher one, also when the level fell between the drawing and the press, and for any goal.
10. A request with a long input cannot be allowed from a page that has not loaded all of it, also when another page has.
11. The panel in the Antigravity app does what it did: its tests pass unchanged but for the new button, and its policy has no `connect-src`.
12. `/brigade browser` acts for the origin `composer` only. The command run from Remote Control, by a model or by another plugin opens nothing. With the pane not placed it opens no browser.
13. The panel shows the same cards, to-dos, ticks, level, decisions, marks and pull requests of a Claude Code lead as its pane, within 15 seconds of a change. The service writes none of it to disk and runs no `gh` for it.
14. A mark, a tick and a lower level from the browser are written by the mod, through the paths of the pane, once each. A press that the mod did not fetch within 5 seconds is never applied later. The mod refuses any other act in a `listen` answer.
15. While a seat is in use, a claim to it without its key is refused, and so are a `state` and a `listen`. A member's connection gets no seat.
16. After the last page is signed out, the mod makes no more calls. In a session where the command was never typed it makes none.
17. Live, with the owner: one page in the default browser on Windows leads a Claude Code session and then an Antigravity conversation: a permission request answered, a decision flagged, a to-do ticked, a level lowered, a line copied.

## S13. Out of scope

- A phone or any other device (S10).
- Raising a level and sending a line from the browser (S4.4, S4.5).
- Moving the mod's files into the service, and retiring the pane (S5.5).
- A chat with the lead in the page.
- Ended leads and the logs of earlier ones (ADR 0017).
- The pane's meters for context, cache and use.
- A channel for grimoire's other pages (S7), and the panel in Codex (S8).
- A setting that turns the server off for good. Nothing listens until the owner asks.
- A check on who calls over the pipe (spec 0017, S1).

## S14. Questions for the owner

1. **Only on this computer?** The page would open in a browser on the same computer, and not on your phone. The lead picked this. A phone needs a real sign-in and a way in from outside, so it would be separate work.
2. **May the browser raise the level?** I drafted no. It can lower the level, and to go up you type `/brigade auto` or `/brigade turbo` in Claude, or use the panel in Antigravity. The reason: if you let Claude or another agent use your browser, it could press Turbo for you. Yes makes the page complete and takes that risk.
3. **Is a local web address all right?** Until now nothing could reach the Brigade service over a network address, not even from this computer. With this it can be reached from this computer only, and only from when you open the page until you sign out. A one-time link that the service opens itself signs you in.
4. **An agent in your browser can press the other buttons too.** It could allow a member's request, stop a member or mark a decision as read, and it would look like you. I drafted it as accepted. The other way is to leave **Allow once** out of the browser.
5. **On a Linux or macOS computer that several people use,** another user could take the one-time link before your browser does. Your page would say so and end theirs. I drafted it as accepted, as your computer is Windows, where this path is closed.

Signed: spec-browser-120
