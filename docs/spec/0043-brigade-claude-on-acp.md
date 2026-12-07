# 0043: Claude Code members run through ACP

A draft, revision 1. Thorough tier. The lead reads it first; the spec pair
reads it next, and it is offered to the security pair (S9). Its approval is
the owner's.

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
- [S16. Open questions](#s16-open-questions)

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
permission request and denies it with a reason, sees its context and model on
the card, opens it on the phone, and stops it; and no file in `brigade/` still
runs `claude --bg`, `claude agents` or `claude stop`.

## S2. What was measured

On 2026-12-07, Windows 11, Claude Code 2.1.337, adapter 0.115.0. The record is
on GRIM-254: a desk study, then a live run of one session, its `session/load`,
and a second `session/load` held open while another session messaged it.

| # | Finding |
| -- | -- |
| M1 | The session loads the owner's CLAUDE.md, skills and plugins: the adapter builds it with the user, project and local setting sources |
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
| R1 | The adapter runs the Claude Code that `CLAUDE_CODE_EXECUTABLE` names; with none, the copy it brings (2.1.333). A named one older than 2.1.328 fails the session at start, with an error that names the variable |
| R2 | A turn that Claude Code starts by itself, with no prompt open (M6), is reported as updates outside any `session/prompt`; it ends at its result, which sends a `usage_update`, or at Claude Code's `idle` state |
| R3 | A reject option carries no text: Claude Code gets the fixed "User refused permission to run tool", and the turn goes on |
| R4 | `session/new` takes `_meta.claudeCode.options`; the adapter itself decides the working folder, the permission mode and the program, whatever is passed there |

Not measured, for S10: the phone (P1), a request in Manual mode (P2), the end
of a peer's turn (P3), the usage in a prompt's answer (P4), Desktop's Open (P5),
and anything on macOS or Linux.

## S3. The harness

1. **The name stays `claude-code`.** Records, cards, `start`'s `harness` field
   and the tool texts keep it.
2. **The adapter is the owner's install,** as Codex's is (spec 0017, S4.10).
   The owner installs it once, outside every repository:

   ```
   npm install --ignore-scripts --omit=optional @agentclientprotocol/claude-agent-acp@<version>
   ```

   and names it in the service's `settings.json` under `agents["claude-code"]`
   as `["node", "<full path to its dist/index.js>"]`. No tool writes that file.
   `--omit=optional` leaves out the Claude Code the adapter brings, which the
   member does not run (S3.3).
3. **The command** follows Codex's rule: a program and one full path, of a
   file that exists outside the folder. With no `agents["claude-code"]`, one of
   another shape, or a missing file, `start` refuses, and its `NEXT:` line
   names the install line above and the settings key.
4. **The Claude Code it runs** is the owner's own. The service finds `claude`
   as the mod's start finds it today and gives its full path to the adapter as
   `CLAUDE_CODE_EXECUTABLE` (R1), so a member runs the installed version, not
   the adapter's. With no `claude` found, `start` refuses. When the adapter
   answers that the named Claude Code is too old (R1), the start fails with a
   refusal that says to update Claude Code to 2.1.328 or newer.
5. **The trust check.** Today `claude --bg` refuses a folder the owner has not
   trusted; over the SDK Claude Code asks nothing, so the service looks, as it
   does for Codex. A main checkout passes only when Claude Code's own
   `~/.claude.json` names it under `projects` with `hasTrustDialogAccepted`
   `true`, by an exact match of resolved paths, case-folded on Windows, an
   entry covering only itself. The reader is `trust.ts`'s existing one for
   Claude Code. A file that can't be read or is of another shape names no
   folder. The refusal says how to trust the folder: open Claude Code there
   once and answer its trust box.
6. **The environment** is that of every ACP agent (spec 0017, S4.10): the
   service's own, without `GIT_` variables and without what tells a program
   which Claude Code session it belongs to (`envFor()` in `claude.ts`, which
   moves to `acp.ts`), plus the member id and `CLAUDE_CODE_EXECUTABLE`.
7. **The mode.** The service sets no mode: a member starts in the owner's
   default mode, as a `claude --bg` member does today (M3). It asks for no
   other mode, Bypass least of all.
8. **The model and the effort** are set as for every ACP agent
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
3. **Remote Control.** After the model and the effort, and before the start
   prompt, the service sends the prompt `/remote-control <name>`, `<name>`
   being the member's name (M4). Its answer is the adapter's, not the
   member's: it goes to no message file and no `read`. A start whose Remote
   Control fails goes on; its answer says that Remote Control did not start.
4. **The start prompt** is the mod's fixed one, as the first prompt that the
   member's model sees, over stdio.
5. **The answer** is an ACP start's (spec 0017, S4): the fetch, the base, the
   install, and what was set. It names no job id. Spec 0031's look for a
   session that may have started is not needed: the start knows.

## S5. A running member

1. **`send`** is a `session/prompt`, with spec 0017, S4.6's first line, and
   wakes an idle member. Once GRIM-105's inbox is on main, a Claude Code
   member takes it as any ACP member does.
2. **`read`** gives the member's message text, as for any ACP member.
3. **The state** comes from the protocol, not a poll: `working` while a prompt
   is open, `idle` when it is answered. A turn that Claude Code starts by
   itself (R2), for a peer's `SendMessage`, a task notification or a wakeup,
   makes the member `working` at its first update and `idle` at its end (P3).
   Its text goes to the member's messages, as a prompt's does.
4. **`stop`** is an ACP stop: `session/cancel`, then the end of the child and
   every program under it.
5. **A permission request** takes spec 0033's ACP route: `session/request_permission`,
   held for the lead, denied with a reason or passed to the owner, denied by
   the service after 5 minutes. A deny picks the reject option (R3), and the
   reason follows as the member's next message (spec 0033, S4.3). Only the
   owner allows (spec 0033, S5).
6. **The card's figures** are an ACP member's: context from `usage_update`
   (M7), tokens burned from a prompt's answer (P4), model and effort from
   `configOptions`.
7. **A service restart** ends a Claude Code member, as it ends every ACP
   member (spec 0017, S3.12); today a background member outlives it. The
   restart of a newer service already waits until no member is live.
8. **Resume** is GRIM-246's `session/load` for ACP members, which a Claude Code
   member gets once 246 is on main (M5). This spec builds none of it.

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
   and say the service checks the folder.
2. **`stop_background_session`** keeps its name and stops a Claude Code
   member through the service's `stop`, by the member and not a job id.
3. **The pane** draws a Claude Code member's card from its dispatch record,
   as it does a Codex member's, with the state, figures and messages of S5.
   Its link opens the member's Remote Control session, found as today from
   the member's transcript, by the session id the record keeps (P5). The
   card's `bgId` field is read and never written.
4. **The head chef.** `SKILL.md`, its references and its contract describe one
   start for every harness: no `claude --bg`, no job id, no `claude attach`, no
   `claude agents`, and `send` reaches a Claude Code member. The contract's
   version goes up, and `athanor run scan` runs on the skill.
5. **The quiet note, the send reminder and `send.ts`** treat a Claude Code
   member as they treat a Codex member, from its dispatch record.

## S8. Members started before the move, and the rollout

1. **An old record** with a job id loads as `ended`, with a fixed note:
   started before Claude Code members moved to ACP, it may still run as a
   background session outside the brigade. The service never runs `claude` on
   it. The owner stops it with `claude stop`, or it asks to rejoin
   (spec 0038, rejoin).
2. **The rollout.** The stack merges as one when no Claude Code member is
   live, and the owner installs the adapter (S3.2) before the first start.
   Until then, a Claude Code `start` refuses with S3.3's `NEXT:` line; no
   other harness is touched.
3. **Rollback** is a revert of the stack. A record that this version writes for
   a Claude Code member is an ACP record, whose fields an older service already
   reads for Codex; an older service follows no such member, which then shows
   as ended.

## S9. Security and data

The change matches no label on the sensitive-work list read narrowly (auth,
crypto, data migrations): it moves how a member is run, not who it acts as,
and it rewrites no stored data. It does move two controls, so the security
pair is offered on this spec and on ticket 1's diff.

1. **The folder trust check** moves from Claude Code into the service (S3.5).
   It must refuse at least what `claude --bg` refused.
2. **The permission route** moves from a hook with a backstop to the ACP
   route. Today's backstop (`denyInsteadOfPrompting`) denies when the service
   is gone; under ACP the member ends with the service, so nothing waits on a
   person either.
3. **A new program** runs with the owner's account: the adapter, an npm
   package the owner installs and pins. It sees every prompt, tool call and
   answer, as Codex's adapter does. A threat-model row names it beside
   Codex's.
4. **Remote Control** stays on for every Claude Code member, as the class
   "Every background member runs with Remote Control on" already accepts.
5. **What leaves:** nothing new off the machine. The member's text now also
   lands in `messages/<id>.json`, as a Codex member's does; the
   `docs/security/brigade.md` row for that file names Claude Code members.

## S10. Probes

Each runs in ticket 1 before its claim is written. A probe that fails comes
back to the lead before the ticket goes on.

- **P1, the phone.** A member started through the service shows in the claude.ai
  session list on the phone and opens there. Needs the owner. If it fails, the
  owner decides whether to move anyway.
- **P2, a request in Manual mode.** With the owner's default mode set to
  Manual for the probe, a command that needs a person reaches the service as
  `session/request_permission`, and the lead's deny lands. Also: whether the
  phone shows the same prompt, and what happens to the service's held request
  when the phone answers it first.
- **P3, a peer's turn.** A `SendMessage` from another session to an idle member
  makes it `working`, then `idle` at the turn's end (R2).
- **P4, usage.** Whether a prompt's answer carries `usage`; if not, tokens
  burned come from `usage_update`.
- **P5, the link.** The pane finds the Remote Control link in the transcript of
  a member started over ACP, and Open opens it on Desktop.

## S11. Trade-offs

| Pull | Side taken | Why |
| -- | -- | -- |
| Upkeep against `claude attach` | Upkeep: `attach` is lost | The owner accepted it in the decision |
| Upkeep against members that outlive the service | Upkeep: a restart ends them (S5.7) | Restarts already wait for no live member; resume comes with GRIM-246 |
| A deny's reason in the tool's result (today's hook) against one ACP route | One route: the reason comes as the next message (S5.5) | Spec 0033 already accepts this for Codex and Antigravity. Alternative for the owner, S16.2 |
| The adapter's own Claude Code against the owner's | The owner's, by `CLAUDE_CODE_EXECUTABLE` (S3.4) | The lag the owner accepted shrinks to the adapter's own code; the CLI is never behind |
| An install the plugin brings against the owner's | The owner's (S3.2) | As for Codex: the owner pins it, and the plugin adds no npm dependency |

## S12. Claims

1. With `agents["claude-code"]` missing, of another shape, or naming a missing
   file, `start` for `claude-code` refuses with a `NEXT:` line naming the
   install and the key; with no `claude` found it refuses too.
2. A folder that `~/.claude.json` does not name as trusted, by an exact
   resolved path, is refused; an unreadable or odd file refuses every folder;
   a trusted one passes.
3. The adapter's child gets `CLAUDE_CODE_EXECUTABLE` set to the found `claude`,
   the member id, and none of the session variables of `envFor()` or `GIT_`
   variables; the service sends no `session/set_mode`.
4. A start sets the model and the effort, sends `/remote-control <name>`
   before the start prompt, keeps the session id on the record, and answers
   with no job id; the `/remote-control` answer reaches no message file; a
   failed Remote Control still starts the member and says so.
5. An adapter answer that the named Claude Code is too old fails the start
   with the update refusal.
6. `send` to an idle Claude Code member prompts it and it goes `working`; a
   turn the agent starts with no prompt open makes it `working`, then `idle`.
7. A permission request from a Claude Code member is held as an ACP member's
   is; the lead's deny picks a reject option and the reason follows as the
   next message; `allow` from a lead is refused.
8. `stop` cancels, ends the child and its programs, and unlocks the worktree.
9. An old record with a job id loads as ended with the fixed note, and no
   `claude` run is made for it.
10. No file under `brigade/` runs `claude --bg`, `claude agents` or
    `claude stop`, and `MEMBER_SETTINGS` and `permission_request` are gone.
11. The pane draws a Claude Code member's card from its dispatch record, with
    state, context, model and messages, and its link opens Remote Control.
12. The head chef's skill and contract name no `claude --bg`, job id,
    `claude attach` or `claude agents` for a member; `athanor run scan` on
    `skills/head-chef` is clean.
13. (Live, P1 to P5) a member started by a real service against the real
    adapter: it opens on the phone, a Manual-mode request reaches the lead, a
    peer's message wakes it, the card shows its figures, and Open opens it.

## S13. Readiness

- **Where it runs:** the Brigade service on Windows, macOS and Linux. Measured
  only on Windows.
- **Done means:** `athanor run check` passes on each pull request of the
  stack, and `athanor run scan` is clean for ticket 4. Tests use the fake agent
  (`fake-agent.mjs`) as Codex's do; claims 1 to 12 each have a test, and
  claim 13 is the owner's live run.
- **Stop and ask the lead** if P1 or P2 fails, if the adapter can't be given
  the owner's `claude`, or if a Claude-only path turns out to be needed.

## S14. Tickets

Stacked pull requests, bottom first; each keeps `athanor run check` green.

1. **The service runs Claude Code over ACP** (S3, S4, S5, S9). Claims 1 to 8,
   P2 to P4. The `claude-code` harness becomes an ACP adapter; `claude.ts`'s
   start and poll stop being used. Security pair on the diff.
2. **The old path goes** (S6, S8). Claims 9 and 10. Deletes `claude.ts`,
   the hook route, `MEMBER_SETTINGS`, spec 0031's outcome code and the
   job-id stop; with GRIM-105 on main, the inbox's Claude hooks too.
3. **The mod and the pane** (S7.1 to S7.3, S7.5). Claim 11, P5.
4. **The head chef and the docs** (S7.4, S9.3, S9.5): the skill, its contract,
   `docs/security/`, and the notes in specs 0017, 0031 and 0033 that point
   here. Claim 12.

Claim 13 runs on the whole stack, before it is marked ready. Tickets 3 and 4
can start beside ticket 2, once ticket 1 is up.

## S15. Deferred

- Resume of a stopped Claude Code member: GRIM-246.
- A ready-made install of the adapter from the plugin, so the owner need not
  run S3.2.
- Starting a member in a mode the lead picks.

## S16. Open questions

1. **Ending with the service** (S5.7): is it acceptable that a service restart
   ends every Claude Code member, until GRIM-246 lets the lead resume one?
2. **The deny's reason** (S5.5): keep spec 0033's ACP rule, where the reason
   arrives after the turn, or deny and then `session/cancel`, so the reason
   arrives at once but the member's turn ends?
3. **P1 failing:** if the session does not open on the phone, move anyway?
