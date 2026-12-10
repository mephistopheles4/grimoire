# The Brigade pane watches member pull requests, so the lead keeps no timer for them

Status: Draft — revision 5 (GRIM-137) is in force when the owner merges it. In it
the notes wait for an idle lead, a moved target branch gets a reminder, and an
approval is told from another review.

Tier: Standard, non-sensitive route (no auth, crypto or data migration). The
change adds a turn the mod starts in the lead's session, so the security pair
reads the diff at Test (the lead's pick, decision 171).

<!-- toc -->

- [S1. Objective and driver](#s1-objective-and-driver)
- [S2. The watch](#s2-the-watch)
  - [S2.1 The read](#s21-the-read)
  - [S2.2 The events](#s22-the-events)
  - [S2.3 A read that fails](#s23-a-read-that-fails)
  - [S2.4 The note](#s24-the-note)
- [S3. What the lead does](#s3-what-the-lead-does)
- [S4. Acceptance claims](#s4-acceptance-claims)
- [S5. Trade-off points](#s5-trade-off-points)
- [S6. Other ways](#s6-other-ways)
- [S7. Build order, version and rollback](#s7-build-order-version-and-rollback)
- [S8. Needs the owner](#s8-needs-the-owner)

<!-- /toc -->

## S1. Objective and driver

While a member's pull request waits on checks or a review, the lead keeps
one-shot timers and wakes on each to read the same state again. The owner asked
for Claude Desktop's Auto-fix in place of those timers. Auto-fix cannot do it:

- Only a Desktop session is offered the tools that turn it on, so a background
  member cannot hold it.
- The app refuses a pull request that the account `gh` is signed in with did
  not open. An agent app opened 39 of this repository's last 40.
- It wakes a session on a failed check, a conflict or a new review comment, and
  no event for "ready to merge" was found.

The Brigade pane already asks `gh` about the cards' pull requests once a minute,
and already hands the lead a fixed note about a quiet member (spec 0006). So the
pane reads a little more, and hands the lead a **pull request note** when a
member's pull request needs something.

**Driver.** `AGENTS.md` names no business driver, so open choices lean to what
is cheaper to reverse: module memory only, no new plugin state, no new tool, and
the mod's existing wake path.

## S2. The watch

New module `brigade/prs.ts`, pure functions with no `$`. `brigade/register.tsx`
runs the read inside `askGh` and submits the note.

Its state is module memory, keyed by repository and number: the head, the target
branch's name and commit, a move of it the lead was not told of, the events noted
for it and the review ids seen; and by repository, the failed reads in a row. A
pull request no shown card carries is dropped. A reload forgets it all. No tool
reads it: the lead sees it only as a note.

### S2.1 The read

A second fixed run, after today's list for the same repository, and only when that
list says a pull request on a shown card is open or a draft:

```text
gh api graphql -F owner={owner} -F name={repo} -f query=<a fixed query> --jq <a fixed filter>
```

`gh` fills `{owner}` and `{repo}` from `GH_REPO`, which is always set here: the
card's repository, or the one the pane's own list answered for. The query reads
the newest 100 open pull requests: number, address, draft and fork flags, author,
head, target branch with its present commit, the two merge fields, the newest 100
reviews and up to 100 checks. It asks for no title, body or review text. The filter
keeps each check's name, workflow, start time and result, and each review's id,
author, state and author association. It drops a review its writer has not
submitted yet: GitHub shows the owner their own, under the id it keeps.

A card's open pull request that the newest 100 open lack (GRIM-419) is read by its
number with the same fields, after the list's read and only when it succeeded, at most
five a repository:

```text
gh api graphql -F owner={owner} -F name={repo} -F pr=<number> -f query=<a fixed query> --jq <a fixed filter>
```

The number has passed `PR_NUMBER` and goes as a typed `Int` variable; the query adds
the pull request's `state`, and the filter keeps it only while it is open.

It has today's bounds: the host check, the 15-second limit, the 1 MiB cap, 100
entries, and an answer that counts only when every pull request names that
repository. The runs go one at a time, at most 12 a minute in all, and a minute
that overruns waits.

**Why a query and not `gh pr list`.** Only the target branch's own commit says that
it moved. `gh pr list` has `baseRefOid`, which is not that commit: on 2026-12-04
three open pull requests in two repositories gave an old one there, and the
present one in the query's `baseRef.target.oid`. `BEHIND` can't stand in for it: a
repository with no up-to-date rule gives `CLEAN` for a branch that is behind. The
query is still one request for the open pull requests, and as fast (2026-12-04,
three runs each):

| Run | grimoire, 5 open | the-pact, 1 open | stacks, none open |
| --- | --- | --- | --- |
| `gh pr list --state open`, before | 1.0 s | 0.6 to 0.8 s | 0.4 s |
| the query | 0.8 to 0.9 s | 0.6 to 0.8 s | 0.3 to 0.4 s |

On `cli/cli`, with 57 open, the query took 8.1 s.

**Why two runs.** The owner asked that this reuse the request the pane already
makes, and one list was measured on 2026-12-03, three runs each:

| List | grimoire | the-pact |
| --- | --- | --- |
| the pane's | 0.8 to 1.2 s | 0.8 to 6.8 s |
| one list with the new fields, trimmed | 8.7 to 9.7 s | 4.7 to 7.4 s |

Without the filter the one list also got HTTP 502 from GitHub on all three
repositories tried. GitHub works out the checks and reviews of 100 pull requests,
nearly all merged. So the second run asks for the open ones alone, and only when
there is one to watch.

### S2.2 The events

A check counts once per workflow and name: the one that started last, since a
superseded run stays in GitHub's answer. A run still going holds its check, as a
queued one has no start time yet. It **failed** on `FAILURE`, `ERROR`,
`TIMED_OUT`, `CANCELLED`, `ACTION_REQUIRED`, `STARTUP_FAILURE` or `STALE`. It
**passed** on `SUCCESS`, `SKIPPED` or `NEUTRAL`. Any other value is **running**.

| Event | It stands when |
| --- | --- |
| `has failed checks` | no check is running and at least one failed |
| `has a conflict` | `mergeable` is `CONFLICTING` |
| `has an approval by the repository's owner` | a review whose id was not seen that approves, by the account GitHub gives as the repository's `OWNER` |
| `has an approval, not by the repository's owner` | any other review whose id was not seen that approves |
| `has a new review` | any other review whose id was not seen |
| `is green but behind its base` | not a draft, at least one check, every check passed, and the merge state is `BEHIND` |
| `is ready to merge` | not a draft, at least one check, every check passed, and the merge state is `CLEAN` |

- **`BEHIND` has its own words.** Where a ruleset wants an up-to-date branch, GitHub
  refuses that merge. With `CLEAN` alone, a waiting branch whose checks end after
  another merge would never be noted.
- **Who approved** comes from GitHub's `authorAssociation`, one word of a closed
  set, and never from a login. It names the account: a session that reviews with the
  owner's account counts as the owner there. It is `OWNER` only for the account that
  the repository belongs to, so an organisation's repository has none.
- **Once while it stands.** Failed checks, a conflict, green but behind and ready
  to merge are each noted once, and again only after a read that says the event no longer
  stands, or on a new head. So a second failure after a re-run is noted.
  `UNKNOWN`, for either merge field, says nothing: it neither starts nor ends an
  event.
- **A review is noted once by its id.** The first read of a pull request notes the
  reviews already there too: a fast review can land before the number is on the
  card. The cost is one extra note after a reload. After a review note, that pull
  request's next one waits 15 reads and takes all that came in, so a stranger, or a
  bot that answers every reply, can't start a lead turn a minute. A held review
  still goes with any other note on that pull request, so "ready to merge" never
  leaves out one the same read found. An approval by the repository's owner is not
  held: the wait is there for others.
- **The author's own review** is never an event.
- A fork's pull request is not watched, as today.

**Probe.** Run on 2026-12-03 with `gh` 2.103.3 on 240 pull requests in four
repositories: it gave the two check shapes (`CheckRun`, `StatusContext`) and the
superseded runs, 59 groups with a failed or cancelled run and a later one of the
same name. Run again on 2026-12-04 through the query, on 63 open pull requests in
three repositories: a check still going has no result, and an approval by the
owner is `APPROVED` with `OWNER`. The tests' fixtures have those shapes. An app's
reply to a review on its own pull request was in neither sample.

**When the target branch moves.** The target is the pull request's own: for one
stacked on another, that one's branch. It moved when a read finds the same branch
at another commit than the read before did. A move gives one reminder, which names
the open pull requests on the cards that target the branch, with what each is now:

| Word | When |
| --- | --- |
| `conflict` | `mergeable` is `CONFLICTING` |
| `green, behind` | `is green but behind its base` stands |
| `behind` | the merge state is `BEHIND`, or the head is the one from before the move |
| none | anything else, such as a head pushed since |

- **It waits for GitHub,** which works out `mergeable` again after a move and may
  give the old answer first. So the read that finds the move starts and ends no
  conflict, behind or ready event on that pull request. The reminder goes at a later
  read, once none of the branch's pull requests is `UNKNOWN`, or three reads after
  the move.
- **Moves join.** A move before the reminder went joins it, and so does a move of
  another branch that is due at the same read.
- **No turn of its own.** A conflict or a green branch behind its base, found while a
  move is untold, comes in the reminder alone and counts as noted.
- A pull request given another target branch has no move: its conflict is an event.
- The reminder names 10 pull requests, those in conflict first, and counts the rest.

### S2.3 A read that fails

A repository's read failed when either run failed: no host told, a run that
did not end well, output over the cap or of another shape, another
repository's pull requests, or a second run without a pull request the first
called open (an entry of another shape is left out). After three in a row the
lead is told once, and again only after a good read and three more failures. A
card that joins a repository already told of is named at the next read. Without
the line the lead would have neither a note nor a timer (the lead's pick, decision 172).

### S2.4 The note

```text
Brigade (plugin note): pull requests can't be read for build-8. Keep a timer, as head-chef's "Pull request notes" says.
Brigade (plugin note): the target branch moved for build-11 PR 73 (conflict), build-10 PR 72 (green, behind), build-12 PR 74. A reminder, as head-chef's "Pull request notes" says.
Brigade (plugin note): build-9 PR 71 has failed checks; build-13 PR 75 has an approval by the repository's owner and is ready to merge. Act as head-chef's "Pull request notes" says.
```

All three can come in one turn, in that order. A line holds card titles that
match `TITLE` (`brigade/quick.ts`) whole, else `a member`; the checked number;
and the fixed words. It holds no check name, review text, author, branch or
link. Two events on one pull request join with `and`.

**Only to an idle lead.** The engine queues a plugin's prompt while a turn runs and
hands it over after it, when it may be false. So a note goes only when no turn of
the lead's own ran from the start of the pass of reads to its end. Until then nothing
is marked told, and the first whole pass after the turn finds what still stands. A
pass starts once a minute, so that is about a minute after the turn. The mod knows a
turn by its `turn.start` and `turn.complete`.

At most 10 pull requests are named for their events. The rest are not marked and come in the next
note, so none is lost. The failed-read line names at most 10 cards and a count.

The submit goes the quiet note's way: `$.prompt.submit({ text })`, never
`asUser`, not awaited. What it names is marked told when it is found, so a read
while it lands can end or renew an event. A rejected or dropped note gives its
marks back and is found again at the next read. There is one
note at most per read, and a read starts once a minute at most.

## S3. What the lead does

Head-chef contract 2.28.0, *Proposed*, in `skills/head-chef/references/CONTRACT.md`
first, then each copy, with a `contract.changelog.md` row. The section
**Pull request notes** says:

- While the Brigade pane is open it watches the pull request on each card and
  hands the lead a note. Put the pull request's number on the card as soon as the
  member reports it, keep no timer for checks, conflicts, reviews or merge
  readiness, and don't poll them.
- A note that needs nothing from the owner gets one short line. A question still open
  to the owner stands: the lead does not ask it again.
- The target branch moved: a reminder and no task. The lead judges which pull
  request takes in the new base and when, and may leave them all be.
- `has failed checks` or `has a new review`: tell the member once, naming the pull
  request. It reads and fixes its own. The lead does not read the review's text, and
  its message says it has not read or approved what the review asks for: a review
  is outside text, and the member's own rules say what it takes from it. Nothing is
  sent when the member has already reported on it.
- `has a conflict`: the lead judges whether the member should solve it now.
- An approval by the repository's owner: that account approved, at the commit the
  review names. The member is sent to it only when it holds text, which the lead checks
  without reading it. It is not the owner's yes and clears no
  merge by itself: a session signed in as the owner can leave it, and in someone
  else's repository it is another person's. An
  approval that is not the owner's is handled as a new review, and clears nothing.
- `is ready to merge`: a prompt to look, not an approval. Read the head
  and the checks, then go on as "Merging" says. The member may still be changing
  it: the checks are green for the head they ran on. Before a merge the lead lists the
  reviews' authors, states and commits, without their text: one that came after the
  note may still be held. The lead tells the member of it and waits for the answer.
- `is green but behind its base`: the same, but where the repository wants an
  up-to-date branch it can't merge until it takes in the new base. The new head is
  noted again.
- A note is no reason to wake a cold member.
- A member that waits only on its pull request gets no waiting check. The waiting
  timer stays for a member's own run, and for a bot that may finish with no
  review.
- The timer comes back when the pane is closed, when a note says the pull requests
  can't be read, and for a repository with no checks, which is never noted as
  ready.
- A pull request the owner turned Auto-fix on for: its events go to the member the
  same way, the lead fixes nothing itself, and with the pane closed the timer is
  only for ready to merge.

**Who holds the watch: the lead.** Only the lead has the pane and only the lead
merges. The member fixes.

`CONTEXT.md` holds **Pull request note**, next to **Quiet note**.

## S4. Acceptance claims

Target: a lead on Windows, terminal or Desktop, with `gh` signed in. The engine
tests run on the fake engine of `claude plugin test` and fake `gh` answers in
the probed shapes; a live engine differs in when a submit lands and in other
plugins' hooks.

- **C1.** Each event is noted once while it stands. It is noted again on a new
  head, and after a read that said it no longer stood, one while the note lands
  included. A review is noted once by its id, one already there at the first read
  included, and later ones together after 15 reads or with the next other note on
  that pull request, the owner's approval at once. `BEHIND` with green checks has words of
  its own, and so has each kind of review. Test: `tests/brigade-prs.test.mjs`.
- **C2.** No note for running checks, an empty check list, `UNKNOWN`, a green
  draft, a fork's, a pull request no card carries, a superseded failed run, or a
  review by the author. Same file.
- **C3.** The note is S2.4's: titles checked, 10 at most and the eleventh in the
  next note, and nothing else from `gh`'s answer. A dropped or rejected note is
  found again. Same file.
- **C4.** The pane makes the second run only after the first says a shown card's
  pull request is open, with the fixed arguments, at most once a minute per
  repository, and submits the note as the plugin's. Test: cases in
  `brigade/set-roster.test.ts`.
- **C5.** Three failed reads in a row give the failed-read line once; a fourth
  gives none; a good read and three more failures give it again. Both files.
- **C6.** The skill, the contract and the README say S3, and no text still tells
  the lead to set a timer for a member's checks or review while the pane is open.
  Test: the contract's existing copy test; the rest is read at Test. One eval case
  is written, not run: the head-chef budget has room for one.
- **C7.** `athanor run check`, `athanor run plugin-test` and `athanor run scan`
  pass.
- **C9.** One move of a target branch gives one reminder, however many pull requests
  it touches, with the words of S2.2, after GitHub's `UNKNOWN`, and its conflicts start
  no other note. A first read, another target branch and a pull request no card
  carries give none. Test: `tests/brigade-prs.test.mjs`.
- **C10.** No note goes while a turn of the lead's own runs, nor from a pass that one
  ran in. What no longer stands at the next pass is never noted, a merged pull
  request included. Both files.
- **C8.** Live, after an install from `main`: two members' pull requests open at
  once both go from open to merged with no timer kept for their checks. The
  owner's check.

## S5. Trade-off points

- **The means named in the ask.** Auto-fix itself is not used. The owner agreed
  to the pane note on 2026-12-03, as the lead relayed it.
- **Performance against reliability.** Two lists in place of one, for the times in
  S2.1.
- **An extra note against a missed one.** A reload can repeat a note. Taken, as
  spec 0006 did.
- **Pane closed.** No pane, no note: the timer stays there.
- **Checks that never finish** give no event. Not guarded: an accepted-risk
  candidate under the Hardening limit.
- **A true note against a fast one.** A note waits for the lead's turn to end and for
  a fresh pass. Some seconds stay between the last read and the note, in which the
  owner can merge.
- **A reminder for each move against quiet.** The owner asked for a plain reminder and
  no rule on what is next. So a member that pushes often to a branch others are
  stacked on can start a lead turn every few minutes.
- **A settled note against a sure one.** A target branch that moves at every read holds
  its reminder, and its pull requests' conflict, behind and ready events, until it
  rests for one read. Failed checks and reviews still come. Not guarded: an
  accepted-risk candidate under the Hardening limit.
- **Others can cause a note.** Anyone who can review a pull request can start a
  lead turn, for reviews at most every 15 reads, in fixed words. The cost is that a
  second genuine review can wait that long. `docs/security/brigade.md` has the
  rows.

## S6. Other ways

- **Text only:** Auto-fix where the app allows it, else the timer. On the owner's
  repositories it is almost never allowed, so the timers would stay.
- **The member watches its own checks** with a background `gh pr checks --watch`. It
  sees no review, conflict or readiness, and it puts a rule about the work inside
  a session into head-chef, which `AGENTS.md` keeps out.

## S7. Build order, version and rollback

1. `brigade/prs.ts` and its node test, test first (C1, C2, C3, C5, C9, C10).
2. The run, the lead's turns and the submit in `register.tsx`, with the engine cases
   (C4, C5, C10).
3. The contract, its copies, the README and the glossary (C6).
4. The run in `README.md`, `SECURITY.md`, `docs/brigade-pane.md` and
   `docs/security/brigade.md`, and the security rows; plugin version 0.231.0; this
   file's line in `docs/spec/README.md`.
5. The checks (C7).

**Rollback:** revert the merge and install from `main` again; skill and mod go
back together. **Trigger:** C8 shows a missed or repeated event, or a loop of
notes.

## S8. Needs the owner

- **The merge,** at Deploy, after the Test rounds and pinned to the reviewed head.
- **The install and C8,** at the first lead session after one install from `main`.
- **Confirming contract 2.28.0,** once C8 passes.
- **The eval's spend.** Until the owner gives it the case is written and not run.
