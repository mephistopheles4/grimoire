# Spec: the Brigade panel in a browser, version 1

Status: Draft, revision 3, after Design round 2, the final one. In force when the owner merges it. S3 and S4 are built, for leads in the Antigravity app. Claude Code leads are ticket 4 of S11. One thing came after this text: the plan usage (GRIM-126) has a tool, `panel_open_plan`, that S4.3 does not name. It is refused from a browser, and the page itself remembers which plan is open.

Changed on 2026-12-04 by GRIM-165: rows 2 to 6 of the audit on GRIM-164, which the owner approved ("All 23"). What held no website and no steered model without another road is gone, and the text says what is so now. The seat's key was in row 2 and stayed: a steered model shares its mod's connection, and the key is what it lacks. So the answers to questions 2, 3 and 5 of S14, and the tickets of S11, are the record of what was first built.

Changed on 2026-12-09, on the owner's ask by voice, through the head-chef lead: the panel opens in Claude Desktop's Browser pane, as the Incantation page does, with a pop-out sign at its top right that opens it in the default browser (S3.6). The owner, on what is locked in the pane: nothing is. "The autonomy thing is literally just a file that you already have access to. I don't get why you're trying to protect me against you so much." So the page in the pane does what the page in the default browser does, and the allow stays refused from both, as before. Where there is no Browser pane, the default browser opens as before.

Changed again on 2026-12-09 by GRIM-346: `/brigade browser` opens the browser panel alone, with no Brigade pane beside the chat (the owner: "sounds good"), and the lead's tools need neither the pane nor the panel (the owner, through the head-chef lead's decision 123: "we should remove the guards for the Brigade tools completely, right?"). K5, S5.2, S5.3 and claims 12, 17 and 20 say what is so now.

Changed again on 2026-12-09 by GRIM-369. The owner, about the browser panel's missing Allow: "again, i reported this before, there is no reason to block that button...." Every browser page, in the pane or the default browser, now allows a held request and a list entry as the Brigade pane does, once that page has loaded the whole input (spec 0033, S5.2). The refusals of the two notes above are gone. Whether a lead presses Allow there is left to its own judgment and its harness's auto mode, with no rule here (the owner: "We can leave the judgment and auto mode decide without any rule").

