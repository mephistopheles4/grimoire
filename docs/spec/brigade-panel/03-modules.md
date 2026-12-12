# Brigade panel modules

The [panel design](../../../brigade/panel/DESIGN.md) owns the UI. The
[head-chef contract](../../../skills/head-chef/references/CONTRACT.md) owns
what the lead does with the tools. The code defines runtime behaviour.

## Ownership

| Module | Files | Owns and leaves to others |
| --- | --- | --- |
| Shared view | [`view-model.mjs`](../../../brigade/view-model.mjs), [`view-shape.mjs`](../../../brigade/view-shape.mjs), [`panel/assemble.ts`](../../../brigade/panel/assemble.ts) | Which cards show, their groups, words and the level's words, for every surface, with `cardLook` giving a card's final word and group; and the snapshot's shape, caps and `checkView` in `view-shape.mjs`. Imports nothing and draws nothing. |
| Panel page | [`brigade/panel/`](../../../brigade/panel/): `template.html`, `panel.js`, `draw.js`, `bridge.js`, `browser.js`, `browser.html`, `panel.css` | Draws one lead's snapshot, asked for every 2.5 seconds until the held call is built (GRIM-438), and sends the owner's presses. Loads nothing but its own script and style, and asks the service for everything. |
| Panel in the service | [`panel.ts`](../../../brigade/service/panel.ts), [`panel-view.ts`](../../../brigade/service/panel-view.ts), [`snapshot.ts`](../../../brigade/service/snapshot.ts), [`panel-tools.ts`](../../../brigade/service/panel-tools.ts), [`leads.ts`](../../../brigade/service/leads.ts) | Serves the page to a lead whose app can show it, keeps each app lead's roster, log, marks and level by conversation, and builds each lead's snapshot for the page, with no path, connection or session link. Leaves member rules to the service. |
| Browser panel | [`seats.ts`](../../../brigade/service/seats.ts), [`browser-panel.ts`](../../../brigade/browser-panel.ts), the service's [web transport](../../../brigade/service/web.ts) | Lists the live leads to a signed-in browser page, takes a Claude Code lead's presses to that lead's mod, and holds that lead's state while a page is open on it (until GRIM-439). A browser press acts as the owner for the chosen lead's members alone, Allow included. |
| Pull requests and wakes | [`pulls.ts`](../../../brigade/service/pulls.ts), [`wakes.ts`](../../../brigade/service/wakes.ts) | Asks `gh` about the pull requests on the rosters of leads whose panels are looked at. Puts a `[brigade]` wake note that `status` can verify in an idle Antigravity or Codex lead's queue, with state in memory alone. |
| Lead relay | [`lead-relay.ts`](../../../brigade/lead-relay.ts) | Holds a Claude Code lead's queue call, puts each entry into the chat as a prompt between turns or on the next tool result while the lead works, and acknowledges it. Carries the mod's own notes too. Leaves what an entry says to the service. |
| Usage | [`usage.ts`](../../../brigade/service/usage.ts), [`writer.ts`](../../../brigade/writer.ts), [`recorded-stats.ts`](../../../brigade/recorded-stats.ts) | Writes and reads the account's plan limits and each member's figures for the plan usage line. Names no costly breakdown. |
| Mod and pane | [`register.tsx`](../../../brigade/register.tsx), [`view.ts`](../../../brigade/view.ts), [`footer-levels.tsx`](../../../brigade/footer-levels.tsx), [`command-hint.ts`](../../../brigade/command-hint.ts), [`messages.ts`](../../../brigade/messages.ts), [`quick.ts`](../../../brigade/quick.ts) | Keeps a Claude Code lead's state, gives it to an open browser page, and draws the pane from its own reads (until GRIM-442, GRIM-443 and GRIM-444). Registers `/brigade`, the lead's tools (`set_roster`, `log_decision`, `read_autonomy`, `start_background_session`, `stop_background_session`) and the pane, and draws the cards, the slider and the tabs in Claude Code. |
| Decision log | [`decisions.ts`](../../../brigade/decisions.ts) | Appends entries with ids, times and levels the mod sets, keeps marks and the archive, and picks what the tab draws for this session alone. |
| Roster and member records | [`roster.ts`](../../../brigade/roster.ts), [`dispatch.ts`](../../../brigade/dispatch.ts) | Checks the roster file and the service's dispatch records by shape and size, and gives a member with no card a card while it lives and a day after. Builds no command or path from their text. |
| Watches | [`quiet.ts`](../../../brigade/quiet.ts), [`prs.ts`](../../../brigade/prs.ts), [`reminder.ts`](../../../brigade/reminder.ts) | Note quiet members, moved pull requests and an unsent roster update to the lead, once each, from module memory. |
| Lead-tool rules | [`start.ts`](../../../brigade/start.ts), [`start-run.ts`](../../../brigade/start-run.ts), [`send.ts`](../../../brigade/send.ts), [`stop.ts`](../../../brigade/stop.ts) | Check the lead's background start, send and stop before they reach the service or the harness, such as a twin name or a cold member. Build the start prompt, which names the lead by its Brigade id; the service takes the prompt and the member code tools from `start.ts`. |
| Owner's waits and keys | [`owner-waits.ts`](../../../brigade/owner-waits.ts), [`pane-key.ts`](../../../brigade/pane-key.ts), [`warning.tsx`](../../../brigade/warning.tsx), [`warning-text.ts`](../../../brigade/warning-text.ts) | Draw the owner's list under "Waiting on you", sign the pane's presses, and show the permission warning until the owner acknowledges its current wording. |

