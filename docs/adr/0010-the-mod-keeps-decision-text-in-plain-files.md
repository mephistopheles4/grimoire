# The Brigade mod keeps decision text in plain files

Built in 0.81.0 (spec 402).

A lead logs each decision it takes or relays through the tool `log_decision`. In Claude
Code the Brigade mod writes them as plain JSON in the plugin's data folder:

- **The log,** `brigade/decisions/<session id>.json`: the lead's own entries.
- **The marks,** `brigade/marks/<session id>.json`: what the owner marked read or flagged
  on that lead's page.
- **The archive,** `brigade/archive/<session id>.<n>.json`: entries a full log moved out
  ([ADR 0046](0046-a-full-decision-log-archives-and-never-drops-the-level.md)).

A lead in the Antigravity or the Codex app has the same three kinds of file, kept by the
Brigade service in a folder of its own for each lead.

The Decisions tab draws only the current lead's own log
([ADR 0017](0017-the-decisions-tab-draws-only-the-current-leads-log.md)).

## Why

The owner needs a place to review what a lead decided on its own, mark each decision read,
and come back to one. The log belongs next to the roster, where the owner already looks,
and it has to survive a restart, which a session's memory does not.

## What holds

- **Decision text stays off the roster.** No session id, and no question, decision or note
  text, goes on a card or a to-do. A to-do may carry what the head-chef contract's "A to-do
  it writes" allows: the act, the work, a card's title, a count, a decision id as a
  reference and, for a carried decision, its title in a fixed character set.
- **Decision text reaches a file only through `log_decision`,** which sets each entry's id,
  time and level itself. It refuses a field over its length limit, and takes out control and
  hidden characters, direction-changing ones included, and says so. Nothing in the code
  looks for a secret, a path or a personal detail: the head-chef skill keeps those out.
- **The path rule.** Each file is written only where the roster's path rule allows, one
  folder past `brigade`. The rule follows a link and judges where it leads. An existing file
  is overwritten only when it passes the strict check of its own kind.
- **The tool needs no view.** It works once the mod has offered it to this session since the
  mod last loaded ([ADR 0019](0019-the-brigade-mod-holds-no-idle-rule.md)). It refuses a
  subagent, and a call that the owner's rules deny or ask about, or that an organisation's
  ceiling holds below allow.
- **Caps.** A log holds 500 entries and 256 KiB, a marks file 2,000 marks and 256 KiB, and
  each part of the archive 2,000 entries and 1 MiB. Past its cap a log first drops Lead and
  Relayed entries the owner has read and not flagged. Then it moves its oldest other Lead
  and Relayed entries to the archive. It refuses an entry only when nothing is left but open
  waits, their answers and the level's own entries (Owner, Pane and alarm).

## What it costs

**Decision text sits at rest, unencrypted.** Other plugins and any process running as the
owner can read it, and the files outlast transcript cleanup. The owner
accepts this (q9 A on issue 402). [The Brigade page](../security/brigade.md#row-15) and
`SECURITY.md` say what the files reveal and what accumulates.

**The files accumulate.** The mod never removes a log or a marks file, and there is one of
each per session id. The owner can delete the `brigade/decisions/`, `brigade/marks/` and
`brigade/archive/` folders by hand.

**Anything that can write the data folder can plant an entry or a mark.** The page
doesn't show when the log was edited by something else; the pane, which GRIM-678 removed, did.
The owner accepted what was left of this risk while it did (q19 A on issue 402), and takes the
rest by approving GRIM-678's pull request.

## What was not chosen

- **The plugin store.** It has no path rule and no size rule, and its place on disk is not
  known.
- **Comments on the GitHub issue.** The repository is public, so a decision's text would be
  published.
- **Encrypting the files.** A key kept beside them reaches the same readers (S8 of spec
  402).

## How this was decided

- **2026-10-26.** The owner chose the mod's own files on issue 402 (q1 A), and accepted the
  two risks above (q9 A and q19 A). On 2026-10-25 a lead had kept such a log as a private
  web page beside the pane.
- **Later changes.** Issue 486 ended the refusal of text shaped like an id, a key, an email
  address or a home path. Issue 630 has the tool take out control and hidden characters,
  where it refused them. Issue 430 let the tool work with the pane closed. Issue 580 widened
  what a to-do may carry. Spec 0036 added the archive. ADR 0017 ended the reading of other
  sessions' logs. GRIM-44 took out the lead hand-off file, and GRIM-77 let the path rule
  follow links.
- **2026-12-23.** GRIM-613 rewrote the page to what holds, and added the files the service
  keeps for a lead in another app.
- **2026-12-25.** GRIM-678 took the Brigade pane out. The page doesn't show when the log was
  edited by something else, as the pane did.
