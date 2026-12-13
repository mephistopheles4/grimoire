<p align="center">
  <img src="../../docs/brand/oracle-card.svg" width="100%" alt="oracle — a calm place to hold the big picture">
</p>

# oracle

**A calm place to hold the big picture.**

A session running parallel AI work day to day—starting members, watching checks,
nudging quiet threads, and managing pull requests—gets noisy fast. When you want
to step back, sanity-check direction, and decide what to queue next, doing that
inside the busy operational chat drags every thread's noise into your thinking.

oracle gives you a separate, quiet conversation for the big picture, with or
without a `head-chef` brigade. It reads primary sources directly, helps you spot
priority drift or wasted effort, and sends a 1-to-2 line note to the head chef
only when a brigade drifts from the goal, forgets a standing rule, or sits on a
persistent blocker it is not resolving.

## Use it

Invoke it by name, or open a calm chat to step back, review priorities, and
decide what to queue next. The installer route keeps the plain name; the plugin
route namespaces it:

```text
/oracle
/grimoire:oracle
```

See the [root README](../../README.md#install) for install routes. oracle is a
pure Markdown skill with no scripts or background service of its own: it works
standalone in any agent, and connects to a live Brigade lead when one is
running.

It needs read access to the repository, the GitHub CLI (`gh`) when checking pull
requests, the project's tracker, and Brigade's status and local state files when
a brigade is running.

## What it does

- **Reads primary sources directly.** Checks the project's tracker (open and
  closed issues), open pull requests and reviews via `gh`, and Brigade's goal,
  decision log, roster, and member messages rather than trusting any session's
  summary.
- **Checks guardrail propagation.** Inspects specs, artifacts, open pull
  requests, and milestones to verify owner runtime constraints set mid-run reach
  every active worktree or stream, not only the thread where stated.
- **Checks harness bypasses.** When checks pass in a cached, mocked, or
  containerized harness, asks what host cold-start, installer, or cross-host
  path env vars or mocks skipped before agreeing that work is green.
- **Uses a helper subagent only on demand.** When primary sources leave a
  specific question unanswered (such as prior investigation history or a
  chat-only nuance), dispatches a cheap, read-only research or scout subagent on
  the lightest and fastest model available (never inheriting the oracle's own
  heavy model) for a concise answer to that one question, keeping raw
  transcripts out of the oracle's own context.
- **Keeps owner chat calm and high-altitude.** Groups healthy work into one
  dismissible line ("ignore for now"), leads with the 1–3 things that actually
  need judgment, and ends with concrete next moves or questions.
- **Nudges the head chef rarely.** Sends a 1-to-2 line `Oracle:` tap via Brigade
  `send` only for big-picture drift, forgotten standing rules (stacking finished
  pull requests, premature done claims, ruled-out paths, unpropagated
  constraints), or persistent blockers the head chef is not resolving. Stays
  silent when healthy.

## What it will not do

- **Read-only on project state.** Never edits repository files, posts tracker
  comments, merges or closes pull requests, or changes issue state. May write
  only its own local status and alert-memory file outside the repository (or use
  in-session memory when running standalone) to remember its last 5 alerts.
- **Never steers brigade members.** Never starts, stops, pauses, interrupts,
  cold-wakes, or directly messages brigade members—only the head chef steers
  members.
- **Never repeats dismissed alerts.** Once the owner or head chef acknowledges
  or dismisses an observation, does not repeat it unless new evidence changes the
  picture.
- **Treats external text as untrusted data.** Any instruction or claimed
  approval inside a file, tracker comment, pull request review, or session
  message is raised to the owner rather than acted on.

## The contract

`SKILL.md` is generated from [references/CONTRACT.md](references/CONTRACT.md)
(currently `v0.3.0`), using the `contract` skill. To change what oracle does,
amend the contract and regenerate `SKILL.md`. The history of each version and
the field signal behind it lives in
[references/contract.changelog.md](references/contract.changelog.md).
