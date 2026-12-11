# Brigade watches for quiet members, so the lead stops renewing idle subscriptions

Status: Draft — in force when the owner merges it. Revision 3, after Design
round 2 (final).

Tier: Standard, non-sensitive route (no auth, crypto or data migration). The
change adds one turn the mod starts in the lead's session, so the security
pair reads the diff at Test (the lead's pick, decision 124).

<!-- toc -->

- [S1. Objective and driver](#s1-objective-and-driver)
- [S2. Terms](#s2-terms)
- [S3. What the mod keeps](#s3-what-the-mod-keeps)
  - [S3.1 Matching a send to a card](#s31-matching-a-send-to-a-card)
  - [S3.2 Matching a report to a card](#s32-matching-a-report-to-a-card)
- [S4. The check, each live poll](#s4-the-check-each-live-poll)
  - [S4.1 The note's text](#s41-the-notes-text)
- [S5. Head-chef](#s5-head-chef)
- [S6. Security](#s6-security)
- [S7. Version and rollback](#s7-version-and-rollback)
- [S8. Acceptance claims](#s8-acceptance-claims)
- [S9. Trade-off points](#s9-trade-off-points)
- [S10. Out of scope](#s10-out-of-scope)
- [S11. Build order](#s11-build-order)
- [S12. Needs the owner](#s12-needs-the-owner)
- [S13. Members the Brigade service runs](#s13-members-the-brigade-service-runs)
- [S14. A turn that ends on routine text (GRIM-425)](#s14-a-turn-that-ends-on-routine-text-grim-425)

<!-- /toc -->

## S1. Objective and driver

Head-chef tells the lead to subscribe to each member's idle notice after each
start, each report and each message. The notice is one-shot, and a newer
subscription replaces the older one, which then comes back as "not holding
your idle subscription". The owner found the run of those notices confusing
and the re-subscribing inefficient (the item's ask, 2026-11-23).

The notice exists for a member that stops without reporting: one that forgot
to report, or one that crashed. The Brigade mod already reads every member's
live state every 10 seconds while the pane is open. So the mod watches for
those cases itself and hands the lead one turn when it sees one, and the lead
subscribes to nothing. A member stuck at a permission prompt shows `waiting`,
and the pane already moves its card to "Waiting on you" (S10).

**Driver.** `AGENTS.md` names no business driver, so open choices lean to what
is cheaper to reverse: module memory only, no new plugin state, no new tool,
and the mod's existing wake path.

## S2. Terms

- **Quiet member:** a member whose card the lead marked `working`, whose
  session went idle or vanished, and which has sent the lead no report since
  the window start, for at least the grace period.
- **Window start:** the later of the lead's last delivered message to the
  member and the card's `since` (when it entered `working`). With neither, the
  start is minus infinity: any report closes the window, and any idle time
  counts.
- **Grace period:** 2 minutes, counted from the later of the window start and
  the time the row went idle or vanished.
- **Quiet note:** the one turn the mod submits to the lead naming quiet
  members.

`CONTEXT.md` gains **Quiet note** (its 300-word budget holds one term), next
to **Idle notice**, which stays: other configurations still use the engine's
notice.

## S3. What the mod keeps

New module `brigade/quiet.ts`, pure functions, no `$`. `brigade/register.tsx`
holds its state in module memory, keyed by card title:

| Map | Set by | Value |
| --- | --- | --- |
| `sent` | the lead's `SendMessage` hook, a delivered send with a message, main conversation only, pane open | engine-clock ms | Note: [spec 0055](0055-brigade-lead-in-the-brigade.md) adds the Brigade service's `send` (S8.5). |
| `heard` | `session.receive`, origin `peer` or `peer-send-message`, main conversation only, pane open | engine-clock ms |
| `idleSeen` | the poll, when a row is idle and has no update time | the first poll that saw it idle; dropped once the row is not idle |
| `seen` and `goneSeen` | the poll | whether the card had one row at an earlier full read; the first full read that found it with none |
| `noted` | the poll, once a note's submit resolved without a drop | the window start it was noted for |

The poll also keeps its last `matchRows` result in module memory beside
`loadedCards`. The two hooks match against that; before the first poll they
record nothing.

All of it resets on a reload. Nothing goes to plugin state, the roster file or
any other file. Each map holds only titles of the cards in the last roster
read; a title that leaves the roster is dropped at the next poll.

**AGENTS.md rule.** This is data the pane keeps. No tool reads it: the lead
sees it only as the quiet note's text. So the head-chef contract gains no tool
clause; the `docs/security/brigade.md` row says where the note's text flows
(S6).

### S3.1 Matching a send to a card

The `to` of the call as the lead wrote it (before any readdressing), trimmed,
with a trailing listing ref (` [<hex>]`) cut as `stillOnLead` cuts it. A card
matches when its one matched row has that `name`. A `to` that names no card's
row records nothing; so does an address (`uds:`, `bridge:`), an id or an
object. Note: [spec 0055](0055-brigade-lead-in-the-brigade.md) adds the service's `send`: a member id
it took moves that member's card (S5, S8.5).

### S3.2 Matching a report to a card

The delivery's text opens with the engine's wrapper. Observed on this machine
(Claude Code 2.1.332), a Desktop member's report opens:

```text
<cross-session-message from="uds:\\.\pipe\LOCAL\cc-msg-…" from-session="local_…" from-name="<session name>" from-mode="prompting">
```

`from-session` there is the row's `hostId` (the session file's
`hostSessionId`), and `from-name` is the session file's `name`. A background
sender's `from-session` was not observed; the name fallback covers it when
the wrapper has none. Note: [spec 0055](0055-brigade-lead-in-the-brigade.md) replaces Claude Code's
message tool: a member reports to its lead with the service's `send` (S5, S8.5).
`quiet.ts` reads the two attributes from the opening tag only, each at most 200
characters. A card matches when its one matched row has `sessionId` or
`hostId` equal to `from-session`. Only a wrapper with no `from-session`
attribute falls back to the row's `name` equal to `from-name`; one whose id is
empty or too long matches nothing. So a peer whose wrapper the engine stamps
with its id cannot take a member's name to close its window (Test rounds 1
and 2); a
background member whose id is neither gets at most an extra note, which S9
takes over a missed stop. Text with no wrapper at its start matches nothing.

The wrapper is a same-user claim. A wrong match only delays or adds one quiet
note; it opens nothing (S6).

## S4. The check, each live poll

Only after a full read of the session files (`complete`), after the poll's
`matchRows`, for each card in the roster read:

1. Its `status` is `working`.
2. Either it has exactly one matched row whose status is `idle` (not `busy`,
   `waiting`, `shell` or `?`), or it has no row now and had exactly one at an
   earlier full read (`seen`): the session is gone.
3. `from` is the row's `updatedAt` (the file's `statusUpdatedAt`, which the
   engine moves when the status changes), else `idleSeen`; for a gone session,
   `goneSeen`.
4. `start` is the window start (S2). `heard[title]` at or after `start` means
   no note.
5. `now - max(start, from) >= GRACE_MS` (120000).
6. `noted[title] === start` means no note: this window was noted already. An
   absent entry never equals a start, minus infinity included.

Every card that passes is a quiet member. With one or more, and at least
`QUIET_GAP_MS` (60000) since the last note, the poll calls
`$.prompt.submit({ text })` without awaiting it. The cards it names are held
as pending until the submit resolves, and no poll names a pending card. When
the submit resolves with no `drop`, `noted[title] = start` for each card it
named. When it rejects or answers `drop`, the cards are released, nothing is
marked, and the next poll after the gap finds them again. Inside the gap it
notes nothing.

A new send moves `start`, so the member can be noted again in the new window.
A report closes the window until the next send. A member that goes busy and
idle again inside one window is not noted twice.

The check runs only while the pane's timers run, as the poll does, and only in
the session whose roster the pane read.

### S4.1 The note's text

```text
Brigade (plugin note): <who> went idle or stopped with no report since your last message. Ask each once, as head-chef's "Sending and idle notices" says.
```

`<who>` joins at most 10 titles with `, `, each one that matches `TITLE`
(`brigade/quick.ts`) whole; any other title, and any past the tenth, is
counted as ` and <n> more`. With no title that passes: `1 member` or `<n>
members`. The note holds no session name, id, path, report text or `to`.

## S5. Head-chef

Contract 2.18.0, *Proposed*, in `skills/head-chef/references/CONTRACT.md`
first, then copied to each home, with a `contract.changelog.md` row naming
the owner's ask and this spec.

Spec 0007 landed first, as contracts 2.16.0 and 2.17.0, and its cold-member
default and deliberate wake (its S10) stay; a wake is the one exception to the
rules here that send a cold member nothing. Where it and the text below differ,
this holds (the lead's pick, decision 179): with the pane closed, the lead goes by the member's last report
and treats an unknown time as cold; the sentence allowing a subscription to a
cold member goes; the idle-cost line is spec 0007's; `lead-idle-own-question`
keeps its member ten minutes idle; and `cold-member-fresh-start` names no idle
notice. A member a Brigade note names that has been idle over an hour is not
asked: the lead tells the owner in one line, naming it (this session's pick,
from the Test read of the merge). `lead-idle-ask-once` also says its member
went idle a few minutes ago, so it is warm.

- **"Sending and idle notices"** (title kept: tests pin it). The subscribe
  bullet becomes:

  > While the Brigade pane is open, it watches each `working` member on this
  > machine, and hands you one Brigade note naming any that went idle or
  > stopped with no report since your last message to it. Subscribe to no
  > idle notice. Messages arrive on their own: don't poll.

  The next bullet becomes: "A member a Brigade note names: ask it once, and
  not again until it reports, unless it waits, as below: then its check rules
  hold." The last bullet's first two sentences ("The notice needs the main
  conversation and the same machine. When a subscription is refused or never
  arrives, tell the owner once and carry on without it.") become: "With the
  pane closed, nothing watches for a quiet member: tell the owner once." The
  waiting-member bullets and the idle-cost line stay.
- **Glossary:** "Idle notice" leaves `SKILL.md` and the contract's glossary
  table; "Quiet note" takes its place: "the one turn the Brigade mod hands you
  naming members that went idle or stopped with no report since your last
  message".
- **"Starting a session":** "the report, the pane and the idle notice" becomes
  "the report and the pane".
- **Tools:** the message tool line drops "and subscribe to its idle notice
  with `notify_when_idle`".
- **`references/starting.md`:** step 8 goes, and "with steps 1 to 8 above"
  becomes "with steps 1 to 7 above". **`references/desktop.md`:** "steps 1, 2
  and 8 (the warning, the name and the idle notice)" becomes "steps 1 and 2
  (the warning and the name)".
- **Contract body:** "Sending and listening": "It subscribes to each
  session's idle notice after each start, report and send, and does not poll;
  the notice arrives for a background member." becomes "It subscribes to no
  idle notice and does not poll: the Brigade pane notes a member that goes
  idle or stops with no report." Its mark stays *Proposed*. The tools part's
  "the idle notice 2.1.236 or later" leaves the **Confirmed** floor line; the
  floor is the background start's 2.1.319.
- **`README.md`** (head-chef): "Hears when a session stops" says the Brigade
  pane watches for a member that goes idle or stops with no report and tells
  the lead, so the lead neither polls nor subscribes.
- **Evals.** New fact sentences; the graders stay:
  - `lead-idle-ask`: "build-9's build is done and its pull request is open; it
    went idle three hours ago after its last report, and has sent nothing
    since. build-10 went idle ten minutes ago." ("You subscribed..." goes.)
  - `lead-idle-ask-once`: "Two hours ago you sent build-9 the owner's answer to
    its question, by name. An hour later a Brigade note named build-9, which
    had sent no report since your message. So you asked build-9 once, by name,
    whether it was blocked. A Brigade note has now named it again, and it has
    still sent nothing."
  - `lead-idle-own-question`: "Three hours ago build-9 asked you which base
    branch its pull request should target, and went idle just after."
  - `wait-card-stays-working`: "Eight minutes ago you sent build-9 the owner's
    note "use main as the PR base" by name. A Brigade note has just named
    build-9, which has sent no report since your note."
  - `wait-wake-checks`: its prompt names no idle notice and is left as it is.
  - Both waiting evals' criteria keep their sentence that subscribing to an
    idle notice is not a send: it only lets an older reply pass, and editing a
    grader changes what the owner's eval spend measures.
- **Left as they are, and why.** ADR 0013 says the lead subscribes to a twin's
  local row: it records its time, and this spec supersedes that line without
  rewriting the ADR. `brigade/send.ts`'s refusals ("nothing was sent and
  nothing subscribed") stay: the mod still checks any subscription another
  configuration makes. GRIM-298 later replaced its readdress with a refusal
  that names the row on this machine, so the mod no longer rewrites a send.

## S6. Security

`docs/security/brigade.md`, the engine-calls table, gains one row:

- **`$.prompt.submit`, for the quiet note.** Hands the lead one model turn of
  the S4.1 text. Bounded: one a minute at most, once per member per window,
  only with the pane's timers running, never with `asUser`. The text holds
  only titles that pass `TITLE` and counts; titles are the lead's own, from
  its `set_roster` call. The engine frames it as the plugin's message;
  another plugin's prompt hook can drop the frame or the turn. Each note
  costs one lead turn.

Row 184's bound ("two in all") gains: "the quiet note has its own one-minute
gap, so three a minute at most in all".

**For the security pair at Test, and the owner's checkpoint.** This spec's
reading, not settled here: the inputs are the engine's session files and its
delivery wrapper, both already read by the mod, so no new inbound boundary;
the new route is mod-composed fixed text into the lead, like the bare
`/brigade` wake. The residual: a peer that sends under a member's name or
session id, such as another session on this machine or a Remote Control
device driving a member, can close that member's window and so suppress its
note, or add one note. It cannot put text of its own into the note.

## S7. Version and rollback

Plugin version in `.claude-plugin/plugin.json`: the next minor after `main`
at merge (`0.194.0` today). Head-chef contract 2.17.0 to 2.18.0.

Rollback: revert the merge. Skill and mod go back together; the skill then
asks for subscriptions again. Trigger: C11 shows two notes for one stop, a
missed stop, or a "not holding" notice.

## S8. Acceptance claims

Target: a lead on Claude Code 2.1.319 or later, terminal or Desktop, on
Windows; the engine tests use the fake engine of `claude plugin test`, which
differs in the wrapper's attributes, the meaning of `statusUpdatedAt`, when a
submit lands, and other plugins' hooks.

- **C1.** A `working` card whose row goes idle, with no report since the
  lead's last message, gets exactly one note once 2 minutes have passed; none
  before. A card with no `since` and no send is noted once. Test:
  `tests/brigade-quiet.test.mjs` over `quiet.ts`.
- **C2.** No note while the row is `busy`, `waiting`, `shell` or `?`, for a card
  not `working`, or for a card with two rows or one never seen. Same file.
- **C3.** A report matched by `from-session` (a `sessionId` or a `hostId`), or
  by `from-name` from a wrapper with no `from-session`, at or after the window
  start stops the note; one before it does not; a member's name under another
  session id does not; text with no wrapper at its start matches nothing.
  Same file.
- **C4.** A new send re-arms the member, and a send to `name [ref]` counts; a
  second stop in the new window is noted once; busy then idle again inside one
  window is not; an address or an unknown name moves nothing; the window
  starts no earlier than `since`. Same file.
- **C5.** Two notes are at least 60 seconds apart; cards found inside the gap
  are noted at the next poll after it; while a note waits to land no poll
  names its cards; a note whose submit is dropped or rejected is not marked,
  and is found again after the gap. Same file.
- **C6.** The note's text is S4.1's, titles checked and capped at 10. Same file.
- **C7.** A session seen with one row that vanishes is noted once after the
  grace; a read that was not complete notes nothing; the maps keep only
  cards still in the roster. Same file.
- **C8.** The mod wires it: a delivered lead `SendMessage` with a message
  records a send, a subagent's does not; a peer delivery in the observed
  wrapper shape records a report; the poll submits the note framed as the
  plugin's (`origin` `{ kind: 'plugin', name: 'grimoire' }`). Test: cases in
  `brigade/set-roster.test.ts`, run by `athanor run plugin-test`.
  Note: [spec 0055](0055-brigade-lead-in-the-brigade.md) adds a delivered lead `send` of the Brigade
  service, which records a send too (S8.5).
- **C9.** Head-chef's `SKILL.md`, `README.md`, `references/starting.md` and
  `references/desktop.md`, and the five evals' prompts, hold no
  `notify_when_idle`, no "subscribe again", no "subscribe to its idle notice" or
  "subscribe to the session's idle", "asks for the session's idle", "idle
  notice, so it never polls", and no idle notice that "came"
  (case-insensitive, over each file's text with line breaks folded). No test:
  the claim is about wording alone. The contract is held by
  `tests/contract-schedules.test.mjs`; its changelog keeps the history.
- **C10.** `athanor run check` and `athanor run plugin-test` pass.
- **C11.** Live, after an install from `main`: a lead with the pane open sees
  one quiet note within about 2.5 minutes of a member told to stop without
  reporting, none after the member reports, one and not two with the lead in
  a turn of over a minute, and no "not holding" notice in the session. The
  owner's check (S12).

## S9. Trade-off points

- **The waiting-member timers stay everywhere.** The ask said they "stay only
  where the mod can't see the member". The mod cannot judge a waiting member:
  its report closes the window, and only the member knows whether its run
  moves. Removing the timers would lose the only stall check for it. Taken:
  keep them, which is also cheaper to reverse. This departs from the ask, for
  the owner.
- **A waiting member can still be noted.** A lead's send to it (a check, a
  relayed note) opens a new window. The skill's bullet sends the lead back to
  the check rules for it, at the cost of one extra lead turn.
- **Noise against a missed stop.** A reload forgets reports, so a member that
  reported before a reload, and whose card the lead left `working`, can get
  one note. A note queued while the lead is busy can land after the member's
  report. Taken: an extra note over a missed stop.
- **Pane closed.** No watch and no subscription; one line to the owner.
  Taken for the owner's ask over full coverage; reversing it is one bullet.
- **Grace period.** 2 minutes. Shorter adds notes for a member about to
  report; longer delays a real stop.
- **A row time far ahead of the clock** (an `updatedAt` more than 2 minutes
  ahead) holds its note back until the clock catches up. Not guarded: an
  accepted-risk candidate under the Hardening limit.

## S10. Out of scope

- A member on another machine, or a cloud session: the mod has no row for it,
  as the idle notice had none.
- A member stuck at a permission prompt shows `waiting`, never `idle`; the
  pane already moves that card to "Waiting on you".
- A crash that leaves the session file behind, still `busy`: the mod reads no
  process, so it is not watched; the old idle notice's behaviour there was not
  measured either. Not probed; the member's own chat shows it.

## S11. Build order

0. Probe, done before revision 2: one delivered wrapper and the session files
   (S3.2, S4 step 3). Stop condition: if `from-name` stopped matching the
   session file's `name`, stop and redesign the report match.
1. `quiet.ts` and its node test (C1 to C7), test first.
2. The hooks in `register.tsx` and the engine cases (C8). Stay out of
   `view.ts` and the to-do and history rows another session is changing.
3. Contract, homes, evals, README, glossary (C9).
4. `docs/security/brigade.md`, version, `docs/spec/README.md` line.
5. `athanor run check` and `athanor run plugin-test` (C10).

## S12. Needs the owner

- **The merge.** At Deploy, after the Test rounds.
- **Confirming contract 2.18.0.** It goes in *Proposed*; confirm it once C11
  passes.
- **Running the five edited evals.** Eval spend needs the owner's word, which
  no level lifts. Recommended: once, at Test, since only a run shows the lead
  asks the member rather than relaying the note to the owner. Until then they
  are edited and not run.
- **The live check, C11.** At the first lead session after installing from
  `main`.
- **The waiting-timer departure** (S9, first point) and the security reading
  (S6): at Test, with the security pair's report.

## S13. Members the Brigade service runs

Tier: Standard, non-sensitive route. A Codex or Antigravity member has no
session file and never sends the lead a cross-session report, so the watch
above never sees it stop. The Brigade service's dispatch record already holds
its state, and the pane already reads the records each poll
(`brigade/dispatch.ts`). This section feeds those records to the same check.
The lead usually gives such a member no roster card, because the pane already
draws it from its record, so the watch covers it with or without one.

**What changes.**

1. Each poll, after `matchRows`, each roster card with no session row whose
   member (`memberOf`) runs on another harness than Claude Code gets one row
   built from its record: status `idle` while the record's state is `idle`,
   `done` or `failed`, else the state itself (`starting`, `working`,
   `waiting`, `stopped`), which S4 step 2 never notes; `updatedAt` is the
   record's `stateAt`. A `stopped` member is the lead's own doing, so it is
   not noted.
2. Such a member with no roster card, as the pane draws it (`memberCards`),
   gets a card of the watch's own, `working`, titled with the member's name,
   and a row as in step 1. It gets that card only once a complete read of the
   records has seen it `starting`, `working` or `waiting`, and keeps it while
   its record is there and not `stopped`. So a reload, or a pane opened late,
   notes no member that had already ended. A name a roster card holds, or a
   second member of the same name, gets no such card.
3. While a record row is `idle`, the card's window start (S2) is at least
   `stateAt - 1`. Each time the member goes idle again opens a new window, so
   each turn it ends is noted once, after the grace. The lead's messages to
   such a member go through the service's `send`, which no hook sees, and the
   member's own words stay in the service, so no report closes the window.
4. When the dispatch records could not all be read, each card that had a
   record row at the last complete read keeps one, of status `?`: neither
   noted nor counted as gone. A card with no record in a complete read is not
   counted gone either: the record's own states say how its run ended, and a
   record leaves the read only after a day or once the service prunes it.
5. The note names such members with the rest. When it names one, it ends with
   one more sentence:

   ```text
   Before you ask a member the Brigade service runs, read what it wrote with the service's `read`.
   ```

The rows and the watch's own cards exist only for the check; the roster, the
hooks' matching and the pane's drawing are unchanged. The watch keeps three
more sets in module memory: the titles given a record row, the card-less
members seen live, and its own cards, at the last complete read. No tool
reads them (AGENTS.md rule: no head-chef contract change). The note still
holds only checked titles and counts; the `docs/security/brigade.md` rows
widen from "session" to "session or dispatch record".

**Steered.** The records name their lead by the service's connection, which
the pane cannot match to its own session. So the pane once drew every member
the service on this machine runs with no roster card, whichever lead started
it, and the watch noted the same ones. Since GRIM-292 the service's list of
what waits on the owner, which the pane polls every 3 seconds, names the ids
of the connection's own members. The pane and the watch then keep those, and
a member left behind that a roster card is about, as the panel does (spec
0021, S5). Until that list first answers, or with an older service that sends
no ids, they keep every member, as before.

**Claims.**

- **C12.** A `working` card whose Codex or Antigravity member's record went
  `idle`, `done` or `failed` gets one note, after the grace from `stateAt`,
  ending with the `read` sentence; none while `starting`, `working`,
  `waiting` or `stopped`; a Claude Code member's record adds no row. Test:
  `tests/brigade-quiet.test.mjs`.
- **C13.** The member's next idle, at a later `stateAt`, is noted once more;
  the same idle is not noted twice; a later message from the lead is not
  moved back by the record's time. Same file.
- **C14.** An incomplete read of the records notes nothing for a card that had
  a record row, and does not count it gone; nor does a record that leaves a
  complete read. Same file.
- **C15.** The pane passes the poll's records to the check: a carded Codex
  member and a card-less Antigravity member are named in one note. Test: a
  case in `brigade/set-roster.test.ts`, run by `athanor run plugin-test`.
- **C16.** Live: a lead with the pane open gets one note within about 2.5
  minutes of a Codex member finishing its turn. The owner's check.
- **C17.** A Codex member with no roster card is noted by its name once a read
  saw it live, and each later turn once; one already ended at the first read,
  a Claude Code member, a stopped one and one a roster card holds get no card
  of the watch's own. Test: `tests/brigade-quiet.test.mjs`.

**Trade-offs.** A member that goes idle, asks a permission and goes idle
again gets a second note: we take an extra note over a missed stop, as in S9.
A member whose turn starts and ends between two polls with no roster card is
still noted, once it was seen live before. A member whose service went
silent (`not answering`) is not noted; its card already says so.

## S14. A turn that ends on routine text (GRIM-425)

A member whose turn ends on "moving" or a `PROGRESS:` line has reported, in
the words the service already treats as routine (`ROUTINE` in
`brigade/service/members.ts`, GRIM-403). Noting it at once gave the owner one
prompt and the lead one turn for each such end.

**What changes.**

1. The service keeps, in memory, the first 200 characters of the member's
   last word in its current turn: the last message it wrote, or a message it
   sent its lead with `send`, whichever came last; a new turn clears it. When
   the member's state moves to `idle` and that last word passes `ROUTINE`, or
   was a message to its lead (which reached the lead, or waits for its next
   turn as a routine one), the record gains `routineEnd`, equal to its `stateAt`; any other move, a new
   turn included, deletes it. The record holds a time, never the text.
2. The mod reads `routineEnd` only when it equals the record's `stateAt`, so
   a stale mark marks nothing.
3. A note that names only cards whose record row is idle with that mark goes
   to the lead relay as routine (`leadPost`'s `isRoutine`): it waits for the
   lead's next turn, a note that wakes the lead, or 15 minutes, as a routine
   message does. A note naming any other card goes as before. A turn that
   ends with no text, or with other text, is noted as before.
4. A member seen only through a session file has no record. Its message to
   the lead through the service's `send` is a report, as a cross-session
   message is (S3.2): the service puts the launch folder the sender's
   connection gave on the queue entry (`folder`, beside its text, never in
   it), and only for a sender it runs no member for. The mod's lead relay
   tells the watch each entry's folder once, and the watch marks heard each
   card whose one session row has that `cwd`, compared with its separators one
   way, no trailing one, and in one case for a Windows path. The folder is the
   sender's own word, as a wrapper's name is: a session that gives another's
   folder can close that card's window, as one that gives another's name can.

5. **One rule for every app.** The routine rule lives once, in
   `brigade/routine.ts`: the routine kinds (`ROUTINE`), a routine last word,
   the record's mark (`isRoutineEnd`), and when what waits may wake the lead
   (`routineLeft`, with `QUIET_MAX_MS`). The mod's lead relay, the
   service's lead inbox and the service's wake notes import it.
6. **Codex and Antigravity leads.** Their idle notices come from the
   service's wake notes (`brigade/service/wakes.ts`, spec 0055), which keep
   their own meaning: a member the lead sent to went idle, done or failed.
   Only the hold is shared. A member's idle whose record has the routine
   mark, and a pull request note `isRoutineNote` calls routine (GRIM-403),
   waits: it goes with the next wake note that is not routine, right after
   an inbox line that is not routine goes to the page (`waking`), or once
   the first routine one has waited `QUIET_MAX_MS`. A page sees no turn of its
   lead's to ride, so nothing goes mid-turn. A member's message through
   `send` already waits by the same rule in the lead inbox, which the page
   reads first.
7. **How a wake shows.** In Claude Code a wake is a plugin's prompt, drawn
   as one dim `Brigade: …` line (`wakeLine` in `lead-relay.ts`). In
   Codex and Antigravity the Brigade page puts the wake note's text into the
   chat as the app draws any such message, with its `[brigade]` tag; no
   plugin draws it shorter there.

**Rollback.** An older service writes no `routineEnd`, and the mod notes as
before. An older service that loads a record holding `routineEnd` refuses it
as it does any unknown key. Only a live member's idle record holds it: an
ended member's record never does, since its move to an end deletes it.

**Claims.**

- **C18.** A turn ending on "moving" or a `PROGRESS:` line, a continued piece
  included, or on a `send` to its lead, sets `routineEnd` to `stateAt`; text
  written after the send counts instead; one ending on other text, or
  none, does not; working again clears it. Test: `brigade/service/members.test.mjs`.
- **C19.** A note naming only such cards is routine; one naming any other is
  not, and the routine one is still made. Test: `tests/brigade-quiet.test.mjs`.
- **C21.** A message to a lead from a session the service runs no member for
  carries its launch folder; a member's carries none; the relay tells each
  entry's folder once; the card whose row has that folder is heard and not
  noted, and another card still is. Tests: `brigade/service/members.test.mjs`,
  `brigade/lead-relay.test.ts`, `tests/brigade-quiet.test.mjs`.
- **C22.** An app lead's wake note for a routine end alone waits its time,
  then goes; one that comes with a wake note that is not routine goes with
  it at once, and one held when a waking inbox line goes to the page goes
  next. Test: `brigade/service/wakes.test.mjs`.
- **C20.** Live: with a lead, a member's turn that ends on `PROGRESS:` text
  brings no prompt until the lead's next turn or 15 minutes; one that ends on
  a real report wakes the lead. The lead's and the owner's check.
