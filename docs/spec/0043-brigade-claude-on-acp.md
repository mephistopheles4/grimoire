# 0043: Claude Code members run through ACP

A draft, revision 5. Revision 5 lets the service stop a member from before
the move with `claude stop`, by the job id it kept (S8.1, claims 9 and 10), on
the owner's ask relayed by the lead, who approved it as decision 37. Revision 4 adds the plugin's own install of the adapter
(S3.2, S9.3, claims 15 and 16, ticket 1b), on the owner's ask relayed by the
lead; revision 3 was approved by the lead. Thorough tier. Revision 2 took in the spec pair's first
round, and revision 3 the second and final round: the spec pair and the
security pair, on GRIM-254. No lens has read revision 3's changes; the
security pair reads ticket 1's diff. Data-lens's high finding, a new flow of a
Claude Code member's text, waits on the owner (S16.5). The lead reads it, and
its approval is the owner's.

Request: GRIM-254. The owner, by voice in the lead's chat on 2026-12-07,
after the live probe: "Well then I think we should completely move Claude to
ACP and start that also to finish it all overnight in stacked pull requests or
whatever". The decision comment on the item names the costs the owner accepted
by moving: `claude attach` is lost, and the adapter lags Claude Code releases.
It leaves two checks for this spec: whether the session opens on the phone,
and whether a permission prompt reaches the owner in Manual mode (S10).

