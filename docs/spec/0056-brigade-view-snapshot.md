# Spec: one view snapshot of a lead, gathered by the Brigade service and read by every adapter, version 1

Status: Draft, revision 1. In force when the owner merges it.
Request: GRIM-426. It builds on [spec 0032](0032-brigade-shared-view.md) (the shared view rules) and changes how the Brigade pane ([spec 0021](0021-brigade-panel-browser.md) for the browser seat) and the Brigade panel ([spec 0020](0020-brigade-panel-antigravity.md), [spec 0022](0022-brigade-panel-codex.md)) get their data. Anything this spec does not name stays as those specs say.
Tier: Thorough, the owner's pick, relayed by the lead. It is cut into eight tickets (S10). T3 matches the sensitive label "auth" (S4.3) and takes the sensitive route.
It settles findings 4, 5 and 18 of the lead's read-only architecture review at `c94c48c2` for the snapshot's path, and answers finding 15 by leaving the mic out (S2.1).

<!-- toc -->

- [S1. Objective, driver and trade-offs](#s1-objective-driver-and-trade-offs)
- [S2. What holds today](#s2-what-holds-today)
- [S3. The snapshot](#s3-the-snapshot)
- [S4. Gathered once, by the service](#s4-gathered-once-by-the-service)
- [S5. How an adapter learns of a change](#s5-how-an-adapter-learns-of-a-change)
- [S6. Size: caps, and the header naming what was left out](#s6-size-caps-and-the-header-naming-what-was-left-out)
- [S7. The schema: where it lives and how it changes](#s7-the-schema-where-it-lives-and-how-it-changes)
- [S8. The adapters, and the acts](#s8-the-adapters-and-the-acts)
- [S9. GRIM-427, Open in terminal](#s9-grim-427-open-in-terminal)
- [S10. Tickets](#s10-tickets)
- [S11. Claims](#s11-claims)
- [S12. Left out](#s12-left-out)
- [S13. Picks for the owner to confirm](#s13-picks-for-the-owner-to-confirm)

<!-- /toc -->

## S1. Objective, driver and trade-offs

**Objective.** The Brigade service gathers what a lead's view needs once, into one snapshot with a written, versioned shape, `brigade.view/1`. Every adapter only reads that snapshot and draws it: the Brigade pane in Claude Code, the Brigade panel in Antigravity and Codex, the panel in a browser, a later MCP App board, and the lead's own read tool. Each runs the snapshot through `brigade/view-model.mjs` (spec 0032) and draws it in its own way. Every act (stop, resume, answer, send, a level, a mark) still goes through the service's tools, or through the host tool that owns it today. Nothing in the shape or the gathering is specific to one harness or one operating system.

**Driver.** The owner's words, in the lead's chat, 2026-12-10, after the lead compared Brigade with tafereel's export:

- "Honestly, that's exactly how I envision adapters would always work."

and, relayed by the lead with this session's start: adapters should always work this way; the service gathers the data once, each adapter only reads it and draws, and every act still goes through the service's tools. AGENTS.md names no business driver.

**Trade-off points.**

- **Maintainability against performance efficiency.** One whole snapshot is rebuilt when any part of it changes, so a member's context figure moving each turn redraws every open adapter. Side taken: one snapshot. Bound: building the full case (S6.2) takes at most 50 ms on the owner's machine, measured in T1; over that, stop and ask.
- **Functional suitability against security (data off the machine).** The lead's read tool returns what the pane shows, which is more than its tools return today: the owner's marks on decisions, plan usage and pull request states. That text goes to the lead's model provider, as everything the lead reads does. Side taken: the lead reads what the pane shows, but for outside text no lead tool gives today (S8.4, Q3). Driver: the owner's words above, and AGENTS.md's rule that pane data says whether the lead can read it.
- **Compatibility against simplicity.** A newer mod can talk to an older service while members live (the service restarts only on the owner's word). Side taken: the service serves the previous major for one release after a change of major (S7.3), at the cost of two builders for that release.
- **Reliability.** Each answer is the whole snapshot, never a difference against an earlier one, so a lost answer costs nothing and an adapter never rebuilds state from a chain.

## S2. What holds today

| Adapter | Gathers | Refreshes |
| --- | --- | --- |
| Brigade pane (`register.tsx`, `view.ts`) | The roster, decision log and marks from the plugin's data folder; member records and messages from the service's records folder; live sessions and context meters from the engine's session files and transcripts; pull requests by its own `gh pr list` and `gh pr view`; usage from the engine; the owner's list and requests from the service's `status` | Five timers: roster 5 s, members and transcripts 10 s, `gh` 60 s, copy line 60 s, waits 3 s; the level 5 s |
| Brigade panel, app and browser (`panel.js`, `bridge.js`, `browser.js`) | One untyped object from the service's `viewOf` (`service/panel-view.ts`), through `panel_snapshot` as an app tool result or over `POST /call` | The page polls every 2.5 s (0.5 s with the mic on) |
| The service for the panel (`panel-view.ts`, `leads.ts`, `pulls.ts`, `usage.ts`) | An app lead's roster, ticks, log, marks and level from its own folder; member records and figures in memory; `gh` for looked-at leads; `agy usage --json`, Codex's rate limits and each install's plan file | `gh` 60 s a repository; usage every 5 min; built anew at each poll |
| A Claude Code lead's state in a browser (`seats.ts`) | The mod relays what its pane shows to the service through a seat, while a browser page is open | Seat call held up to 10 s |
| The lead's read tools | `status` and `read` (service), `read_context` and `read_autonomy` (mod) | On call; `wait` holds up to 50 s on one member or the inbox |

The snapshot has no shape name, no version and no change counter. Each list has its own cap (50 cards, 50 to-dos, title 80 characters, text 300, three pull requests a card, a request's shown input 2,000 characters), and only the decisions' `hasMoreHistory` and the pull requests' `unavailable` say that something is missing. `gh` runs twice for the same repository when the pane and a panel both look at it.

**S2.1 What the architecture review found, and what this spec does with it.**

| Finding | Today | Here |
| --- | --- | --- |
| 4. A card's word and group are decided in six places | `view-model.mjs` `lookOf` (the page alone), `view.ts` `movedLook` and `shownLook`, `dispatch.ts` `DRAWN_AS` and `liveOf`, `roster.ts` `rowMove`, `panel-view.ts` `movesOf`, and colours in `register.tsx`. A failed member with no roster card shows under Done and stopped in the pane and as failed under Working in the panel. | Settled: the snapshot carries each card's final word and group, decided once (S4.4). GRIM-195 is folded into T1 and T5a. |
| 5. A lead has three ids, a hand-built key and several "who steers" rules | The lead key `connection[:conversation]` is built by hand in five places and parsed in five; members of a lead are scoped by `of`, `ofConnection`, `seats.ts` `membersOf` and `dispatch.ts` `scopedMembers`, with different case handling. | Settled for the snapshot: it is keyed by the Brigade lead id and takes a lead's members from one query (S4.5, T0). The other callers are the finding's own follow-up. |
| 15. Run-folder files are read with different meanings | The mic band and the service read `run/voice` and `run/mic` themselves. | Not taken: the mic stays out of the snapshot (S12). Its parser half is the finding's own fix. |
| 18. Five mod-side callers of the service, five failure mappings | Each caller connects and maps a failure its own way. | Settled for the snapshot: the mod's snapshot read and lead report go through one client (S8.1, T3). The other five callers are the finding's own follow-up. |

## S3. The snapshot

**S3.1 The header.** Every snapshot starts with:

| Field | Holds |
| --- | --- |
| `schema` | `brigade.view/1` |
| `epoch` | A random id the service makes at each start. A version from another epoch means nothing. |
| `version` | This lead's change counter in this epoch, a whole number from 1 that only grows (S5.1). |
| `lead` | The lead's Brigade id. |
| `audience` | `page` or `lead` (S6.1). |
| `builtAt` | When the service built it, in milliseconds since 1970. |
| `omitted` | What was left out, one entry each (S6.3). Empty when nothing was. |
| `errors` | A section that could not be read, by section, in the service's fixed words, as `viewOf` gives them today. |

**S3.2 The sections.** What `viewOf` returns today, named and typed:

- `cards`: each card with its title, work, settings, `since`, and its final `word` and `group` (S4.4); its member's harness, state, figures (context, burn) and `acts` (S8.5); up to three `pulls`; and its quick action with its digest.
- `todos`: each to-do with whether it is done and when it was ticked.
- `pullRequests`: open, draft, merged and closed rows, stacks as one entry, each with number, state, review mark and link; `unavailable` when `gh` is down.
- `decisions`: to review, flagged, one page of history, counts and the Mark all digest.
- `level`: the level, when it was set, its goal, and `reportedAt` when a lead's host reported it (S4.2).
- `usage`: each plan's limits and resets, by plan, with no costly breakdown (brigade-panel C39).
- `waiting`: the requests and the owner's list entries for this lead, with title, kind, options, line count and length. A request's input stays a detail read (S6.4).

A section the service cannot fill for a lead is absent, with an `errors` entry when it failed and none when it has nothing.

**S3.3 What it never holds.** No folder path, session id, transcript text, message id, connection id, seat or pane key, token, port or link with a code in it (brigade-panel C37 and `brigade.md`'s ACP session id row). No harness or operating system name as a key; `harness` appears only as a value.

## S4. Gathered once, by the service

**S4.1 One gatherer.** The service builds each lead's snapshot from what it holds or reads: member records and figures, the inbox, requests and the owner's list, an app lead's roster, ticks, log, marks and level, its `gh` results and its usage sources. No adapter reads a file, runs `gh` or asks a host for lead data on its own. Data a harness alone can give (a member's context figure, a plan's limits) comes through that harness's adapter in the service, in the same neutral field, and is absent where a harness has none.

**S4.2 The lead report.** Some of a lead's state is kept by the lead's own host, not the service: today, a Claude Code lead's roster, decision log, marks, ticks, level and goal, which its mod writes. That host reports those parts to the service whenever they change, in the snapshot's own section shapes, over the connection it already has. The service keeps the last report in memory alone, for as long as that lead's host is connected, and builds the snapshot from it. The host stays the writer: a level, a mark or a tick still goes to the host's own tool or press, as today, and the snapshot shows the host's last report with `reportedAt`. A Claude Code lead's level is not moved into the service's store (GRIM-191, S5: a planted file would undo the press-time check).

This replaces the data half of the browser seat. The seat keeps carrying presses to the mod and back (spec 0021), and opens only on an owner's act, as today.

**S4.3 Who may report (sensitive: auth).** A report is accepted only from the lead's host, proven by the pane key the service gave that host ([ADR 0045](../adr/0045-a-pane-key-comes-back-only-by-the-shims-proof.md)), which the lead's model has not. A report from the lead's model, a member, another lead or a stranger is refused in fixed words with a `NEXT:` line, and changes nothing. Without this, whoever names a lead's id (ADR 0051) could make every adapter show the owner a level, goal or log that the host never wrote. This is direct work on who may write what the owner sees, so T3 takes the sensitive route: the security pair reviews S4.2 to S4.3 and T3's diff.

**S4.4 One look for a card.** `view-model.mjs` gains `cardLook(card, member, now)`, which gives a card's final word and group from its roster card and its member record. The service runs it for every card while it builds the snapshot, and the snapshot carries its answer. No adapter works out a word or a group from a raw state: the pane's `movedLook` and `shownLook`, `dispatch.ts`'s `DRAWN_AS` and the move part of `liveOf`, `roster.ts`'s `rowMove`, `panel-view.ts`'s `movesOf` and the page's call of `lookOf` go through `cardLook` or are deleted. Where they disagree today, spec 0032's pick 3 holds: `failed` and `not answering` are grouped as the panel groups them, so a failed member with no roster card is "failed", under Working, everywhere. Colours stay each adapter's, keyed by the word.

**S4.5 One query for a lead's members.** The snapshot is keyed by the Brigade lead id alone. The service takes a lead's members, its own and those it left, from one query in one module that also owns the lead key (make, parse and compare, in one case rule). `viewOf` and the seat use it; `of`, `seats.ts`'s `membersOf` and `dispatch.ts`'s `scopedMembers` are not used on the snapshot's path, and `scopedMembers` goes with the pane's own gathering in T5a.

## S5. How an adapter learns of a change

**S5.1 The counter.** Each lead has a `version` in the service's memory. It grows by one when any source of that lead's snapshot changes: a member record, figure or request, the inbox's count, the owner's list, a write the service makes to the lead's folder, a lead report, a `gh` result that differs from the last, or a usage reading that differs. A restart starts a new `epoch`.

**S5.2 The held call.** An adapter asks for the snapshot with the `epoch` and `version` it last drew, as `since`. The service answers at once when the epoch differs or the snapshot built now differs from the one at `since`. Otherwise it holds the call until it does, or for 20 seconds, and then answers `{ unchanged: true, epoch, version }`. The adapter draws what it gets and asks again at once. One held call is open per adapter at a time; a second from the same adapter ends the first with `unchanged`.

The 20 seconds sit under the page's own 30-second patience (`bridge.js`, `browser.js`) and match the wake queue's hold (`panel_next_wake`). No push channel is added: an `EventSource` cannot send the page's bearer token, so a push would move the token into an address (GRIM-191, S4.1), and the apps carry tool calls, not server pushes, to an MCP App page.

**S5.3 What still polls.** Only the service's own reads of what changes outside it: `gh` every 60 seconds a repository while an adapter looks at a lead, and usage every 5 minutes, as today. They now run once for all adapters together. No adapter keeps a timer for lead data.

**S5.4 Restarts.** A held call counts in no answer that holds up a restart (`web.answering()`), and a restart ends it. The adapter then asks again; a browser page that is refused for its token says "Brigade restarted" and draws no lead data, as it does now. The new epoch's first answer is whole.

## S6. Size: caps, and the header naming what was left out

**S6.1 Two audiences, one content.** `page` is for every drawing adapter. `lead` is for the lead's read tool, which lands in a model's context. They differ only by cap, and by S8.4's outside text.

**S6.2 The caps.** Measured on the full case: 50 cards with three pull requests each, 50 to-dos, a decision log at its 500 entries with history paged at 50, every usage source, and 20 waiting entries.

| Audience | Cap on the serialized snapshot | Pick |
| --- | --- | --- |
| `page` | 256 KiB | T1 measures the full case; if it is over 128 KiB, stop and ask before setting the cap. |
| `lead` | 24 KiB, about 6,000 tokens | The lead asks for sections (S8.4) to see more of one. |

Each field keeps its own cap from today. Over the whole cap, the service cuts in a fixed order until it fits: history entries oldest first, then merged and closed pull requests oldest first, then done cards' member figures, then to-dos that are done, then whole sections in the order `usage`, `decisions`, `pullRequests`. `cards`, `waiting` and `level` are never cut: they answer "does anything wait for the owner?" ([panel philosophy](brigade-panel/01-philosophy.md)).

**S6.3 The omitted list.** Each cut adds one entry: `{ at, kept, total, why }`, where `at` names the list or section (`decisions.history`, `pullRequests.closed`), `kept` and `total` are counts, and `why` is one of `cap`, `page` (a list the adapter pages, like history), `audience` (S8.4) or `unavailable`. Nothing is cut without an entry. A field cut at its own length is marked in the field, as today, and not listed.

**S6.4 Detail reads.** A request's whole input and a member's messages are not in the snapshot. Each stays a read of its own, through the tool that gives it today (`panel_request_detail`, `panel_member_messages`, `status` with `request`, `read`), under the same rules.

## S7. The schema: where it lives and how it changes

**S7.1 In code.** The shape lives in `brigade/view-shape.mjs`, beside `view-model.mjs` and built the same way: an ES module that imports nothing, which the mod and the service import and `assemble.ts` puts into the page. It exports `VIEW_SCHEMA` (`'brigade.view/1'`), `VIEW_CAPS` (S6.2) and `checkView(value, audience)`, which gives back the known fields of a snapshot that holds or a fixed refusal naming the first field that does not. Its types are in `brigade/view-shape.d.mts`. The code is the source of truth; this spec records the intent, and where they differ the code wins and this spec is fixed.

**S7.2 Every reader checks.** The service checks what it built before it answers, in tests and at run time. Each adapter checks what it got. A section that fails is told of in its own tab and the rest still draws (brigade-panel C33). Control sequences and hidden characters are handled as today.

**S7.3 How it changes.**

- **Same major:** a new optional field or section. Readers keep the fields they know and ignore the rest, so an older adapter still draws a newer snapshot.
- **Next major, `brigade.view/2`:** removing or renaming a field, changing its type or meaning, or a new field every reader must have. A change of major is its own pull request and updates this spec.
- **Skew:** each adapter sends the majors it reads as `accept`. The service answers in the newest one both know. It keeps the previous major's builder for one release after a change. An adapter with no major in common draws only one fixed line, that the Brigade service is another version and restarts when no member is live, with its next step, and no lead data.

## S8. The adapters, and the acts

**S8.1 The pane.** The mod asks the service for its lead's snapshot (`page`) with a held call over its connection, checks it, and draws it through `view-model.mjs`. The read and the lead report go through one engine-call client in the mod, which maps a service that is not connected, a refusal and an answer that does not parse to one fixed outcome each. It stops reading the roster file, records, messages, transcripts and `gh` for the pane, and its five timers for lead data go. It keeps what is its own: the lead report (S4.2), its presses, the slider and footer, the warning and mic bands, toasts, the composer fill, opening a chat, the lead relay, and which cards are dismissed (spec 0032, Q3).

**S8.2 The panel in an app.** `panel_snapshot` gains `since` and `accept` and answers as S5.2 says, through the app as today. The page's 2.5-second poll goes. `panel_snapshot`'s other fields (`fallbackMode`, `leads`, `canWake`, `sentence`, `canOpenBrowser`, `mic`) are the page's own and stay outside the snapshot.

**S8.3 The panel in a browser.** The same call over `POST /call`, with its bearer token, `Host` and `Origin` checks, as today. A Claude Code lead's snapshot comes from its lead report, not the seat.

**S8.4 The lead's read tool.** A new service tool, `view`, read-only, for a lead's model. It takes `sections` (a list, default all) and `since`, and answers the lead's own snapshot with audience `lead`; it holds only when the lead passes `wait: true`. It answers only for the caller's own lead. It leaves out outside text that no lead tool gives today: each pull request's title, which comes from GitHub, listed in `omitted` with `why: "audience"` (Q3). `status`, `read`, `read_context` and `read_autonomy` keep their answers. The head-chef contract and its `SKILL.md` name `view`, and `brigade.md` gains its row saying where its answer flows (AGENTS.md, "The Brigade pane and the head chef").

**S8.5 Acts stay tools.** No snapshot call takes an act. Each card's member carries `acts`: the names of the acts the service would take now from the owner for that member (as `stop`, `resume`, `takeOver`, `openChat`), worked out by the service's rules from its state and harness. An adapter draws a button only for a name in `acts`, and a press goes through the same tool, with the same proof, as today. The service still checks every act when it comes.

## S9. GRIM-427, Open in terminal

GRIM-427 (a member's card opens its session in a terminal) builds on this and should wait for T1 and T5a. It shapes the snapshot in two places, both optional additions within `brigade.view/1`:

- an act name, `openTerminal`, in a member's `acts` when the service can hand that member's session to a terminal on this machine;
- a member state, `held`, while the owner has its session in a terminal, so every adapter shows the same thing.

The session id, the folder and the resume command stay out of the snapshot (S3.3); the act carries none of them from the adapter. Opening a terminal on Windows, macOS and Linux, and taking the member back, are GRIM-427's spec.

## S10. Tickets

Each ticket is its own session and its own pull request, stacked where it depends on another. Each edits the part documents it makes false ([brigade-service](brigade-service/03-modules.md), [brigade-panel](brigade-panel/03-modules.md)) in the same pull request.

| Ticket | Builds | Depends on | Route |
| --- | --- | --- | --- |
| T0 | The lead key and the one query for a lead's members (S4.5), used by `viewOf` and the seat | none | Thorough |
| T1 | `view-shape.mjs` and its types; the header, `omitted`, caps and cut order on what `viewOf` builds today; `cardLook` (S4.4), run by the service and by the page in place of `lookOf`; `checkView` in the service and the panel page; `acts`; the measurement of S6.2 and the 50 ms bound; an ADR, "adapters read one snapshot" | T0 | Thorough |
| T2 | The epoch, the per-lead `version` and the held call (S5) in `panel_snapshot` and over `/call`; the page's poll goes; held calls left out of `answering()` | T1 | Thorough |
| T3 | The mod's one engine-call client (S8.1); the lead report (S4.2, S4.3) from a Claude Code lead's mod through it, proven by its pane key; the browser seat carries presses alone | T1 | Sensitive (auth) |
| T4 | The lead's `view` tool (S8.4), the head-chef contract and `SKILL.md`, the `brigade.md` row | T1 | Thorough |
| T5a | The pane draws Sessions (cards, to-dos, waiting) from the snapshot, its word and group from `cardLook` alone, which closes GRIM-195; the pane's own look rules and `scopedMembers` go; first an inventory of each pane field with no service source, for the owner (Q4) | T2, T3 | Thorough |
| T5b | The pane draws Pull requests from the snapshot; the mod's own `gh` runs for the pane go | T5a | Thorough |
| T5c | The pane draws Decisions, the level line and usage from the snapshot | T5a | Thorough |

T2, T3 and T4 can run at once after T1. T5b and T5c can run at once after T5a.

## S11. Claims

- **C1.** `brigade/view-shape.mjs` imports nothing, and loads in Node, in the mod and on the page that `assemblePage` and `assembleBrowserPage` build. Test: a Node test and the panel test on the assembled page.
- **C2.** Every snapshot the service builds, for each audience, passes `checkView`, and carries the header of S3.1. `checkView` refuses a snapshot with another `schema` and names the field. Test: a Node test over snapshots built from fixtures for a lead of each harness the service knows.
- **C3.** The keys of a snapshot are the same for a lead on every harness, and none names a harness or an operating system. Test: the same Node test compares key sets.
- **C4.** A reader keeps the fields it knows and ignores an unknown one; a snapshot of a major it does not accept draws only the fixed line with its `NEXT:` step. Test: the panel test and a pane test.
- **C5.** A held call with the current `since` answers within 1 second of a change that changes the built snapshot; with no such change it answers `unchanged` after 20 seconds; a `since` from another epoch answers at once. Test: a service test with a fake clock.
- **C6.** No adapter keeps a timer for lead data: `panel.js`, `bridge.js`, `browser.js` and the mod's pane code start no interval or timeout that reads a snapshot, and each holds one call at a time. Test: a source check, and a count of calls in the panel test.
- **C7.** A held call does not hold up a restart, and a restart ends it; the browser page then says "Brigade restarted". Test: a service test.
- **C8.** For the full case of S6.2, the `page` snapshot is at most 256 KiB and the `lead` one at most 24 KiB serialized; each cut list or section has one `omitted` entry with `kept` and `total`, and the total of each list equals what was gathered. Test: a Node test.
- **C9.** Building the full case takes at most 50 ms. Measured by hand in T1 on the owner's machine, the figure in the pull request.
- **C10.** `gh` runs at most once a minute for a repository, however many adapters look at its lead. Test: a service test counting runs.
- **C11.** A lead report from anything but the lead's host with its pane key is refused in fixed words with a `NEXT:` line and changes no snapshot; the snapshot shows the last accepted report and its `reportedAt`. Test: a service test, and the security pair on T3's diff.
- **C12.** `view` answers only the caller's own lead, at most 24 KiB, with pull request titles left out and listed in `omitted` with `why: "audience"`. Test: a service test.
- **C13.** No snapshot call takes an act; each button an adapter draws for a member is named in its `acts`, and its press goes through the tool that took it before this change. Test: a source check and the panel and pane press tests.
- **C14.** The pane and a browser page given the same snapshot show the same Sessions groups, titles and status words (brigade-panel C41). Test: the shared view test; and by hand after T5a, one lead with a working, a waiting, a failed and a done member seen in the pane and in the browser, what was seen in the pull request.
- **C15.** A card's word and group come from `cardLook` alone: a failed member with no roster card is "failed", under Working, in the snapshot, the pane and the page. A source check finds no `movedLook`, `shownLook`, `rowMove`, `DRAWN_AS` or `movesOf` deciding a word or a group, and no adapter calling `lookOf` itself. Test: a Node test of `cardLook` with the cases the six places handle today, and the source check.
- **C16.** The snapshot's members come from the one query, and the lead key is made and parsed in one module with one case rule: a lead id in another case finds the same members. Test: a service test, and a source check that `viewOf` and the seat call no other scoping.
- **C17.** The mod's snapshot read and lead report go through one client, which answers a service that is not connected, a refusal and an answer that does not parse with one fixed outcome each. Test: a mod test of the three cases.

## S12. Left out

- Differences or patches between snapshots, and any push channel (server-sent events, a socket).
- Incantation's mic band and voice state: they keep their own channel. They change several times a second, so a counter would wake every adapter as often, and they belong to Incantation's part (finding 15's parser fix stands apart).
- The rest of findings 5 and 18: the other callers of the lead key, the acting-lead constructor, and the mod's five other service callers.
- Moving a Claude Code lead's level, log or roster into the service's store.
- Sharing which cards are dismissed (spec 0032, Q3).
- The MCP App board itself, a new adapter that this makes cheap.
- Any change to who may press, allow or set a level.
- The browser opener on macOS and Linux (spec 0021).

**Rollback.** T1 adds and changes no answer a reader needs. Reverting T2 puts the page's poll back. Reverting T3 puts the seat's data half back. Reverting a T5 ticket puts that tab's gathering back in the mod. No stored file changes shape.

**Stop and ask** when: the full case is over 128 KiB or takes over 50 ms; a pane test needs a change S3 or S8 does not name; the lead report needs any proof other than the pane key; a host refuses a call held for 20 seconds; or T5a's inventory finds a pane field with no service source.

## S13. Picks for the owner to confirm

- **Q1. The lead's read tool.** **A (recommended):** a new `view` tool, with `status`, `read`, `read_context` and `read_autonomy` unchanged. **B:** `status` gains the snapshot.
- **Q2. The caps.** **A (recommended):** 256 KiB for pages, 24 KiB for the lead, with S6.2's cut order. **B:** other numbers.
- **Q3. Pull request titles in the lead's `view`.** **A (recommended):** left out, listed as omitted. A title is GitHub's text, and no lead tool gives it today, so adding it would be a new route for outside text into the lead's session, which no accepted class covers. **B:** included; then it is the owner's call under the threat model, as a checkpoint.
- **Q4. A pane field with no service source** (found in T5a's inventory, such as a link only one harness writes). **A (recommended):** each comes to the owner, to move to the service in a neutral field or to drop. **B:** the pane keeps it as its own, outside the snapshot.
- **Q5. The sensitive route for T3.** **A (recommended):** yes, the security pair on S4.2 to S4.3 and on T3's diff. **B:** no.
- **Q6. Review findings 4 and 5 inside this work.** **A (recommended):** as cut, with T0 first and GRIM-195 closed by T5a. **B:** the Leadership module and the one look land first as their own items, and this work waits for them.
