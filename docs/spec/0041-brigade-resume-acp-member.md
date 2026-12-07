# 0041: The lead resumes a stopped ACP member

A draft, revision 3, Standard tier, for GRIM-246. Revision 3 matches the built words (S4.3, S4.4, S6.3) and drops `isChat` (S3.1). Revision 2 takes in the spec pair's findings: the build path of S5, the restart's write point and limits in S6, and two refusals. It is built on
`main` after the rejoin pull request (GRIM-243, spec 0038), since both change
the member lifecycle in `brigade/service/members.ts` and `tools.ts`.

<!-- toc -->

- [S1. What is wrong](#s1-what-is-wrong)
- [S2. The rule](#s2-the-rule)
- [S3. Where the session id is kept](#s3-where-the-session-id-is-kept)
- [S4. The tool: `resume`](#s4-the-tool-resume)
- [S5. What a resume does](#s5-what-a-resume-does)
- [S6. A restart that loses no member](#s6-a-restart-that-loses-no-member)
- [S7. Beside rejoin](#s7-beside-rejoin)
- [S8. The head chef and the security row](#s8-the-head-chef-and-the-security-row)
- [S9. Not changed](#s9-not-changed)
- [S10. Trade-offs](#s10-trade-offs)
- [S11. Claims](#s11-claims)
- [S12. Readiness](#s12-readiness)
- [S13. Open questions](#s13-open-questions)

<!-- /toc -->

## S1. What is wrong

The service runs each Antigravity and Codex member as an ACP child. When the
service stops, restarts, or the lead calls `stop`, the child ends and the
record goes to `stopped` (or `failed`, reason `crash`). The session the agent
kept on disk is still there, but the service never kept its id for Antigravity,
has no way to open it again, and no tool asks it to. The work the member had
in its context is lost to the brigade. Spec 0017 left this out of scope (S11,
"Session resume after the service restarts").

The owner wants a service restart to lose no member.

GRIM-245 found that `agy acp` and `codex-acp` support ACP's `session/load`
and `session/resume`. `session/load` (capability `loadSession`) is in ACP's
stable schema; `session/resume` may still sit under unstable capabilities, so
this spec builds on `session/load` and takes `session/resume` only where the
agent offers it (S5.3, S13.2). The service started the process itself,
so it knows which session is the member's: no request and no admission are
needed, unlike rejoin.

## S2. The rule

- **Never on the service's own say.** A resume is a lead's act (S4) or part of
  a restart the owner confirmed (S6). A crash, a heartbeat, or a member's
  own call never resumes anything.
- **Only the lead that steers the member,** by the existing `steers()` rule
  (spec 0017, S3.7): the starter, or the lead that took it over. A lead whose
  member's lead has gone takes it over first with `take_over`, as today.
- **Only a session the service started.** The id comes from the member's own
  record, written when its agent answered `session/new`. No caller passes an
  id.

## S3. Where the session id is kept

The record already has `session` (files.ts), shape-checked by `isSession`
(a non-empty string of at most 200 characters), written today only for a
Codex member, for **Open in Codex** (spec 0022, S3.10).

1. **Every ACP member's record keeps it.** The adapter tells `events.session`
   for every ACP harness. The adapter's `isChat` option, which gated it and
   meant nothing else, goes.
2. **No new key, no version bump, no side file for the id.** An older service
   that has spec 0022 already accepts `session` on any record and reads
   nothing else into it, so rollback reads every record this one leaves. This
   answers the item's open design question.
3. The comment on `session` in `DispatchRecord` changes to say it is the
   member's ACP session id, and that for Codex it is also the chat the owner
   can open.

A member started before this change has no `session` for Antigravity and
cannot be resumed; `resume` refuses it in fixed words (S4.4).

## S4. The tool: `resume`

1. **A new steering tool, `resume`,** offered to leads and members alike, as
   `stop` is. Input: `member`, an id or name. Description: `Starts a stopped
   Antigravity or Codex member you steer again from the session it was
   running, so its work goes on; status marks such a member resumable. It is
   idle after: send it a message to go on. Never resume a member the owner
   said to stop.`
2. **It resumes only a member** that:
   - the caller steers (S2);
   - has ended, in state `stopped` or `failed`, with no program the service
     holds (`running` unset) and nothing stopping;
   - runs on an ACP harness (not Claude Code: out of scope);
   - has a `session` in its record;
   - has its worktree folder still on disk;
   - would not take the service past its limit of live members
     (`settings.maxMembers`);
   - has a name no live member has (as `begin` refuses a start today), so
     `find()` keeps one live member per name;
   - has no open rejoin request and no tie (S7).
   `done` is refused: the member finished, and the lead starts a new one.
3. **Answer** on success: `Resumed <name>: member <id>. It is idle: send it
   a message to go on.` The
   record's state moves `starting` → `idle`, with `stateAt` and a new `child`.
4. **Fixed refusals,** each with a `NEXT:` line (AGENTS.md, Refusals), added
   to `REFUSALS` in `words.ts`:

   | Case | Refusal (`REFUSALS` key) | NEXT |
   | --- | --- | --- |
   | live, or being started (`resumeLive`) | `member: that member is live, so there is nothing to resume` | `Send it a message instead.` |
   | `done` (`resumeDone`) | `member: that member finished its work` | `Start a new member for more work.` |
   | Claude Code member (`resumeHarness`) | `member: only a member on an ACP harness, such as Antigravity or Codex, can be resumed here` | `Resume a Claude Code session in its own app, or start a new member.` |
   | no session kept (`resumeNoSession`) | `member: the service kept no session for that member` | `Start a new member and give it the work.` |
   | worktree gone (`resumeWorktree`) | `member: that member's worktree is gone` | `Start a new member.` |
   | rejoin open or tied (`resumeRejoin`) | `member: a session asks to rejoin as that member, or has rejoined as it` | `Answer that request with admit, or end the tie with stop, then resume it.` |
   | over the limit (`full`) | the existing live-member limit refusal | as it says |
   | name taken (`resumeName`, a guard only: a start refuses a name whose worktree is still there, so it is not reached today) | `name: a live member has that member's name now` | `Stop the live member of that name first, or start a new member.` |
   | harness has no resume (`resumeNone`) | `its harness cannot open a session again` | `Start a new member.` |
   | harness refused (`resumeRefused`, S5.5) | `its harness would not open that session again` | `If the owner has that session open in its app, ask them to close it there and resume again; else start a new member.` |
   | timed out (`resumeTimedOut`) | `its harness did not open that session in time` | `Resume it again, or start a new member.` |
   | lock failed (`resumeLock`) | `that member's worktree could not be locked again` | `AGAIN_LATER`, the shared "ask again" step |

   Refusals name no member, as every refusal's words are fixed (spec 0017,
   S3.9); the caller named it.

   Who may call it is refused by the same words `stop` uses today.
5. **`status`** shows, for an ended ACP member the caller steers with a
   `session`, one more fact: `resumable`. Nothing else in `status` changes.
6. **The start log** gets one line per resume, act `resume`, with the same
   fields a start has (ids, harness, folder name, outcome in fixed words).

## S5. What a resume does

1. **The adapter gains `resume`.** `Adapter` (members.ts) gets an optional
   `resume(member: { id; folder: string; worktree: string; session: string;
   signal: AbortSignal }, events: Events): Promise<Running>`. Only
   `acpAdapter` has it; a harness without it is refused with
   `resumeHarness`. It needs no start `Inputs`: the program comes from
   `programOf(command, folder)`, the environment from the same
   `environment(folder, temp)` a start uses (spec 0017, S4.10: same withheld
   variables, same temp folder rule), and the Brigade MCP server entry is the
   same. It skips `makeWorktree` and `install`.
2. **Lock again.** `worktree.ts` gains `lockWorktree(folder, worktree, id)`,
   running `git worktree lock --reason <lockReason(id)> <worktree>`. A failure
   answers `resumeLock`. `release` unlocks as at a start.
3. **`openAgent` gains a resume path.** Given the recorded session id, after
   `initialize` it:
   - sets `agent.session` to that id **before** it asks, and sets a `loading`
     flag that `update()` checks first, dropping every `session/update` while
     it is set, so a replay never reaches `unread`, the message file, the
     pane, or `read`; a `session/request_permission` while loading is
     answered `cancelled`;
   - asks `session/resume` when `initialize` offered it, else
     `session/load` when it offered `loadSession`, else ends with `resumeNone`; both carry `{ sessionId, cwd: worktree, mcpServers: [brigade]
     }`;
   - clears `loading` when the answer comes;
   - does not call `session/new`, `setChoices`, or `startPrompt`. Model and
     effort are not in the record: the agent's session keeps its own.
   - A harness with `needsMode` (Codex) gets `session/set_mode` again, as at a
     start; a refusal fails the resume with reason `mode`. When the answer
     lists no modes, the mode is asked for all the same.
   - Sets state `idle`, not `working`, and sends no prompt.
   The whole open, `initialize` to the mode, runs within the existing
   `OPEN_MS` (60 s); past it the child is ended and the lead gets `resumeTimedOut`.
4. **The member is made new.** A resume goes through a `revive(member)` in
   members.ts that clears `stopping`, `running` and `reason`, gives a fresh
   `givenUp` controller, and moves the record to `starting` directly, past
   `move()`'s rule that an ended member stays ended; that rule stays for every
   other call. From `starting` on, `move()` works as for any member, so a
   later `stop` moves it to `stopped`.
5. **A harness refusal** (any JSON-RPC error on resume or load, such as
   Antigravity's `-32002` for a session another app saved, or Codex's writer
   lock while the owner has the thread open) ends the child, unlocks the
   worktree, leaves the record as it was (state, reason, `stateAt`), and
   answers the S4.4 refusal. The error's text goes to `service.log` alone
   (spec 0017, S3.9). The same holds for a time-out and a failed lock: the
   record is put back to the state, reason and `stateAt` it had before
   `revive`.
6. **After it opens,** the member is like any running member: the lead's
   `send` prompts it, its messages reach `unread` and the lead's `read` and
   `wait`, its permission requests route to its lead, and `stop` ends it. The
   record's `lead`, `starter`, `depth` and `answered` stay as they were.
   `leadGone` is left as it is; a lead that took it over is already its lead.
7. **What is lost** and stays lost: a turn that was under way when it stopped
   (the lead sends again), a permission request that was held (the agent asks
   again if it needs to), and the unread text the service held in memory, if
   the service restarted in between. The message file (spec 0026) keeps what
   it kept.

## S6. A restart that loses no member

A restart the owner confirmed through `restart` (spec 0017, S3.14) is the
owner's act. This section makes the resume part of that act, so that act
loses no ACP member. Whether this is what the owner wants is S13.1.

1. **Before ending its members,** a service whose `restart` was confirmed
   writes `resume.json` in its data folder: the ids and session ids of the
   live ACP members it is about to end that have a `session`, at most the
   live-member limit, with the time. The write is a new `Members` method,
   `forRestart()`, which the `restart` tool's confirmed branch in `tools.ts`
   calls before `restart.now()`, so the file exists before any member is
   ended. It writes nothing for any other way it ends (idle exit, signal,
   crash, a version restart once no member is live).
2. **The next service** reads `resume.json` once at start, after it has
   loaded the records, deletes it, and resumes each member it names that is
   `stopped`, has the same `session`, and whose file is at most 10 minutes
   old, through S5, one at a time, each bounded by `OPEN_MS`, so one stuck
   agent delays the rest by at most 60 s. A member it can't resume stays
   `stopped` and is noted to its lead as below. A malformed or older file is
   deleted and does nothing. While this runs, a lead's `resume` of a member
   still in the file is refused as `resumeLive` once that member is
   `starting`, and otherwise goes first; the file's turn then finds it live
   and skips it.
3. **Its lead is told,** beside its next answer to a steering tool, one fixed
   line per member: `<name> was resumed after the restart and is idle. Send it
   a message to go on.` or `<name> could not be resumed after the restart:
   <S4.4 refusal>.` Every connection ends at a restart, so each lead takes its
   members back with `take_over` (spec 0017, S3.6 and S3.7), and its answer
   carries the line. Until it does,
   a resumed member's permission request has no lead to see it, and one left
   unanswered is denied after `answerMs`, as today for any member whose lead
   has gone. This is accepted: the member is idle until a lead sends it
   something, so it asks nothing before then.
4. **`restart` with no `confirm`** says, for each live ACP member with a
   `session`, that it will be resumed after the restart, and for each without
   one that it will end. The rest of that answer is unchanged.
5. **Only a confirmed restart.** A crash, a signal, an idle exit, or the
   owner closing the app loses no member's session either: each such member
   stays `stopped` or `failed` with its `session`, and the lead resumes it
   with `resume`. Only a confirmed restart resumes by itself.
6. **Who confirms.** `restart` with `confirm` is a lead's call, which spec
   0017, S3.14 allows only on the owner's own words. The service can't check
   that, so S6 holds the lead to the same rule; S8 repeats it for the head
   chef.
7. **An older service** after a rollback ignores `resume.json`; the members
   stay `stopped` and a lead can resume them once a newer service runs again.
   The first restart from a service older than this change writes no file,
   so it resumes nothing: the lead resumes each with `resume`.

## S7. Beside rejoin

Rejoin (spec 0038) ties an ended member to a session opened outside the
brigade; resume runs the member again inside it. They must not both hold one
member:

- `resume` refuses a member with an open rejoin request or a tie (S4.4).
- Rejoin already refuses a member the service runs (0038, S3.3), so a
  resumed member takes no request.
- When the owner reopened the conversation in its app, that app may hold the
  session: Codex refuses a second writer, and Antigravity's `-32002` may
  refuse it. Both reach S5.5's refusal, `resumeRefused`, whose NEXT line names both ways out.

## S8. The head chef and the security row

In the same change (AGENTS.md, "The Brigade pane and the head chef"):

- `skills/head-chef/SKILL.md` and its `CONTRACT.md` gain `resume`: use it for
  a stopped Antigravity or Codex member whose work should go on, then `send`
  it what to do; after a restart, read the resumed lines and send each member
  a message. Never resume a member the owner said to stop. Bump the contract
  version and its change log.
- `docs/security/brigade.md` gains a row: `resume` reads the record's
  `session`, which never reaches a lead's answer, `status`, the pane, a log
  line, or the start log; only the fixed `resumable` fact does. The resumed
  child is the same program, in the same worktree, with the same permission
  routing as at its start, so no new route of text or data off the machine
  is added. `resume.json` holds member ids and session ids, in the data folder
  beside the records, which already hold both.

## S9. Not changed

Starts, `stop`, `take_over`, `answer`, permission routing, trust checks, the
record's shape, `FAILED`'s reasons, Claude Code members, the code tools, and
the rejoin flow. The one change to the member lifecycle is S5.4's `revive`,
the only way an ended member becomes live again.

The start log's `act` gains `resume`. No tool reads the start log, and an
older service only drops its lines by age, so it keeps a `resume` line as it
is.

## S10. Trade-offs

- **Functional suitability against Safety.** S6 resumes members after a
  confirmed restart with no further call. Side taken: function, because the
  owner's confirm is the act and the owner asked that a restart lose no
  member. Driver: the owner's words relayed by the lead. If the owner reads
  "never automatic" as covering this too, S6.1 and S6.2 drop and S6.3's line
  becomes `<name> can be resumed.` (S13.1).
- **Compatibility against simplicity.** The session id goes in the existing
  `session` key rather than a new one. Side taken: compatibility, since an
  older service reads it with no change. Cost: `session` now means two things
  for Codex (the ACP session and the chat to open), which are the same id.
- **Reliability against fidelity.** A `session/load` replay is dropped, not
  shown again, so the lead sees only what comes after the resume. Side taken:
  no duplicates in `read`; the message file keeps the earlier text.

## S11. Claims

1. An Antigravity and a Codex member's record keeps the `session` its agent
   gave; an older record with `session` on an Antigravity member is read by a
   service built from `main` before this change (the shape check passes).
2. `resume` on a `stopped` ACP member the caller steers, whose agent offers
   `session/resume`, answers `Resumed`, sends `session/resume` with the
   recorded id and the worktree, sends no prompt, and the member's next agent
   message after a `send` reaches the lead's `read`.
3. With only `loadSession`, `session/load` is sent and the replayed updates
   reach neither `read` nor the message file; updates after the load does.
4. A Codex resume sets the mode again; a refused mode fails it as a start
   would.
5. Each refusal of S4.4 answers its fixed words and NEXT line, and leaves the
   record, the worktree lock, and the process list as they were; a lead that
   doesn't steer the member is refused as `stop` refuses it.
6. A harness error on resume or load (the test agent answers `-32002`) ends
   the child, unlocks the worktree, keeps the record's state, answers the
   fixed refusal, and its error text reaches only `service.log`.
7. `status` shows `resumable` for an ended ACP member with a session, and
   never the session id.
8. A confirmed `restart` with two live ACP members writes `resume.json`; the
   next service resumes both, deletes the file, and the lead's next steering
   answer carries one resumed line per member. An idle exit, a signal, or a
   crash writes no file and resumes nothing; a file older than 10 minutes, or
   malformed, is deleted and resumes nothing.
9. `restart` with no `confirm` names which members will be resumed.
10. `resume` on a member with an open rejoin request or a tie is refused.
11. The start log has a `resume` line of ids and fixed words for each resume.
12. A resumed member's record shows `idle` with a new `child`, and a later
    `stop` moves it to `stopped` and unlocks its worktree; a resume while a
    live member has its name is refused.
13. An agent that never answers the load is ended after `OPEN_MS`, the lead
    gets `resumeTimedOut`, the worktree is unlocked, and the record is as before.

## S12. Readiness

- **Where:** the Brigade service on Windows, macOS and Linux, for Antigravity
  and Codex members.
- **Tests:** `brigade/service/acp.test.mjs` for claims 1 to 7 and 11, with
  `fake-agent.mjs` gaining `loadSession` and `sessionCapabilities.resume`
  plans, a replay, and a planned error; `members.test.mjs` for 8 to 10.
  `tests/refusal-next.test.mjs` holds the new refusals.
- **Done means:** `athanor run check` passes, and `athanor run scan` is clean,
  since `skills/head-chef/` changes.
- **Manual check on the owner's machine:** a real `agy acp` and a real
  `codex-acp` member, stopped and resumed, answers a message with what it did
  before the stop.
- **Rollback:** revert the pull request. Records keep their shape;
  `resume.json` is ignored by an older service.
- **Order:** built after GRIM-243's pull request reached `main`, on its
  `members.ts`, `tools.ts` and `words.ts`.

## S13. Open questions

1. **Answered by the lead, flagged for the owner:** a confirmed restart
   resumes its ACP members by itself (S6). It is the lead's pick, on the
   owner's ask that a restart lose no member; the owner may still reverse it
   at the merge, and S10 names the fallback.
2. **Answered at the build:** the installed `agy` 1.5.25 and `codex-acp`
   2.13.0 both offer `loadSession` and `sessionCapabilities.resume` in
   `initialize`, so both take `session/resume`.
3. **For the owner, at the merge:** `resume.json` is a new file the service
   acts on at start. A program on the machine that writes it is out of the
   threat model's scope ("the machine"), and the service resumes only a
   member whose record already names the same session, so a planted file
   can do no more than resume a stopped member a confirmed restart would
   have.

Signed: acp-resume-246
