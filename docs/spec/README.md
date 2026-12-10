# Specs

The specs describe what each part does today and the intent behind it. The code
wins when a spec disagrees with it. See the [decision](../adr/0024-specs-describe-each-part-today.md)
and the [contribution rules](../../CONTRIBUTING.md#specs).

## Parts

- [Incantation](incantation/01-philosophy.md) — hands-free voice and invited
  multiplayer for Claude Code, Codex and Antigravity. See the
  [patterns](incantation/02-design-patterns.md), [modules](incantation/03-modules.md)
  and [claims](incantation/04-claims.md).
- `brigade-service/` — not yet written.
- `brigade-panel/` — not yet written. Includes the mod and pane.
- `head-chef/` — not yet written.
- `groundtrack/` — not yet written.
- `eagle-eye/` — not yet written.
- `contract/` — not yet written.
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

## Read these first

None yet.

## All specs

- [0055-brigade-lead-in-the-brigade](0055-brigade-lead-in-the-brigade.md) — a draft: a lead is in the brigade with position `lead` and a Brigade id that lasts, members reach it with `send` on every harness, its messages come into its chat the way Incantation brings a heard line, with a pull at its next call as the fallback, and the start prompt names it by id; several leads are an experiment
- [0054-incantation-setup-in-the-voice-page](0054-incantation-setup-in-the-voice-page.md) — a draft, revision 1: Incantation is set up in the voice page by a wizard (hearing, download, mic, voice) whose Install press is the yes; Cohere Transcribe 2.0 nano hears 14 languages from a pinned, ungated ONNX build and finds each turn's language, and Wisp answers in its voice's language; no sign-in, token or hosts on screen
- [0053-voice-page-the-same-in-every-app](0053-voice-page-the-same-in-every-app.md) — a draft, revision 7, on the sensitive route, with the probe's results: Codex and Antigravity get the Claude Code voice page, with phones joining a room the voice server hosts under one lock per computer, a pop-out the voice server serves for the mic, since no frame holds it, and the named "What was said" list; a guest is never the owner: never their label, a say-back's end or voice's end
- [0052-brigade-message-mid-work](0052-brigade-message-mid-work.md) — a draft: a working Claude Code or Codex member takes a message at its next tool call through ACP steering, and the lead can `interrupt` or `pause` a member it steers, ending its turn and keeping its session
- [0051-voice-page-shows-who-is-speaking](0051-voice-page-shows-who-is-speaking.md) — revision 1, approved by the lead (decision 17): while voice hears someone and a phone is joined, the PC's page and every phone's show each speaker's initials beside the creature, under `Hearing`, from a list the listener writes and `voice_view` gives as `speakers`
- [0050-wisp-settings-and-group-voice](0050-wisp-settings-and-group-voice.md) — a draft: Phonon em-dash cleanup, unified `lines` transcript in Antigravity and Codex MCP Apps, Wisp Settings popover with presets and custom cues plus compact `Your name` above the QR code, and group multiplayer direct-addressing rules with name-gated audio cues
- [0049-brigade-panel-wake-notes](0049-brigade-panel-wake-notes.md) — a draft: the Brigade panel in Antigravity pushes queued, server-verified `[brigade]` wake notes to idle leads for quiet/ended members and pull requests without mid-turn interruption, coexists with Incantation voice, stops PR polling when closed, and leaves Codex without push wakes
- [0048-pane-key-survives-a-service-restart](0048-pane-key-survives-a-service-restart.md) — revision 5 on the sensitive route: after a restart of the Brigade service, the pane's mod gets a new key by a proof that the lead's shim checks itself, made with a secret the shim was given with the first key and that each renewal moves on; a connection where a model may hold the key renews nothing
- [0047-any-host-and-any-link](0047-any-host-and-any-link.md) — a draft, revision 2: repository names on any host, by spec 0046's one rule, plain https to-do links the panel opens on a press, pull request state through `gh` on any host it is signed in to, a tracker link template, and (held) the start taking any host's origin
- [0046-start-for-any-lead-and-tracker](0046-start-for-any-lead-and-tracker.md) — a draft: the start takes the lead's name from the calling session and quotes it, takes any tracker's key, number or link or no issue, and any git host's repository; nothing in the tool, the skill or the docs assumes GitHub or Linear
- [0044-incantation-hears-through-the-page](0044-incantation-hears-through-the-page.md) — a draft on the sensitive route, revision 3: while voice is on in a Claude Code chat, its Incantation page holds the PC's mic with the browser's echo canceller, sends 16 kHz frames to the listener over a ticketed socket on `127.0.0.1` and plays the voice, on Windows, macOS and Linux; ffmpeg and the echo stack stay as the fallback
- [0043-brigade-claude-on-acp](0043-brigade-claude-on-acp.md) — a draft: a Claude Code member runs as an ACP child of the Brigade service through the Claude ACP adapter, which the plugin installs pinned by its lockfile unless the owner names one, on the owner's own Claude Code, and every Claude-only path (`claude --bg`, job ids, the `claude agents` poll, the permission hook) goes
- [0042-brigade-inbox-for-every-member](0042-brigade-inbox-for-every-member.md) — a draft: every Brigade member has one inbox, Claude Code's included, and any session sends to any live member; a Claude Code member gets its messages beside its next tool call or before it stops
- [0041-brigade-resume-acp-member](0041-brigade-resume-acp-member.md) — a draft: the lead resumes a stopped Antigravity or Codex member from its own ACP session, and a restart the owner confirmed resumes its members by itself
- [0040-release-after-the-merge](0040-release-after-the-merge.md) — a draft, revision 4: pull requests leave the version alone, and approved ones are batched into one GitHub stack; every pull request title is a Conventional Commit, and release-please, on the workflow's own token, keeps one release pull request open and tags each release.
- [0039-brigade-code-tools-allowed](0039-brigade-code-tools-allowed.md) — a draft: a member runs the service's eight code tools with no permission request, by an allow rule in a Claude Code member's start settings and by the service's own allow of an Antigravity member's request
- [0038-brigade-rejoin](0038-brigade-rejoin.md) — a draft on the sensitive route: a session that left a brigade, stopped there or opened again by hand, asks to rejoin with `rejoin`; the lead that steers its member, or the owner, admits or refuses it, and nothing admits it on its own say
- [0037-incantation-introduces-itself](0037-incantation-introduces-itself.md) — a draft: the voice gives its name, Wisp, in one short clause of the greeting, and the person can rename it by voice after a say-back; the name is kept in incantation's settings
- [0034-incantation-from-a-phone](0034-incantation-from-a-phone.md) — revision 15, for GRIM-302: every mic is open at once, each turn tagged by its device, and every line and every speaker's voice play on every other device (S8.3, S8.7); revision 10, after ticket 2's review: one address holds at most 4, 2 connections and 2 live sockets (S7.4); revision 9, for the owner's display name in the popup (GRIM-230), after revision 8's yes to its boundary (decisions 521 and 538): a multiplayer voice session on the same Wi-Fi, switched on at the PC by the popup beside **Stop voice** or `/incantation phone on`, only on a network Windows marks Private; anyone on it joins with the join code that the QR code carries or that they type, and each line says who spoke
- [0036-decision-log-archive](0036-decision-log-archive.md) — approved by the lead, not yet merged: a full decision log moves its oldest unread entries to an archive the Decisions tab still draws, so the lead never drops to level 1 for a full log
- [0035-voice-page-shows-who-said-what](0035-voice-page-shows-who-said-what.md) — approved by the lead, not yet merged: the voice page in a browser shows the owner's heard lines with the chat's, in one list that says who said each and where it came from, and the creature keeps its head at the top middle while it hears and goes into thinking more slowly
- [0033-brigade-permission-policy](0033-brigade-permission-policy.md) — approved by the lead, not yet merged: every member's permission prompt, Claude Code's included, goes to the lead, who denies it with a reason or passes it to the owner; only the owner allows, and a prompt nobody answers is denied after 5 minutes
- [0032-brigade-shared-view](0032-brigade-shared-view.md) — a draft: the Brigade pane and the Brigade panel take which cards show, their groups, words, Dismiss and the level's words from one shared file, each keeping its own drawing, and the pane gets an Open in browser button
- [0031-start-says-whether-it-started](0031-start-says-whether-it-started.md) — a draft: when a background start gives no job id, the service looks for the session, its worktree and its branch, and answers started or not started for sure where it can, and names the one check where it cannot
- [0030-brigade-level-survives-a-plugin-update](0030-brigade-level-survives-a-plugin-update.md) — a draft: a reload of the Brigade mod, as a plugin update brings, keeps the lead's level, how and when it was set and a command's goal; a clear, a resume and a new lead still end it
- [0029-incantation-creature](0029-incantation-creature.md) — a draft: the creature of the owner's website lives under the Incantation page and follows the voice state, the mic and Claude's own voice, which the listener now measures
- [0028-voice-page-in-a-browser](0028-voice-page-in-a-browser.md) — a draft: the Incantation page opens beside a Claude Code chat when voice starts, in the Browser pane or the default browser, on the listener that the chat already runs
- [0027-errors-after-an-edit](0027-errors-after-an-edit.md) — a draft: after an agent's edit of a TypeScript, JavaScript or Python file, hooks of Claude Code, Codex and Antigravity have the Brigade service tell the agent which errors the edit brought, and an edit that brings none says nothing
- [0026-brigade-member-messages](0026-brigade-member-messages.md) — a draft: the owner reads what an Antigravity, Codex or named-agent member wrote, in its row of the Brigade panel and the pane, from a file the service keeps
- [0025-code-tools-in-every-chat](0025-code-tools-in-every-chat.md) — a draft: the Brigade service's code tools take a file's full path from any chat, read any checkout on this machine, change files only where the owner trusts the folder in that chat's app, and run a project's own TypeScript for Claude Code in a folder it trusts
- [0024-page-channel](0024-page-channel.md) — the page link, one shared file by which a button on a page sends to the agent and the agent reads and changes the open page; built for eagle-eye and for the contract skill
- [0023-incantation-page](0023-incantation-page.md) — a draft: voice with a chat in the Antigravity and Codex apps, through a page and a small server of its own, with a mic that only the owner's press opens
- [0022-brigade-panel-codex](0022-brigade-panel-codex.md) — a draft: a chat in the Codex app leads a brigade with the Brigade panel beside it, first to read, then with the owner's buttons, which go off when the app changes how it marks calls
- [0021-brigade-panel-browser](0021-brigade-panel-browser.md) — a draft: the Brigade panel in an ordinary browser on this machine, for any lead, a Claude Code lead included, signed in by a one-time link
- [0020-brigade-panel-antigravity](0020-brigade-panel-antigravity.md) — the Brigade panel in Antigravity, an MCP App the service serves, and the lead state the service keeps for each conversation
- [0019-brigade-pull-request-notes](0019-brigade-pull-request-notes.md) — a draft: the Brigade pane notes a member's pull request with failed checks, a conflict, an approval or a new review, or ready to merge, and a target branch that moved, so the lead keeps no timer for them
- [0018-incantation-lowers-other-sound](0018-incantation-lowers-other-sound.md) — a draft: while a line plays, every other program's sound goes down a little and then comes back, on Windows, macOS and Linux
- [0017-brigade-service](0017-brigade-service.md) — a draft: one local service starts, follows and steers members on any harness, reached through a shim, and gives every session the same language-server tools
- [0016-incantation-progress-says-the-step](0016-incantation-progress-says-the-step.md) — a draft: the progress line the mod speaks names the session's current or last step, from the call's own description
- [0015-scan-skills-locally](0015-scan-skills-locally.md) — a draft: `athanor run scan` runs SkillSpector on the skills before a push, as CI does, from one shared version pin
- [0014-head-chef-same-files-in-order](0014-head-chef-same-files-in-order.md) — a draft: the lead holds a member only when its work and another's rewrite the same part of a file, or one needs the other's result, and has a member take in the new base once, when its own pull request is next to merge
- [0013-incantation-start-and-status-line](0013-incantation-start-and-status-line.md) — a draft: `/incantation` anywhere in the person's message starts voice, the mod refuses no start, and the install offers no status line
- [0012-incantation-follows-the-output](0012-incantation-follows-the-output.md) — a draft: the steady player moves to the output in use at the next line, and a line the output lost is reported failed
- [0009-incantation-timing-tests](0009-incantation-timing-tests.md) — a draft: two Incantation timing tests check the event they mean, on a poll count and a fake clock, instead of a wall-clock bound
- [0011-log-decision-says-what-it-changed](0011-log-decision-says-what-it-changed.md) — a draft: `log_decision` says what it changed, logs a missing pick as not given, and logs an answer to no open wait unpaired
- [0010-start-fetches-origin](0010-start-fetches-origin.md) — a draft: the background start fetches origin before it starts a member, and its answer names the commit the member starts from
- [0008-start-installs-from-the-lockfile](0008-start-installs-from-the-lockfile.md) — a draft: the background start installs a member's packages from the lockfile, in locked mode, once the start has succeeded
- [0007-head-chef-no-cold-wake](0007-head-chef-no-cold-wake.md) — a draft: the lead messages a member idle over an hour only to wake it on purpose; the Brigade send hook refuses any other send, and the lead starts a fresh session from the record
- [0006-brigade-quiet-members](0006-brigade-quiet-members.md) — a draft: the Brigade mod notes a member that goes idle or stops with no report, so the lead subscribes to no idle notice
- [0005-eagle-eye-clef-audit](0005-eagle-eye-clef-audit.md) — a draft: the eagle-eye audit gains an opt-in local Clef route, at no charge and with nothing sent off the machine
- [0004-tests-faster](0004-tests-faster.md) — a draft: the test suite starts fewer processes, copies less and waits on states instead of fixed sleeps, with no shipped file changed
- [0003-incantation-retire-voicebox-and-kokoro](0003-incantation-retire-voicebox-and-kokoro.md) — a draft: retires Voicebox and Kokoro so Parakeet hears and Phonon speaks on one uv-required local runtime
- [0002-incantation-go-on-and-quote](0002-incantation-go-on-and-quote.md) — a draft: an easily undone act is said back and done with no yes, a head chef files a private issue the same way, and spoken lines show as block quotes
- [0001-incantation-from-the-prototype](0001-incantation-from-the-prototype.md) — a draft: the incantation skill gains the local sherpa engine, the echo stack, the relay and a clear spoken yes
- [groundtrack](groundtrack.md) — the skill that draws a plan or a piece of work as a call graph with traces
