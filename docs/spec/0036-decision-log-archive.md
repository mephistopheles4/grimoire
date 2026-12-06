# Spec: a full decision log archives, and never drops the lead to level 1

Status: Approved by the lead, revision 3, built; the owner was told of the lead's approval. Revision 3 takes in the spec pair's second and final round. In force when the
owner merges it.

Request: an item on team GRIM. The owner, by voice on 2026-12-06, after a lead's
decision log filled during a Turbo session: "What kind of limit is that? I never
asked for that limit. That kind of sucks. I don't want that limit." The owner
wants no limit that stops the lead, and every decision still logged and
reviewable. The lead added, for this work: a full log archives old unread
entries for later review and never drops the autonomy level.

It changes the caps sentence of [ADR 0010](../adr/0010-the-mod-keeps-decision-text-in-plain-files.md)
("refuses once nothing can drop"), the files the pane reads under
[ADR 0017](../adr/0017-the-decisions-tab-draws-only-the-current-leads-log.md),
and the service's files in [spec 0020](0020-brigade-panel-antigravity.md) S3.
What it does not name stays as it is.

Route: Standard. One ticket, one session. The spec pair reads this spec; the QA
pair and the standards pair read the diff, and the security pair is offered at
Test. Done means `athanor run check` passes (AGENTS.md) and S9's end-to-end
claim C9 passes in the mod's test harness.

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. What stands at the base](#s2-what-stands-at-the-base)
- [S3. The archive](#s3-the-archive)
- [S4. The append](#s4-the-append)
- [S5. Pruning what the owner read](#s5-pruning-what-the-owner-read)
- [S6. What the tab and the panel draw](#s6-what-the-tab-and-the-panel-draw)
- [S7. Unhappy paths](#s7-unhappy-paths)
- [S8. Text that changes with it](#s8-text-that-changes-with-it)
- [S9. Claims](#s9-claims)
- [S10. For the owner: sign-off and rollback](#s10-for-the-owner-sign-off-and-rollback)
- [S11. Out of scope](#s11-out-of-scope)

<!-- /toc -->

## S1. What it is for

**Objective.** A lead's decision log that reaches its cap moves its oldest
unread entries to an archive beside it and takes the new entry. The lead keeps
its level. The owner still sees every archived entry in the Decisions tab, and
no entry leaves the record unread.

**Driver.** The owner's words: no limit that stops the lead, and every decision
reviewable. The control the cap kept, that no entry drops before the owner has
read it, stays.

**Trade-offs.**

- *Functional suitability (the lead keeps working) against disk use.* Side
  taken: the lead keeps working. The request offered "a much larger bound, or
  rotation by day"; this spec sets no bound on the archive as a whole, on
  purpose, because any bound needs an answer at its limit, and the only answers
  are stopping the lead or deleting unread entries. Each part is bounded (S3).
  The archive holds only entries the owner has not read, or flagged, so it grows
  only while the owner does not review: about 250 KiB a day at the rate that
  filled the log. A full disk fails the archive write, which refuses as any
  failed write does (S7). Driver: the owner's words.
- *Performance against the bound above.* Each pane tick stats every part, and
  reads a part only when its size or time moved; each marks write may rewrite
  the parts that hold an entry it marked. The budget: the pane's read tick
  stats at most one file more per part. Side taken: accept that cost, which
  grows only while the owner does not review. Driver: the owner's words.
- *Reliability against simplicity.* A move writes two files. The archive is
  written first, so a failure between the writes leaves an entry in both places,
  never in neither; readers draw the copy once (S6).
- *The one refusal left.* A log full of open waits, their answers and the
  pane's own entries still refuses, and the lead still acts at level 1 (S7). It
  needs about 500 unanswered waits. Side taken: keep it, because a wait must
  stay in the log for its answer and for `set_roster`'s gate. This is the
  owner's to accept at sign-off (S10).

## S2. What stands at the base

- `appendEntry` (`brigade/decisions.ts`) appends one entry. Past 500 entries or
  256 KiB it drops, oldest first, Lead and Relayed entries the owner marked read
  and not flagged that are not an open wait and do not answer an entry still in
  the log. With nothing left to drop it refuses with `FULL`.
- The mod (`brigade/register.tsx`, `appendToLog`) calls `appendEntry` first with
  no marks and, only when that gives `FULL`, again with the owner's marks
  (`allReadMarks`). It answers `FULL`, and a log `serializeLog` refuses, with
  "the decision log is full: review the Decisions tab", and `refuseLog` adds
  "The decision log is unchanged; act at level 1." The service
  (`brigade/service/leads.ts`, `append`) reads the marks every time and answers
  `FULL` as it is.
- The pane reads this session's own log and marks file alone (ADR 0017). Marks
  are keyed by session id, entry id and entry time, so a mark follows its entry
  to any file of the same session.
- The path rule, `placeFile` in `brigade/roster.ts`, names a file
  `<session id>.json` in one folder past `brigade`, and refuses a path that is
  not a plain file.

## S3. The archive

- **Where, in the mod.** `brigade/archive/<session id>.<n>.json`. A new place,
  `archive`, joins `FOLDERS`, one folder past `brigade` as `decisions` is. A new
  `placeArchive(config, plugin, sessionId, n, stat)` checks the session id
  against `SESSION_ID` first, then that `n` is a whole number from 1 written
  with no leading zero (`^[1-9][0-9]{0,8}$`), and builds the leaf
  `<session id>.<n>.json`. It walks the folders as `placeFile` does. A refusal
  on the way to the folder says so as it does today; a refusal of the file
  itself (not a plain file, or a stat that fails) is marked as the file's, so
  the writer can tell the two apart (S7).
- **In the mod's reader and writer,** `Kind`, `CAPS` and `readKind`'s check
  gain `archive`, with `placeKind` taking the part number.
- **Where, in the service.** `archive-<n>.json` in the lead's own folder,
  beside `decisions.json`, by the same `n` rule.
- **Its shape.** A part is a decision log in every field but its kind:
  `{ kind: 'archive', v: 1, next, project, entries }`, held to `checkLog`'s
  strict check with that kind (`checkArchive`). A file is overwritten only when
  it passes the check of its own kind, so a log is never written as a part, nor
  a part as a log.
- **Caps.** A part holds at most 2,000 entries and 1 MiB. There is no limit on
  the number of parts.
- **Which part is newest.** The reader and the writer stat parts from 1 up and
  stop at the first that is missing; the last found is the newest. Every part
  found is read.
- **What it holds.** Only entries moved out of the log (S4). Entries keep their
  id, time and level, so their marks still apply.

## S4. The append

1. `appendEntry` drops what it drops today, first.
2. If the log still does not fit, it **moves** entries, oldest first, until it
   fits: a Lead or Relayed entry that is not an open wait and does not answer an
   entry still in the log, whatever its mark. An unread or flagged entry moves;
   an Owner, Pane or alarm entry, an open wait and its answer never move. The
   new entry never moves. This holds for the pane's own entries too, so a level
   press on a full log no longer fails.
3. It returns `moved`, the entries moved in order (empty when none), with the
   new log. `FULL` remains only when nothing more can move (S7).
4. **The marks.** The mod calls `appendEntry` again with the owner's marks
   whenever the first call, made with none, moved an entry or refused with
   `FULL`, so a read entry drops and is never archived. The service passes the
   marks on its one call, as today.
5. **Into the archive.** A pure `archiveMove(newest, moved, { next, project,
   read, sid })` adds the moved entries to the newest part. It first drops from
   that part every entry the owner has read and not flagged (S5), and leaves out
   any moved entry whose id is not above the part's last id. If the part then
   fits its caps it is written; otherwise the pruned part is written if it
   changed, and the moved entries go into a new part numbered one above. A part's
   `next` is the log's `next`.
6. **Order.** The archive is written before the log. In the mod both writes run
   in the log's queue (`logTurn`). The service's calls run whole and
   synchronously in its one process, with `readFileSync` and `writeFileSync`, so
   no other call on the lead runs between them. In the mod the abort check runs
   once, before the archive write, and `progress.written` is set before it; a
   write of either file that throws answers as `failedAfterLog` does today ("may
   or may not hold the entry; act at level 1 and tell the owner"), and a failed
   archive write leaves the log unwritten.

## S5. Pruning what the owner read

- An archived Lead or Relayed entry the owner has marked read and not flagged is
  dropped from its part. A flagged or unread entry stays.
- The mod prunes after each marks write the pane makes, in the log's queue: each
  part that holds an entry that write marked is read, pruned and written if it
  changed. The service does the same after `mark` and `markAllRead`. Each move
  prunes the part it adds to (S4.5).
- The marks write's result stands whatever the prune does: a prune that fails
  changes nothing and is tried again at the next marks write or move.
- A part pruned to no entries stays on disk, empty, so the parts after it are
  still found.
- A mark for a pruned entry is no longer for a known entry, so it drops first
  when the marks file is full (spec 444's order, step 1). The marks file's caps
  and drop order are unchanged: when the marks file is full of marks that still
  count, a flag's mark can drop as it can today, and its entry then reads as
  unread. The entry itself is never deleted.

## S6. What the tab and the panel draw

- The pane reads this session's log and every part of its archive, each through
  the path rule, its cap (1 MiB for a part) and its strict check, by the cache of
  size and time, keyed per part. The read keeps each part beside the log as a
  `ReadLog` of the same session id with its part number, `part: n`; the log's own
  has none. S5's prune finds a marked entry's part by that number. A part that fails is skipped and counted with
  the other skipped files.
- Archived entries draw in To review, Flagged to revisit and History as the
  log's own do, and take Read, next, Flag, Unflag, Dismiss and Mark all as read.
  Mark all as read still takes up to 500 entries a press; with more under To
  review, the heading draws again for the next press.
- An archived entry whose id is in the log, or in an earlier part, is left out,
  so a copy left by a failed write draws once. The dim line's count of missing
  ids reads the log alone.
- The service's `review`, `toReview`, `mark` and `markAllRead` take the archive
  the same way, so the panel draws what the pane draws.
- **The lead.** No lead tool reads the log's entries or the archive. The
  `set_roster` gate reads open waits from the log alone, and open waits never
  move.

## S7. Unhappy paths

- **Nothing can move.** A log full of Owner, Pane and alarm entries, open waits
  and their answers refuses. `FULL` becomes "the decision log is full of open
  waits and the pane's own entries: answer them in the Decisions tab", and the
  tool answers "log_decision refused: the decision log is full of open waits and
  the pane's own entries: answer them in the Decisions tab. The decision log is
  unchanged; act at level 1." A log `serializeLog` refuses after `appendEntry`
  accepted it gives the same words; the two measure the same bytes, so it does
  not happen.
- **A damaged newest part**, one that fails its check, is over its cap, or is
  refused by the path rule as a file (not a plain file, or a stat that fails),
  is never written: the moved entries go into the next number that is missing.
- **A damaged earlier part** is left on disk untouched; its entries do not draw
  until it is mended, and the tab's count of skipped files is the only sign.
  Nothing in it is deleted.
- **The archive folder is refused** by the path rule (on the way to the folder):
  the append is refused as a refused log path is, and nothing is written.
- **The archive write fails** (a full disk included): nothing is written to the
  log, and the tool answers as `failedAfterLog` does (S4.6).
- **The log write fails after the archive write:** the moved entries are in
  both; S6 draws them once, and the next move leaves them out of the part
  (S4.5).
- **A prune write fails:** nothing is lost; S5.

## S8. Text that changes with it

- ADR 0010's caps sentence: past its cap a log moves unread and flagged entries
  to the archive, and refuses only when nothing can move.
- ADR 0017: the pane also reads this session's own archive parts, and Mark all as read takes up to 500 a press, drawing again for the rest.
- `docs/brigade-pane.md`: the Mark all as read paragraph (more than 500 entries
  may sit under To review), and a sentence on the archive.
- `docs/security/brigade.md`: the stat, read and write rows name the archive.
- `docs/spec/0020-brigade-panel-antigravity.md`: the service's files list names
  `archive-<n>.json`.
- `CONTEXT.md`: the term **Decision archive**.
- `brigade/decisions.ts`'s `FULL` and the mod's full-log words (S7).
- Tests that expect the full refusal change to expect a move:
  `brigade/set-roster.test.ts`, `tests/brigade-decisions.test.mjs` and
  `brigade/service/leads.test.mjs`.

## S9. Claims

- **C1.** An append to a log already at its cap whose entries are all unread,
  as the owner's log was, moves the oldest entries to the archive and logs the
  new one; `log_decision` answers "Logged decision", never a refusal, and the
  level is unchanged.
- **C2.** An entry moves only if it is Lead or Relayed, not an open wait, and
  does not answer an entry still in the log; entries the owner read and did not
  flag still drop first and are never archived.
- **C3.** Every moved entry is in the archive with its id, time and level, and
  its mark still applies.
- **C4.** A part over 2,000 entries or 1 MiB is never written; the next part
  takes the moved entries.
- **C5.** An archived entry the owner marks read, and does not flag, is dropped
  from its part at the next prune; a flagged or unread one stays; a failed
  prune leaves the mark written.
- **C6.** The pane's To review, Flagged to revisit and History, and the
  service's review, draw archived entries, each once, and Mark all as read
  marks them.
- **C7.** A failed archive write leaves the log unchanged and answers as
  `failedAfterLog` does; a failed log write
  after it leaves each entry drawn once.
- **C8.** A log that cannot move anything refuses with S7's exact words; a
  damaged part, a folder or other non-file at a part's path included, is never
  written, and the next number takes the entries.
- **C9.** End to end, in the mod's test harness: a log of 500 unread entries
  takes a 501st `log_decision` call, answers "Logged decision", and the oldest
  entry shows in To review from the archive.

## S10. For the owner: sign-off and rollback

- **Sign-off** is the owner's merge, which accepts S1's trade-offs, the one
  refusal left among them.
- **Rollback.** A revert deletes nothing: archive parts stay on disk under
  `brigade/archive/`, and the change, reapplied, draws them again. While it is
  reverted, the tab does not draw archived entries. So before a revert, the
  owner reviews until To review holds no archived entry, or accepts that those
  entries wait on disk until the change returns.
- **Stop and tell the lead** if a part the build writes fails `checkArchive`, or
  if a base test outside S8's list has to change.

## S11. Out of scope

- A count of archived entries, or any new control, in the tab.
- Removing empty parts, or a part count limit.
- Archiving another session's log: the tab draws only this session's (ADR 0017).
- The marks file's caps.
