# Spec: the Brigade MCP App panel and shared lead state, version 1 (revision 6 — Approved)

Status: Approved (v1 final — Design Rounds 1–2 + closing security further read complete; 0 open items).
Request: GRIM-111 (follow-up to GRIM-35 / `docs/spec/0017-brigade-service.md` S11).

<!-- toc -->

- [S1. Objective, driver, trade-offs, and stop conditions](#s1-objective-driver-trade-offs-and-stop-conditions)
- [S2. Capability map and sequencing](#s2-capability-map-and-sequencing)
- [S3. `lead-state`](#s3-lead-state)
- [S4. `pull-requests`](#s4-pull-requests)
- [S5. `telemetry-bridge`](#s5-telemetry-bridge)
- [S6. `mcp-app-server`](#s6-mcp-app-server)
- [S7. `panel-ui`](#s7-panel-ui)
- [S8. `docs-and-contract` and Claude Code mod boundary](#s8-docs-and-contract-and-claude-code-mod-boundary)
- [S9. How it is built, tested, and guarded](#s9-how-it-is-built-tested-and-guarded)
- [S10. Threat-model deltas and boundaries](#s10-threat-model-deltas-and-boundaries)
- [S11. Claims](#s11-claims)
- [S12. Out of scope (deferred)](#s12-out-of-scope-deferred)

<!-- /toc -->

**What changed from revision 2 → 6 (Approved — all Round 1, Round 2, and closing further read items closed):**
1. **Subagent gate:** Refuse `open_brigade`, `set_roster`, `log_decision`, `read_autonomy`, and parent-lead steering whenever both `root_conversation_id` and `conversation_id` are present and differ; promote subagent `_meta` check to blocking probe **P0** before `lead-state` merges.
2. **Server-side `panel_*` enforcement:** Reject every `panel_*` call carrying `antigravity.google/root_conversation_id` AND require a per-`resources/read` 128-bit random **page key** embedded in `panel.html` (verified alongside blocking probe **P1**).
3. **Fallback picker & `open_brigade` isolation:** Remove `lead` from `open_brigade` (`{}` only; no cross-lead counts when `_meta` lacks a UUID); in fallback-picker mode (no `_meta` UUID), disable all `sendMessage` actions (copyable preview only) and add `lead?` to `panel_request_detail`, `panel_answer_request`, `panel_stop_member`, and `panel_take_over`.
4. **Pull-request base-repo & cache isolation:** Drop false `DispatchRecord` PR claim; validate `set_roster({ workspace? })` via `folderSpelling`, derive and pin `answers.pinned` once per lead via `git` origin, always run `gh pr list` with explicit `GH_REPO: github.com/<owner>/<name>` (`GH_HOST` unset, session env stripped, `cwd` in service data folder — never polling `~`), and filter `panel_snapshot.pullRequests` strictly to the requesting lead's repos.
5. **Reused-module compatibility (`brigade/register.tsx` untouched):** Keep `roster.json` strictly `{ cards, todos }` (`checkRoster`); move `done` ids into `ticks.json` (`{ kind: 'ticks', v: 1, ticking: Pair[], done: string[] }`, swept via `sweepTicks`); cite exported `checkMarks`; fix `members.ts` `left()` prefix matching, `tools.ts` `_meta` forwarding, and `who: "owner"`; pass `{ fixed: true }` on `paneEntry('reload')`; specify `set_roster` & `log_decision` `inputSchema`s.
6. **UI & safety tightening:** Author `bridge.js` and `panel.js` in plain JS (zero-dep inline assembly); remove `BRIGADE_PANEL_HTML` env override; require `panel_request_detail` load before enabling **Allow once** on >2,000-char requests; bind two-step quick actions with `quickDigest`; add copyable fallback & warning banner when `sendMessage` fails; reset `level > 1` on fresh UI client `initialize` (as well as daemon restart) and clear `goal` on level 1/reset; support paired multi-id `panel_mark_decision`; pass validated `linearSlug` in `panel_snapshot`; add Needs a human, Stop conditions, `panel-design` claim, `toc.mjs`/`validate`/version bumps, and `S10.2`/`S10.4` completeness.
7. **Owner rulings on Round 1 open items (2026-12-03, `/pact-make-it-so`):** Added `bridge.js` (`event.source === window.parent`, CSS var regex `/^--[a-zA-Z0-9_-]{1,80}$/`, `openLink` `https://github.com/` & `https://linear.app/` prefix check) and `assemble.ts` (`</script` / `</style` closing-tag assertion) defense-in-depth guards while retaining `statSync` for local reads (`S3.2`, `S5.1`); owner accepted `S10` threat-model deltas & residuals for merge doc updates; deferred manual "Forget ended lead" button to `S12` Out of scope.
8. **Round 2 (final) closures (2026-12-03, `/pact-make-it-so`):** Refused ALL `members.ts` calls (including `status`, `wait`, `start`, `take_over`) for subagents and forbade using `root_conversation_id` when `conversation_id` differs (`S3.2`/`S3.3`/`S11.5`); required `hasGit(workspace)` + `realpathSync.native` (`samePath`) before anchoring `meta.json.pinnedRepo` (`S3.1`/`S3.4`/`S11.5`); included `leadGone: true` records matching `:${leadUuid}` in `panel_snapshot` for post-restart `panel_take_over` (`S3.3`/`S6.3`/`S11.6`); scoped `initialize` Autonomy resets to `connectionLeads` per UI lead connection (`!who.member && !who.isStranger`, `S3.5`/`S11.7`); added `set_roster({ workspace })` to `references/roster.md` and panel Turbo `goal` recognition to `CONTRACT.md` (`S8`); canonicalized `answers.pinned` via `answerFor` and routed `DispatchRecord.repository` fallback via `answers.named` (`S4.2`/`S11.10`); defaulted `includeMic: true` on polls (`S6.3`/`S7.2`), added 30 s per-call timeout in `bridge.js` (`S7.2`/`S11.12`), and specified fallback picker display label (`S3.1`/`S6.3`).
9. **Closing security `further read` tightenings (2026-12-03, `fixed (auto)`):** Derived `leadUuid` solely from `params._meta['antigravity.google/conversation_id']` and refused any call carrying `root_conversation_id` when `conversation_id` is absent/invalid or differs (`S3.2`/`S11.5`); explicitly scoped `S4.1` `DispatchRecord.repository` fallback by `record.lead` as in `S6.3` (`S4.1`/`S11.10`).

## S1. Objective, driver, trade-offs, and stop conditions

**Objective.** A lead running in Antigravity 2 gets the full Brigade lead console — **Sessions** (cards, to-dos, live harness states, pending permission requests, quick actions), **Pull requests**, **Decisions** (review queue, flagged to revisit, history, search, Mark all as read), and the **Autonomy level** slider (1 Manual / 2 Auto / 3 Turbo) — docked in Antigravity's right-hand **Auxiliary Pane** (the same slot Swarm uses), served directly by `brigade/service` as an MCP App (`ui://` resource, SEP-1865). Shared lead state lives in `brigade/service` while today's Claude Code mod (`brigade/register.tsx`) and every file it imports stay completely untouched.

**Done when** an Antigravity 2 lead opens the Brigade panel in the Auxiliary Pane, manages a roster and to-dos across at least one Antigravity member and one Claude Code member, inspects and answers a member's held permission request directly in the panel, reviews and flags a decision in the Decisions tab, changes its own Autonomy level via the panel slider (with the lead notified on a drop), runs a two-step confirmed quick action, and views live pull request state from `gh`.

**Driver** (owner, in chat, 2026-12-03): one owner leading across harnesses, full functional parity with Claude Desktop's Brigade console in v1 (with a fresh visual design made with `impeccable`), moving shared lead state into the global Brigade service, lowest upkeep and smallest security surface, zero npm dependencies.

**Trade-off points.**

- **Security and upkeep against UI ergonomics.** Zero-dependency plain HTML/CSS/JS (`bridge.js`, `panel.js`) assembled by Node 24 instead of bundling `@modelcontextprotocol/ext-apps` + React. Side taken: zero-dependency, matching `docs/spec/0017-brigade-service.md` S8, `skills/groundtrack/`, and the 36 KB working prototype.
- **Interaction capability against push latency.** MCP App (`aux_pane`, polling via `callServerTool`) instead of an Antigravity sidecar web server. Side taken: MCP App, avoiding a second daemon and localhost HTTP port while keeping `visibility: ["app"]` and SEP-1865 portability.
- **Autonomy enforcement against chat-only audit trail.** Owner-only controls run via app-only direct service tools (`visibility: ["app"]` + page key + no `root_conversation_id`) gated on `com.google.antigravity/ui`; quick actions (**Ask**, **Merge**, **Clean up**) preview the exact `quickDigest`-bound line inline and send via `sendMessage` only on a second press (disabled in fallback-picker mode).
- **Compatibility against early unification.** Zero files imported by `brigade/register.tsx` change in v1, and existing on-disk Claude mod files are not migrated.
- **Honesty against visual parity.** Unavailable Antigravity meters and Claude member usage summaries are omitted in v1; Incantation's local mic band is shown when active.

**Target.** Windows 11 (owner's machine, measured on Antigravity 2.37.0) and Linux/macOS in CI (`athanor run check`, Node 24 built-ins only, zero npm dependencies).

**Rollback.** Each module lands independently behind the `com.google.antigravity/ui` client gate. Removing the gate/resources reverts the server to spec 0017's 12 tools; `brigade/register.tsx` and every file it imports remain untouched.

**Measured on 2026-12-03 (Antigravity 2.37.0, `agy` 1.5.23, Claude Code 2.1.335, prototype by `eval-panel-111`):**
- Antigravity 2.37.0 advertises `com.google.antigravity/ui` and `io.modelcontextprotocol/ui` in `initialize`; renders the zero-dep panel and pinned CSP + Trusted Types in the Auxiliary Pane; hides `visibility: ["app"]` tools (`panel_set_autonomy`) from the model's tool list; sends `antigravity.google/conversation_id` on panel calls and both `root_conversation_id` and `conversation_id` on model calls (distinct per conversation); delivers `sendMessage` level-drop notices to the lead; pauses background panel polling while hidden (not when the owner looks at another conversation, as P2 below found); sends `server/discover` before `initialize` (accepts `-32601`).
- `open_brigade` does not always auto-open the Auxiliary Pane on the first call (subject to host auto-open policy).
- `agy` CLI 1.5.23 does not advertise `com.google.antigravity/ui` and ignores `visibility: ["app"]`. Claude Code 2.1.335 hides `visibility: ["app"]` tools and renders `open_brigade` as text.
- A sandboxed iframe without `allow-forms` never fires `<form>` `submit` events.

**Needs a human (owner gates & schedule):**
1. **Spec sign-off (complete, 2026-12-03):** Approved after Design Rounds 1–2 and closing security `further read` (all Round 1 and Round 2 recommendations accepted via `/pact-make-it-so`; 2 low closing-read tightenings applied).
2. **Blocking probe P0 (before `lead-state` merges):** Inspect `_meta` (`root_conversation_id` vs `conversation_id`) on one live Antigravity subagent call. **Passed, 2026-12-03:** the owner ran it in the Antigravity app, one call by the lead and one by its subagent. The lead's call had `conversation_id` equal to `root_conversation_id`. The subagent's had a `conversation_id` of its own, the lead's id as `root_conversation_id`, and also an `antigravity.google/parent_conversation_id`, which the lead's call does not carry.
3. **Blocking probe P1 (at `mcp-app-server`, before `panel-ui` starts):** In live Antigravity 2.37.0 with the installed `grimoire` plugin, verify (a) **Brigade** appears in `+` → **Plugins** when closed, (b) a model cannot directly invoke a `visibility: ["app"]` tool by name, and (c) a model cannot call `resources/read` on `ui://brigade/panel.html`. Added at GRIM-116, not blocking: (d) whether the app's own read of the page carries `root_conversation_id` (if it does not, the service can refuse a marked read), and (e) what the app keeps or sends of the page's calls. **Run on 2026-12-03 in the Antigravity app, on GRIM-116's code from a plugin inside a test project. One part failed, and the owner kept the code as it is:**
   - (a) passed: **Brigade** is listed and opens from there. The app then calls `open_brigade` itself, with `conversation_id` alone, and reads the page.
   - (b) passed: the app refuses the model's call of a panel tool (`tool panel_snapshot is not enabled for server …`).
   - (c) **failed:** the model can read the page, and so gets a page key.
   - (d) no: neither the app's read nor the model's carries a mark, so the service cannot refuse the model's.
   - (e) was not measured then; P2 below has what was.
   - The model's tool calls carry `conversation_id` and `root_conversation_id`. The page's carry `conversation_id` alone.
4. **Design approval (at `panel-design`, before `panel-ui` starts):** Owner reviews and approves the `impeccable` visual design brief / `DESIGN.md`.
5. **Live smoke check (P2) & merge (at `panel-ui` / `docs-and-contract`):** Owner verifies live `sendMessage` appearance, light/dark themes, Incantation mic polling smoothness, whether the app ever draws the panel inside the chat, what the app writes to disk of the panel's calls, live **Merge** / **Clean up** flow, and plugin version-bump merges to `main`. **P2 was run by the lead on 2026-12-04 in the Antigravity app, on GRIM-118's code from a plugin inside a test project. What was run passed:**
   - The panel opens from **+** → **Plugins** and fits the app's dark look. A to-do tick, **Ask** with its line sent once, levels 3 and 1 with the goal and the fixed notice, and **Read, next** work, and a double click acts once. **Merge** and **Clean up** show their line, and **Cancel** sends nothing.
   - The app drew the panel in the side pane alone. Each conversation has its own side pane, and the panel is as it was when the owner comes back to its conversation.
   - The panel goes on asking while the owner looks at another conversation: the service got `panel_snapshot` about every 3 seconds. So the app does not report the page as hidden then.
   - After eleven reads by the model the page says to close it and open it again, and opened again it had its data.
   - What the app writes to disk: a search for plain text found no name or answer of a panel call in that conversation's own files, in its database or in the app's logs. The goal was there, as `read_autonomy` had given it to the model. A page that the model reads is written to the conversation's folder with its key. No permission request waited when that search was done, so nothing is known of one's input on disk, and the app's browser storage and what the app sends were not looked at.
   - An Antigravity member's permission request showed with its whole input. **Deny** and **Allow once** each answered it, recorded as the owner's, and the member went on after **Allow once**. **Stop** asked first, and then ended the member and its process.
   - In the `auto` mode the service sets, Antigravity ran two shell commands, `node --version` and a `curl`, without asking. It asked for a tool server's call. So a member's shell commands may never show in the panel.
   - Not run: a press of a pull request's link, sending **Merge** or **Clean up**, the voice bar, and the light theme in the app.

**Stop conditions:**
- **P0 fails** (Antigravity subagents send `conversation_id === root_conversation_id`, making subagents indistinguishable in `_meta`): stop `lead-state` and bring the residual risk to the owner before merging. P0 passed on 2026-12-03, see above.
- **P1 fails** (`+` → Plugins does not surface the plugin when closed, OR the model can call `resources/read` / `panel_*` directly): stop `mcp-app-server` and bring fallback options to the owner before `panel-ui` starts. The model can read the page, as P1 above says. The owner was asked on 2026-12-03 and kept the code as it is: (b) and the mark on the model's calls hold.
- **`panel-design` not approved** by the owner: do not start `panel-ui`.

## S2. Capability map and sequencing

| Module id | Responsibility | Depends on |
| --- | --- | --- |
| `lead-state` | Internal per-lead storage module (`brigade/service/leads.ts`) under `leads/<uuid>/` + `(connection, conversationId)` member scoping and `left()` / `whoOverride` support in `members.ts` (no new MCP tools exposed yet) | none |
| `telemetry-bridge` | Read-only local reader for `~/.grimoire/incantation/run/levels` and `run/voice` (via `brigade/mic-view.ts`) plus fixed-word mic command writer | none |
| `pull-requests` | Capped `gh pr list` polling per validated `GH_REPO` (no shell, fork-safe, abortable on service close) and per-lead-filtered in-memory PR cache in `brigade/service` | `lead-state` |
| `mcp-app-server` | `com.google.antigravity/ui` capability gate in `shim.ts` + `tools.ts`, `_meta` forwarding, per-page key, MCP `resources` (`ui://brigade/panel.html`), lead tools (`set_roster`, `log_decision`, `read_autonomy`), `open_brigade`, and `visibility: ["app"]` `panel_*` tools (plus same-PR `CONTRACT.md`/`SKILL.md`/security doc deltas per `AGENTS.md`) | `lead-state`, `pull-requests`, `telemetry-bridge` |
| `panel-design` | Dedicated visual design pass with `impeccable` (`shape` → brief / `DESIGN.md`) approved by the owner before UI code is written | `mcp-app-server` |
| `panel-ui` | Zero-dep single-file HTML/CSS/JS UI built from the approved `panel-design` brief, with in-repo SEP-1865 `postMessage` bridge, pinned SHA-256 CSP + Trusted Types, keyed DOM patching, and Node 24 assembler | `mcp-app-server`, `panel-design` |
| `docs-and-contract` | Consolidated `docs/brigade-pane.md` updates, `docs/spec/0017-brigade-service.md` S7 cross-reference, and final contract/security doc reconciliation | `mcp-app-server`, `panel-ui` |

Build order: `GRIM-108` landed (`Done`, PR #749) → `lead-state` and `telemetry-bridge` in parallel → `pull-requests` → `mcp-app-server` (with same-PR tool/data doc deltas) → `panel-design` (owner gate) → `panel-ui` → `docs-and-contract`.

**Same-PR doc rule (`AGENTS.md:45-48`):** Every PR that adds a new tool, kept file, or data flow updates `skills/head-chef/references/CONTRACT.md` (including `## schedules` so `tests/contract-schedules.test.mjs` passes), regenerated `SKILL.md` / `references/*.md`, `docs/security/brigade.md`, and `docs/security/threat-model.md` in that same PR.

**Overlap with existing `GRIM` backlog items:**
- `GRIM-108` (Codex member): Let `GRIM-108` land first so `GRIM-111` rebases cleanly on `brigade/service/{tools,members,names,main,files}.ts`.
- `GRIM-35`: Parent of Brigade service v1 (sub-issues `GRIM-91`..`GRIM-98` Done); this spec implements S11's deferred Antigravity MCP App panel.
- `GRIM-105`, `GRIM-10`, `GRIM-12`: Left alone; existing schemas stay compatible.

## S3. `lead-state`

1. **Storage layout.** Under the service's data folder (`~/.grimoire/brigade-service/`, or a test copy's `~/.grimoire/brigade-test-<id>/`), add `leads/<uuid>/` containing:
   - `roster.json` — strictly `{ cards, todos }` (zero extra keys, validated via `brigade/roster.ts` `checkRoster`: max 50 cards, max 50 to-dos, max 256 KiB, `oneLine` / `CONTROL` / `HIDDEN` / `TODO_LINK` / `LINEAR_ID` / `REPO` checks, `needs-you` normalized to `idle`).
   - `ticks.json` — `{ kind: 'ticks', v: 1, ticking: Pair[], done: string[] }` (max 50 ticking pairs, max 50 done ids, max 64 KiB; uses `brigade/view.ts` `ticksFrom` and `sweepTicks` 30 s undo window). Due ticks sweep via `sweepTicks` on every `panel_snapshot`, `panel_toggle_todo`, and `set_roster` read; a failed `roster.json` read drops no ticks; a valid `set_roster` write drops `ticking`/`done` entries whose to-do id is no longer in `todos`.
   - `decisions.json` — per-lead decision log (`kind: 'decisions', v: 1`, max 500 entries, max 256 KiB, monotonic `next`, validated via `brigade/decisions.ts` `checkLog` / `mapInput` / `checkInput` / `checkAsk` / `appendEntry`).
   - `marks.json` — owner's read/flagged/unflagged marks (`kind: 'marks', v: 1`, max 2000 marks, max 256 KiB, validated via exported `checkMarks`, `dropsLiveMark`, and snapshot-digest guards from `brigade/decisions.ts`; `log` field is `<uuid>`, matching `SESSION_ID` with zero edits to `decisions.ts`).
   - `autonomy.json` — `{ kind: 'autonomy', v: 1, level: 1 | 2 | 3, setAt: number, goal?: string, source: 'owner' | 'pane' }`. `goal` is cleaned via `oneLine` and capped at `GOAL_MAX` (**300** characters, imported from `brigade/decisions.ts`). Missing or invalid file reads as level `1` (fail closed).
   - `meta.json` — `{ id: string, title?: string, workspace?: string, pinnedRepo?: string, createdAt: number, updatedAt: number }`. `title` capped at 80 chars (`oneLine`; when unset, fallback picker derives label from `workspace` basename, first card title, or short UUID), `workspace` validated by `folderSpelling` (`brigade/start.ts`, rejecting UNC paths) and capped at 260 chars, `pinnedRepo` validated by `REPO` and anchored once per lead from `workspace`'s verified `git` `origin` ONLY after verifying `hasGit(workspace)` (`brigade/service/checkout.ts`) and `realpathSync.native(workspace)` matching `workspace` via `samePath` (`brigade/start.ts`) so non-repo folders under `~` never walk upward to `~/.git` (never overwritten by a later `set_roster`).
   - **Corrupt-file recovery:** A corrupt `autonomy.json` reads as `1` (fail closed). A corrupt `roster.json`, `ticks.json`, `decisions.json`, or `marks.json` is never silently overwritten; reads return a fixed-word error surfaced in that tab until fixed or cleared.
2. **Host-derived lead identity, subagent gate, and retention.**
   - **Subagent gate (P0):** Derive `leadUuid` solely from `params._meta['antigravity.google/conversation_id']` (lowercase-folded and validated whole against `SESSION_ID`); `root_conversation_id` is **never** used as a fallback. Whenever `params._meta['antigravity.google/root_conversation_id']` is present and either `conversation_id` is missing/invalid or differs from `root_conversation_id` (after lowercase folding), the service refuses `open_brigade`, `set_roster`, `log_decision`, `read_autonomy`, and **all** `members.ts` calls (`start`, `send`, `read`, `wait`, `status`, `stop`, `answer`, `take_over`) so a subagent can never inherit the parent lead's owner key or read 100k permission inputs (matching `docs/security/brigade.md:31`).
   - Every lead file read and write runs synchronously, one at a time, shape-checked, byte-capped, with plain-file path checks (`statSync`, matching `brigade/service/files.ts`; `lstatSync` declined by owner under `Hardening: 0`).
   - **ADR 0017 invariant:** every read of `decisions.json` and `marks.json` is strictly scoped to one `<uuid>`.
   - **No 30-day prune on `leads/<uuid>/` (owner decision, 2026-12-03):** lead folders remain on disk indefinitely; `lead-state`/`panel_*` calls still trigger the 24-hour `files.prune()` cycle for spec 0017's `records/`, `start.log`, and `service.log`.
3. **Member ownership scoping in `members.ts`.**
   - `tools.ts` forwards `params._meta` to `members.call()`.
   - A lead caller's owner key is `${who.connection}:${leadUuid}` when a validated conversation UUID is present (after the subagent gate, or from fallback `lead?` on authenticated `panel_*` calls), and `who.connection` when no UUID is present (preserving Claude Code and CLI unchanged).
   - Update `members.ts`: `start` (`starter` & `lead`), `leads`, `steers`, `view`, `takeOver`, `answer` (accepting internal `whoOverride?: 'owner'` for `panel_answer_request`), and **`left(gone)`** matching `member.record.lead === gone.connection || member.record.lead.startsWith(`${gone.connection}:`)` so shim disconnect cleanly sets `leadGone = true` and enables `take_over` / `panel_take_over`.
   - **Reconnect after service restart:** A fresh service connection gets a new `who.connection` id, so surviving `claude-code` members appear as `leadGone: true` and are re-claimed explicitly via `panel_take_over` / `take_over`. To keep those members visible in the panel, `panel_snapshot` matches both active records owned by `${who.connection}:${leadUuid}` AND `leadGone: true` records whose `record.lead` ends with `:${leadUuid}` (case-folded).
4. **Lead-facing MCP tools** (registered in `mcp-app-server`; offered ONLY to UI-capable lead connections):
   - `set_roster({ cards, todos, workspace? })` — JSON `inputSchema` declares `cards` (array of card objects), `todos` (array of to-do objects), optional `workspace` (string), `additionalProperties: false`; derives `<uuid>` from `_meta` (refuses if missing or subagent); validates via `brigade/roster.ts` `checkRoster` and `folderSpelling`; enforces level-3 waiting-todo rule (`changedTodos`, `openWaitIds`, `todosHaveOpenWaits`, `TODO_WAIT_RULE`); stamps `since`; sweeps/prunes `ticks.json` after valid write; anchors `meta.json.pinnedRepo` once from verified `git` `origin` only when `workspace` passes `folderSpelling`, `hasGit(workspace)`, and `samePath(realpathSync.native(workspace), workspace)`; returns counts only.
   - `log_decision({ source?, waiting?, work?, question?, options?, pick?, why?, undo?, revisit?, answers?, flag?, ask?, stop? })` — JSON `inputSchema` allows `additionalProperties: true` so `mapInput` (spec 0011) filters and reports unused fields; derives `<uuid>` from `_meta` (refuses if missing or subagent); runs `mapInput`, `checkAsk(mapped, currentLevel)`, and `appendEntry` (which runs `checkInput`); stamps `id`, `at`, `level`; returns `logAnswer` (spec 0011 notes, or `SHAPE_TAIL` / `ASK_FORM` / `ASK_NO_STOP` / `FULL` refusal).
   - `read_autonomy({})` — `additionalProperties: false`; derives `<uuid>` from `_meta` (refuses if missing or subagent); returns `{ level, setAt, goal? }` from `autonomy.json` (defaults to `1`).
   - **No model-visible tool takes a `lead` argument or mutates Autonomy level, `marks.json`, or `ticks.json`.**
5. **Reset on client reload, service restart, and plugin updates.**
   - On fresh `startService`, scan `leads/*/autonomy.json` once and reset any `level > 1` to `1` (clearing `goal` and appending `paneEntry('reload')` with `{ fixed: true }`, still resetting to `1` on `FULL` and recording a fixed warning). At runtime, track `connectionLeads` per UI lead connection (`who.hasUi && !who.member && !who.isStranger`); when a UI lead connection closes or re-runs `initialize`, reset only `leads/<uuid>/autonomy.json` entries held by that connection that are not currently active on another open UI lead connection — avoiding cross-window resets and per-`initialize` directory scans.
   - Plugin updates restart the shared service once no live members remain (spec 0017 S3.14); while live members remain on an older service, newer shims run without the panel until those members end and the client restarts the server.

## S4. `pull-requests`

1. **Polling rules.** Covers every lead that requested `panel_snapshot` within the last 2 minutes whose `roster.json` cards carry pull request numbers (note: `DispatchRecord` carries `repository`, not PR numbers). For each card with `pr`:
   - Repository is `card.repo` when set, else the lead's verified `meta.json.pinnedRepo` (or that lead's matching `DispatchRecord.repository` when `pinnedRepo` is unset, scoped by `record.lead` as in `S6.3`). Cards with no resolvable `REPO`-validated repository are skipped — `gh pr list` **never** runs with `GH_REPO` unset and **never** runs with `cwd` inside a workspace or home folder.
   - Runs `gh pr list` (no shell, absolute path lookup outside any linked worktree and the checkout of any lead whose panel is in use, fixed argument list, `cwd` in service's own data folder, `GH_REPO: github.com/<owner>/<name>`, `GH_HOST` unset, `OF_A_SESSION` and unrelated session vars stripped) at most once per minute per repository, at most 6 runs per minute total, round-robin past 5 repositories.
2. **Fork, shutdown, isolation, and safety rules.**
   - Every repository passes `REPO` (no `.` or `..` segments); forks are never shown as the brigade's.
   - Polling stops once all referenced PRs across active leads are `merged` or `closed`, or 2 minutes after the last `panel_snapshot`.
   - Any in-flight `gh` child process is aborted immediately on `service.close()`.
   - On failure, `gh` stderr is never shown to the panel or model (`files.error('pull-requests', problem)` uses fixed `what` string); cards fall back to PR number + last known state and the Pull requests tab shows `"PR details unavailable"`.
   - Cached PR results stay in service memory only, and **`panel_snapshot` filters `pullRequests` strictly to repositories referenced by the requesting lead's own roster** (zero cross-lead PR disclosure). Base `answers.base` is validated via `answerFor(pinnedRepo, found)` and `answers.pinned` is set to the canonical GitHub URL `repo` casing returned by `gh` (falling back to `meta.json.pinnedRepo` only before the first `gh` response) so `brigade/quick.ts` **Merge** matches case-sensitively for `card.repo === undefined` cards. When `pinnedRepo` is unset and `S4.1` polls `DispatchRecord.repository`, cache those rows in `answers.named` and pass `{ ...c, repo: dispatch.repository }` to `prRows` while leaving `c.repo === undefined` and `answers.pinned: undefined` for `quickAction`.

## S5. `telemetry-bridge`

1. **Incantation mic band (local files only).** Since 0.247.0 the panel has one line in its place, with `mute`, `unmute` and `stop` alone, and neither loudness nor the voice's switch: [0023](0023-incantation-page.md), S8 and question 5. That replaces what this point, S6.3, S7.3 and claim 11 say of the band.
   - Before reading `~/.grimoire/incantation/run/levels` or `run/voice`, verify each is a regular file (`statSync`, matching `brigade/service/files.ts`; `lstatSync` declined by owner under `Hardening: 0`) within its byte cap (`levels` <= 80 bytes, `voice` <= 16 bytes). Parse `levels` via `brigade/mic-view.ts` `parseLevels` (`FRESH_MS = 10_000`) and `voice` strictly as `'muted'` or `'on'` (trimmed). If absent, invalid, or stale, return `null` and hide the mic band.
   - App-only `panel_mic_command({ command })` accepts only the 4 fixed words (`mute`, `unmute`, `mute-voice`, `unmute-voice`). If `~/.grimoire/incantation/run/` does not exist, refuse cleanly (never `mkdirSync` it); otherwise verify `run/command` is a plain file or absent before writing.
2. **Claude member usage summaries deferred** (see S12). Built later, by GRIM-126 and GRIM-127, with the tool `panel_open_plan`.

## S6. `mcp-app-server`

1. **Client capability gate, shim replay, and per-page key (`brigade/service/shim.ts` and `tools.ts`).**
   - During `initialize`, inspect `params.capabilities` for `com.google.antigravity/ui` (both `capabilities.extensions?.['com.google.antigravity/ui']` and top-level `capabilities['com.google.antigravity/ui']`).
   - `shim.ts` caches `hasUi` from `initialize` and replays `{ brigade: 'client', ui: true }` after `hello`/`account` on every connect/reconnect.
   - **When `who.hasUi` is false (Claude Code, `agy` CLI, other clients):** `initialize` returns `capabilities: { tools: {} }`; `tools/list` returns today's exact 12 tools (10 for members); `tools/call` refuses `open_brigade`, `set_roster`, `log_decision`, `read_autonomy`, and all `panel_*` tools; `resources/list` and `resources/read` return `-32601`.
   - **When `who.hasUi` is true (lead connection only; members/strangers never get UI tools or `resources`):**
     - `initialize` returns `capabilities: { tools: {}, resources: {} }` (and `server/discover` before `initialize` returns `-32601`).
     - `resources/list` returns `[{ uri: "ui://brigade/panel.html", name: "Brigade panel", mimeType: "text/html;profile=mcp-app", _meta: { ui: { prefersBorder: false } } }]`.
     - `resources/read` for `ui://brigade/panel.html` generates a fresh 128-bit random **page key** (kept in memory for that connection, ring-capped at 10 active keys for multiple open tabs), embeds it into the assembled HTML (under 10 MiB, target < 110 KiB, 100 before GRIM-159), and serves it. **No `BRIGADE_PANEL_HTML` environment variable is read.** The key does not stop the model, which can read the page too (P1). It ties a call to a page read on that connection. The eleventh read ends the oldest key, so ten reads by the model end the key of an open page, and the page then says how to go on (close it and open it again).
2. **Entrypoint tool (`open_brigade`).**
   - Offered only to UI-capable lead connections.
   - Input schema: `{}` (`additionalProperties: false` — **no `lead` argument**).
   - `_meta`:
     ```json
     {
       "ui": { "resourceUri": "ui://brigade/panel.html" },
       "com.google.antigravity/ui": {
         "entrypoints": [{ "type": "aux_pane", "title": "Brigade" }]
       }
     }
     ```
   - **Slim answer:** When `_meta` carries a valid lead UUID (and passes the subagent gate), returns one concise plain-text `content` line with counts (members, to-dos, waiting requests, unread decisions, autonomy level) plus `Open Brigade from the side pane's + menu if it did not open automatically.` and `structuredContent: { lead: uuid }`. When `_meta` carries no UUID (e.g., `+` launch), returns ONLY the manual-open instruction with no counts and `structuredContent: { lead: null }`.
3. **App-only tools (`_meta: { ui: { visibility: ["app"] } }`).**
   - Offered only to UI-capable lead connections; hidden from the model by Antigravity 2.37.0; refused in `tools.ts` for any non-UI, member, or stranger connection, **AND refused whenever `params._meta['antigravity.google/root_conversation_id']` is present (model call) OR the per-page `key` argument does not match an active key issued by `resources/read` on that connection**. Two locks keep the model out, and P1 saw both in the app: the app refuses its call of such a tool, and it marks the model's calls, which the service refuses even with a right key. The key is not a third, because the model can read it.
   - Every lead-scoped `panel_*` tool resolves `<uuid>` from `_meta['antigravity.google/conversation_id']`, falling back to an explicit validated UUID `lead` argument ONLY when `_meta` carries no conversation UUID (fallback-picker mode, signaled back as `fallbackMode: true`).
   - `panel_snapshot({ key, lead?, historyPages?, search?, skipped?, includeMic? })` — returns bounded server-computed view model: `fallbackMode`, `leads` (only when `fallbackMode`, capped at 50 newest by `updatedAt`, display label from `meta.json.title`, `workspace` basename, first card title, or short UUID), `activeLead`, `linearSlug` (validated `GRIMOIRE_LINEAR_SLUG` or `null`), `cards` (roster merged with active dispatch records owned by `${who.connection}:${leadUuid}` plus `leadGone: true` records whose `record.lead` ends with `:${leadUuid}` + `quickAction` lines and `quickDigest` computed via `brigade/quick.ts`), `todos` (with ticking/done state), `requests` (waiting ACP permission requests with truncated 2,000-char `input`, `fullLength`, `detailLoaded`, and `firstSeenAt`), `pullRequests` (filtered strictly to this lead's repos, grouped Open / Draft / Merged / Closed, or `unavailable: true`), `decisions` (`toReview` oldest unread card with paired question/relayed entry respecting `skipped` mark keys, `flagged`, paginated `history`, counts, `markAllDigest`), `autonomy` (`level`, `setAt`, `goal`), `errors` (fixed-word per-tab error strings for any corrupt file), and optional `mic` frame.
   - `panel_request_detail({ key, lead?, request })` — returns the full input (up to 100,000 chars) of one waiting permission request owned by this lead (marked untrusted) and records `detailLoaded = true` for that `(connection, request)` so `panel_answer_request` allows approval.
   - `panel_set_autonomy({ key, lead?, level, goal? })` — sets `1 | 2 | 3` (`goal` optional on level 3 matching slider UX, capped at `GOAL_MAX` = 300 chars; setting `level: 1` clears `goal`); appends `ownerEntry(level)` with `{ fixed: true }` to `decisions.json` (refusing raises with `LEVEL_REPLIES.notLogged` if `decisions.json` is `FULL`), persists `autonomy.json`, returns `{ level, previousLevel, setAt, goal }`.
   - `panel_mark_decision({ key, lead?, action, ids?, digest? })` — `read`, `flag`, `unflag`, `mark_all_read` (`ids` accepts 1–2 entry keys for paired `To review` cards in one write, or bulk unflag; `mark_all_read` enforces `digest` and `dropsLiveMark`).
   - `panel_toggle_todo({ key, lead?, id })` — toggles a pending tick in `ticks.json` (30 s undo window before sweep to `done`).
   - `panel_answer_request({ key, lead?, request, decision })` — delegates to `members.ts` `answer` with `whoOverride: 'owner'` (allow-once or deny-once only), scoped to this lead's members; **refuses `decision: "allow"` if `fullLength > 2000` and `panel_request_detail` has not been fetched for that request on this connection**.
   - `panel_stop_member({ key, lead?, member })` — stops one of this lead's members via `members.ts` `stop`.
   - `panel_take_over({ key, lead?, member })` — claims a `leadGone` member via `members.ts` `take_over` under this lead's owner key.
   - `panel_open_member({ key, lead?, member })` (GRIM-159) — opens the chat of one of this lead's Codex members in the Codex app. The service builds the link from the member's record and starts the system's opener with it. The snapshot says `canOpen` for such a member, and never holds the chat's id.
   - `panel_mic_command({ key, command })` — writes one of the 4 fixed words when `~/.grimoire/incantation/run/` exists.

## S7. `panel-ui`

1. **Zero-dependency single-file assembly (`brigade/panel/`).**
   - Source files: `template.html`, `panel.css`, `bridge.js` (plain JS SEP-1865 `postMessage` client), `panel.js` (plain JS keyed DOM renderer), `assemble.ts` (Node 24 assembler inlining CSS and JS — matching `skills/groundtrack/scripts/render.mjs` and `skills/contract/scripts/render.mjs` — asserting no `</script` or `</style` substrings appear in bundled JS/CSS before hashing, injecting the per-read page key as a JSON data element, and computing SHA-256 CSP hashes).
   - **Pinned page-level CSP + Trusted Types:** `template.html` carries `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-<SCRIPT_HASH>'; style-src 'sha256-<STYLE_HASH>'; require-trusted-types-for 'script';">`. Zero external origins, zero `localStorage`/`IndexedDB` reliance.
2. **SEP-1865 `postMessage` bridge (`brigade/panel/bridge.js`).**
   - Registers handlers before `ui/initialize` (ignoring any `message` event where `event.source !== window.parent`); sends `ui/initialize` → `ui/notifications/initialized`; answers `ping` with `{}`.
   - Handles `tool-input`, `tool-result`, `tool-cancelled`, and `host-context-changed`; applies `hostContext.theme` and `hostContext.styles.variables` (only keys matching `/^--[a-zA-Z0-9_-]{1,80}$/`) via CSSOM `document.documentElement.style.setProperty(k, v)` (never `setAttribute('style', ...)`).
   - Emits `ui/notifications/size-changed` via `ResizeObserver` when inline (ignored in `aux_pane`).
   - Enforces max 4 in-flight `tools/call` requests with a priority queue (owner clicks ahead of polls) and a 30 s per-call timeout that releases the queue slot and clears the in-flight poll guard if a host reply is dropped.
   - Keeps all that is the app's own in this one file. `panel.js` and `panel.css` know nothing of Antigravity.
   - **Polling cadence & hidden pause (in `panel.js`):** polls `panel_snapshot` with `includeMic: true` (default `true` on polls; omitted on immediate action-triggered refreshes) every 2.5 s while visible and every 500 ms while an active Incantation mic frame is present (coalesced so at most 1 poll is in flight); pauses all polling when `document.hidden` is true, resuming immediately on `visibilitychange`. The app does not set that while the owner looks at another conversation (P2), so an open panel goes on polling there.
   - Gates `sendMessage`, `openLink` (allowing only URLs starting with `https://github.com/` or `https://linear.app/` on explicit user click) on host capabilities. Nothing in the design toggles the side pane, so `com.google.antigravity/toggle-aux-pane` is not used.
3. **Functional parity with fresh visual design (owner direction, 2026-12-03).**
   - Before `panel-ui` is implemented, `panel-design` uses the `impeccable` skill (`shape` → brief / `DESIGN.md`) and waits for owner approval.
   - **Capabilities required in any design:**
     - **Three views:** **Sessions** (Waiting on you to-dos + held ACP permission requests, Working cards, folded Done · stopped cards + panel-session-local Dismiss & bulk Dismiss), **Pull requests** (Open / Draft / Merged / Closed, or `"PR details unavailable"`), **Decisions** (search, paired `To review` with `Read, next`, `Flag`, `Skip`, `Mark all as read`, folded `Flagged to revisit` with bulk Unflag, folded paginated `History` 50/page).
     - **Always-visible Autonomy level control:** 1 Manual / 2 Auto / 3 Turbo (warning styling, 300-char goal input/display on level 3; setting 3 with empty goal is allowed so the lead asks in chat). Lowering the level sends one fixed `sendMessage` notice — `Autonomy level is now <N> (<Name>). Call read_autonomy before continuing.` — unless in `fallbackMode`; if `sendMessage` is unavailable, disabled, or fails, display a persistent warning banner telling the owner the lead was not notified.
     - **Optional Incantation mic band:** shown only when `mic` frame is fresh; Mute/Unmute mic and voice via `panel_mic_command`.
     - **Fallback lead picker:** shown only when `fallbackMode` is true and multiple leads exist.
4. **Hard UI and safety invariants (hold in every visual design):**
   - **Text stays text (R2 / R7):** `textContent` only (never `innerHTML`, enforced by Trusted Types + failing-control test). External links rebuilt via `parseLink`/`linkUrl` or `parseLinear` + `snapshot.linearSlug` and opened via `openLink`.
   - **No `<form>` elements:** explicit click / `keydown` handlers only.
   - **Keyed DOM patching:** updates changed nodes in place without losing typing, focus, or scroll.
   - **Permission-prompt grace delay (~500 ms) + full-input gate:** newly appeared request buttons stay disabled for 500 ms; for requests where `fullLength > input.length`, **Allow once** stays disabled until the owner loads full input via `panel_request_detail` (**Deny** stays enabled after 500 ms).
   - **Hidden characters drawn (GRIM-116's review):** a request's input reaches the page as the member wrote it, so the page draws each hidden or direction-changing character as a visible escape. The lead picker draws each lead's short id from `lead`, apart from its name, and never cuts it off.
   - **Two-step `quickDigest`-bound quick actions:** clicking **Ask**, **Merge**, or **Clean up** previews the exact fixed line with **Send it** and **Cancel** bound to `quickDigest`; if a live refresh changes the card's `quickAction`, cancel the confirmation and show `CHANGED`. In `fallbackMode` or when `sendMessage` is unsupported/fails, show the copyable fixed line with no **Send it** button (or inline failure message). **Stop** also requires inline two-step confirm.

## S8. `docs-and-contract` and Claude Code mod boundary

- **Hard compatibility rule:** **Zero diff** in any file imported by `brigade/register.tsx` (`brigade/roster.ts`, `brigade/decisions.ts`, `brigade/view.ts`, `brigade/quick.ts`, `brigade/mic-view.ts`, `brigade/dispatch.ts`, `brigade/writer.ts`).
- Update `skills/head-chef/references/CONTRACT.md` (including `## schedules` so `tests/contract-schedules.test.mjs` stays green) and regenerate `skills/head-chef/SKILL.md` and affected `references/*.md`:
  - State which server's tools each harness calls (Claude Code uses `mcp__grimoire__*`; Antigravity uses `brigade`'s `open_brigade`, `set_roster`, `log_decision`, `read_autonomy` with no `lead` argument) and when an Antigravity lead calls `open_brigade` (on loading `head-chef` or starting a brigade).
  - Update `skills/head-chef/references/roster.md` and `CONTRACT.md` so Antigravity leads pass `workspace` (their main checkout path) on `set_roster`, and recognize the Antigravity panel's Autonomy slider and 300-char level-3 goal box alongside `/brigade manual|auto|turbo <goal>`.
  - Add the owner-confirmed rule: a two-step confirmed quick-action message from the Brigade panel (`Ask`, `Merge`, `Clean up`) counts as the owner's words.
- Update `docs/security/brigade.md`, `docs/security/threat-model.md`, `docs/brigade-pane.md`, and cross-reference `docs/spec/0017-brigade-service.md` S7.

## S9. How it is built, tested, and guarded

- **Tech stack:** Node 24 built-ins, erasable TypeScript (`brigade/service/*.ts`, `brigade/panel/assemble.ts`), plain HTML/CSS/JS (`brigade/panel/{template.html,panel.css,bridge.js,panel.js}`). Zero npm dependencies.
- **Commands:**
  - Full repo gate: `athanor run check` (with `--host-fallback=<reason>` only if athanor exits 124/125/137 per `AGENTS.md`).
  - Plugin tests & validation: `athanor run plugin-test`, `athanor run validate`.
  - Skill scan: `athanor run scan -- skills/head-chef`.
  - TOC sync & manifest versions: `node scripts/toc.mjs`; bump identical version in `.claude-plugin/plugin.json` and `.antigravity-plugin/plugin.json` (`scripts/check.mjs` rule 5).
  - Targeted tests: `node --test brigade/service/<name>.test.mjs`, `node --test tests/brigade-panel*.test.mjs`, `node --test tests/contract-schedules.test.mjs`.
  - Target deployment (local verification): update `~/.gemini/config/plugins/grimoire` and restart `grimoire_brigade` via MCP Servers settings (keeping dev checkouts isolated in `~/.grimoire/brigade-test-<id>/`).
- **Boundaries:**
  - **Always:** Reuse `brigade/{roster,decisions,quick,mic-view}.ts` without editing them; keep every untrusted string in `textContent` behind pinned CSP + Trusted Types; update contract schedules + security docs in the same PR as any new tool/data; pass `athanor run check`, `plugin-test`, `validate`, `scan`, and `toc.mjs`.
  - **Ask first:** Editing any file imported by `brigade/register.tsx`; adding any npm dependency; migrating Claude mod files; adding CSP `connectDomains`/`resourceDomains`; reading any undocumented Antigravity file.
  - **Never:** Offer new tools/resources to clients without `com.google.antigravity/ui`; accept `panel_*` calls with `root_conversation_id` or without a valid page key; let subagents (`conversation_id !== root_conversation_id`) act as their parent lead; run `gh pr list` without explicit `GH_REPO` or in `cwd: workspace`; read `BRIGADE_PANEL_HTML` from env; use `innerHTML` or `<form>`; open a localhost HTTP port; echo `gh` stderr.

## S10. Threat-model deltas and boundaries

New surfaces added to `docs/security/threat-model.md` and `docs/security/brigade.md` (**accepted by owner on 2026-12-03 for merge doc updates**):
1. **Text into a session / panel (B1):** Untrusted member output, permission inputs (up to 100k), PR titles, and roster/decision text render in the iframe; held by pinned SHA-256 CSP + Trusted Types, `textContent`-only rendering, 500 ms new-request grace delay, full-input gate for >2,000-char approvals, `quickDigest` binding, subagent refusal (`conversation_id !== root_conversation_id`), and rebuilt `TODO_LINK`/`LINEAR_ID` URLs.
2. **Code that runs (B2):**
   - `brigade/service` runs `gh pr list` (no shell, explicit `GH_REPO: github.com/<repo>`, `GH_HOST` unset, session env stripped, max 6/min, aborted on `service.close()`).
   - `panel_*` tools are gated on `com.google.antigravity/ui`, hidden by `visibility: ["app"]`, and rejected server-side on `root_conversation_id` or missing/invalid page key. The model can read the page and its key (P1), so against the model the first two hold and the key does not. Residual (beside spec 0017 S1): a same-user process or member child without `GRIMOIRE_BRIGADE_MEMBER` on the unauthenticated pipe can assert `com.google.antigravity/ui` and reach `leads/` / `panel_*`, and a lead with shell access can edit `autonomy.json` directly (local machine remains out of scope).
3. **Merges and acts (B3):** Panel **Allow once / Deny** (with full-input gate for >2k requests), **Stop** (two-step confirm), and **Take over** execute directly on the service. **Ask**, **Merge**, and **Clean up** preview the `quickDigest`-bound line and send via `sendMessage` on a second click (disabled in `fallbackMode`), counted as owner words under `CONTRACT.md`; Autonomy-drop notices also use `sendMessage` (both share the `asUser`/O3 structural shape in `docs/security/brigade.md`).
4. **Data off the machine (B4):**
   - `gh pr list` reaches GitHub and polled org audit logs while a panel is active.
   - `open_brigade`'s one-line `content`, `set_roster` / `log_decision` inputs & answers, `read_autonomy` (including the 300-char `goal`), confirmed quick-action `sendMessage` lines, and Autonomy-drop `sendMessage` notices enter the Antigravity conversation and its model provider.
   - `openLink` clicks send rebuilt GitHub repo/issue/PR URLs and `linear.app/<slug>/issue/<id>` URLs to the host browser (history/sync), `github.com`, and `linear.app`.
   - `panel_snapshot` and `panel_request_detail` stay between the iframe and local service without entering the model transcript.

## S11. Claims

1. A client whose `initialize` does not advertise `com.google.antigravity/ui` receives `capabilities: { tools: {} }`, today's exact 12-tool list (10 for members), `-32601` on `resources/*`, and refusals on `open_brigade`, `set_roster`, `log_decision`, `read_autonomy`, and all `panel_*` tools; a UI client keeps access across service restarts via `shim.ts` capability replay. `server/discover` before `initialize` returns `-32601`.
2. For a UI-capable lead, `resources/list` lists `ui://brigade/panel.html` (`text/html;profile=mcp-app`), and `resources/read` returns a self-contained HTML document under 10 MiB with a `<meta http-equiv="Content-Security-Policy">` pinning matching SHA-256 script/style hashes and `require-trusted-types-for 'script'`, an embedded per-read 128-bit page key, nothing loaded from outside, and no `BRIGADE_PANEL_HTML` env read.
3. `open_brigade` declares `_meta.ui.resourceUri` and `com.google.antigravity/ui.entrypoints` (`aux_pane`, title `"Brigade"`), accepts `{}` only (`additionalProperties: false`), returns a slim `content` line naming `+` → Brigade and `structuredContent: { lead: uuid }` when `_meta` has a UUID, and returns only the manual-open line with `structuredContent: { lead: null }` (no counts) when `_meta` has no UUID.
4. Every `panel_*` tool carries `_meta.ui.visibility: ["app"]` and is refused to non-UI, member, and stranger connections, refused whenever `_meta` carries `root_conversation_id`, and refused without an active per-read page key. No model-visible tool can set Autonomy level, write `marks.json`/`ticks.json`, or read another conversation's state.
5. `leadUuid` is derived solely from `conversation_id`; calls where `root_conversation_id` is present and `conversation_id` is missing/invalid or differs never inherit `root_conversation_id` and are refused on `open_brigade`, `set_roster`, `log_decision`, `read_autonomy`, and all `members.ts` tools (`start`, `send`, `read`, `wait`, `status`, `stop`, `answer`, `take_over`). Valid lead calls derive `<uuid>` from `_meta`, validate via `checkRoster` (`roster.json` strictly `{ cards, todos }`), `folderSpelling` + `hasGit(workspace)` + `samePath(realpathSync.native(workspace), workspace)` before anchoring `meta.json.pinnedRepo`, `mapInput`/`checkAsk`/`appendEntry`/`checkMarks` (`GOAL_MAX` = 300, `TODO_WAIT_RULE`), isolate `decisions.json` and `marks.json` per UUID (ADR 0017, case-folded), never auto-prune `leads/<uuid>/`, and trigger 24-hour `files.prune()` for spec 0017's records/logs.
6. Two Antigravity conversations sharing one shim connection have isolated member ownership (`${connection}:${uuid}`) in `members.ts`; `left(gone)` marks their members `leadGone = true` on shim disconnect, `panel_snapshot` includes `leadGone: true` records whose `record.lead` ends with `:${uuid}` so surviving pre-restart `claude-code` members appear for `panel_take_over`, and fallback-mode `panel_*` calls accept `lead?` only when `_meta` has no UUID.
7. `panel_set_autonomy` writes `autonomy.json` (`goal` <= 300 chars; level 3 allows empty goal; level 1 clears goal) and logs `ownerEntry(level)` (`fixed: true`); lowering the level sends one fixed `sendMessage` notice (or shows a warning banner if unavailable/failed/fallbackMode); fresh `startService` resets all `leads/*/autonomy.json` > 1 once, while closing or re-running `initialize` on a UI lead connection (`!who.member && !who.isStranger`) resets only `connectionLeads` not active on another open UI lead connection (clearing `goal` and logging `paneEntry('reload')` with `fixed: true`, still resetting to `1` on `FULL`); corrupt `autonomy.json` reads as `1`.
8. `panel_mark_decision` marks paired `To review` cards in one write (`ids`), handles `flag`/`unflag`/`mark_all_read` (guarding digest and `dropsLiveMark`), respects `skipped` mark keys, and `panel_toggle_todo` ticks/undoes in `ticks.json` (`Pair[]` + `done`) and sweeps due ticks via `sweepTicks` without dropping ticks on a corrupt roster.
9. `panel_answer_request` records `who: "owner"`, allows once (never always) or denies a waiting ACP member owned by that lead, refuses `allow` for >2,000-char requests until `panel_request_detail` has been fetched on that connection, and refuses unknown/answered/other-lead ids.
10. `pull-requests` runs `gh pr list` (no shell, `cwd` in service folder, explicit `GH_REPO: github.com/<repo>`, `GH_HOST` unset, session env stripped), ignores forks, caps at 6 runs/min, stops 2 min after last `panel_snapshot` or when all PRs end, aborts in-flight `gh` on `service.close()`, filters `panel_snapshot.pullRequests` strictly to the requesting lead's repos, populates `answers.pinned` from `answerFor`'s canonical GitHub `repo` casing for `Merge` (routing only that lead's `record.lead`-scoped `DispatchRecord.repository` fallback rows through `answers.named`), and logs failures with fixed `what` string without leaking stderr.
11. `telemetry-bridge` validates `levels` (<= 80 B) and `voice` (<= 16 B, `'muted'|'on'`) before reading, shows the mic band only within `FRESH_MS`, and `panel_mic_command` accepts only the 4 fixed words and refuses when `incantation/run/` does not exist.
12. `panel-ui` assembles plain HTML/CSS/JS with zero npm dependencies (asserting no `</script` or `</style` in bundled JS/CSS before hashing), passes a failing-control Trusted Types XSS test, renders hostile text as plain text, ignores `postMessage` events where `event.source !== window.parent`, validates host CSS var names (`/^--[a-zA-Z0-9_-]{1,80}$/`) via `style.setProperty`, rebuilds all links via `parseLink`/`linkUrl` or `parseLinear` + `snapshot.linearSlug` and restricts `openLink` to `https://github.com/` or `https://linear.app/` prefixes, uses no `<form>`, queues `tools/call` <= 4 in flight (with a 30 s per-call timeout releasing blocked queue/poll locks), preserves focus/typing via keyed patching, enforces 500 ms new-request grace delay + >2k detail gate, pauses polling when `document.hidden`, binds two-step quick actions with `quickDigest` (`CHANGED` on mutation), and disables `sendMessage` in `fallbackMode`.
13. `panel-design` produces an owner-approved `impeccable` brief / `DESIGN.md` covering all three views, always-visible Autonomy control, and every S7.4 safety invariant before `panel-ui` implementation starts.
14. Zero files imported by `brigade/register.tsx` are modified; `athanor run check`, `athanor run plugin-test`, `athanor run validate`, `athanor run scan -- skills/head-chef`, `node scripts/toc.mjs`, and `tests/contract-schedules.test.mjs` pass with zero npm dependencies added and dual manifest versions in sync.

## S12. Out of scope (deferred)

- Retiring or migrating Claude Desktop's `brigade/register.tsx` mod (separate follow-up once the Antigravity panel is proven live).
- Migrating existing on-disk Claude Desktop decision logs, marks, or rosters into `brigade/service`.
- Claude member usage summaries / context & cache meters in the Antigravity panel. (Built later: GRIM-126 and GRIM-127. [`DESIGN.md`](../../brigade/panel/DESIGN.md) has the design and [the Brigade page](../security/brigade.md#the-brigade-panel) the data.)
- Standalone browser UI with minimal chat (requires localhost HTTP server and auth).
- Full-page `global` sidebar entrypoint alongside `aux_pane`.
- Cross-session message board (`GRIM-105`), Decisions `Keep all` (`GRIM-10`), `/scry` numbered to-do asks (`GRIM-12`), and changing spec 0017's 30-day prune on dispatch records/logs.
- Caller authentication over the local Brigade named pipe (spec 0017 S1 trade-off).
- Manual "Forget ended lead" delete button in the fallback picker (declined by owner for v1; manual disk cleanup of `leads/<uuid>/` if ever needed).

Signed: design-ag-brigade-panel
