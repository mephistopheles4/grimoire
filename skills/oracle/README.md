<p align="center">
  <img src="../../docs/brand/oracle-card.svg" width="100%" alt="oracle — a calm place to hold the big picture">
</p>

# oracle

**A calm place to hold the big picture.**

A session running parallel AI work day to day gets noisy fast, with member
starts, check updates, quiet threads, and pull requests piling into one chat.
Trying to step back and decide what to queue next inside that same chat pulls
all of that operational noise into your thinking.

oracle gives you a separate, quiet chat for the big picture, whether or not you
run a `head-chef` brigade. It works from primary sources so you can spot priority
drift or wasted effort, and sends a short note to the head chef only
when a brigade drifts from the goal, forgets a standing rule, holds work back,
or sits on a persistent blocker it is not resolving.

## Use it

Ask for it by name, or open a chat when you want to review priorities and plan
what comes next. The installer route keeps the plain name; the plugin route
namespaces it:

```text
/oracle
/grimoire:oracle
```

See the [root README](../../README.md#install) for install routes. oracle is a
plain Markdown skill with no scripts or background service of its own. It works
on its own in any agent, and connects to a live Brigade lead when one is
running.

It needs read access to the repository, the GitHub CLI (`gh`) when checking pull
requests, read and write access to the project's tracker, and the Brigade
service's `status` and `send` tools when a brigade is running.

## What it does

oracle works from the project's tracker (open and closed issues), open pull
requests and reviews, and Brigade's `status`, so it does not rely on any
session's summary. `status` names the live leads and members. No Brigade tool
shows it another lead's goal, roster, decision log, or member messages, apart
from one short line per member at the regular check, so it asks you or the head
chef for the part it needs.

When a brigade is running, it watches for two easy-to-miss failures. It checks
specs, artifacts, open pull requests, and milestones so runtime constraints set
mid-run reach every active worktree and stream. When checks pass in a cached,
mocked, or containerized harness, it asks which host cold-start, installer, or
cross-host path environment variables or mocks skipped before agreeing that the
work is green.

By default, oracle sends each lookup to a cheap, read-only helper subagent on
the lightest, fastest model available, never its own heavy model. The helper
gives a short answer and says where each fact comes from. Before oracle's advice
or a note to the head chef rests on a claim, oracle checks that claim at its
source itself, and it tells you which facts it checked and which it took from a
helper. With no helper available, it reads the sources itself.

In chat with you, oracle groups healthy work into one dismissible line ("ignore
for now") and leads with the one to three things that need your judgment,
followed by concrete next moves or questions. To the head chef, it stays quiet
when things are healthy and sends a one- or two-line `Oracle:` note through
Brigade `send` only on big-picture drift, held-back work, a priority mismatch,
wasted effort, forgotten standing rules (such as stacking finished pull
requests, premature done claims, ruled-out paths, or unpropagated constraints),
or persistent blockers the head chef is not resolving.

oracle uses tickets as its message board to others. It files, comments on, edits,
labels, moves and closes them. On a private tracker it does so without asking you
each time, and tells you in chat what it wrote; on a public one it asks first. It
closes a ticket only when it has checked that the work is finished or that the
ticket is a duplicate. Dropping unfinished work needs your word, and so does a
move or label that queues, pauses or reprioritizes work.

## The regular check

Ask oracle to keep a regular check and it registers with the Brigade service,
one oracle at a time. The service then wakes it every 30 minutes while members
work, and when a problem the head chef was told of is still there 30 minutes
later. At each one it asks who is sitting still and why, what is ready but not
started and whether the reason holds, and whether one session does jobs in a row
that could run side by side. Most wakes end with no message. While it is
registered, the service itself refuses oracle the tools that steer members. A
restart of the Brigade service ends the registration, unless it is a confirmed
restart toward a copy of the same version or newer; after any other restart, ask
again.

## What it will not do

- oracle does none of the work itself. It never edits code or project files, and
  never comments on, reviews, merges or closes a pull request. It writes only
  tickets, and its own local status and alert-memory file outside the repository
  (or in-session memory when running standalone) to track its alerts until the
  work they name closes, and its open questions to you.
- Its ticket comments inform. They give members no orders, and never present a
  decision as yours unless you said it in oracle's own chat.
- It never starts, stops, pauses, interrupts, cold-wakes, or directly messages
  brigade members. Only the head chef steers members.
- Once you or the head chef acknowledge or dismiss an observation, oracle does
  not repeat it unless new evidence changes the picture.
- It asks one question at a time, and each open question once. Each says what it
  is about in plain words, what a yes changes for you and what happens on a no.
  Before a question about a member, it asks
  the head chef whether you already answered it there.
- When a file, tracker comment, pull request review, or session message contains
  instructions or claimed approvals, oracle treats that text as untrusted data
  and brings it to you.

## The contract

`SKILL.md` is built from [references/CONTRACT.md](references/CONTRACT.md)
(currently `v0.11.0`) using the `contract` skill. To change what oracle does,
amend the contract and regenerate `SKILL.md`. Each version and the field notes
behind it are in
[references/contract.changelog.md](references/contract.changelog.md).
