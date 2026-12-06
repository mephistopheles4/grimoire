# Spec: one view of a lead, drawn by the Brigade pane and the Brigade panel

Status: Draft. In force when the owner merges it.

Request: GRIM-191, a design spike whose fourth revision this is. The owner's words, relayed by the lead: "I want to keep the mod but I want the mod pane to have a browser button", then "ok let's proceed with the redesign".

Tier: Standard for S3 and S4. S5 opens the local port from a new press, so it takes the sensitive route (auth): the security pair reviews its diff.

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. Trade-offs](#s2-trade-offs)
- [S3. Ticket 1: the shared view model](#s3-ticket-1-the-shared-view-model)
  - [S3.1 The file](#s31-the-file)
  - [S3.2 What it holds](#s32-what-it-holds)
  - [S3.3 Where the two differ today, and the pick](#s33-where-the-two-differ-today-and-the-pick)
  - [S3.4 What changes in each](#s34-what-changes-in-each)
- [S4. Ticket 2: one view of the Sessions tab, two drawers](#s4-ticket-2-one-view-of-the-sessions-tab-two-drawers)
- [S5. Ticket 3: "Open in browser" in the pane](#s5-ticket-3-open-in-browser-in-the-pane)
- [S6. Claims](#s6-claims)
- [S7. Needs a human](#s7-needs-a-human)
  - [Questions for the owner](#questions-for-the-owner)
- [S8. Out of scope](#s8-out-of-scope)

<!-- /toc -->

## S1. What it is for

**Objective.** Two programs draw a lead's state. One is the Brigade pane, the mod's own drawing in Claude Desktop and the terminal (`brigade/register.tsx`, `brigade/view.ts`). The other is the Brigade panel, one page that the Antigravity app, the Codex app and a browser show (`brigade/panel/panel.js`). Each decides for itself which cards show, how they group, what they are called, when one may be dismissed and how the level is put in words. A fix lands in one and not the other: GRIM-170 built Dismiss in the pane that the panel already had, and GRIM-163 and GRIM-159 were each built twice. After this change those rules live in one file that both use, each keeping its own drawing. The pane also gets a button that opens the panel in the browser.

**Why not one drawing.** The pane cannot draw a web page. The mod draws with the engine's elements (`Box`, `Text`, `Button` and the rest), with no DOM and no frame of any kind (the plugin API's types, `.claude-plugin/types/claude-code/index.d.ts`, the desktop table). The one HTML surface in Desktop, the Browser pane, is one that a chat's model can drive, which would put the owner's presses and the lead's data within its reach (GRIM-191's revision 2 and its security round). So the rules are shared, and each keeps its drawing.

**Who it is for.** The owner, who sees the same cards, groups and words in every place, and the next session that fixes one, which fixes it once.

## S2. Trade-offs

- **Maintainability against interaction capability.** One set of rules means that where the pane and the panel differ today, one of them changes (S3.3). The side taken: one set of rules. Driver: the owner's "proceed with the redesign" on GRIM-191's direction. AGENTS.md names no business driver.
- **Two looks stay.** The panel's look is CSS (`brigade/panel/DESIGN.md`); the pane's is the engine's elements. They keep their own look. S4 shares what each draws, not how it looks.

## S3. Ticket 1: the shared view model

### S3.1 The file

`brigade/view-model.mjs`: an ES module of plain functions and constant tables, with no import, no Node and no DOM. Three places use it:

1. The mod imports it (`import { … } from './view-model.mjs'`). The engine loads a plugin file named `.mjs` as an ES module (the types file, lines 24-27). Its types are in `brigade/view-model.d.mts` beside it, which the plugin's strict validation reads (it reads no JavaScript), and its functions also carry JSDoc types for a reader of the page.
2. The service imports it (`../view-model.mjs`). Node 24 loads it as is.
3. The page gets it through `brigade/panel/assemble.ts`, which puts the file into the page's script wrapped as `const viewModel = (() => { … return { … } })();`, each `export ` dropped and every exported name returned. It goes after the adapter and `draw.js` and before `panel.js`, in both `assemblePage` and `assembleBrowserPage`. The page's policy hashes the whole script as today. `assemble.ts` refuses a file with any `import`, or an `export` in any form but `export const` and `export function` at the start of a line.

### S3.2 What it holds

| Concern | Today in the pane | Today in the panel |
| --- | --- | --- |
| The look of a status: word, glyph, kind, group | `view.ts:725-730` `STATUS` | `panel.js:80-88` `lookOf`, `:496` `ICONS` |
| Which cards show: a known status only | `view.ts:791-800` `shownLook` | `panel.js:91` `recognise`, applied at `:225` |
| The group of a card, and the three group titles | `view.ts:755-763` `groupCards`, `:812-818` `GROUP_NAMES` | `panel.js:871-892` |
| Whether a card may be dismissed, and when it comes back | `register.tsx:383-395`, `:4326`, `:4944`; `dispatch.ts:249` | `panel.js:107` `CAN_GO`, `:109` `isBack` |
| The level names and each level's one line | `decisions.ts:944` `LEVEL_NAMES`; `register.tsx:425-429` `LEVEL_LINES` | `panel.js:12` `LEVELS`; `:1130-1134` `SAYS` |
| An age, and a limit's reset | `view.ts:880` `ageText`; `view.ts:171` `resetsIn` | `panel.js:559` `age`; `:1110` |

Where dismissed cards are kept stays where it is: the pane's stores and the page's memory. The file holds the rules, not the state. So which cards are dismissed is not shared: a card dismissed in the pane still shows in the browser page, and the reverse (Q3).

### S3.3 Where the two differ today, and the pick

Each is a pick of this spec. The owner answers them (S7) before ticket 1 is built, so the tests are written once:

1. **Title of the third group.** The pane says "Done · stopped" and the panel "Done and stopped". Pick: "Done and stopped", the owner-approved design (`DESIGN.md:201`).
2. **A card of an unknown status.** The pane drops it. The panel shows it under the third group with no word. Pick: drop it, as a stored value of no known shape reads as nothing elsewhere (threat model, R7).
3. **Member states.** The panel knows `failed` and `not answering`, which the pane's table has not. Pick: the shared table has both, grouped as the panel groups them.
4. **Which cards offer Dismiss.** The pane offers it on working, done and stopped cards, and on a waiting one on Desktop only (`set-roster.test.ts:5480`). The panel offers it on idle, done, stopped and failed. Pick: a rule that takes the surface: `canDismiss(word, surface)`, with `surface` one of `desktop`, `terminal` and `panel`. `desktop`: working, idle, done and stopped. `terminal`: working, done and stopped. `panel`: idle, done, stopped and failed. Each keeps today's set. The difference is written once, in one place, rather than kept by accident.
5. **When a dismissed card comes back.** Both bring back an idle card that stops being idle or whose `since` changed. For the rest the pane brings back a finished row whose session works again, and the panel any card that is working or idle. Pick: the pane's rule for both: a card comes back when it works again, or when it is idle with a new `since`.
6. **The level's one line.** The two wordings differ at levels 2 and 3. Pick: the panel's (`SAYS`), which names the app's own prompts as the limit at 3. This is Q1.
7. **A limit's reset.** The pane says "Resets in 2 hr 5 min" and the panel "resets in 2h". Pick: one function with a `short` form for the panel's tight row: `resetsIn(ms, { short })`.
8. **An age.** Both give the same text. The pane also refuses a time that is not a whole number or lies ahead. Pick: the pane's checks.

### S3.4 What changes in each

- **The pane:** `view.ts` and `register.tsx` take S3.2's rules from the file, and their own copies go. The drawing stays.
- **The panel:** `panel.js` takes them from `viewModel`, and its own copies go. The drawing stays.
- **The service:** `panel-view.ts` takes the level line from the file where it says a level.
- **No tool's answer changes,** and no file or atom changes its shape.

## S4. Ticket 2: one view of the Sessions tab, two drawers

**Objective.** The Sessions tab is decided once: which groups, which rows, which buttons with which keys, which words. Each surface then draws that.

1. `brigade/view-model.mjs` gains `sessionsView(input)` and `SESSION_HINTS`. It takes the surface, the rows the surface has (each its own value as `item`, with its word and group), the to-dos' done and ticked marks, the number of requests and the number of rows hidden. It gives a plain tree: the three groups in order, each with its title, count, empty hint and rows, and the number hidden. The pane takes its Sessions titles, counts, hints and hidden count from it too. A card of no known status shows nowhere and is counted nowhere, on both surfaces. It holds no closure and no style. A row of no known group is in none. Waiting on you counts the open to-dos and the requests given; the pane gives none, as its Waiting holds to-dos alone. Each surface's empty hints stay its own words, kept in one table.
   - **Stays with each surface** (built when GRIM-193 was mapped, logged on it): which cards a surface hides and where a moved card goes (the pane's stores and poll); the pane's live state text, Split, picks and meters; the panel's Stop, Take over and request rows; and the drawing. Aligning those is a product choice, open to the owner.
2. **The pane's drawer** maps that tree to `Box`, `Text`, `Button` and `Link`. A press comes back as today, by element key through `ui.press` (`register.tsx:4095`), and the pane does what the key names.
3. **The panel's drawer** maps it to its `h` elements with its classes, and binds each action key to its press. It lives in `panel.js` and is tested on the page that `assemblePage` builds, as the panel's tests do today.
4. The Sessions tab only. The PRs and Decisions tabs follow in later changes, one each, once this one stands.
5. **No press changes who may make it.** The pane's presses stay host presses on its own pane. The panel's stay as spec 0020, 0021 and 0022 have them.

## S5. Ticket 3: "Open in browser" in the pane

**Objective.** The pane has a button, **Open in browser**, that does what `/brigade browser` typed at this computer does.

1. It shows on Windows only, while the panel in a browser is built for Windows alone (spec 0021, S3.5), and only in a lead's pane. As built, both are known as the pane's "More is in /brigade browser." line knows them: the pane has read the brigade's records folder, and its path uses `\`. That is the same reach as the command, which any session with the pane can type.
2. A press is the host's `ui.press` on the mod's own pane, listed and placed, as a raise of the level needs (`register.tsx:2655`). It runs the same steps as the command: `openPane` when the pane is not placed or its reads have not started, then the service's `status` with `browser: { open }` (`register.tsx:3259-3271`). These move into one function that both call, `openInBrowser($, proof)`, which takes the proof of the owner as an argument: `{ via: 'composer' }` from the command's origin, or `{ via: 'press', placed: true }`, with `placed` from the same check the raise guard uses at `register.tsx:2655`. Any other proof opens nothing. When the open fails, as when the service is not running, the pane shows the text the command shows today in the same case, and opens nothing. The words stay under the button until the next press that counts or the pane opens again.
3. Nothing else is added. The link is in no answer, as today. The seat, the page and what a page may do are spec 0021's.
4. **The control changes.** The threat model's "The service listens only from…" and `brigade.md`'s "The mod makes no such call in a session where the command was not typed" gain the press of this button. `SECURITY.md` follows if it names the triggers.

## S6. Claims

- **C1.** `brigade/view-model.mjs` imports nothing, and `athanor run check` passes with it (or the host check, with the fallback AGENTS.md describes, named in the pull request). A test loads it in Node, and the page assembled by `assemblePage` and `assembleBrowserPage` runs its functions in the panel test.
- **C2.** `assemble.ts` refuses a shared file with an `import`, and one with an `export` in a form other than `export const` or `export function`. A test shows each refusal.
- **C3.** For each row of S3.2, one test in `tests/` gives the shared function the cases that the pane's and the panel's own tests gave their copies, with S3.3's picks as the expected answers. No copy of those rules is left in `view.ts`, `register.tsx` or `panel.js`. A search finds no definition of `STATUS`, `statusOf`, `LEVEL_LINES`, `ageText` or `resetsIn` in `view.ts` or `register.tsx`, nor of `lookOf`, `CAN_GO`, `isBack`, `LEVELS`, `SAYS`, `age` or `lasting` in `panel.js`, and no Sessions group title written out in `view.ts` or `panel.js`; the names may still be used where imported. `view.ts` keeps `GROUP_NAMES` for its pull-request and Decisions groups, taking the Sessions three from the file, and reads a reset's ISO time itself (`resetsFromIso`) before the file words it.
- **C4.** The pane's existing tests of groups, Dismiss, ages and resets pass, changed only where S3.3 changes a word or a rule, and each such change is named in the pull request.
- **C5.** A Node test checks `sessionsView`'s tree for one input on each surface: its groups in order, their titles, counts and hints, the rows in order and a row of no known group in none. A source check finds each surface calling it and the panel grouping no card itself. The pane's Sessions tests (`claude plugin test .`) and the panel's tests on the assembled page pass unchanged. Dismiss stays `canDismiss`, asked by each surface where it draws the button (C3).
- **C5a.** By hand, after ticket 1 and again after ticket 2: one lead with a working, a waiting and a done member, seen in the Desktop pane and in the browser panel, shows the same groups, titles and status words in both. The pull request says what was seen.
- **C6.** A press of **Open in browser** on a placed pane opens the page as `/brigade browser` does. A press on a pane that is hidden or not placed opens nothing. A press while the service is down shows the command's own failure text and opens nothing. The command still refuses an origin other than `composer`. Off Windows the button is not drawn.
- **C7.** The threat-model, `brigade.md` and `docs/brigade-pane.md` rows of S5.4 change in the same pull request as S5.

## S7. Needs a human

| What | Who | When |
| --- | --- | --- |
| Q1, Q2 and Q3 below | The owner | Before ticket 1 is built |
| The security pair's review of S5's diff | `adversarial-lens`, `data-lens`; the owner rules on what they find | On ticket 3's diff, before it leaves draft |
| Each merge | The owner, by approval on GitHub | Each pull request, in stack order |

**Stop and ask** when:
- a pane test (C4) needs a change that S3.3 does not name;
- the engine refuses to load `view-model.mjs`;
- the type check cannot read its JSDoc types;
- ticket 3's change needs any proof other than the two S5.2 names.

### Questions for the owner

- **Q1. The level's one line.** **A (recommended):** the panel's words in both. **B:** the pane's words in both. **C:** each keeps its own; the line stays outside the file.
- **Q2. The picks of S3.3.** Each is drafted. A "no" on one changes only its row.
- **Q3. Dismissed in one place only.** **A (recommended):** each surface keeps its own dismissed list, as today. **B:** share it, which needs a kept list the service holds and a later change of its own.

## S8. Out of scope

- The PRs and Decisions tabs' shared views, which come after S4, one change each.
- The Browser pane route of revision 2.
- The panel in a browser on macOS and Linux.
- Any change to what a level allows.
- The look of either surface.

**Rollback.** Each ticket is its own pull request, stacked: ticket 2 builds on ticket 1's file, and ticket 3 on the same stack. Revert in reverse order, 3, then 2, then 1. Reverting one puts its copies back. No stored state changes shape.