Incantation's files in `brigade/` (`voice-page.ts`, `voice-relay.ts`,
`mic-*`, `phone-*` and `brigade/voice/`) belong to
[`incantation`](../incantation/03-modules.md). The page's mic line calls into
them.

## Boundaries

| Boundary | What crosses and who can use it | Security record |
| --- | --- | --- |
| Mod and Claude Code | The mod's tools, hooks and pane in the lead's own session. A subagent's call of `log_decision` is refused. | [Summary, part 1](../../security/brigade.md#summary-part-1-the-mods-calls-and-their-bounds) · [Text into a session](../../security/threat-model.md#text-into-a-session) |
| Mod and service | MCP calls over the shim: the pane's key and signed presses, the owner's list, dispatch records and member messages to read. | [The Brigade service](../../security/brigade.md#the-brigade-service) |
| Mod and the data folder | The roster, decision logs, marks, archive, level record and usage summary, as plain files in the plugin's data folder. | [Summary, part 3](../../security/brigade.md#summary-part-3-where-the-head-chefs-data-lives) · [Row 15](../../security/brigade.md#row-15-the-engine-calls-behind-its-write-and-its-tool-call) |
| App page and service | The app renders the page; the page calls the service's panel tools. The model may call them as the lead, but not to allow, answer an entry on the owner's list or set the level. | [The Brigade panel](../../security/brigade.md#the-brigade-panel) · [The panel in Codex](../../security/brigade.md#the-panel-in-codex) |
| Browser page and service | One page on `127.0.0.1`, signed in by a one-time link, showing live leads and taking presses, Allow included. | [The Brigade panel in a browser](../../security/brigade.md#the-brigade-panel-in-a-browser) · [A request to the local web server](../../security/threat-model.md#a-request-to-the-local-web-server) |
| Panel and `gh` | Fixed read-only `gh` runs for the pull requests on a lead's roster. | [What leaves the machine](../../security/brigade.md#what-leaves-the-machine) · [Data off the machine](../../security/threat-model.md#data-off-the-machine) |
| Panel and the lead's chat | The page's `ui/message` in Antigravity, and in Codex after the owner's sentence; the mod's prompt or tool-result context in Claude Code. Each entry is marked as data. | [The Brigade panel](../../security/brigade.md#the-brigade-panel) · [Text into a session](../../security/threat-model.md#text-into-a-session) |
| Pane and the lead | The lead reads the level through `read_autonomy`, and has no `view` of the snapshot yet (GRIM-440); AGENTS.md requires a change that adds pane data to say whether the lead can read it. | [Brigade pane and head chef](../../../AGENTS.md#the-brigade-pane-and-the-head-chef) |
| Panel and `brigade-service` | The panel modules run in the service process and use its member rules, owner's list, pane keys and web transport. | [`brigade-service` modules](../brigade-service/03-modules.md) |