Changed on 2026-12-11 by GRIM-439: the seat carries the owner's presses alone. The lead's state goes to the service by a report that the mod signs with its pane key, with or without a page, and the `state` call of S5 is refused. What S5 says of `state`, and of a false lead a model could show, no longer holds; [the security page](../security/brigade.md#the-brigade-panel-in-a-browser) says what does.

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
  - [S3.5 macOS and Linux](#s35-macos-and-linux)
  - [S3.6 The Browser pane of Claude Desktop](#s36-the-browser-pane-of-claude-desktop)
- [S4. `web-panel`](#s4-web-panel)
  - [S4.1 One page, two hosts](#s41-one-page-two-hosts)
  - [S4.2 Which lead](#s42-which-lead)
  - [S4.3 What a page may do](#s43-what-a-page-may-do)
  - [S4.4 The level and its goal](#s44-the-level-and-its-goal)
  - [S4.5 Lines for the lead's chat](#s45-lines-for-the-leads-chat)
- [S5. `claude-lead`](#s5-claude-lead)
  - [S5.1 What is in the way](#s51-what-is-in-the-way)
  - [S5.2 The command](#s52-the-command)
  - [S5.3 The seat](#s53-the-seat)
  - [S5.4 The two calls](#s54-the-two-calls)
  - [S5.5 The other ways](#s55-the-other-ways)
  - [S5.6 What the lead can read, and the docs](#s56-what-the-lead-can-read-and-the-docs)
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

**Objective.** The owner opens the Brigade panel of a lead on this machine in an ordinary browser. A lead in Claude Code is included, which no panel of the Brigade service shows today.

The owner's words on the item: "Claude would be able to use it too, right? I mean, right when we finish this stack, both anti-gravity and Claude could use it. I could even open it in my browser, right?" and "Yeah, let's file it."

**What the owner does.**

1. In a Claude Code lead the owner types `/brigade browser`. In the Antigravity app the owner presses **Open in browser** on the Brigade panel.
2. The default browser opens the panel on that lead. It asks for no password.
3. The panel shows what the panel in Antigravity shows, without the microphone's band: Sessions, Decisions, Pull requests and the autonomy level. The owner answers a permission request, marks decisions, ticks to-dos, stops or takes over a member and sets the level with its goal.
4. With more than one lead in the panel, **Change** shows the list, and the owner picks another. Each Claude Code lead joins by its own `/brigade browser`. An Antigravity lead is there by itself.
5. **Sign out** ends the page. So do opening another page and the end of the service. A page that is loaded again goes on. A new page starts with the lead that opened it, and each other Claude Code lead joins again by its own command.

**Done when** S12's claims hold, and the owner has led one Claude Code session and one Antigravity conversation from the same browser page.

**Driver.** `AGENTS.md` names none. The request sets two: one owner leads across harnesses, and the panel the owner already has is used again. Open choices lean to the smaller security surface, then to what is cheaper to reverse.

**Picks.** The owner settled the first. The others are drafted and marked; S14 asks about those that need the owner, and lists the rest.

| # | Pick | Whose | If the owner picks otherwise |
| --- | --- | --- | --- |
| K1 | The browser panel stands beside Brigade's pane in Claude Code | Owner's decision, 2026-12-03: "Beside it" | Settled |
| K2 | It works on this machine only | The lead's pick | S10 says what a phone would need. It is a spec of its own |
| K3 | The browser sets the autonomy level and its goal, as the panel in the Antigravity app does | Owner's decision, 2026-12-04 (GRIM-164, row 4). The first draft only lowered it | Settled |
| K4 | The panel copies a line for the lead's chat and never sends one, and has no microphone buttons | This spec's | S4.5 says what changes |
| K5 | The mod stays the only writer of a Claude Code lead's files. The lead's tools work in any session, with no pane or panel open; the first call of one makes the session a lead and starts the mod's reads, which then run with the pane open or closed. The pane and the browser panel are views of them | The owner's, 2026-12-09 (GRIM-346): "we should remove the guards for the Brigade tools completely, right?" This spec first said that the pane must be open | S5.5 says what the other ways cost |
| K6 | Version 1 opened a browser on Windows only; since GRIM-269 it opens on Windows, macOS and Linux | The owner's ask, "Can we unblock this from Mac, please?", and the head-chef lead's pick for the owner at level 3, for the owner's review (decision 756) | S3.5 says how |
| K7 | One page is signed in at a time | This spec's | Several pages would need a list of them, with a way to end each |

**Trade-off points.**

- **Security against ease.** A port is easier to reach than a pipe, so the page cannot write to a chat or switch the microphone (K4). Side taken: security against websites and steered models, and ease against everything else on the owner's machine.
- **Maintainability against one store.** Two kinds of lead keep their state in two places. Moving Claude's into the service would make one, and would rewrite much of the mod. Side taken: leave each where it is (K5).

**Stop conditions.** Stop and ask when probe P1 fails (S11), when a check of S3.3 has to be weakened for a browser to work, when an npm dependency seems needed, or when the mod would have to accept an act from anything but its own commands, its pane and S5.4's list.

**Target.** Windows 11. Tried by hand: Chrome, Edge and Firefox, at P2 and before ticket 3's merge. Expected and untried: other browsers. CI runs the same code on Linux with a stand-in for the opener.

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

New file `brigade/service/web.ts`, on Node's own `http` and `crypto`. No dependency. It takes the function that answers a call, so that it knows nothing of the panel.

### S3.1 When it listens

1. The service listens on no port until it makes a link. It then listens on `127.0.0.1` alone, on a port the system picks.
2. It stops listening when no page is signed in and no link waits, and when the service ends.
3. A page never keeps the service alive. The service ends after ten minutes with no connection and no member that needs it, as today, and restarts for a newer shim as today. A call from the page that is being answered is counted in `answering`, so a restart waits for it. A held `listen` (S5.4) is not counted.
4. The port is in no file, no log and no answer on the pipe.

### S3.2 The sign-in

1. **Who asks.** The mod, for `/brigade browser`, over the pipe (S5.2); or the panel in the Antigravity app, with a new app-only tool `panel_open_browser`. That tool has the guard of the panel's other tools: it refuses any call marked as the model's. Where the app names no conversation (the panel's fallback mode) no lead asks, so the button is not there and the tool refuses.
2. **The link.** The service makes a random 256-bit code and the address `http://127.0.0.1:<port>/#<code>`. The code works once, for 60 seconds. A new link first ends all that was there: the link before it, the page that is signed in, every connection and the port. The service then listens on a new port. So whoever held the old page or its connections cannot keep the new page out.
3. **Who opens it.** The service itself starts `explorer.exe`, by its full path in the folder `SystemRoot` names, with the address as one argument and no shell. The address is in no answer on the pipe, so no model, transcript or tool result has it. The opener runs in the service's data folder. Since 2026-12-09 the one exception is the Browser pane of Claude Desktop (S3.6), where the mod gets the address and hands it to the app's own tool.
4. **Whether it opened.** An opener that started counts as opened, whatever its exit code, because `explorer.exe` exits 1 also when it worked. One that still runs after 15 seconds is ended and counts too. Only one that could not be started is a failure.
5. **The exchange.** The page takes the code out of its address with `history.replaceState` before anything else, then sends `POST /sign-in` with it. The answer is a new random 256-bit token and the lead that asked. The service keeps both in memory and compares them as text.
6. **One page.** A page whose token has ended or whose port has closed says `This page has ended. To go on, open the panel again from your lead.` A code that was used or is wrong gets the same. The same words serve a lead in Claude Code and one in the Antigravity app.
7. **Where the token lives.** In the tab's `sessionStorage`, with the lead that asked, so a page that is loaded again goes on. It goes with each call in the `Authorization` header. It is in no cookie, which a browser sends to every port of `127.0.0.1`, other programs' servers included.
8. **When a token ends.** At **Sign out**, when a new link is made, and with the service. A tab that is closed does not sign out: the service listens and the seats stay until one of the other ends.
9. **What the command says.** `Opened the Brigade panel in your browser.`, or `The browser could not be opened on this machine.` The link is shown nowhere, also when the opener fails.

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
4. For `/call` and `/sign-out`: the token is that of the page that is signed in.

A failure of 1 to 3 is a `403`, `404`, `405`, `413` or `415` with an empty body. A failure of 4, and a code that is refused, is a `401` with an empty body. Every answer has `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Resource-Policy: same-origin`. A request has 10 seconds to arrive, and 32 connections may be open. Each carries one request: a second one ends it, and so does an unknown `Expect` header, which Node would answer by itself. A page sends neither.

Checks 1 to 3 hold browsers. A program can send any header it likes, so against a program only the token counts.

### S3.4 What is written to disk

| By | What |
| --- | --- |
| The service | No code, token, seat key, port or address, and no Claude Code lead's state. Its log gets the error's text on a failure, which never has the link in it. An answered permission request is recorded as the owner's, as today |
| The mod | What a press in the pane writes today: a mark, or an Owner entry for a level |
| Claude Code | Not known. The state of S5.4 and the seat key pass through it. P1 looks for both in what it writes |
| The browser | Its history keeps the address, perhaps with the used code, and may sync it to the browser's maker. The code is worth nothing after its one use or its 60 seconds. The tab's `sessionStorage` has the token and the lead, until the page signs out or the tab is closed, and the browser may write them to its own files. No answer may be stored |
| Others | What keeps or syncs the clipboard has a line the owner copied. On a managed computer, what records command lines has the address with its code |

### S3.5 macOS and Linux

Since GRIM-269 the panel opens there too (the head-chef lead's pick for the owner at level 3, for the owner's review, decision 756, on the owner's ask "Can we unblock this from Mac, please?"). The service starts `/usr/bin/open` on macOS and `/usr/bin/xdg-open` on Linux, by full path with the link as the one argument, and each opener, `explorer.exe` included, gets a fixed environment and never the service's ([Incantation modules](incantation/03-modules.md)). On a system with neither, `/brigade browser` answers `The browser panel cannot be opened on this system: it opens on Windows, macOS and Linux.`, the panel in the Antigravity app has no **Open in browser**, and the service makes no link.

**What it costs.** The one-time link is the opener's argument, so on Linux another account of a shared computer can read it from the command line, and a managed host's endpoint telemetry can carry it. That was why version 1 kept to Windows; it is the residual accepted for the Incantation page (decision 748), and it now covers this page too.

### S3.6 The Browser pane of Claude Desktop

Since 2026-12-09, on the owner's ask (see the top). The route is the Incantation page's ([Incantation modules](incantation/03-modules.md), incantation C27, GRIM-326), and the code is shared: `hasPane` and `showInPane` in `brigade/browser-panel.ts`.

1. **Where it opens.** `/brigade browser` and **Open in browser** in the pane first ask whether the engine lists both of the app's tools, `mcp__Claude_Browser__preview_start` and `mcp__ccd_view__show_pane`, by those exact names. When it does, the mod's `open` call carries `isInPane: true`. The service then makes the link as in S3.2, starts no opener, and answers the link with the seat and `Opened the Brigade panel beside the chat.` The mod gives the link to the first tool and has the second show the pane. It keeps the link nowhere. With no such tools, outside Claude Desktop, the call is as before and the default browser opens.
2. **When the pane refuses.** When either tool refuses or fails, the mod asks again without `isInPane`, with the seat key the first answer gave, so the default browser opens on the same seat and its new link ends the one the pane did not take. An older service, which knows no `isInPane`, opens the default browser itself and gives no link, and the mod then calls no tool.
3. **What the page in the pane may do.** The same as in the default browser: the tools of S4.3, Allow included since GRIM-369 (spec 0033, S5.2). Nothing more is locked there, by the owner's words above.
4. **The pop-out sign.** The snapshot of a page in the pane says `inPane: true`, and the page draws a small icon button, **Open in your browser**, at the right of the lead bar, or at the top right where no lead is chosen. Its press calls `panel_popout`, a tool of the page in a browser alone, which takes only `lead`. The service answers `Opening this page in your browser.`, and 200 ms later makes a new link for the default browser on that lead when it is live, or on none. That link ends the page in the pane, which then says that it has ended. The seat of a Claude Code lead stays, because a page that is being opened counts as one that is there. A page in the default browser has no sign, and its `panel_popout` is refused: `only the Brigade panel in the Browser pane opens itself in the default browser`, with `NEXT: Type /brigade browser in the lead's chat to open the panel again.`
5. **What it costs.** The link passes through the mod's `status` answer and the app's tool call, so Claude Code's own program and other plugins' `tool.call` hooks see it (outside the scope), as for the Incantation page. A model of the chat in Claude Desktop has the Browser pane's tools, and can read and press the page there; the owner took that above, and the same model could already drive a page in the default browser on that computer.

## S4. `web-panel`

### S4.1 One page, two hosts

1. `brigade/panel/panel.js` and `panel.css` stay one copy. A new `brigade/panel/browser.js` has the one function that `bridge.js` has, `connectHost()`, with the same answers. `assemble.ts` takes the host's file and its policy.
2. `connectHost()` gains two things. `words`, in both files, holds the sentences that name the app: the end of a page, the list of leads, and no lead. `leave`, only in the browser, signs the page out.
3. In the browser the policy is a response header: `default-src 'none'; script-src 'sha256-…'; style-src 'sha256-…'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'`. The page in the Antigravity app keeps its own policy as it is, with no `connect-src`.
4. `browser.js` keeps `bridge.js`'s four calls at once and its 30 seconds of patience. One `401` ends the page. So do twelve failed connections in a row, about half a minute; the page then keeps its token, so loading it again tries once more.
5. A link opens with `target="_blank"` and `rel="noopener noreferrer"`, and only to `https://github.com/` and `https://linear.app/`.
6. The page asks the browser not to translate it and not to check the spelling of what is typed, because both can send text to the browser's maker.
7. The wide layouts W1 to W5 of `brigade/panel/DESIGN.md` are there already. `DESIGN.md` gains one section for what a browser adds: the end of a page in each of its cases, the harness in the list of leads, **Sign out**, and, from ticket 4 on, under the list and for no lead the sentence `A Claude Code lead joins when you type /brigade browser in its chat.`

### S4.2 Which lead

A browser names no conversation, so the panel runs as it does in fallback mode today.

1. The page starts on the lead that asked for the link.
2. The list holds **live** leads only, each with its name, its harness and the first 8 characters of its id. An Antigravity lead is live while an open connection that shows the panel has called for that conversation; after a restart of the service that is from its next call on. When several have, the one that called last counts. A Claude Code lead is live while it has a seat (S5.3).
3. The panel shows one lead at a time. Nothing of one lead is drawn beside another's, so the Decisions tab still draws only the current lead's own log (ADR 0017): the lead that the owner chose.
4. Each call names its lead, and the service looks again, at each call, whether it is live. One that has gone is refused with the words the panel already knows, and the panel shows the list.
5. A page never holds a lead. It is no reason for a level to stay up, and closing it puts no level down.

### S4.3 What a page may do

`panel.ts` splits in two what `callOfPage` does now: finding out who asks and for which lead, and doing it. A page in the app and a page in a browser differ in the first part only.

1. `POST /call` takes `{ tool, inputs }`. `tool` is one of `panel_snapshot`, `panel_request_detail`, `panel_set_autonomy`, `panel_mark_decision`, `panel_toggle_todo`, `panel_answer_request`, `panel_stop_member`, `panel_take_over`, and since [spec 0026](0026-brigade-member-messages.md) `panel_member_messages`, and `panel_open_member` (GRIM-159), and since 2026-12-09 `panel_popout`, which only the page in the Browser pane may use (S3.6). Every other name is refused: the service's own tools for leads, `panel_open_browser` and `panel_mic_command` included. The inputs are checked as they are for the app, and a snapshot for a browser never holds the microphone's state.
2. An act runs as the owner, on the connection of the chosen lead and under that lead's own key, so a member of another lead is out of its reach. For an Antigravity lead the key is the connection with the conversation, as today. For a seat it is the bare connection, which is how the service files the members that a Claude Code lead started. That holds for finding its members, for an answer, for a stop and for a takeover.
3. "The whole input was loaded before **Allow once**" is kept for each page by itself. One page's loading does not let another allow.
4. The panel's own guards stay: the half second before a new request's buttons work, the two presses for **Stop**, the digest for **Mark all as read**.

### S4.4 The level and its goal

1. `panel_set_autonomy` from a browser takes a level of 1 to 3 and a goal, as from the panel in the Antigravity app. For a Claude Code lead the mod sets them (S5.4).
2. After a lower level the panel shows its warning that the lead was not told, with the line to copy, as it does in fallback mode today.

### S4.5 Lines for the lead's chat

**Ask**, **Merge**, **Clean up** and the line after a lower level are shown with **Copy**. The owner pastes them in the lead's chat and sends them there, so they are the owner's own message. `canSend()` is false, which the panel handles today.

The microphone's band stays out for the same reason. What Incantation hears can count as the owner's words, so a page that can unmute the microphone has a way to send a line after all.

**If the owner wants sending:** for a Claude Code lead the mod could put the line in the prompt box, as its quick actions do, and the owner would press Enter there. For an Antigravity lead there is no such way from outside the app.

## S5. `claude-lead`

### S5.1 What is in the way

A Claude Code lead's roster, decision log and marks are files that its mod writes. Its ticks and its level are in the mod's own state, and the pull requests and the members' states are in its memory. The service has none of it. The mod already calls the service through the plugin's MCP server, with an `engine` input that no tool declares (`askService` in `brigade/register.tsx`).

The mod stays the only writer, and the only one to enforce the level. It tells the service what the pane shows, and fetches the owner's presses.

### S5.2 The command

1. `/brigade browser` counts only when the owner typed it at the prompt of this machine: the run's origin is `composer`. A message through Remote Control is refused with `Type it on the computer: it opens a browser there.`, because it would leave a signed-in page on a screen nobody is at.
2. It opens no pane (GRIM-346): the browser panel is a view. When the mod's reads are not running, it starts them; they go on while the seat holds (S5.3). Plain `/brigade` opens the pane.
3. The mod calls `status` with `engine: { config, browser: { open: { session } } }`. The service makes a seat, then a link, and opens the browser. Its answer is a random 128-bit seat key, which the mod keeps in module memory.
4. A session that has a seat sends its key with the next `/brigade browser`, and gets a new page on the same seat.
5. With no service the command says what the mod's other calls say today. When Claude Code refuses the call before it leaves, the command says that, with Claude Code's words. An answer with no seat key comes from an older service that still runs: `The Brigade service is being updated. Try again when no member is running.`
6. In a chat whose connection is older than the service, the command also says that, and what to do (GRIM-173).

**Whose call it is.** The service refuses `engine.browser` from a connection that can show the panel, from Codex, from a call that names a conversation, and from a member's connection: none of them has a mod, and a member is not a lead. A model can write the same call, and Claude Code's permission for `status` is the control there. It can so open a page on the owner's screen, or show the page a false lead, also in the place of one that is there. It has not the key of its own mod's seat (S5.3), so a press on that false lead never reaches its mod, and raises nothing.

### S5.3 The seat

1. A seat belongs to one connection and one session id. A session id has one seat over all connections, and is never the id of a live Antigravity lead. The last to ask for a session id has its seat, and an earlier one goes at once. Every later call needs the key, because a model's calls come on the same connection as its mod's.
2. The seat and all that the service has of that lead are dropped when the mod gives it up, which it does when its reads stop; when its connection ends; when the service answers `over`; and 15 seconds after its last call, so also after a module reload, which loses the key.
3. On a clear or a resume that gives the session another id, the mod asks for a seat for the new id with the same key, and the lead with the old id leaves the list.
4. When no page is signed in and no link waits, the service answers `over`, to a held `listen` at once, and the mod stops its calls. It stops too when a call fails. Nothing of the seat runs in a session where the owner never typed the command.
5. The pane's close leaves the seat and the reads (GRIM-346). The reads stop at the next roster tick when no pane is listed, no seat holds and the session has called no lead tool since the module loaded. No footer chip is drawn while no pane is listed.

### S5.4 The two calls

Both are `status` with `engine: { config, browser: { seat, … } }`, and they pass the service's check on the config folder like the mod's other calls.

**`state`** tells the service what the pane knows. The mod looks for a change on the pane's own ticks (every 5 and 10 seconds) and after each press, and calls when there is one. The answer comes at once. It holds:

- the session's name, the roster (`{ cards, todos }`), the ticks (`{ ticking, done }`), the level with its time and goal;
- the decision entries that the pane draws, without those it leaves out, and the marks. The digest of **Mark all as read** is then the same on both sides;
- the members' moves, by card title, and the answers of `gh` that the pane has. The service runs no `gh` for a Claude Code lead.

The roster, the log and the marks have the check that their file has in the mod (`checkRoster`, `checkLog`, `checkMarks`), and one that fails is an error in its view, as a damaged file is. Of the rest the service takes the fields it knows in the form it can draw and leaves what it does not know, because the mod can be of another version. The whole is at most 1 MiB, and a state with no level is refused. The service keeps the newest state of each seat in memory and writes it nowhere. `panel-view.ts` draws it by the same rules as an Antigravity lead's.

The members in the panel are the seat's own (S4.3, point 2), and one that was left behind when a roster card is about it by the rule of `memberOf`, whatever its harness. Since GRIM-292 the pane draws the same members, by the ids that the service's list of what waits on the owner names as its connection's own (spec 0006, "Steered"); before that list first answers, or with an older service, it draws every lead's. A Claude Code member's own permission prompt is not there, because the service never sees it: it shows in that session, as today.

**`listen`** fetches presses. The service holds it for up to 10 seconds and answers at once when there is one, or when a restart is asked for. The mod calls it again after each answer, at least a second after the call before. It carries the results of the presses the mod applied.

| Press in the browser | What the mod does |
| --- | --- |
| A level of 1 to 3, with or without a goal | Without a goal `pressLevel`, the slider's own path. With one, the path of the mode command, with the press's own entry in the log. A lower level is set at once and then logged; a higher one is logged first. The log says Owner. When the level or the goal is then not as pressed, the panel says so |
| **Read**, **Flag**, **Unflag**, **Mark all as read** | Finds the entries in this session's own log again by id and time, or the digest, and writes the marks in the marks file's own queue |
| Tick or untick a to-do | What a press on the box in the pane does |

That is the whole list. The mod refuses every other act, and leaves a field that it does not know. A goal is the one text in a press: the lead reads it with its level, as it reads a goal from the slider or a mode command.

**When nobody answers.** A press that the mod has not fetched after 5 seconds is withdrawn, and the panel says `The lead's session did not answer, so nothing changed.` One that was fetched and has no result after 15 seconds gets the panel's words for no answer, and the next snapshot shows what is so. Each press has an id, and the mod applies an id once.

Answering a permission request, **Stop** and **Take over** do not pass through the mod. The service does them, as for any lead.

### S5.5 The other ways

| Way | Why not |
| --- | --- |
| The service reads and writes the mod's files itself | Two writers on one marks file, with a queue in each. The ticks and the level are in no file, so it could set neither |
| Claude's lead state moves into the service, as Antigravity's is | One store, and the cleanest end state. It rewrites much of `brigade/register.tsx`, moves logs that exist, and makes the pane need the service. It is worth its own spec when the pane itself moves |
| The panel reads only, for a Claude Code lead | Much smaller. The owner could not clear a review or lower a level from the browser, which is most of its use |
| Every open pane joins by itself | No command in each lead. Each session with a pane would ask the service every few seconds, also when the owner never uses a browser |

### S5.6 What the lead can read, and the docs

This adds no tool, and no data that a lead's tool reads. The head-chef contract defines the level as set by a press on the pane's slider, in its footer popover or by a command. Ticket 4 adds a press in the browser, there and in the files made from it. `docs/brigade-pane.md` gets a short section on the browser, in tickets 3 and 4.

## S6. Who could reach it

| Who | What stops them | What is left |
| --- | --- | --- |
| A website in the owner's browser | `Host`, `Origin`, no cookie, no CORS, a token it cannot read, `frame-ancestors 'none'` | It can find out that something listens on the port |
| A member in a sandbox, such as Codex's | The token is in no file of the service's, though the browser may keep it in its own, and the code is on one command line, for one use within 60 seconds. P2 found that a command in Codex's sandbox could not connect (GRIM-128, 2026-12-04, Windows, one sandbox setting) | Another sandbox may let it. It would have to be faster than the browser, and the next link ends its sign-in |
| Text from a member, a pull request or a log | Text stays text: hashes for script and style, Trusted Types, links rebuilt from parsed parts | The wording itself, as in the pane today |

A program, another account or an extension on the owner's computer is the machine's side, which the [threat model's scope](../security/threat-model.md#scope) leaves out. A model in a lead's session that writes the mod's own call is S5.2's. A model that the owner lets drive their browser can read and press in the page what they can, a level with its goal included: the owner took that with row 4 of the audit on GRIM-164.

## S7. GRIM-63: grimoire's other pages

GRIM-63 wants a local channel between an agent and the pages of skills such as eagle-eye. Could this server serve them? **Its code could. The running server should not.**

- The same: the address, the one-time link, the token, the checks of S3.3 and their tests. `web.ts` knows nothing of the panel, so another server can use it.
- Different: there, text from a page is data for an agent. Here, a press is the owner's act. A browser does not keep two pages of one origin apart, so a script on a skill's page could stand in for the panel.
- So such a channel needs its own port, its own tokens and its own spec. Nothing of it is designed or built here.

## S8. GRIM-125: the panel in Codex

It is being specified at the same time, in `docs/spec/0022-brigade-panel-codex.md`. Both need the same of the service, and neither designs it for the other:

| Both need | Here it is |
| --- | --- |
| A lead's id and key that do not depend on Antigravity's names for them | the seat's session id, and its bare connection as the key |
| A rule for each host of what counts as the owner's press | the token |
| A way from a lead to its open connection | S4.2 |
| A host file beside `bridge.js`, and the sentences that name the app in it | S4.1 |
| `panel.ts` split into who asks and what is done | S4.3 |
| A list of leads that says the harness | S4.2 |

Whichever is built first makes the split of `panel.ts` and the host's `words`, and the other uses them. With Codex's panel built, its conversations are live leads here with no further work in the browser. How a level is raised there is that spec's matter.

## S9. Threat-model changes

These need the owner's yes, and go into the same pull requests as the code. `docs/security/threat-model.md` says today that the service "answers on a local pipe and never on a network port", and `SECURITY.md` that it "opens no network port".

1. **Changed control.** The service may listen on `127.0.0.1`, on a port the system picks, from the owner's command or press until the page is signed out. Spec 0020's "Never: open a localhost HTTP port" (S9) then stands for the panel in the Antigravity app only. An ADR records the change.
2. **New boundary: a request to the local web server.** Crosses: the owner's acts of S4.3, and what the panel shows. Controls: S3.2, S3.3 and S5.2.
3. **Residual:** a website in the owner's browser can find out that something listens on the port, and nothing more. A steered model can do what S5.2 and the end of S6 say.
4. **Widened:** the list of the owner's acts (R7, and **Merges and acts**) gains the browser panel: a level with its goal, a permission request's answer, a stop, a takeover, a mark and a tick.
5. **Data off the machine:** a press of a link opens `github.com` or `linear.app`, as from the Antigravity panel. The service and the page send nothing else off the machine.
6. **The data table** of `docs/security/brigade.md` gains the Claude Code lead's state, the code, the token and the seat key, with where each lives and can go.

## S10. If the owner wants a phone

K2 keeps the server on `127.0.0.1`. A phone is another device, so every answer in S6 changes:

- The service would listen on a network, or go through a tunnel or a relay that somebody runs. Each needs encryption, which a browser accepts only with a certificate it trusts.
- A one-time link that the service opens by itself no longer works. It would need a real sign-in: a device that is paired, and a way to see and end it.
- A stolen phone, a shared network and the relay itself become part of the threat model.

All of S3.2 and S3.3 would still be needed, and it would not be enough. Claude's Remote Control already reaches a Claude Code lead from a phone, with its chat and not its pane. Version 1 stays on this machine, and a phone gets a spec of its own.

## S11. How it is built

**Commands.** `athanor run check`, `athanor run plugin-test` and `athanor run validate`; `athanor run scan -- skills/head-chef` for ticket 4; `node --test brigade/service/<name>.test.mjs`; `node scripts/toc.mjs`. Each ticket raises the version in both plugin manifests.

**Always:** Node's own modules; `textContent` for every untrusted string; the docs of S9 in the pull request that makes them true.

**Ask first:** a change to a file that `brigade/register.tsx` imports, but for `brigade/start-run.ts`, where ticket 4 adds the new `engine` inputs and answers; a dependency; a listener on any address but `127.0.0.1`.

**Never:** a link, code or token in an answer on the pipe, a log, a file or a command's reply; a cookie; a CORS header; a microphone command from a browser; a `gh` run for a Claude Code lead.

**Probes,** before the tickets that rest on them. Each is a throwaway in a test copy of the plugin, with its result written on the ticket.

| Probe | Question | If not |
| --- | --- | --- |
| P1, blocks `claude-lead` | (a) Does `$.mcp.call` work from a timer of the mod, beside a call of the model's on the same server, held for 10 seconds, with no permission prompt? Which name does Claude Code give in `initialize`? (b) Does one call with 1 MiB end within a second, with the pane still drawing? (c) With a marker text in a `state` call and in the answer to `open`: is it in the transcript, the session's file, Claude Code's logs and cache, or a Remote Control view? (d) Does a `tool.call` hook of the mod see a model's and a subagent's `status` call, and not the mod's own? | Stop and ask, with what was found. (a) The mod could ask every 2 seconds. (b) The state could be cut to what one view needs. (c) The owner decides what may be written there. (d) The service could look for a mark in the model's call that the mod's has not |
| P2, blocks `web-door` | Started as S3.2 starts it, does `explorer.exe` open an `http://127.0.0.1` address with a fragment in the default browser, whole, in Chrome, Edge and Firefox? And, which blocks nothing: can a command in Codex's sandbox connect to `127.0.0.1`? | `rundll32.exe url.dll,FileProtocolHandler`, by its full path and with the same one argument. The second answer goes into S6's row. If such a command can connect, the owner hears it before ticket 3 |

**Tickets I would cut,** each one session, in this order:

| # | Ticket | It ends with | Tests |
| --- | --- | --- | --- |
| 1 | Probes P1 and P2 | Their answers on the item, and no code kept | none |
| 2 | `web-door`: the server, the link, the checks and its life (S3). Its page says only that it is signed in, and the tests give it a function of their own that answers `/call` | Claims 1 to 6, without the seats of claim 6 | `brigade/service/web.test.mjs` |
| 3 | `web-panel`: the panel in the browser for Antigravity leads (S4), **Open in browser**, `DESIGN.md`'s section, the ADR and S9's docs | Claims 7 to 11; the owner looks at the page before the merge | `brigade/service/panel.test.mjs`, `tests/brigade-panel.test.mjs` |
| 4 | `claude-lead`: `/brigade browser`, the seat, the state and the presses (S5), and the contract's words for the level | Claims 12 to 17, the seats of claim 6, and the owner's live run (18) | `brigade/service/members.test.mjs`, `brigade/set-roster.test.ts` |

Ticket 2 has no command and no button, so nothing can start the server until ticket 3. That is why S9's docs change there. Tickets 2 to 4 take the security pair on their diffs.

## S12. Claims

1. The service listens on no port before a link is made. Then it listens on `127.0.0.1` only, and stops when the page is signed out or has ended and no link waits, and when the service ends.
2. A code signs in one page, once, within 60 seconds. A used, wrong or old code gets a `401` with an empty body. A new link ends the page before it, its connections and its port at once, also when those connections are all held open, and the new page signs in on another port.
3. No code, token, port or address is in any answer on the pipe, in any file of the service's data folder or in its log, over a whole run of open, sign in, call and sign out. The opener is `explorer.exe` by its full path and gets the address as one argument with no shell. One that exits 1 gives the command's first line, and one that cannot be started gives the second. Off Windows no link is made.
4. A request with another `Host` (`localhost:<port>`, a name, another port), a `POST` with a missing or other `Origin`, with `Sec-Fetch-Site: cross-site`, with another content type or with more than 64 KiB, an `OPTIONS` and an unknown path are each refused with an empty body, with a right token too. No answer has an `Access-Control-` header or sets a cookie.
5. A token ends at sign-out, when a new link is made, and with the service. Each later call with it gets a `401`, or finds its port closed. A page that is loaded again goes on with its token and its lead, and so does one whose calls failed for a moment.
6. A signed-in page does not keep the service alive and does not hold up a restart, also with two seats that each have a held `listen`. A call from the page that is being answered does hold up a restart.
7. `GET /` gives the same bytes to everyone, with S4.1's policy as a header. In a real browser the page runs, a script that is added to it does not, and a page of another origin can neither frame it nor read it.
8. The list has live leads only, with their harness. A call for a lead that is not live is refused, and so is every tool that S4.3 does not name, `panel_mic_command` among them. An act reaches members of the chosen lead only. No snapshot for a browser holds the microphone's state.
9. A page opens and closes with no change of any lead's level. `panel_set_autonomy` from a page sets a level of 1 to 3 and a goal, by the rules that hold in the app.
10. A request with a long input cannot be allowed from a page that has not loaded all of it, also when another page has.
11. The panel in the Antigravity app does what it did: its tests pass unchanged but for the new button, and its policy has no `connect-src`.
12. `/brigade browser` acts for the origin `composer` only. The command run from Remote Control, by a model or by another plugin opens nothing. Since GRIM-346 it opens no pane.
13. The mod's own `status` call with `engine.browser` reaches the service through the mod's own hooks, and when Claude Code does not pass it on, the owner reads why. The service refuses such a call from one that shows the panel, from Codex, from a call that names a conversation and from a member.
14. The panel shows the same roster cards, to-dos, ticks, level, decisions, marks and pull requests of a Claude Code lead as its pane, within 15 seconds of a change. Its member cards are the lead's own by S5.4: with two leads, each with a member that has no roster card, each lead's list has its own member and not the other's. The service writes none of it to disk and runs no `gh` for it.
15. From a page on a Claude Code lead, a request of a member that the lead started is answered, and a member taken over there is shown in full by the lead's own `status`.
16. A mark, a tick and a level with its goal from the browser are written by the mod, through the paths of the pane, once each. A press that the mod did not fetch within 5 seconds is never applied later. The mod refuses any other act in a `listen` answer, and leaves a field that it does not know.
17. A session id has one seat, which the last connection to ask for it has. A `state`, a `listen`, a `move` and a `leave` without its key are refused, also from the same connection, and with its key from another. A seat and its state are gone when its connection ends, and 15 seconds after its last call. After the page is signed out the mod makes no more calls, and in a session where the command was never typed it makes none for the seat. Since GRIM-346 the pane's close leaves the seat.
18. Live, with the owner: one page in the default browser on Windows leads a Claude Code session and then an Antigravity conversation: a permission request answered, a decision flagged, a to-do ticked, a level lowered, a line copied.
19. Since 2026-12-09 (S3.6): with both of the Browser pane's tools listed, `/brigade browser` gives the link to the pane and starts no opener; when either tool refuses, or neither is listed, the default browser opens on the same seat. The page in the pane has `inPane` in its snapshot, and its `panel_popout` opens the default browser on its lead, ends the page in the pane and keeps the seat. A page in the default browser has no `inPane`, and its `panel_popout` is refused.
20. Since GRIM-346: the lead's tools, `set_roster` among them, work with no pane or panel open, and their first call starts the reads. A session that never called one and has no pane and no seat runs no reads. `/brigade browser` opens no pane.

## S13. Out of scope

- A phone or any other device (S10), and macOS and Linux (S3.5).
- Sending a line and the microphone in the browser (S4.5).
- Moving the mod's files into the service, and retiring the pane (S5.5).
- A chat with the lead in the page.
- Ended leads and the logs of earlier ones (ADR 0017).
- The pane's meters for context, cache and use.
- A channel for grimoire's other pages (S7), and the panel in Codex (S8).
- A setting that turns the server off for good. Nothing listens until the owner asks.
- A record that tells a press in the browser from one in the app (S14, question 6).
- A check on who calls over the pipe (spec 0017, S1).

## S14. Questions for the owner

1. **Only on this computer?** The page would open in a browser on the same computer, and not on your phone. The lead picked this. A phone needs a real sign-in and a way in from outside, so it would be separate work.
2. **May the browser raise the level?** I drafted no. It can lower the level, and to go up you type `/brigade auto` or `/brigade turbo` in Claude, or use the panel in Antigravity. The reason: if you let Claude or another agent use your browser, it could press Turbo for you. Yes makes the page complete and takes that risk.
3. **Is a local web address all right?** Until now nothing could reach the Brigade service over a network address, not even from this computer. With this it can be reached from this computer only, and only from when you open the page until you sign out or close it, 12 hours at most. A one-time link that the service opens itself signs you in. One gap is left: in a Claude session that you opened with hooks off, as for a stranger's branch, a misled model could open the page too, and only Claude's own permission question stands before it.
4. **Is it all right that whatever can use your browser can read and press in this page?** An agent in your browser, or an extension that may see every site, would see what the panel shows of each lead that is in it: private repository names, your decisions, your goal, and the full text of a permission request, which can hold a password or a key. An agent sends what it reads to its maker. It could also allow a member's request, stop a member or mark a decision as read, and it would look like you. I drafted it as accepted. The other way is to leave permission requests out of the browser, and to answer them in the lead's own app.
5. **Windows first?** On Linux and macOS another user of the same computer could take the one-time link before your browser does. I drafted Windows only, as that is your computer, and wrote down how the other two could follow.
6. **Should the record say that an answer came from the browser?** Today it says only "owner". If something in your browser ever pressed for you, you could not tell from the record. It would be one more word in the record and one line in the log for each sign-in. I left it out, because your limit for extra guards is zero.

**Good to know,** with no answer needed unless you mind:

- Each Claude lead joins the page by its own `/brigade browser`. The list does not find them by itself.
- Brigade's pane in Claude has to stay open. When you close it, that lead leaves the browser.
- **Ask**, **Merge** and **Clean up** give you a line to copy into the lead's chat. The page sends nothing there.
- The voice buttons are not in the browser.
- One page works at a time. Loading the page again ends it. You then open a new one from a lead, and every other Claude lead has to join again by its own `/brigade browser`.

Signed: spec-browser-120
