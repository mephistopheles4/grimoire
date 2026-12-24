# Decision records

An ADR here says only what holds now. A number cited somewhere with no page here was
replaced: find it under [Deleted](#deleted). This page lists no current ADRs; each file's
name says what it decides.

Agents read what they find. One handed an old page first, or only part of it, follows a
decision that no longer holds, so an old page is edited or deleted, never marked. Git
keeps the history.

## When a decision changes

Some older pages are not rewritten yet and carry a line such as "Superseded in part" or
"Amended by". Where two pages disagree, the higher number holds, unless the lower one has
a later dated line on that point. This section wins over any skill that says to keep old
ADRs or mark them superseded.

- **Part of it changes:** edit the ADR so it says only what holds now, in the pull request
  that makes the change. Fold in any older "Superseded in part" or "Amended" line. Add a
  dated line on what changed and why to its "How this was decided" (add the section if it
  has none).
- **It is replaced or reversed,** in this order, in one pull request:
  1. Write the new ADR, with a line on what was dropped and why.
  2. Read the old ADR whole and search the repository for its number. Move anything in it
     that still holds (a reason, a control, an accepted risk) into a current page.
  3. Have someone who didn't write the change compare the old page with its new home.
  4. Point each link to it at the new ADR, or make it plain text. In a dated log, point it
     at the file on GitHub at a commit that has it.
  5. Delete the old file and add its row to the [Deleted list](#deleted): number, old
     title, what replaced it and the date. The row never says what the page decided.
- **Numbers are never reused.** A new ADR takes the next number after the highest file and
  the highest row in the Deleted list. Look at the open pull requests too: one may hold
  that number.
- **The check** is `tests/adr.test.mjs`. It fails on an ADR that carries such a line, a
  relative link to an ADR that isn't there, a number used twice, and a number with neither
  a file nor a row. Two pages share 0023, and both stay. Pages that still carry such a
  line are in its `TO_REWRITE` list, by the item that rewrites them. Take a page off when
  you rewrite it, and never add one.

## Deleted

These ADRs hold nothing now: follow the page named beside each. Read an old one, or bring its file back, with:

```text
git log -p --diff-filter=D -- 'docs/adr/<number>-*'
git checkout <deleting commit>^ -- 'docs/adr/<number>-*'
```

The first command prints the deleting commit and the page's text.

| Number | Old title | Replaced by | Deleted |
| --- | --- | --- | --- |
| 0008 | The Brigade mod is no longer idle by default | [0019](0019-the-brigade-mod-holds-no-idle-rule.md) | 2026-12-23 |
| 0011 | The Decisions tab draws one lead's log | [0017](0017-the-decisions-tab-draws-only-the-current-leads-log.md) | 2026-12-23 |
| 0012 | The cleanup gate keeps its window in module memory, and fails closed | [0016](0016-cleanup-is-the-owners-yes-in-chat.md) | 2026-12-23 |
| 0013 | A member knows its lead by name | [0040](0040-any-session-sends-to-any-live-member.md), [0051](0051-a-lead-is-whoever-names-its-brigade-id.md) | 2026-12-23 |
| 0014 | Brigade runs the pact's cleaner in the typed window | [0016](0016-cleanup-is-the-owners-yes-in-chat.md) | 2026-12-23 |
| 0015 | Brigade runs the cleaner the owner configured | [0016](0016-cleanup-is-the-owners-yes-in-chat.md) | 2026-12-23 |
| 0020 | AGENTS.md no longer says that loosening the cleaner's checks is the owner's decision | [0018](0018-the-threat-model-is-one-file-boundaries-first.md) | 2026-12-23 |
| 0022 | A skill's page may be linked to its agent, through a server on this machine | [0081](0081-skill-pages-on-brigade-mcp-and-mcp-apps.md) | 2026-12-23 |
