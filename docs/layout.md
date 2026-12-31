# Layout

## Four directories are called `scripts/`

`scripts/` at the repository root holds this repository's own checks — the one
command, the site build, and the table that says which renderer owns which
artifact — and the scripts that draw the skill READMEs' sheets, with what they share
in `scripts/lib/vellum-sheet.mts` and `scripts/lib/page-sheets.mts`. `scripts/try-voice-page.mts` serves the Incantation voice page from
the checkout's own code, on a Brigade service of its own, for a live try in a browser or
Claude Desktop's Browser pane, and `scripts/try-phone-room.mts` the phone's page, to a phone at a USB cable. `scripts/claude-page-check.mts` checks what Claude Code does with a call
from a page in the chat, and `scripts/make-lead-check.mts` what it does with a command that the mod runs. `skills/groundtrack/scripts/` holds that skill's renderer and the one
module it inlines into the page. `skills/contract/scripts/` holds the contract
skill's interview script, the one module it shares with the hiring page,
the kinds table both read, and its non-CLI `page.mjs` builder shared with the
Brigade MCP skill-page host (`skills/eagle-eye/lib/page.mjs` and
`skills/groundtrack/scripts/page.mjs` do the same). `skills/incantation/scripts/` holds
that skill's scripts. The path says which.

## `docs/decisions/`

`docs/decisions/` holds kept eagle-eye box files. A box is a working surface, so most stay in scratch.

## `docs/spec/<part>/`

Each part has four numbered documents. `01-philosophy.md` gives its purpose,
`02-design-patterns.md` explains the patterns it repeats, `03-modules.md` maps
its modules and boundaries, and `04-claims.md` lists behaviours people rely on.
The [spec index](spec/README.md) lists the parts.
