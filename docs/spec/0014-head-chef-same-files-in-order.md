# Head-chef: members whose changes meet run in order

Status: Draft — in force when the owner merges it. Revision 5.

Tier: Standard, non-sensitive route (the lead's pick, not yet the owner's).
It changes the head-chef contract, its `SKILL.md`, `references/starting.md`,
README and change log. No code changes. Shipped files change, so the plugin
version is bumped.

<!-- toc -->

- [S1. Objective and driver](#s1-objective-and-driver)
- [S2. The start rule](#s2-the-start-rule)
- [S3. The merge rule](#s3-the-merge-rule)
- [S4. What the existing rules already cover](#s4-what-the-existing-rules-already-cover)
- [S5. Build](#s5-build)
- [S6. Acceptance claims](#s6-acceptance-claims)
- [S7. Trade-off points](#s7-trade-off-points)
- [S8. Needs the owner](#s8-needs-the-owner)
- [S9. Not in this spec](#s9-not-in-this-spec)

<!-- /toc -->

## S1. Objective and driver

On 2026-10-31 five members in one repository changed the same few files at
once. Each merge made the others take in a new base, and at least three
reviews were stopped part-way. It happened again on 2026-12-02: several
members changed the same scanner baselines, the plugin version and the next
spec number. Head-chef's text on `main` says nothing about members whose files
overlap, or about a merge that lands under a running member.

The lead later replayed 238 past merges of `main` into a pull request. 102 had
no conflict. 54 clashed only in a version, a change log, a README or an index.
82, across 59 pull requests, had a real clash in another file, and 40 of those
fell on four days (2026-10-27, 10-31, 11-08 and 11-11). Branches that were
rebased are not counted. So most merges cost little, and the real clashes come in
bursts.

The lead orders only members whose work really meets, keeps the rest in
parallel, and has a member take in the new base once, when its own pull request
is next to merge.

**Driver.** `AGENTS.md` names none. Open choices lean to what is cheaper to
reverse: skill text, with no tool and no stored list of files.

## S2. The start rule

In `SKILL.md`, "Starting a session", a new paragraph before "A model change
starts a fresh session":

> **Members that change the same files.** Before you start a member, or send
> one on to its changes, compare what it will change, from its issue or plan,
> with your other members' unmerged changes in that repository. Hold its
> changes only when both will rewrite the same part of a file, by more than a
> version, a number or a list line, or when it needs the other's result; its
> planning may go on. Everything else runs in parallel, and small conflicts are
> settled when a member takes in the new base. When both rewrite the same part,
> changes already under way go first; between two not yet begun, the order is
> your pick, and at level 1 the owner's. Tell the owner in one line which work
> waits for which. While work is held, read the other's pull request each time
> you take a report or the owner writes. Once it merges or closes, or its work
> is dropped, start the held work, or send it on with the new base taken in; if
> a result it needs never merged, first settle what it does instead, as your
> level says. Run held work early only when the owner's words say to run the
> two together, or at level 3 on your own logged pick; an ask that only names
> both does not say so.

## S3. The merge rule

In `SKILL.md`, "Between the owner and the sessions", a new bullet after "Plan
and close":

> - **A merge under a running member.** Leave a member on its base while it
>   works and is reviewed. When its own pull request is next to merge, tell it
>   once to take in the new base. Only when a merge breaks what it is building,
>   tell it of that merge at once, naming the pull request.

## S4. What the existing rules already cover

These need no new text, and the build adds none:

- **The changes are not known at the start.** The check runs again when the
  lead sends the member on from planning, so the plan corrects a wrong guess. A
  clash that first shows after that is settled when the member takes in the new
  base; that is accepted.
- **A start that should only plan.** The start prompt's note can say so.
- **A held member goes cold.** "Sending and idle notices" starts a fresh
  session from the record on the issue. The same default holds for
  the merge message: a fresh session takes in the new base for a cold member.
- **How a member takes in the base, or reviews.** That is the member's own
  rules.

## S5. Build

1. `references/CONTRACT.md`: in `roles`, after "A fresh session for a new
   model", add one clause, "Members that change the same files", *Proposed*,
   new (GRIM-9), stating S2 and S3 as intent in two or three sentences. Add
   its name to the "Carries out" line of each schedule below. Put S2 and S3 in
   the two `SKILL.md` schedules word for word, and raise `Version:` to the next minor.
   In the schedule of `references/starting.md`, "Starting a session", step 3
   names the hold as a fourth point to settle before the start tool is called.
2. Copy the schedules to `SKILL.md` and `references/starting.md`.
3. `contract.changelog.md`: one row for that version, in the last rows' form.
4. `README.md` of the skill, "What it does": one bullet on both rules.
5. Raise `version` in `.claude-plugin/plugin.json` past `origin/main`'s, after
   a fetch. Other open work raises both versions too, so check them again
   before the pull request.

Rollback: a revert commit with a new plugin version.

## S6. Acceptance claims

- **C1.** `SKILL.md` and the contract's schedules hold S2 and S3 word for
  word. Check: `tests/contract-schedules.test.mjs`, and a read of the diff
  against this spec.
- **C2.** A lead that follows the text holds work only when it and another
  member's unmerged work rewrite the same part of a file, by more than a
  version, a number or a list line, or when it needs the other's result. It says what that work waits for, and starts all other work,
  also work that shares a file. Check: a read of the text. No eval case covers
  it, on the owner's word, so the behaviour is checked by reading only, and the
  pull request says so.
- **C3.** The new text uses no word that belongs to one person's
  configuration (a tier, a lens, a stage name). Check: a read of the diff.
- **C4.** `athanor run check` passes on the final head.

## S7. Trade-off points

- **Speed against rework.** Held work can wait on the owner's merge for a day.
  Taken: wait, because a stopped review is paid for twice. The owner's words,
  or the lead's logged pick at level 3, release it.
- **Who picks the order.** At level 1 the owner decides everything, so there
  the order of two members that have not begun is the owner's too. Above it,
  the lead picks.
- **A merge nobody reports.** The lead reads a blocking pull request only when
  it takes a report or the owner writes, so held work can sit for a while after
  a merge on GitHub. Taken: accept that, because a timer would be polling.
- **What holds a member.** Holding for every shared file would hold work for
  nothing: on 2026-12-02 two pull requests shared three files and conflicted on
  one line of the spec index. Taken: hold only for the same part of a file, or a
  needed result. A version, a number or a list line is named as too small,
  because each shipped change here raises the same version line. The cost is
  that a wrong guess means a larger conflict when the member takes in the base.
  The owner's decision, by voice, relayed.
- **When a member takes in the base.** Once, when its pull request is next to
  merge. The item said before its next review, after any merge that moves the
  base; with several members that means taking in the base over and over. The
  cost is that conflicts show up late, and that the head moves after its
  reviews, so at levels 2 and 3 it waits for one more round, as "Merging" in
  `SKILL.md` says. The lead's pick, from the owner's words: "I just don't
  want to keep spinning in circles and rebasing over and over."

## S8. Needs the owner

None of these holds the build.

| What | When | Recommended |
| --- | --- | --- |
| The tier | with this spec | Standard: text only, and cheap to reverse |
| The merge | after the build's review | The owner's call, or the lead's as its level allows |
| Updating the plugin and starting a fresh lead | after the merge | Yes: until then, leads follow the old text |

## S9. Not in this spec

- A tool or pane field that lists a member's files or finds overlaps.
- Members of another lead's brigade.
