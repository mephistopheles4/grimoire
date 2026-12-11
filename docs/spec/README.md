# Specs

The specs describe what each part does today and the intent behind it. The code
wins when a spec disagrees with it. See the [decision](../adr/0024-specs-describe-each-part-today.md)
and the [contribution rules](../../CONTRIBUTING.md#specs).

## Parts

- [Incantation](incantation/01-philosophy.md) — hands-free voice and invited
  multiplayer for Claude Code, Codex and Antigravity. See the
  [patterns](incantation/02-design-patterns.md), [modules](incantation/03-modules.md)
  and [claims](incantation/04-claims.md).
- [Brigade service](brigade-service/01-philosophy.md) — the local service that
  starts, follows and steers members on every harness, and gives every chat
  the code tools. See the [patterns](brigade-service/02-design-patterns.md),
  [modules](brigade-service/03-modules.md) and [claims](brigade-service/04-claims.md).
- [Brigade panel](brigade-panel/01-philosophy.md) — the panel in the apps and
  in a browser, and the Brigade mod and pane in Claude Code. See the
  [patterns](brigade-panel/02-design-patterns.md), [modules](brigade-panel/03-modules.md)
  and [claims](brigade-panel/04-claims.md).
- `head-chef/` — not yet written.
- [groundtrack](groundtrack/01-philosophy.md) — a call graph for a plan or change. See the [patterns](groundtrack/02-design-patterns.md), [modules](groundtrack/03-modules.md) and [claims](groundtrack/04-claims.md).
- [Eagle-eye](eagle-eye/01-philosophy.md) — coupled decisions in a morphological box. See the [patterns](eagle-eye/02-design-patterns.md), [modules](eagle-eye/03-modules.md) and [claims](eagle-eye/04-claims.md).
- [contract](contract/01-philosophy.md) — agree the terms for a reusable skill, agent or CLAUDE.md, then build from them. See the [patterns](contract/02-design-patterns.md), [modules](contract/03-modules.md) and [claims](contract/04-claims.md).
- `page-link/` — not yet written.
- `checks-and-release/` — not yet written.

## Writing a part's documents

Each part has four documents in the present tense.

1. `01-philosophy.md` records who the part serves, its purpose, its business
   driver, and the limits and trade-offs the owner relies on.
2. `02-design-patterns.md` explains the patterns the part repeats, where it uses
   them, and why. Link to the ADR that chose a pattern where one exists.
3. `03-modules.md` maps what each module owns and what crosses each boundary.
   Link to the threat-model or security-doc row covering a boundary.
4. `04-claims.md` records behaviours people rely on and names the test that
   holds each claim, or says when no test does. A claim starts at the beginning
   of a line with `**C<n>.**`. Cite it as `<part> C<n>`. Keep a claim's ID for
   its lifetime and leave a gap when it is removed.

Edit only what a change makes false. Record a lasting decision in an ADR and
link to it. Keep work that has yet to be built on its Linear item. Reuse the
existing home for a fact, such as a skill's contract or a page's design file.
Ask the owner before adding a fifth document. If the four documents grow too
long to read before a change, split the part.

The remaining numbered specs are indexed below while their parts migrate. The
owner's “Specs in the tree” rule in the-pact decides which are in force. These
docs are public and follow the repo's rules for public records.

Incantation's 18 retired numbered specs were removed after migrating into
`incantation/`; the last commit holding them is `90aed2d0`
(`git show 90aed2d0:docs/spec/<file>`).

## Read these first

None yet.

## All specs

- [0056-brigade-view-snapshot](0056-brigade-view-snapshot.md) — a draft: the Brigade service gathers a lead's view once, into one snapshot of a written, versioned shape (`brigade.view/1`) with a header naming what it left out; the pane, the panels and the lead's `view` tool only read it, each learns of a change by a held call, and every act still goes through the service's tools
- [0055-brigade-lead-in-the-brigade](0055-brigade-lead-in-the-brigade.md) — a draft: a lead is in the brigade with position `lead` and a Brigade id that lasts, members reach it with `send` on every harness, its messages come into its chat the way Incantation brings a heard line, with a pull at its next call as the fallback, and the start prompt names it by id; several leads are an experiment
- [0054-incantation-setup-in-the-voice-page](0054-incantation-setup-in-the-voice-page.md) — a draft, revision 1: Incantation is set up in the voice page by a wizard (hearing, download, mic, voice) whose Install press is the yes; Cohere Transcribe 2.0 nano hears 14 languages from a pinned, ungated ONNX build and finds each turn's language, and Wisp answers in its voice's language; no sign-in, token or hosts on screen
- [0052-brigade-message-mid-work](0052-brigade-message-mid-work.md) — a draft: a working Claude Code or Codex member takes a message at its next tool call through ACP steering, and the lead can `interrupt` or `pause` a member it steers, ending its turn and keeping its session
- [0049-brigade-panel-wake-notes](0049-brigade-panel-wake-notes.md) — a draft: the Brigade panel in Antigravity pushes queued, server-verified `[brigade]` wake notes to idle leads for quiet/ended members and pull requests without mid-turn interruption, coexists with Incantation voice, stops PR polling when closed, and leaves Codex without push wakes
- [0048-pane-key-survives-a-service-restart](0048-pane-key-survives-a-service-restart.md) — revision 5 on the sensitive route: after a restart of the Brigade service, the pane's mod gets a new key by a proof that the lead's shim checks itself, made with a secret the shim was given with the first key and that each renewal moves on; a connection where a model may hold the key renews nothing
- [0047-any-host-and-any-link](0047-any-host-and-any-link.md) — a draft, revision 2: repository names on any host, by spec 0046's one rule, plain https to-do links the panel opens on a press, pull request state through `gh` on any host it is signed in to, a tracker link template, and (held) the start taking any host's origin
- [0046-start-for-any-lead-and-tracker](0046-start-for-any-lead-and-tracker.md) — a draft: the start takes the lead's name from the calling session and quotes it, takes any tracker's key, number or link or no issue, and any git host's repository; nothing in the tool, the skill or the docs assumes GitHub or Linear
- [0043-brigade-claude-on-acp](0043-brigade-claude-on-acp.md) — a draft: a Claude Code member runs as an ACP child of the Brigade service through the Claude ACP adapter, which the plugin installs pinned by its lockfile unless the owner names one, on the owner's own Claude Code, and every Claude-only path (`claude --bg`, job ids, the `claude agents` poll, the permission hook) goes
- [0042-brigade-inbox-for-every-member](0042-brigade-inbox-for-every-member.md) — a draft: every Brigade member has one inbox, Claude Code's included, and any session sends to any live member; a Claude Code member gets its messages beside its next tool call or before it stops
- [0041-brigade-resume-acp-member](0041-brigade-resume-acp-member.md) — a draft: the lead resumes a stopped Antigravity or Codex member from its own ACP session, and a restart the owner confirmed resumes its members by itself
- [0040-release-after-the-merge](0040-release-after-the-merge.md) — a draft, revision 4: pull requests leave the version alone, and approved ones are batched into one GitHub stack; every pull request title is a Conventional Commit, and release-please, on the workflow's own token, keeps one release pull request open and tags each release.
- [0039-brigade-code-tools-allowed](0039-brigade-code-tools-allowed.md) — a draft: a member runs the service's eight code tools with no permission request, by an allow rule in a Claude Code member's start settings and by the service's own allow of an Antigravity member's request
- [0038-brigade-rejoin](0038-brigade-rejoin.md) — a draft on the sensitive route: a session that left a brigade, stopped there or opened again by hand, asks to rejoin with `rejoin`; the lead that steers its member, or the owner, admits or refuses it, and nothing admits it on its own say
- [0036-decision-log-archive](0036-decision-log-archive.md) — approved by the lead, not yet merged: a full decision log moves its oldest unread entries to an archive the Decisions tab still draws, so the lead never drops to level 1 for a full log
- [0033-brigade-permission-policy](0033-brigade-permission-policy.md) — approved by the lead, not yet merged: every member's permission prompt, Claude Code's included, goes to the lead, who denies it with a reason or passes it to the owner; only the owner allows, and a prompt nobody answers is denied after 5 minutes
- [0032-brigade-shared-view](0032-brigade-shared-view.md) — a draft: the Brigade pane and the Brigade panel take which cards show, their groups, words, Dismiss and the level's words from one shared file, each keeping its own drawing, and the pane gets an Open in browser button
- [0031-start-says-whether-it-started](0031-start-says-whether-it-started.md) — a draft: when a background start gives no job id, the service looks for the session, its worktree and its branch, and answers started or not started for sure where it can, and names the one check where it cannot
- [0030-brigade-level-survives-a-plugin-update](0030-brigade-level-survives-a-plugin-update.md) — a draft: a reload of the Brigade mod, as a plugin update brings, keeps the lead's level, how and when it was set and a command's goal; a clear, a resume and a new lead still end it
- [0027-errors-after-an-edit](0027-errors-after-an-edit.md) — a draft: after an agent's edit of a TypeScript, JavaScript or Python file, hooks of Claude Code, Codex and Antigravity have the Brigade service tell the agent which errors the edit brought, and an edit that brings none says nothing
- [0026-brigade-member-messages](0026-brigade-member-messages.md) — a draft: the owner reads what an Antigravity, Codex or named-agent member wrote, in its row of the Brigade panel and the pane, from a file the service keeps
- [0025-code-tools-in-every-chat](0025-code-tools-in-every-chat.md) — a draft: the Brigade service's code tools take a file's full path from any chat, read any checkout on this machine, change files only where the owner trusts the folder in that chat's app, and run a project's own TypeScript for Claude Code in a folder it trusts
- [0024-page-channel](0024-page-channel.md) — the page link, one shared file by which a button on a page sends to the agent and the agent reads and changes the open page; built for eagle-eye and for the contract skill
- [0022-brigade-panel-codex](0022-brigade-panel-codex.md) — a draft: a chat in the Codex app leads a brigade with the Brigade panel beside it, first to read, then with the owner's buttons, which go off when the app changes how it marks calls
- [0021-brigade-panel-browser](0021-brigade-panel-browser.md) — a draft: the Brigade panel in an ordinary browser on this machine, for any lead, a Claude Code lead included, signed in by a one-time link
- [0020-brigade-panel-antigravity](0020-brigade-panel-antigravity.md) — the Brigade panel in Antigravity, an MCP App the service serves, and the lead state the service keeps for each conversation
- [0019-brigade-pull-request-notes](0019-brigade-pull-request-notes.md) — a draft: the Brigade pane notes a member's pull request with failed checks, a conflict, an approval or a new review, or ready to merge, and a target branch that moved, so the lead keeps no timer for them
- [0017-brigade-service](0017-brigade-service.md) — a draft: one local service starts, follows and steers members on any harness, reached through a shim, and gives every session the same language-server tools
- [0015-scan-skills-locally](0015-scan-skills-locally.md) — a draft: `athanor run scan` runs SkillSpector on the skills before a push, as CI does, from one shared version pin
- [0014-head-chef-same-files-in-order](0014-head-chef-same-files-in-order.md) — a draft: the lead holds a member only when its work and another's rewrite the same part of a file, or one needs the other's result, and has a member take in the new base once, when its own pull request is next to merge
- [0011-log-decision-says-what-it-changed](0011-log-decision-says-what-it-changed.md) — a draft: `log_decision` says what it changed, logs a missing pick as not given, and logs an answer to no open wait unpaired
- [0010-start-fetches-origin](0010-start-fetches-origin.md) — a draft: the background start fetches origin before it starts a member, and its answer names the commit the member starts from
- [0008-start-installs-from-the-lockfile](0008-start-installs-from-the-lockfile.md) — a draft: the background start installs a member's packages from the lockfile, in locked mode, once the start has succeeded
- [0007-head-chef-no-cold-wake](0007-head-chef-no-cold-wake.md) — a draft: the lead messages a member idle over an hour only to wake it on purpose; the Brigade send hook refuses any other send, and the lead starts a fresh session from the record
- [0006-brigade-quiet-members](0006-brigade-quiet-members.md) — a draft: the Brigade mod notes a member that goes idle or stops with no report, so the lead subscribes to no idle notice
- [0004-tests-faster](0004-tests-faster.md) — a draft: the test suite starts fewer processes, copies less and waits on states instead of fixed sleeps, with no shipped file changed