It changes [spec 0017](0017-brigade-service.md): S5 goes, and a Claude Code
member follows S4 with the rules of S3 below. It changes
[spec 0033](0033-brigade-permission-policy.md): S3.1, S3.4 and the Claude Code
half of S4.3 go, and a Claude Code member's request takes S3.2's ACP route. It
changes [spec 0031](0031-start-says-whether-it-started.md), which no longer
applies: an ACP start knows whether it started. What it does not name stays as
it is there.

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. What was measured](#s2-what-was-measured)
- [S3. The harness](#s3-the-harness)
- [S4. The start](#s4-the-start)
- [S5. A running member](#s5-a-running-member)
- [S6. What goes away](#s6-what-goes-away)
- [S7. The mod, the pane and the head chef](#s7-the-mod-the-pane-and-the-head-chef)
- [S8. Members started before the move, and the rollout](#s8-members-started-before-the-move-and-the-rollout)
- [S9. Security and data](#s9-security-and-data)
- [S10. Probes](#s10-probes)
- [S11. Trade-offs](#s11-trade-offs)
- [S12. Claims](#s12-claims)
- [S13. Readiness](#s13-readiness)
- [S14. Tickets](#s14-tickets)
- [S15. Deferred](#s15-deferred)
- [S16. Needs a human](#s16-needs-a-human)

<!-- /toc -->

## S1. What it is for

**Objective.** The Brigade service starts, steers and stops a Claude Code
member the way it does a Codex member: as a child that speaks the Agent Client
Protocol, through the adapter `@agentclientprotocol/claude-agent-acp`. Every
Claude-only path goes: the background start, the job id, the poll of
`claude agents`, the permission hook, the start check of spec 0031, and the
mod's job-based stop.

**Today.** A Claude Code member is a `claude --bg` session (spec 0017, S5). It
outlives the service, the service follows it by polling `claude agents --json`,
the lead cannot `read` it or `send` to it through the service, the service
cannot wake it when it is idle, and its permission prompts come through a hook
(spec 0033, S3.1). The pane draws its card from its transcript and session
files, not from a dispatch record.

**Driver.** Spec 0017's: one user, so the lowest upkeep wins. Every special
case kept for one harness is upkeep. No "Business drivers" are written in
AGENTS.md or CLAUDE.md.

**Done when** the lead starts a Claude Code member with `start`, gets its
messages with `read`, sends to it while it is idle and it answers, sees its
permission request and denies it with a reason, sees its figures on the card,
the owner opens it on the phone, and the lead stops it; and no file in
`brigade/` still runs `claude --bg` or `claude agents`, and only S8.1's stop runs
`claude stop`. The
phone part needs the owner (S16.4), so the stack is done in the owner's
morning, not overnight.

## S2. What was measured

On 2026-12-07, Windows 11, Claude Code 2.1.337, adapter 0.115.0. The record is
on GRIM-254: a desk study, then a live run of one session, its `session/load`,
and a second `session/load` held open while another session messaged it.

| # | Finding |
| -- | -- |
| M1 | The session loads the owner's CLAUDE.md, skills and plugins: the adapter builds it with the user, project and local setting sources. Whether hooks fire was not checked (P6) |
| M2 | `configOptions` offer the model and the effort; the model was `claude-opus-5-5` and the effort the owner's setting |
| M3 | Modes offered: Manual, Accept edits, Plan, Auto, Bypass. It started in Auto, the owner's default mode |
| M4 | A prompt `/remote-control <name>` answered with a claude.ai session URL; `ListAgents` in another session then listed the session as a Remote Control session. Whether it opens on the phone was not checked |
| M5 | `session/load` replayed the history and the session recalled the first prompt. The transcript is in `~/.claude/projects`, so `claude --resume` finds it |
| M6 | `ListAgents` and `claude agents --json` list the session as a local `interactive` session. A `SendMessage` to it woke it while idle: it ran a turn and replied, and the client got that turn's updates, marked `_claude/origin` `peer` |
| M7 | `usage_update` carries tokens used, the context size and the cost in USD |
| M8 | In Auto, `git rev-parse` was approved by Claude Code itself, so no `session/request_permission` reached the client |

Read in the adapter's code (0.115.0), not run:

| # | Finding |
| -- | -- |
| R1 | The adapter runs the Claude Code that `CLAUDE_CODE_EXECUTABLE` names; with none, the copy it brings (2.1.333, through the SDK 0.3.333). A named one older than 2.1.328 fails the session at start |
| R2 | A turn that Claude Code starts by itself, with no prompt open (M6), is reported as updates outside any `session/prompt`; it ends at its result, which sends a `usage_update`, or at Claude Code's `idle` state |
| R3 | A reject option carries no text: Claude Code gets the fixed "User refused permission to run tool", and the turn goes on |
| R4 | `session/new` takes `_meta.claudeCode.options`; the adapter itself decides the working folder, the permission mode and the program, whatever is passed there |
| R5 | When a tool call whose permission request is open is cancelled, the adapter sends `$/cancel_request` for that request and stops waiting for the answer |
| R6 | `initialize` answers with `agentInfo`, which carries the adapter's version |

Not measured, for S10: the phone (P1), a request in Manual mode (P2), the end
of a peer's turn (P3), the usage in a prompt's answer (P4), Desktop's Open (P5),
hooks (P6), and anything on macOS or Linux.

## S3. The harness

1. **The name stays `claude-code`.** Records, cards, `start`'s `harness` field
   and the tool texts keep it.
2. **The plugin manages the adapter** (revision 4, the owner's ask, relayed by
   the lead: no user runs an npm line or edits settings by hand).
   - **What ships.** The plugin carries `brigade/adapters/claude-code/`,
     with `adapter-package.json`, naming `@agentclientprotocol/claude-agent-acp`
     at exactly 0.115.0, and `adapter-package-lock.json`, which pins the whole
     tree, each package with its sha512 `integrity` and a `resolved` address
     under `https://registry.npmjs.org/`, with no link, git or file source and
     no install script. The two keep these names in the plugin because check
     rule 6 refuses a `package.json` or a lockfile anywhere in the repository;
     the service copies them under npm's names, `package.json` and
     `package-lock.json`. Nothing else of the adapter is in the plugin. A test
     holds the lockfile to this shape, and its root dependencies to
     `adapter-package.json`'s.
   - **Where it goes.** `<data folder>/adapters/claude-code/`, in the
     service's own data folder, outside every repository. The service makes
     each install in a folder beside it, `claude-code.new`: it copies the two
     files there under npm's names and runs `npm ci --ignore-scripts
     --include=prod --omit=optional` through `npm.ts` (spec 0017, S6.6: npm of
     the service's own Node, no shell, the owner's registry settings kept).
     `npm ci` installs only what the lockfile names and fails on any hash that
     does not match. `--omit=optional` leaves out the Claude Code the adapter
     brings, which a member does not run (S3.4). Once the adapter's entry file
     is there, the service writes `installed-lock.json`, a copy of the
     lockfile it installed, and only then moves the old folder aside to
     `claude-code.old`, the new one into its place, and removes the old one.
     Members started earlier keep running the copy they loaded. When Windows
     refuses the move, because a program holds a file of the old folder open,
     the old folder stays in place, the new one is removed and the start is
     refused with `claudeInstall`. If the rename that puts the old folder back
     fails too, the copy is left at `claude-code.old` with none in its place,
     and the next start installs again. That rollback path has no test: no
     test can make the second rename fail where the first one did not. A
     `.new` or `.old` folder left by a service that stopped mid-way is removed
     before the next install.
   - **When.** At a Claude Code start whose `installed-lock.json` is missing
     or differs from the plugin's lockfile: the first start, and the first
     after a plugin update changes the lockfile. The install is the start's
     last step: the folder, the program, the trust and the worktree's name are
     checked first, then the service's own checks on depth, the member count,
     the name and the note, so a start that would be refused fetches nothing.
     The service's checks run again once the install is done, before the
     record is made, so a start that waited still keeps to the limit. One
     install runs at a time; a second start waits for it, and both say it ran.
     An install that fails or passes 5 minutes refuses the start with
     `claudeInstall` and leaves the folder in use as it was, and the next start
     tries again. The service's end stops an install under way. A failed
     install writes one line to `service.log`, in fixed words alone: how it
     ended (`failed`, `stopped`, `noNpm`, or `replace` when the move failed)
     and whether a hash did not match (`integrity`, `yes` or `no`); no npm
     text and no address. The start's answer says when it installed the
     adapter. A resume never installs: it runs the install a start made,
     and fails when there is none, so the next start installs it.
   - **The owner's setting wins.** When `settings.json` names
     `agents["claude-code"]`, the service runs that command under S3.3's rule
     and installs nothing. No tool writes that file.
   - **Drift shows.** The start's answer names the adapter version that ran
     (R6).
   - **Codex** gets the same, `brigade/adapters/codex/` with
     `@agentclientprotocol/codex-acp` pinned, only if its lockfile installs and
     its existing claims pass with the same code; otherwise it is a follow-up
     item and Codex keeps spec 0017, S4.10's owner install.
3. **The command** follows Codex's rule (`codexCommandRefusal`): a program and
   one full path, of a file that exists outside the folder. Each refusal of S3
   is a new key of `REFUSALS` in `words.ts`, with its `NEXT:` line, and
   `tests/refusal-next.test.mjs` holds it:

   | Key | Fails when | `NEXT:` says |
   | -- | -- | -- |
   | `claudeUnset` | ticket 1 alone: no `agents["claude-code"]`; ticket 1b replaces it with the plugin's install | name an adapter install under `agents["claude-code"]` in the service's settings |
   | `claudeInstall` | the plugin's install of S3.2 failed or timed out | start again to retry, or wait until the running Claude Code members end, which on Windows hold the old copy in place; if it fails again, check that npm can reach the registry, or name an adapter of your own under `agents["claude-code"]` in the service's settings |
   | `claudeShape` | not two entries, or the second not a full path | write it as `["node", "<full path to dist/index.js>"]` |
   | `claudeAdapter` | the file is missing or inside the folder | install the adapter outside every repository and name that file |
   | `claudeProgram` | no `claude` found | install Claude Code, or put it on `PATH` as an `.exe` on Windows |
   | `claudeShim` | on Windows, only npm's `claude.cmd` found, with no `claude.exe` in its package or one that gives no version, npm's placeholder before its install script ran (GRIM-285; `codexShim` for Codex) | reinstall it with `npm install -g @anthropic-ai/claude-code`, with its install script and optional packages, or with the native installer |
   | `claudeOld` | `claude --version` is older than 2.1.328, or unreadable | update Claude Code to 2.1.328 or newer |
   | `claudeTrust` | S3.5 refuses | open Claude Code once in that folder and answer yes to its trust box, then start again |

4. **The Claude Code it runs** is the owner's own. The service finds `claude`
   with `programPath` (`ports.ts`), the finder the mod's start uses today. On
   Windows a `claude` found only as npm's `claude.cmd` launcher is the
   `claude.exe` the launcher runs, in `node_modules\@anthropic-ai\claude-code\bin`
   beside it (`agentPath`, GRIM-285); with none there it refuses
   (`claudeShim`). Codex is found the same way, as its package's native
   `codex.exe` for the processor. Before it runs the adapter it runs
   `claude --version` and refuses one older than 2.1.328 (R1). It sets
   `CLAUDE_CODE_EXECUTABLE` in the adapter's environment to the found
   `claude`'s full path, so a member runs the installed version, not the
   adapter's. The start's answer names that version beside the adapter's, so
   a gap between them shows.
5. **The trust check.** Today `claude --bg` refuses a folder the owner has not
   trusted; over the SDK Claude Code asks nothing, so the service looks, as it
   does for Codex. It uses `trust.ts`'s `isTrusted(folder, 'claude-code', home)`:
   Claude Code's own `.claude.json`, in `CLAUDE_CONFIG_DIR` when that is set
   and else in the home folder, must name the main checkout under `projects`
   with `hasTrustDialogAccepted` `true`, by an exact match of resolved paths,
   case-folded on Windows. A file that can't be read names no folder, so it
   refuses as an untrusted one does; `claudeTrust`'s words name both causes.
6. **The environment** is the service's own, without what tells a program
   which Claude Code session it belongs to (`envFor()`, which moves from
   `claude.ts` to `acp.ts`), plus the member id and `CLAUDE_CODE_EXECUTABLE`.
   Unlike other ACP agents, a Claude Code member keeps the `GIT_` variables,
   as a `claude --bg` member has them today: an identity or account that the
   owner gives through them keeps reaching its commits and pushes.
7. **The account.** The mod's start still passes its Claude Code config
   folder, and a start whose folder is not the service's is still refused with
   `REFUSALS.config`, so a member never runs under another account than its
   lead's.
8. **The mode.** The service sets no mode: a member starts in the owner's
   default mode, as a `claude --bg` member does today (M3). It asks for no
   other mode. The start's answer names the mode the session reports as
   current; when that is Bypass, it adds that no permission request will
   reach the lead. It does not refuse: today's start does not either.
   - **Bypass stays off the list,** as `claude --bg` keeps it today:
     `session/new` passes
     `_meta.claudeCode.options.allowDangerouslySkipPermissions: false`, unless
     the owner's default mode is Bypass, so no device or client can switch a
     member to it mid-session. A `current_mode_update` to Bypass is named to
     the lead in `status`. The owner's default mode is read from the user
     `settings.json` alone (in `CLAUDE_CONFIG_DIR` when it is set), and this
     fails safe: a default set anywhere else, or a file that can't be read,
     keeps Bypass off the list.
9. **The model and the effort** are set as for every ACP agent
   (spec 0017, S4.8): `start`'s model must be one the adapter offers, by its
   own id (M2).

## S4. The start

1. **The worktree and the install** are spec 0017, S4.3's: under
   `<main checkout>/.claude/worktrees/<name>`, on the branch the mod names,
   locked while the member lives. It is the place `claude -w` used, so a
   member's folder and branch don't change.
2. **The session.** `session/new` in the worktree, with the Brigade MCP server
   as for every ACP agent. The record keeps the session id, as for a Codex
   chat (`isChat`), for the pane's link and for a resume (S5.8).
   `initialize` declares the client capability `session.notices`, so the
   adapter sends its own notices (hook feedback, a model fallback, a Remote
   Control that starts by the owner's settings) as `notice` updates, which the
   service keeps nowhere, and not as the member's text.
3. **Remote Control.** After the model and the effort, and before the start
   prompt, the service sends the prompt `/remote-control <name>`, `<name>`
   being the member's name (M4).
   - **It is the adapter's answer** only when that prompt's turn holds no
     `tool_call` and no `usage_update`, and its text begins with the adapter's
     fixed line "Remote Control is active." and holds an `https://claude.ai/`
     address. Then that text goes to no message file, no `read`, no record,
     no start log and no answer.
   - **Anything else** is not the adapter's: a repository's own
     `remote-control` command or skill takes the prompt from the adapter, and
     its turn is the member's. Every update of such a turn goes to the
     member's messages as any turn's does, and Remote Control counts as not
     started.
   - **It failed** when the prompt gets an error, gets no answer within 30
     seconds, or is not the adapter's answer. A failed one does not stop the
     start: its answer says only that Remote Control did not start, and the
     member runs without it. The adapter's error text goes to the service log
     alone. The 30 seconds are the most a start gains from this step.
4. **The start prompt** is the mod's fixed one, as the first prompt that the
   member's model sees, over stdio.
5. **The answer** is an ACP start's (spec 0017, S4): the fetch, the base, the
   install, and what was set, plus the adapter's and Claude Code's versions
   (R6, S3.4), the mode
   (S3.8) and whether Remote Control started. It names no job id. Spec 0031's
   look for a session that may have started is not needed: the start knows.

## S5. A running member

1. **`send`** is a `session/prompt`, with spec 0017, S4.6's first line, and
   wakes an idle member. Once GRIM-105's inbox is on main, a Claude Code
   member takes it as any ACP member does. Note: [spec 0055](0055-brigade-lead-in-the-brigade.md), S4, adds a member's `send` to its lead, on every harness and every OS.
2. **`read`** gives the member's message text, as for any ACP member. That
   is new for a Claude Code member, whose text the lead could not read before:
   it includes its replies to what the owner types on a Remote Control device
   and to a peer's `SendMessage`. S9.5 names where it goes.
3. **The state** comes from the protocol, not a poll: `working` while a prompt
   is open, `idle` when it is answered. A turn that Claude Code starts by
   itself (R2), for a peer's `SendMessage`, a task notification or a wakeup,
   makes the member `working` at its first update while no prompt is open,
   and `idle` at the `usage_update` that carries `cost`, which P3 showed ends
   such a turn, or at Claude Code's own word that its session is idle, whichever
   comes first; a `usage_update` mid-turn carries no cost and changes nothing. Its text
   goes to the member's messages, as a prompt's does. If P3 shows that turn
   ending with no `usage_update`, the ticket stops and asks the lead (S13).
   - **What has no costed usage** (GRIM-452). The adapter compacts the context of
     a session long idle by itself: a `tool_call` and a `usage_update` with no
     cost. So the service asks for Claude Code's `session_state_changed` messages,
     and those alone, in the `_meta.claudeCode.emitRawSDKMessages` of a start and
     a resume. The adapter sends each as `_claude/sdkMessage`. `idle` ends a turn
     of the member's own. Within a prompt it changes nothing, since the prompt's
     answer ends that. It names no turn, so a late one can end the member's next
     turn early; the next update that begins a turn makes it `working` again. An
     adapter that does not know the field sends none. A `tool_call_update` alone
     begins no turn: it can close a call after its turn has ended.
4. **`stop`** is an ACP stop: `session/cancel`, then the end of the child and
   every program under it.
5. **A permission request** takes spec 0033's ACP route: `session/request_permission`,
   held for the lead, denied with a reason or passed to the owner, denied by
   the service after 5 minutes. A deny picks the reject option (R3), and the
   reason follows as the member's next message (spec 0033, S4.3). Only the
   owner allows (spec 0033, S5).
   - **One answered elsewhere.** When the adapter sends `$/cancel_request`
     for a held request (R5), the service can't tell whether its turn was
     cancelled or, if P2 shows it, a Remote Control device answered it. It
     stops holding it, keeps the answer on the record as `deny` with
     `who: 'elsewhere'` (an older service's loader takes only allow, deny
     or owner), marks its owner's-list entry "answered elsewhere or
     cancelled" instead of dropping it, logs the request's id, with no title
     (spec 0033, S8.2), in `service.log`, and `status` tells the lead the same words. This holds
     for every ACP member. An answer always names its own request's id, so a
     deny never lands on another prompt.
   - **If P2 shows that a Remote Control device can allow** a held request,
     ticket 1 stops and brings it to the owner (S16.6): it would be an allow
     outside spec 0033, S5, through a control this move takes away
     (`denyInsteadOfPrompting`).
   - **Spec 0039, S4's allow is kept over ACP.** The service allows once, with
     no hold, a request whose `_meta.claudeCode` the adapter filled from Claude
     Code's own call with a tool name `mcp__brigade__<tool>` of the eight
     member code tools and a server named `brigade` of `source: 'dynamic'`, the
     session's own; a title, an input or a server of that name from a
     repository or a settings file is held (the lead's pick, decision 722,
     flagged for the owner). The allow keys on `source: 'dynamic'`, which is
     inferred from the SDK's documentation and not yet measured live. It holds
     only under the plugin's own install of the adapter: under an adapter the
     owner names in `agents["claude-code"]`, every such request is held, as
     spec 0039, S6 has it for an agent the owner names. A test copy's service
     allows as an installed copy's does: 0039 claim 10's reason no longer holds,
     because a test copy's member calls its own service with its own id (the
     lead's pick, flagged for the owner).
6. **The card's figures** are an ACP member's: context from `usage_update`
   (M7), tokens burned from a prompt's answer or, failing that,
   `usage_update` (P4), model and effort from `configOptions`.
7. **A service restart** ends a Claude Code member, as it ends every ACP
   member (spec 0017, S3.12); today a background member outlives it. The
   restart of a newer service already waits until no member is live.
8. **Resume** is GRIM-246's resume for ACP members (spec 0041), on main
   since this ticket's merge of main. A Claude Code member's resume sends
   the same `_meta` as its start (S3.8, S9.1's project servers) and runs the
   owner's own `claude` again, and starts no Remote Control.
9. **An adapter that ends** mid-turn, or writes what can't be read, is
   spec 0017's ACP rule: the record goes `failed` with `ended`, and the
   worktree is unlocked.

## S6. What goes away

- `brigade/service/claude.ts`, except `envFor()`, which moves to `acp.ts`, and
  `claude.test.mjs`'s tests of what goes.
- In `members.ts`: `outlives`, `listing` and its poll, `stopJob`, the
  `permission_request` hidden tool and its held hook calls (spec 0033, S3.1),
  the Claude Code request title rule (spec 0033, S3.3), the `blocked`/`idle`
  mapping (S3.4), and every other `CLAUDE_CODE` branch.
- In the mod: `startArgv`, `MEMBER_SETTINGS`, `PERMISSION_REQUEST`, the job-id
  answer and spec 0031's outcome code (`start.ts`, `start-run.ts`), and the
  job-id stop (`stop.ts`).
- Once GRIM-105 is on main: the inbox's `PostToolUse` and `Stop` hooks in a
  Claude Code member's settings, and `inbox_hand_off`.
- About 400 lines of code and 600 of tests by the probe's count, before the
  mod's.

## S7. The mod, the pane and the head chef

1. **`start_background_session`** keeps its name and inputs and starts a
   member through the service with harness `claude-code`. Its words lose
   `claude --bg`, the job id and the folder trust that the harness checked,
   and say the service checks the folder. A start leaves the mod's queue once
   its call is sent, and its answer, the install included, is awaited outside
   it. This departs from spec 0008, S2, where a start left the queue only once
   its answer began `Started`: the install now runs inside the service's start,
   so holding the queue for the answer would hold a second start for the whole
   install, which spec 0008 set out to avoid.
2. **`stop_background_session`** keeps its name and stops a Claude Code
   member through the service's `stop`, by the member and not a job id.
3. **The pane** draws a Claude Code member's card from its dispatch record,
   as it does a Codex member's, with the state, figures and messages of S5.
   Its link opens the member's Remote Control session, found as today from
   the member's transcript, by the session id the record keeps (P5). The
   card's `bgId` field is read and never written. Its model and effort come
   from `configOptions` in the browser panel (S5.6), and from the card's
   settings in the terminal and desktop pane, as a Codex card's do.
4. **The head chef.** `SKILL.md`, its references and its contract describe one
   start for every harness: no `claude --bg`, no job id, no `claude attach`, no
   `claude agents`, and `send` reaches a Claude Code member. `athanor run
   scan` runs on the skill. The contract's version goes up in the pull
   request, to 2.42.0; the plugin's goes up with the release label at the
   merge (the lead's pick, decision 721).
5. **The quiet note, the send reminder and `send.ts`** treat a Claude Code
   member as they treat a Codex member, from its dispatch record.

## S8. Members started before the move, and the rollout

1. **An old record** with a job id loads as `ended`, with a fixed note:
   started before Claude Code members moved to ACP, it may still run as a
   background session outside the brigade until it is stopped. The service
   follows it no longer, and runs nothing for it at the load. The lead's
   `stop` on it, from the service or the mod's stop tool, runs `claude stop`
   with the job id the service kept in its record, and with no other: a job
   id on a roster card is the lead's own words, so a card with one and no
   member is refused. An exit of 0 marks it `stopped`; anything else is a
   refusal, and the record stays. A Claude Code record with a job id that
   ended `done` under the old path, and is not `stopped`, may still run too,
   and stops the same way. A record with no job id is refused, since
   nothing names its session. Otherwise it asks to rejoin (spec 0038, rejoin).
2. **The rollout.** The stack merges as one when no Claude Code member is
   live. The first Claude Code start after it installs the adapter (S3.2); no
   other harness is touched.
3. **Rollback** is a revert of the stack. An older service, at the base
   commit, loads a `claude-code` record with no job id through its own Claude
   Code adapter: having no job, the member is marked `failed` with `crash`
   (`members.ts`, the load loop). So it shows as ended, and nothing is run for
   it. The one new record value, `who: 'elsewhere'` (S5.5), is checked
   against the base loader in ticket 1; if the base refuses it, the record
   keeps `who: 'timeout'` and the service log alone says "elsewhere".

## S9. Security and data

The change matches no label on the sensitive-work list read narrowly (auth,
crypto, data migrations): it moves how a member is run, not who it acts as,
and it rewrites no stored data. It does move controls, add a program and a data
flow, so the security pair read revision 2 with the threat model, and reads
ticket 1's diff.

1. **The folder trust check** moves from Claude Code into the service (S3.5).
   So does the approval of a project's `.mcp.json` servers, so that a member
   starts only those the owner approved for that folder. At each `session/new` and resume the service names
   every `.mcp.json` server of the worktree and the folders above it that the
   owner has not approved for that folder (its `enabledMcpjsonServers`, or
   `enableAllProjectMcpServers`, less `disabledMcpjsonServers`) in
   `_meta.claudeCode.options.settings.disabledMcpjsonServers`; a `.mcp.json`
   it can't read fails the start. Approvals kept in a folder's
   `.claude/settings.local.json` are not read, so those servers stay off.
   It refuses at least what `claude --bg` refused: the same list, with an
   exact match.
2. **The permission route** moves from a hook with a backstop to the ACP
   route. Today's backstop (`denyInsteadOfPrompting`) denies when the service
   is gone; under ACP the member ends with the service, so nothing waits on a
   person either. What the backstop also did, keep a Remote Control device
   from answering a prompt, may go with it: P2 measures it, and S5.5 stops
   the build if it does.
3. **A new program, and a new download.** The adapter, an npm package of the
   `agentclientprotocol` organisation, runs with the owner's account and sees
   every prompt, tool call and answer, as Codex's adapter does. The service
   itself now downloads it (S3.2): a new send off the machine, to the
   registry the owner's npm settings name, at a start, as spec 0008's
   lockfile install already does for a member's worktree. The whole tree is
   pinned by the plugin's lockfile, each package by its hash, with install
   scripts off, so a registry or a publisher can't swap a dependency in
   unseen; a new adapter version comes only with a plugin update, whose diff
   shows the lockfile. A threat-model row names the download and the
   adapter, for the owner at the merge, beside Codex's. The security pair
   reads the install's diff (ticket 1b).
4. **Remote Control** stays on for every Claude Code member. The class "Every
   background member runs with Remote Control on" names background members,
   and these are no longer background sessions; the service, not a command
   line, turns it on (S4.3); and a device that answers a held prompt cancels
   it (S5.5). Ticket 4 rewrites the class as "every Brigade Claude Code
   member, started over ACP" and brings that wording to the owner (S16.7).
5. **A new flow of a member's text** (S5.2). A Claude Code member's whole
   text, its replies to a Remote Control device's or a peer's messages
   included, now reaches:
   - `messages/<id>.json` in the service's data folder, as a Codex member's
     does, where a Codex member's sandbox can read it (an open issue at the
     base);
   - the lead's transcript through `read`, and from there the lead's model
     provider (Anthropic, or OpenAI or Google for a Codex or Antigravity
     lead), the lead's Remote Control devices and Desktop's store;
   - the pane, wherever it is drawn, the phone included.

   At the base the same flow is open, not accepted, for Codex and Antigravity
   members, and the pane's messages row waits for the owner at the merge. For
   Claude Code members it is new. Ticket 4 names it in the threat model and
   `docs/security/brigade.md` as open until the owner answers S16.5.
6. **The adapter's log.** The last 4,000 characters of the adapter's stderr go
   to `service.log` on a failure, as for every ACP agent. Ticket 1 reads one
   failed start's log line once and says in its record what it held; a
   secret in it stops the ticket.
7. **The threat model's lines on Claude Code members** change in ticket 4,
   among them the open issue's "an ACP agent gets no `GIT_` variable", which
   no longer holds for the Claude Code adapter and its children (S3.6):
   folder trust by Claude Code's own check, state from `claude agents
   --json`, the fixed settings, hook and backstop, that a Claude Code
   member's programs never carry the member id (they now do), and that a deny
   reaches it as its call's result.

## S10. Probes

P2 to P4 and P6 run in ticket 1, by the session that builds it, before their
claims are written. P1, P2's owner half and P5 need the owner and run in the
owner's slot (S16.4). A probe that fails comes back to the lead.

**Where the overnight probes run.** Never on the owner's settings or install.
The building session runs a test copy of the service, with its own data
folder and its own `settings.json`, naming an adapter it installs with S3.2's
line in a scratch folder outside every repository; or the GRIM-254 probe
script (on the item), against that adapter. A mode a probe needs is set on
that probe's session alone, with `session/set_mode`, never in a settings file
of the owner's. If the session's own permission checks refuse to start the
adapter, as one did for the first probe, it stops and asks the lead.

- **P1, the phone.** A member started through the service shows in the claude.ai
  session list on the phone and opens there.
- **P2, a request in Manual mode.** The probe's session is set to Manual
  with `session/set_mode`; a command that needs a person reaches the service
  as `session/request_permission`, and the lead's deny lands. The owner's
  half, on a member whose session the lead set to Manual the same way: the
  lead passes a request to the owner, the owner allows it with the pane's
  press, and the command runs; and whether the phone shows a prompt the
  service holds, and what answering it there does (R5, S5.5).
- **P3, a peer's turn.** A `SendMessage` from another session to an idle member
  makes it `working`, then `idle` at the turn's end, by S5.3's rule.
- **P4, usage.** Whether a prompt's answer carries `usage`.
- **P5, the link.** The pane finds the Remote Control link in the transcript of
  a member started over ACP, and Open opens it on Desktop.
- **P6, hooks.** A member started over ACP runs a user hook and this repo's
  project hook (`.claude/settings.json`'s agent guard): its `node
  scripts/check.mjs` is refused while athanor works, as in a background
  member today.

## S11. Trade-offs

| Pull | Side taken | Why |
| -- | -- | -- |
| Upkeep against `claude attach` | Upkeep: `attach` is lost | The owner accepted it in the decision |
| Upkeep against members that outlive the service | Upkeep: a restart ends them (S5.7) | Restarts already wait for no live member, and the lead can resume one (S5.8) |
| A deny's reason in the tool's result (today's hook) against one ACP route | One route: the reason comes as the next message (S5.5) | Spec 0033 already accepts this for Codex and Antigravity, and it is cheap to change later (S16.2) |
| The adapter's own Claude Code against the owner's | The owner's, by `CLAUDE_CODE_EXECUTABLE` (S3.4) | The lag the owner accepted shrinks to the adapter's own code; the CLI is never behind |
| An install the plugin brings against the owner's | The plugin's, with the owner's setting winning (S3.2) | The owner asked that no user run an npm line; the plugin's lockfile pins the whole tree, which the owner's single-line install did not |
| A refusal of a Bypass start against today's behaviour | Today's: named in the answer, not refused (S3.8) | A Bypass member skips the lead today too; a refusal would be a new guard with no attacker in the threat model |
| Bypass offered mid-session against today's harness | Today's: Bypass stays off the list unless it is the owner's default (S3.8) | `claude --bg` offers no Bypass; keeping it off keeps a control the move would otherwise drop |
| Today's `GIT_` variables against the ACP rule that drops them | Today's, for Claude Code members (S3.6) | Dropping them could make members commit and push as the owner instead of an identity the owner set |

## S12. Claims

1. Each refusal of S3.3's table fires for its case, with its `NEXT:` line, and
   `tests/refusal-next.test.mjs` holds every new key.
2. A folder that `.claude.json` does not name as trusted, by an exact resolved
   path, is refused, in `CLAUDE_CONFIG_DIR` when it is set; an unreadable
   file refuses every folder; a trusted one passes.
3. The adapter's child gets `CLAUDE_CODE_EXECUTABLE` set to the found `claude`,
   the member id and the service's `GIT_` variables, and none of `envFor()`'s
   session variables; the service sends no `session/set_mode`; `session/new`
   passes `allowDangerouslySkipPermissions: false` unless the owner's default
   mode is Bypass; a start with another config folder is refused with
   `REFUSALS.config`.
4. A start declares `session.notices`, sets the model and the effort, sends
   `/remote-control <name>` before the start prompt, keeps the session id on
   the record, and answers with no job id, with both versions and the mode;
   a `notice` update reaches no message file; the adapter's "Remote Control
   is active." answer reaches no message file, record, log or answer; a turn
   with a tool call or usage, an error, a timeout or another text counts as
   not started and its updates go to the messages; a Bypass mode is named in
   the answer, and a later `current_mode_update` to Bypass in `status`.
5. A `claude --version` older than 2.1.328 refuses with `claudeOld`.
6. `send` to an idle Claude Code member prompts it and it goes `working`; a
   turn the agent starts with no prompt open makes it `working`, then `idle`
   at its `usage_update`.
7. A permission request from a Claude Code member is held as an ACP member's
   is; the lead's deny picks a reject option and the reason follows as the
   next message; `allow` from a lead is refused; a `$/cancel_request` for a
   held request ends the hold, keeps `deny` with `who: 'elsewhere'`,
   marks the owner's-list entry "answered elsewhere or cancelled", and logs
   the id with no title.
8. `stop` cancels, ends the child and its programs, and unlocks the worktree.
9. An old record with a job id loads as ended with the fixed note, and no
   `claude` run is made for it until the lead's `stop`, which runs
   `claude stop` with the kept job id alone; one with no job id is refused.
10. No file under `brigade/` runs `claude --bg` or `claude agents`, only
    S8.1's stop runs `claude stop`, and `MEMBER_SETTINGS` and
    `permission_request` are gone.
11. The pane draws a Claude Code member's card from its dispatch record, with
    state, context, model, effort, tokens burned and messages, and its link
    opens Remote Control.
12. The head chef's skill and contract name no `claude --bg`, job id,
    `claude attach` or `claude agents` for a member; `athanor run scan` on
    `skills/head-chef` is clean.
13. (Live, by the building session) P2's lead half, P3, P4 and P6 pass
    against a test copy of the service and an adapter of its own (S10), and
    a failed start's log line holds no secret (S9.6).
14. (Live, the owner's slot) P1, P2's owner half (the owner's allow lands, and
    the phone) and P5 pass.
15. With no `agents["claude-code"]`, the first Claude Code start installs the
    plugin's lockfile into `<data folder>/adapters/claude-code/` with
    `npm ci --ignore-scripts --omit=optional`, runs it, and says so; a later
    start installs nothing; a changed lockfile installs again, beside the
    copy in use, which stays until the new one is whole; an install that
    fails or times out refuses with `claudeInstall`, leaves the copy in use
    as it was and no half-made folder, and writes one fixed `service.log`
    line; a start refused for its name, its worktree or a full brigade runs
    no npm; the service's end stops an install; two starts at once run one
    install; with `agents["claude-code"]` set, nothing is installed and that
    command runs. The shipped lockfile has S3.2's shape. Tests run npm
    against a local registry, with nothing fetched.
16. (Live, by the building session) The plugin's lockfile installs from the
    registry on a clean data folder of a test copy of the service, and a
    hash changed in a copy of the lockfile makes `npm ci` fail.

## S13. Readiness

- **Where it runs:** the Brigade service on Windows, the only system
  measured. macOS and Linux are deferred (S15). Note: [spec 0055](0055-brigade-lead-in-the-brigade.md) holds every OS for the lead's inbox, on the owner's rule that the Brigade runs on every OS and every harness in the list.
- **Done means:** `athanor run check` passes on each pull request of the
  stack, and `athanor run scan` is clean for ticket 4. Tests use the fake agent
  (`fake-agent.mjs`) as Codex's do; claims 1 to 12 and 15 each have a test, claims 13
  and 16 are the building session's live runs and claim 14 the owner's.
- **Stop and ask the lead** if P2, P3 or P6 fails, if P2 shows a Remote
  Control device can allow (S5.5), if the adapter's log held a secret, if the
  adapter can't be given the owner's `claude`, or if a Claude-only path turns
  out to be needed. A failed P1 or P5 goes to the owner (S16.3).
- **The stack stays draft** until claim 14 passes, as stacked pull requests
  do until all of them are through Test. Until then a revert is one stack.

## S14. Tickets

Stacked pull requests, bottom first; each keeps `athanor run check` green.

1. **The service runs Claude Code over ACP** (S3, S4, S5, S9). Claims 1 to 8
   and 13. The `claude-code` harness becomes an ACP adapter: from this ticket
   on, every new start takes it, and the `CLAUDE_CODE` branches of
   `members.ts` stay only for records loaded from before, until ticket 2.
   Security pair on the diff.
1b. **The plugin installs the adapter** (S3.2, S9.3). Claims 15 and 16, and
   Codex's install if it fits (S3.2). Its base is ticket 1's branch;
   ticket 2's base becomes 1b's. Security pair on the diff: it is a new
   download.
2. **The old path goes** (S6, S8). Claims 9 and 10. Deletes `claude.ts`,
   the hook route, `MEMBER_SETTINGS`, spec 0031's outcome code and the
   job-id stop; with GRIM-105 on main, the inbox's Claude hooks too.
3. **The mod and the pane** (S7.1 to S7.3, S7.5). Claim 11.
4. **The head chef and the docs** (S7.4, S9.3 to S9.5, S9.7): the skill, its
   contract, `docs/security/`, and the notes in specs 0017, 0031, 0033 and
   0042 that point here. Claim 12. The contract's version goes up in its pull
   request; the plugin's goes up with the release label at the merge.

Each ticket's base is the branch of the one before: 1b on 1, 2 on 1b, 3 on 2, 4 on 3.
Tickets 3 and 4 may be built while 2 is still open, on 1's branch, and are
rebased in that order before the stack is marked ready. Claim 14 runs on the
whole stack in the owner's slot, before it is marked ready.

## S15. Deferred

- macOS and Linux: where `claude` and `.claude.json` live there is read by the
  same finders, but nothing was measured. Trigger: the first start of a
  Claude Code member on either.
- Starting a member in a mode the lead picks.

## S16. Needs a human

Each has a pick the build goes on with, so nothing waits overnight; the owner
confirms or changes it at the slot of S16.4.

1. **Ending with the service** (S5.7). Pick: accept that a service restart
   ends every Claude Code member, and the lead resumes one (S5.8).
   Restarts already wait for no live member, and the side is the driver's.
2. **The deny's reason** (S5.5). Pick: keep spec 0033's ACP rule, where the
   reason arrives after the turn. The other way, deny and then
   `session/cancel` so the reason arrives at once but the turn ends, is a
   small change later.
3. **A failed P1 or P5.** If the session does not open on the phone, or Open
   does not open it on Desktop: the owner decides whether to move anyway. The
   stack is still draft then, so not moving is closing it.
4. **The owner's slot,** in the owner's next morning, after the stack is up as
   drafts: run P1, P2's owner half and P5 with a
   member the lead starts, and answer 1 to 3 and 5 to 7. The lead names the
   slot to the owner.
5. **The new flow of a member's text** (S9.5). Pick: build it, as Codex and
   Antigravity members already have it, and carry it as open in the threat
   model until the owner accepts or narrows it. Narrowing it later (say, no
   text from a Remote Control or peer turn in `read`) is a change in one
   place.
6. **A Remote Control device that can allow** (S5.5), only if P2 shows it.
   No pick: the build stops there, and the owner either accepts it in words,
   with a threat-model line, or the spec closes it.
7. **The Remote Control class's new wording** (S9.4). Pick: "every Brigade
   Claude Code member, started over ACP", in ticket 4, for the owner to
   confirm.
