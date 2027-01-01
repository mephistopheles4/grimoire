# Design of the Brigade panel

This is the visual design of the panel. The owner approved it on 2026-12-03, and the dials, the plan usage and their colours on 2026-12-04. It covers the page in the apps, with what Codex adds, which the owner has not approved yet: R1 to R3. The [part documents](../../../docs/spec/brigade-panel/01-philosophy.md) own behaviour and safety. Where this file and one of them differ, that document holds, except for the picks in [What the owner approved](#what-the-owner-approved).

Each rule has a letter and a number, so a review or a test can name it.

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [Overview](#overview)
- [Colors](#colors)
- [Typography](#typography)
- [Layout](#layout)
  - [The frame](#the-frame)
  - [The wide page](#the-wide-page)
- [Elevation & Depth](#elevation--depth)
- [Shapes](#shapes)
- [Components](#components)
  - [Sessions](#sessions)
  - [The dial and the figures](#the-dial-and-the-figures)
  - [A permission request](#a-permission-request)
  - [Ask lead, Merge and Clean up](#ask-lead-merge-and-clean-up)
  - [Decisions](#decisions)
  - [Pull requests](#pull-requests)
  - [The Autonomy control](#the-autonomy-control)
  - [The mic line](#the-mic-line)
  - [The plan usage](#the-plan-usage)
  - [The lead picker](#the-lead-picker)
  - [In the chat](#in-the-chat)
  - [In a browser](#in-a-browser)
  - [Errors, waiting and old data](#errors-waiting-and-old-data)
  - [Keyboard, screen readers and movement](#keyboard-screen-readers-and-movement)
  - [What it wrote](#what-it-wrote)
  - [A member's chat](#a-members-chat)
- [Do's and Don'ts](#dos-and-donts)
- [What the data cannot show](#what-the-data-cannot-show)
- [Where the safety rules are](#where-the-safety-rules-are)
- [What the owner approved](#what-the-owner-approved)

<!-- END doctoc -->

## Overview

The owner keeps this panel open beside a chat, at about 360 pixels wide, and looks at it between other things. The look answers one question first: **does anything wait for me?** The answer is at the top of the first view and in the numbers on the tabs. Everything else is quieter.

It should feel like a part of the app. It uses the app's own font and colours, flat surfaces, thin lines, and no decoration.

When a session asks for permission, the panel draws what it asks for, and **Allow once** stands under the text it drew. There is no small scrolling box inside the card. The owner may allow at once: nothing makes them read a long input first.

## Colors

K1. **Blue means "waits for you", and nothing else.** It is on permission requests, the boxes of to-dos, the counts beside `Waiting on you` and `To review`, and the numbers on tabs. A count of 0 is `soft`. The focus ring is the one other thing that uses `you-line`.

K2. **Amber** is Turbo, a flag from the lead, a warning, and a context or a limit that is at least 90% used. **Red** is a failed or silent session, a stop, a damaged file, a hidden character, and a closed pull request. **Green** is done, an open pull request and an approval. A review that asks for changes is **amber** (GRIM-415). Colour never carries a meaning alone: an icon or a word always says the same.

K3. **The main button is solid and neutral**, never blue. Each decision has at most one solid button.

K4. **The panel uses the app's colours as a full set or not at all.** The app may send any part of the standard MCP Apps variables. The panel uses its own colours from the top of [DESIGN.md](../DESIGN.md) unless the app sent all 17 of these. An 18th, `--color-text-success`, is used for `good` when the set is on and the app sent it too.

| Panel | App variable |
| --- | --- |
| `ground`, `raised` | `--color-background-primary`, `--color-background-secondary`. In Claude, `ground` is `--color-background-tertiary` when the app sent it (K4a) |
| `text`, `soft` | `--color-text-primary`, `--color-text-secondary` |
| `edge`, `line` | `--color-border-primary`, `--color-border-secondary` |
| `solid`, `on-solid` | `--color-background-inverse`, `--color-text-inverse` |
| `you`, `you-bg`, `you-line` | `--color-text-info`, `--color-background-info`, `--color-border-info` |
| `warn`, `warn-bg`, `warn-line` | `--color-text-warning`, `--color-background-warning`, `--color-border-warning` |
| `bad`, `bad-bg`, `bad-line` | `--color-text-danger`, `--color-background-danger`, `--color-border-danger` |

K4a. **In Claude the ground is the app's third background** (GRIM-799). In its dark theme the first one, `#303030`, is the colour of raised parts such as the message box, and brighter than `raised`. The third, `#151515`, is next to the app's own page, `#181818`, and `raised` stands out from it. The standard gives none of these names a meaning, so this holds for Claude alone, and without the third the ground is the first.

K5. The panel's own colour names are declared on `body`, and the app's variables are set on the root element. So an app variable cannot replace a panel colour by having the same name. When the app's set is whole, `bridge.js` points each panel colour on `body` at the app's variable, and checks the set again when the app's values change.

K5a. `picked` and `said` are mixed from `text` and `ground`, 7% and 14% of the text, so they follow an app's colours too. `picked` is the selected card, the top line of a member's chat and **Send** while it is off. `said` is the owner's messages.

K6. Light or dark follows `hostContext.theme`, through `color-scheme` on the root element. Without it, the computer's setting decides.

K7. In the panel's own colours, text has a contrast of at least 4.5 to 1, and the border of a control at least 3 to 1. `line` only separates, so it has no minimum. The app's own colours are judged by eye at the live check (S1, gate 5).

K8. Selected text, the typing caret, the scroll bar and the focus ring take panel colours too.

K9. **Each app has one colour**: violet for Claude, teal for Codex, pink for Antigravity. It is on the app's usage alone, which is its rings, its sessions' dials and an opened session's burn bars, and on no word, button or ground. The 5 hours' ring and its sign mix it with `ground`. The cache's disc is neutral (C13). Amber takes its place from 90%.

K10. **The icon of a pull request has the colour of its state**: `pr-open` green, `pr-merged` purple, `soft` grey for a draft, `bad` red for a closed one. Each state also has its own shape, and the link's name says the state to a screen reader. The chip of several and a stack's sign have the state of the set: open while any of them is, else a draft, merged or closed (GRIM-758). An app sends no colours for K9 and K10, so the panel keeps its own, also beside a full set of the app's.

## Typography

T1. The font is the app's `--font-sans` when it sent one, else the system font. Input of a request and fixed lines that go to the lead use `--font-mono`, else a system mono font. The panel takes no sizes from the app, because a narrow pane needs its own.

T2. Six styles only, as at the top of [DESIGN.md](../DESIGN.md): 13 px for text, 12 px for small facts, 14 px for a group heading, 15 px for a decision's question, 17 px for a view's title from 1300 px, and 12 px mono. Weight 600 marks a heading, a session's name and an unread decision. Weight 500 marks a button.

T3. Numbers use figures of equal width, so ages and counts do not move when they change.

T4. Text wraps. Only three things may be cut short, all at two lines: a session's `work` line, a row in History and a chat's title. The first two show in full when opened. A title does in its own app. A permission request, a fixed line to the lead and a lead's short id are never cut short.

T5. Ages are short: `now`, `4m`, `3h`, `2d`. On a list of chats, which stands alone, they are words: `just now`, `12 min ago` (L2). A decision from today shows its time, such as `13:28`. An older one shows the date and time.

## Layout

### The frame

F1. From top to bottom: the header, the view, the foot. The header and the foot stay in sight while the view scrolls. The page itself scrolls, and no part inside it scrolls on its own, except the plans when an opened one makes them higher than 38% of the pane, a message box over 120 px, and a member's chat from 900 px (W1a).

F2. The header holds, in this order: the lead bar ([fallback mode](#the-lead-picker) only), warnings and notices that concern the whole panel, and the tabs. Below 900 px the tabs are not there while a chat is open.

F3. The tabs are **Sessions**, **Decisions**, **Pull requests**, and the panel opens on Sessions. A number on a tab counts what the owner can act on:

| Tab | Number |
| --- | --- |
| Sessions | waiting requests, plus to-dos that are neither ticked nor done |
| Decisions | `counts.toReviewInAll`, which a search does not change |
| Pull requests | never a number |

A decision that the lead flagged is in no number, because it holds nothing up: the lead acts on its pick. It stands under `Flagged to revisit`, whose heading shows the count.

F4. The foot holds the [mic line](#the-mic-line) and the [plan usage](#the-plan-usage), when there is one, and the [Autonomy control](#the-autonomy-control), always, open or closed to one line (A9). Below 900 px the plan usage gives its place to an open goal box. When the pane is under 420 px high, the foot drops the explanation of the level that is set, but never the control, the goal at Turbo while the control is open, the words in the goal box or a warning.

F5. Spacing is in steps of 4 px. The sides are 12 px. A group's heading has 20 px over it and 4 px under it. A row has 8 px above and below, and 12 px from 900 px. Text buttons, folds and the plans line up with the text around them. A to-do's ring stands in the middle of the dial's column, so all text in Sessions starts at one place. A thin line separates rows, and a row has no box, but for the selected card (C8a). Only a permission request is a card.

F5a. A sign beside words, a to-do's ring, a decision's arrow or box, a pull request's mark, a fold's arrow or a warning, stands on the middle of its first line, one line or wrapped, at any width and any text size, in the font the host gives (GRIM-574). That middle is the text's baseline less 0.35 of its x-height and 0.15 of its capital height, where a line of mixed letters has the middle of its ink. A sign beside a figure alone, such as a pull request's number or a count of reviews, stays centred on its pill.

F6. Buttons are at least 28 px high and small text buttons 24 px. When `deviceCapabilities.touch` is true, both are 44 px.

F7. The narrowest width that must work is 300 px. Nothing scrolls sideways. At under 340 px the rings are smaller.

F7a. **The scroll bar always shows**, so nothing that opens or closes moves the panel to the side (GRIM-586). It is the browser's own thin bar, in `edge` on a faint track, `light-dark(#eef1ef, #1f2423)`, on the page and on the wide page's chat. Opened plans and the message box have no track. The message box keeps the bar's space free, and the bar of the opened plans stands in their right margin (F7b). In the chat, where the page is as high as what is in it, it has no bar. A system that lays its bars over the page, as a phone does, keeps doing so.

F7b. **The opened plans have the same space on both sides**, 12 px, and one width, whether they scroll or not (GRIM-720). Their scroll bar stands in the space on the right.

F8. When something opens inside a row (a question, details, a confirmation), the panel scrolls just enough that its buttons stand above the foot.

### The wide page

The owner wants to open this panel in a browser after this stack. Nothing for that is built now. The same parts and the same order in the page serve both, and only the style sheet differs. A wide side pane gets these layouts too.

W1. **From 900 px:** two columns. Sessions is always at the left. Decisions or Pull requests is at the right, chosen by the tabs. The sides are 24 px and the columns are 32 px apart. The title of Sessions stands on the tabs' line, with the number that waits on the owner, so both columns start on one line. If the owner was on Sessions when the page grew, the right column shows Decisions.

W1a. **A member's chat from 900 px:** Sessions stays at the left, and the chat takes the rest of the page at the right, in place of Decisions and Pull requests: 5 to 6 below 1300 px, 5 to 10 from there. Its column runs from the tabs' line to the foot, with a hairline at its left edge, and it scrolls on its own. Its line, its messages and its box share one left edge, 16 px from the hairline, and one right edge, 24 px from the page's. They are at most 720 px wide, in the middle of a wider column. A tab press or Close ends the chat.

W2. **From 1300 px:** three columns, Sessions, Decisions, Pull requests, in widths of 5 to 6 to 4. The tabs go away, and each column has its title. The page is at most 1680 px wide, in the middle.

W3. The foot runs across the page in one row: the label, the control at 330 px, and the explanation. The goal box opens under the control and is at most 640 px wide. The plans stand at the left, the opened ones first and beside each other, at most 336 px wide, and they go on in a second row when they do not fit.

W4. Reading text is at most 68 characters wide, but for a member's messages, which fill the chat's column (M3).

W5. The columns scroll together with the page.

## Elevation & Depth

Flat. There are no shadows, no blur and no gradients. `raised` marks a short question the panel asks. The header and the foot stand on `ground` with one thin line.

## Shapes

Controls and cards have corners of 6 px, or the app's `--border-radius-md` when it sent one. A selected card and **Send** have 8 px, and the message box and the owner's messages 12 px, with 4 px at the bottom right of a message. A box inside a card has 2 px less. A badge is round. Icons are 16 px line drawings with a 1.5 px line, built as SVG elements in the script, because the page's rules allow no images and no icon font.

A session card in the browser panel is the title across the card, with its age; under it the work and the state and harness at the left, and the PR pill, or the chip of several, at their right, centred on them (GRIM-417). When the card's text column is under 280 px, the pill drops under the state and harness, at the left, so it never narrows the text. A card with no pull request leaves the right empty. Every mark on a card is one of the panel's SVG icons, never a text glyph.

Every box a person chooses or ticks with is one shape, a round box (GRIM-417): a 1.5 px ring that fills with ink and shows a tick in the ground's colour once chosen. A to-do's ring is the owner's blue, and an off one is dashed. Only the size follows the place: 20 px in a row, 24 px on touch, and the ring's 32 px where it takes a card's dial (C11). The pane draws the same idea as text, `○` that turns into `✓` in ink, on a to-do and a Flagged row alike; a card's mark keeps its state's colour, since it is the state's dot.

## Components

### Sessions

C1. Three groups: **Waiting on you**, **Working and idle**, and **Done and stopped**. The second's title says its count holds idle sessions beside working ones (GRIM-292). Its working sessions come first, then the idle, failed and not answering ones, each part in the roster's order. When it holds both kinds, its count adds how many work: `5 · 3 working` (GRIM-530). One that waits for a permission doesn't count as working. Failed ones are counted too: `7 · 2 working · 1 failed`. The last is folded at first, and the fold shows its count.

C2. **Waiting on you** always shows, but for a lead with no session and nothing in the group (C12). Requests come first, the oldest at the top, then to-dos in the lead's order. A new request goes under the requests already there. A session that asks to rejoin stands after the requests and the owner's list, in the request's look: its facts, what is unverified about them, and **Admit** and **Refuse**. Empty: `Nothing. Permissions and to-dos show here.`

C3. A **to-do** is a round box, the text, the session's name and the link's label. It is a link only when the data has a `url`.

C4. A ticked to-do stays for 30 seconds with its text struck through and `Goes in 18 seconds. Clear the box to keep it.` The panel counts from `tickedAt`. After that the to-do leaves, and it cannot come back from the panel. A to-do with `isDone` is not drawn.

C5. A **session row** has, from left to right: its [dial](#the-dial-and-the-figures), whose ring is empty when the session has no figures, with its status sign inside; the title, the work in up to two lines, and a line of small facts; and the age. The title and the work stand beside the dial and the facts under them, on a phone too, where the title's press area reaches 44 px down without moving them (GRIM-790). The small facts are the status words, the program it runs in (`harness`), the PR, and those of C15. No button stands at the right.

| Data | Icon | Words |
| --- | --- | --- |
| `word` working | a pulse line | `working` |
| `word` idle | a moon | `idle` |
| `word` idle, with `waitsOn` | an hourglass, in the colours of the moon | `waiting on its run` or `waiting on CI`, in place of the `word` |
| `word` done | a tick, green outside a dial | `done` |
| `word` stopped | a square | `stopped` |
| `member.state` waiting | an hourglass | `waits for a permission`, in place of the `word` |
| `member.state` starting | as its `word` | adds `starting` |
| `word` working or idle, `member.state` failed or not answering | a `!`, red; for a failed one it is the **Dismiss** button of C10a | `failed` or `not answering`, in place of the `word` |
| `word` working or idle, `member.state` done or stopped | that of the state | the state, in place of the `word` |
| `member.state` in terminal | a terminal window | `in your terminal`, in place of the `word` |
| `waitsOnLead` | as its `word` | adds `waits on the lead` |
| a live member with `leadGone` | as its `word` | adds `lost its lead`, in the warning colour, because what it waits for does not show |
| a live member whose settings line says `(started on` | as its `word` | adds `check its model and effort`, in the warning colour: a resume did not put it back on what it started on, or that was not kept |

The lead writes the card and the service writes the member's state, so the two can differ for a while:

- A card that the lead marked done or stopped keeps that word and its icon, whatever its member does. Done is about the work, and a program that ends after it changes nothing.
- A card marked working or idle whose member is done or stopped moves to `Done and stopped`.
- A failed session stays under **Working** until the owner dismisses it, because a folded group would hide it. This also holds for a failed session that the lead wrote no card for, whatever its `word` and `group`.

The acts in C8 follow what is drawn. The quick action is always the one in the data.

C6. A card with no `word` has a status the service does not know, and it is not drawn. A card is known by its title and, when it has one, its `member.id`. Two cards can share a title, for example a failed session and the one that replaced it. A card that gains or loses its member stays the same card, as long as no other has its title.

C7. The PR is a small icon of its state (K10) and `#212`. It is a link when `pullRequests` has a row with the same `cardTitle` and number and a `url`. Otherwise it is plain text.

C8. Pressing a title, or the dial beside it, **opens** the row: the whole work text, the figures of C16, the settings, the model where the card names no settings or has no member, the session's last report, the repository, the issue, and the acts that fit, in this order:

| The session | Act |
| --- | --- |
| has a member, and its chat is not open beside the list | **Chat** (C17) |
| has a `quickAction` in the data | **Ask lead**, **Merge** or **Clean up** (Q1) |
| has a member with `open` in its `acts` | **Open in Codex** (C9a) |
| has `canOpen`, and no such member | **Open in Claude** (C9a) |
| has a member with `terminal` in its `acts` | **Open in terminal** (C9b) |
| has a member with `take_back` in its `acts`: the owner has it in a terminal | **Take back** (C9c) |
| has a member with `take_over` in its `acts`: it is live and its lead is gone | **Take over**, with `This session lost its lead when the app or the service restarted. What it waits for shows once you take it over.` |
| has a member with `stop` in its `acts`: it is live and has a lead | **Stop** |
| is drawn as idle, done, stopped or failed | **Dismiss** |

C8a. **A selected card has one look** on every screen: the `picked` fill, a 1 px `edge` line inside its border and corners of 8 px. The fill reaches 8 px past the text at each side, so the text does not move, and the hairlines above and below it go. With no chat beside the list, each opened card has it. With one, the card of that chat has it and other opened cards do not. A card ticked with **Select** always has it. Two that touch stand 4 px apart.

C9. **Stop** asks in the row: `Stop berth-planner? It ends at once, even in the middle of a step.` with **Stop it** and **Cancel**. When the service has stopped it, the row moves to `Done and stopped`, or leaves the list when the lead wrote no card for it, and the place it left shows `Stopped berth-planner.` for 10 seconds. **Take over** needs one press.

C9a. **Open in Claude** opens the session of a Claude Code lead's card in the Claude app, on one press, and says `Opening berth-planner in Claude.` for 10 seconds. **Open in Codex** opens the member's chat in the app of its harness, on one press, and says `Opening berth-planner in Codex.` for 10 seconds. The app's name is the member's `harness`. A line above the buttons says what the owner can do there. For a live member: `In Codex you can read along. Branch chat there starts a second chat that works in the same folder.` For an ended one: `In Codex you can write in this chat again. It then works in the same folder, and Brigade does not see it.`

C9b. **Open in terminal** opens the member's session in a terminal window on the computer that runs Brigade. A member at work is asked about in the row first: `Open berth-planner in a terminal? It is in the middle of work, and this cuts its turn off.`, and for one that waits for a permission also `Its permission request is withdrawn.`, with **Open it** and **Cancel**. An idle or ended one opens on one press. Then the row says `Opening a terminal window on the computer that runs Brigade.` until the service answers. When no window came, the service's words and the command to paste stand in the row, with **Copy**, for the 10 minutes its ticket is good or until a window has opened.

C9c. While the owner has a member in a terminal, its card stands in Working and idle, says `in your terminal`, and counts its age from then. Opened, it says `You have it open in a terminal. Close it there, or press Take back. If you start another conversation in that window, Brigade takes back this one. It keeps a model or effort that you pick there. In Claude Code and Antigravity, the pick counts after one message.` **Take back** asks in the row: `Take berth-planner back? This ends the program in its terminal, in the middle of a turn too.`, with **Take it back** and **Cancel**. The card has no Stop, Take over, Open in Codex or Dismiss then.

C10. **Dismiss** hides a card in this panel only. It tells nobody, deletes nothing and stops no session. It also hides the card's row in Pull requests. A dismissed idle card comes back when it is no longer idle or its `since` changes. A dismissed done, stopped or failed card comes back when it is drawn as working or idle. Any dismissed card comes back when its member goes into the owner's terminal. `Show 2 dismissed`, under the last group, brings all of them back, and so does opening the panel again.

C10a. **A failed row dismisses on one press.** Its `!` is a button named `Dismiss berth-planner`. Under the pointer or the focus, and always on a touch screen, a cross stands in its place; the word `failed` still says the state. A press on it dismisses that row alone. A session that is `not answering` may come back, so its `!` stays a sign.

C10b. **Undo.** After any dismiss, the place the rows left shows `Dismissed berth-planner.` or `Dismissed 2 sessions.` with **Undo**, for 8 seconds, and the focus goes to **Undo**. It brings back just those rows. A dismiss from `Done and stopped` shows it under the last group.

C10c. **Worktrees left behind** is a group at the end of the tab, folded at first, and there only when the snapshot's `leftovers` has one. It says `These sessions ended in the last 30 days and their folders are still on this computer. To clean one up, ask the lead in its chat.`, then a row for each: the session's name, and under it the repository, the branch, how it ended and when. Its count is all of them, and `Older ones are left out.` stands below when the snapshot was cut, or `They are left out, as this page has too much to show.` when it holds none of them. The panel removes nothing (GRIM-441).

C11. **Choosing several.** The heading of `Working and idle`, when it holds an idle or failed row, and of an open `Done and stopped` has **Select**. It puts a round box, of the ring's size and on its centre, in place of the dial of each row that can be dismissed, leaves a working row's dial, and puts a bar over the rows: `2 chosen`, **Dismiss 2**, **Cancel**. In `Working and idle` the bar also has `Choose the failed (2)`, which ticks every failed row, until all of them are ticked. A box is a checkbox, so Tab and Space choose; Escape ends choosing as **Cancel** does. A box takes the dial's place, its 36 px column and its centre, so no title moves when choosing starts or ends. `Flagged to revisit` works the same way with **Unflag 2**. With nothing chosen, the main button reads **Dismiss** or **Unflag** and is off.

C12. No session at all: `No session yet. In the lead’s chat, write for example: ` and **Start a session for HAR-31.** Then **Waiting on you** is not drawn either while nothing is in it, so the page has no empty group before the one thing to do. Only finished ones: `No session is working.`

### The dial and the figures

A dial has its arcs, and a session its figures, when the data has a `graph`. The data holds the tokens in use (`used`), where the session compacts (`full`), when its cache goes cold (`warmUntil`) and the new tokens of each of the last 30 minutes (`burn`). A live member of any harness has a `warmUntil` once the service knows when it last called its model. `used` and `full` are there only once its program has said its context, so a graph may hold the cache's time alone, and then the ring stays empty (GRIM-531).

On a Codex card the context ring belongs to the main thread. The burn graph includes subagents in the minute of each call once the service reads their rollouts. Until then the card marks turn totals as excluding subagents.

C13. **The dial** is 36 px, on every row. A session with no `graph` has its ring empty, and its sign inside, so each row reads alike (GRIM-390). Its outer ring is how full the context is, from the top and clockwise. Claude Code measures against its compaction line. An ACP member measures against the context window its adapter reports. The disc inside is the part of an hour that the cache stays warm. It shrinks clockwise, and a session that works has a whole one, because each step renews it. The disc is neutral, `soft` at 18% on `ground`. Over the cache's last 20 minutes it shades toward `late`, a very light amber, and an idle sign shades from `soft` toward `warn` with it. Once the cache is cold, the idle sign is `bad` red. Its shape stays the moon, or the hourglass of C5, and the words say `cold` (GRIM-531, from the owner's pick of 2026-12-18). In light and dark, every shade of the sign keeps at least 4.5:1 against the disc under it, and the red sign 6.3:1 against `ground`. The service sends a `warmUntil` for a member of every harness: an hour after the end of its last turn (lead decision 170, GRIM-849), and none when it does not know that time. The status sign of C5 stands in the middle. Without a `warmUntil` there is no disc.

C14. **Nothing is only in the dial.** A screen reader does not see it, and all of it is in words in C15 and C16.

C15. **A closed row says only what matters now**: `93% full` with the warning sign, from 90%; `warm for 38m` or `cold`, when the session is idle; and no burn rate, which only an opened row shows (GRIM-417). No row shows how the context grew.

C16. **An opened row has the exact figures**, one to a line, each with its sign: `Context`, `372k of 400k`, `93%`; `Cache`, `a reply now is cheap`, `38m left`, or `the next reply reads it all again`, `cold`, or `renewed at each step`, `warm`; `Burn`, `a minute, over 30 minutes`, `8.0k` (adding `counted at turn end` when reported at turn end, `without subagents` when subagents are excluded, or both). Under them, when the session used any tokens, its burn of the last 30 minutes: a bar a minute, 28 px high across the row, on the session's own scale so it reads as a trend, in its app's colour, from `30 min ago` to `now` (GRIM-417).

### A permission request

P1. The card says `tide-tables asks for permission`. Below it are the request's title and its kind in brackets, then the input in mono, then the buttons **Allow once** and **Deny**. The title, the kind and the input are the session's own words, so they never take the place of the first line.

P2. **The whole input is drawn** at full height, with its line breaks, wrapped, and with no scrolling of its own.

P3. **Half a second first.** Both buttons are off for 500 ms after the request is first drawn. The 500 ms start again when the buttons come to stand at another place without the owner's scrolling (for example because a request above them left), when the foot changes its height and so may uncover them, when the owner comes back to this view, and when the page is shown again after being hidden. A button that is off has a dashed border and cannot be pressed by mouse or by key. Focus never goes to **Allow once** by itself.

P4. **Over 2,000 characters** (`fullLength` is more than the length of `input`): the text ends with a dashed line and `The first 2,000 of 14,212 characters.` The buttons are **Allow once**, **Show all 14,212** and **Deny**, all on. Where the whole view was over its size, only the first 200 come, or 60 when that is not enough. One that this page had whole stays whole. Of another there is no **Allow** before **Show all** has loaded the rest (ADR 0076).

P5. **Show all** loads the input with `panel_request_detail` and draws it in place of the first part. Then the buttons stand under the end of the text, and a second **Deny** stands beside the first line, so a no needs no scrolling. While it loads, the button reads `Loading`. If it fails, the service's words stand under the buttons and **Show all** is there again.

P6. **Show all** goes by **what this page has drawn**, not by `detailLoaded`. The service sets that flag for every page of one connection, so it can be true for a page that drew only the first part. If `detailLoaded` is true and this page lacks the rest, P4 applies.

P7. **Over 100,000 characters** the service did not keep the end. There is no **Allow once** and no **Show all**, only **Deny** and `The service did not keep its end, so nobody can read all of it. You can only deny it.` The same holds when the loaded input is shorter than its `fullLength`.

P8. **Hidden characters are drawn.** In the input, the title and the kind, each character that is invisible or changes the direction of text becomes a small red box with its code, such as `\u{202E}`. These are:

- the Unicode classes `Cc`, `Cf`, `Zl`, `Zp` and `Cs` (half of a pair alone);
- every character with the property `Default_Ignorable_Code_Point`;
- every space of class `Zs` other than the ordinary one;
- the empty Braille pattern `U+2800`, which looks like a space.

A line feed, a tab, and a carriage return just before a line feed are not drawn this way. Neither is the first half of a pair at the very end of an input that was cut at 2,000, because the cut made it. The red box is an element of its own, so a session that writes the six letters `\u{202E}` itself gets plain text without a box.

P9. Under the input, when there are any: `3 hidden characters, drawn in red where they stand.` They do not turn **Allow once** off.

P10. The input runs from left to right whatever it holds (`direction: ltr; unicode-bidi: bidi-override`), and the red boxes are set apart in the same way.

P11. **After a press** both buttons are off and the pressed one reads `Allowing` or `Denying`. When the service took it, the card leaves at the next refresh, which comes at once. If it refused, its words stand under the buttons, and the buttons work again when the request still waits.

P12. After a **Deny** the place of the card shows, for 10 seconds, `Denied. If tide-tables goes idle, the lead can tell it what to do instead.`

P13. The panel offers no **Always allow**, whatever `options` holds. The service answers once only.

### Ask lead, Merge and Clean up

Q1. The button carries `quickAction.label` and stands in the opened row after **Chat**, before **Stop** and **Dismiss**. **Ask lead** only asks, so one press sends its line (Q4); while it goes, the row shows what Merge shows, with **Sending**. Pressing **Merge** or **Clean up** sends nothing. It opens, in the row, `This goes to the lead as your words:`, then the whole `line` in mono, then **Send it** and **Cancel**. Only one such question is open at a time in the panel, and opening another closes it.

Q2. **Send it** is bound to the `quickDigest` that was shown. If a refresh brings another digest or no quick action, the question closes and the row says `The card changed, so nothing was sent.`

Q3. **When it cannot be sent** there is no **Send it**. The line stays, with **Copy** and **Close**. The words above it are:

| Case | Words |
| --- | --- |
| fallback mode, or the app cannot take messages | `The panel can't send from here. Copy this into the lead's chat:` |
| in a browser, nothing beside the lead's chat took it: its Brigade panel is closed, or in Codex the sentence was not sent | `Nothing beside the lead's chat took this, so it was not sent. Copy the line and send it there.` |
| the app was asked and refused | `The app did not take the message. Copy the line and send it in the lead's chat.` |
| the Claude Code lead is in the middle of a step | nothing to copy: the row says `The lead is in the middle of a step. This goes into its chat when the step ends, so do not send it again.` |
| the app did not answer within 30 seconds | `The app did not answer. Look in the lead's chat before you send this again.` |

Where the page has the lead's own chat (M8), **Chat** stands in place of **Copy**, here and in A6 as **Write it in Chat**. The words are then `The app did not take the message. Press Chat to put it in the box there, then press Send.`, `The app did not answer. Press Chat and look there before you send this again.`, or `The lead's chat did not answer, so this was not sent. Press Chat to put it in the box there, then press Send.` C10c then ends in `press Chat and ask the lead.` and A7 in `press Chat and write to it.`

Q4. After a press on **Send it**, both buttons are off until the app answers, as X7 says for every press. A sent line closes the question and shows `Sent to the lead.` for 10 seconds.

Q5. **Copy** reads `Copied` for 2 seconds. The line can always be selected by hand, and if copying is refused the panel selects it and says `Press Ctrl+C to copy.` (`Cmd+C` on a Mac).

### Decisions

D1. From the top: search, **To review**, **Flagged to revisit** and **History**. The last two are folded at first and show their counts.

D2. **To review** shows one decision at a time. From the top: `1 of 4`, who decided, the time and level, and the work; the question as the heading; the lead's flag, when there is one, in amber with a flag icon; the options; **Why**, **To undo** and **Come back to it**, each only when it has text; and `Decision 14`.

D3. Who decided, by `source`:

| `source` | Words |
| --- | --- |
| `lead` | `The lead's own pick`, or `The lead asked you` when `waiting` is true and there is no answer |
| `relayed` | `Your answer, as the lead relayed it` |
| `owner` | `The level, set by you` |
| `pane` | `The level, reset` |
| `alarm` | `Not from a press` |

D4. The picked option has a tick, weight 600 and `(picked)`, or `(your answer)` when the answer came from the owner. A pick that is none of the options gets a line of its own above them. With no options, the pick stands alone.

D5. A question and its answer (`toReview.entry` with `toReview.answer`) are one card. The question and options come from the entry. The pick, Why, To undo and the source come from the answer. The foot of the card reads `Decision 11, answered by decision 12`. An act marks both.

D6. A question without an answer in the data reads `The lead asked you`. The panel does not say that it still waits, because the answer may lie outside what was loaded.

D7. The acts are **Read, next**, **Flag** and **Skip**, in a row that stays just above the foot while the card is in sight. **Skip** changes nothing in the log. When the last unskipped card is skipped, the panel forgets what was skipped and starts again at the first, so with one decision left **Skip** shows the same card. After a press the three are off until the refresh after it is drawn, or until the service refuses, and the second click of a double click does nothing, so a double press cannot mark a card nobody read. Each new card starts at its top.

D8. **Mark all as read** stands beside the heading `To review`. It asks in place: `Mark all 4 as read without opening them? They stay in History.` with **Mark as read** and **Cancel**. The number is `markAllCount`. While a search is on, it adds `This includes those the search hides.` If `markAllDigest` changes while the question is open, the question closes and says `The list changed, so nothing was marked.`

D9. **History** shows 50 rows and **Show 50 more**. When the snapshot cut older rows for room, `Older decisions are left out. Search to find them.` stands in the button's place. When the lead's report left archived ones out, a line under the groups says how many: `12 archived decisions are left out until you review older ones.` A row has the question as its title with the time beside it, the pick under it in up to two lines, and then who decided and the work, since a pick such as `Yes` says nothing without its question. With no question the pick is the title. A question for the owner has `Answered: ` and the answer in the pick's place, once it has one. An unread title is in weight 600. Pressing a row opens the whole decision in place of the lines under the title, so nothing stands twice. An open row has **Flag**, or **Unflag** while it is flagged; a change of the level has neither. **Flagged** rows look the same. Their number is all there are, and when the snapshot cut older ones for room, `Older flagged decisions are left out until you unflag some.` stands under the rows.

D10. **Search** filters all three parts. It asks the service 300 ms after the last key. The box has a cross that clears it. With no match: `No unread decision matches. Without the search, 4 are unread.` and `Nothing matches.` under the other two.

D11. Empty: `You have read them all.` when there is history, and `No decisions yet. The lead logs each one it takes, and you review them here.` when there is none.

D12. **Clear history** stands beside the heading `History` while that part is open, no search is on and there is a settled decision to clear. It acts on one press, with no question, because it can be taken back at any time. What still waits stays: a question without an answer, and an unread or flagged decision. **Show 128 cleared** stands under the rows, and brings all of them back on every page of the lead. With no row left: `History is cleared. New decisions show here.` A search looks through the cleared ones too, so neither button shows then.

### Pull requests

G1. Four groups: **Open**, **Draft**, **Merged**, **Closed**. Empty groups are left out. Merged and Closed are folded at first.

G2. A row has a state icon in the colour of K10, the title, its review mark in words (approved by the repository's owner, approved, changes asked, commented) when it has one, the number, the repository, the changed lines, the card it belongs to and the age. Each stands there only when the data has it. The title is a link only when there is a `url`.

G2a. **A stack** (GRIM-415): open and draft pull requests that stack on one another, each on the one whose branch is its base, are one entry. It stands in Open while any layer is open, else in Draft, and the group's count holds every layer. The entry reads `Stack of N` with its repository and card, then each layer from the top down: its state icon, its title as a link, and under it its review mark in words and its number. A merged or closed layer stays a row of its own.

G3. With `unavailable`, the top of the view reads `PR details unavailable` and `GitHub did not answer for every repository. A row without details shows what the lead last said.`

G4. Empty: `No pull requests yet. One shows here when the lead puts it on a session's card.`

### The Autonomy control

A1. Always in the foot, and open at first, but on a joined phone, where it starts closed to one line (A9): three choices side by side, `Manual`, `Auto`, `Turbo`. The chosen one is solid. Under them is one explanation:

| Level | Explanation |
| --- | --- |
| Manual | `The lead asks you on every decision.` |
| Auto | `The lead decides and logs each decision. What your instructions file keeps for you waits here as a to-do.` |
| Turbo | `The lead decides everything toward your goal, also what your instructions file keeps for you. Only the app's own prompts and guardrails stop it.` |

A2. Manual and Auto act on one press. **Turbo takes two.** The first opens the goal box under the control, and the level does not change yet. The box holds up to 300 characters, shows how many are left, and says `Name the work by repository and issue. With no goal, the lead asks you for one in its chat.` Above the buttons stands Turbo's explanation from A1, in amber, so the owner reads what Turbo does before setting it. Its buttons are **Set Turbo** and **Cancel**. An empty goal is allowed.

A3. **At Turbo** the whole Autonomy part is amber, with `since 14:14`, the explanation, and `Goal: …` with **Change goal**. With no goal: `No goal set here, so the lead asks you for one in its chat.` with **Add a goal**. Either opens the goal box again, with **Save goal** in place of **Set Turbo**.

A4. At Auto a goal can be in the data too. The panel then shows `Goal: …` under the explanation, without a button. Every press of Manual or Auto sets the level without a goal.

A5. The control shows the level the service answers with, never the one just pressed. While the call runs, the three choices are off.

A6. **Lowering the level** tells the lead with the service's fixed notice. If the app refuses the notice, does not answer it within 30 seconds, or cannot send, or the panel is in fallback mode, an amber warning stands above the tabs in every view: `The level is Manual, but the lead was not told. Send this in its chat:`, the fixed line, **Copy** and **I told it**. It stays until the owner presses **I told it**, raises the level to at least what it was before the drop, or lowers it again with a notice that is taken. After a smaller raise it stays, and it names the level that is set now. After a press that got no answer or a refusal, the panel compares the next snapshot with the level before the press. If it is lower, that counts as lowering it, and the notice goes out. Closing the panel ends the warning, because the page has it in its memory alone.

A7. Raising the level or changing the goal sends nothing. The lead sees it when it next reads its level. After a raise or a changed goal, the foot says for 10 seconds: `The lead sees this at its next step. If it is idle, write to it in its chat.`

A8. The level lasts through restarts of the app and of the service. It falls to Manual by itself only when a start can't confirm the level that was kept. The service logs that as a decision with `source` `pane`, unless the log can't be read or already ends at Manual. When the level is Manual and `levelSource`, the source of the newest `owner` or `pane` entry, is `pane`, the explanation starts with `Set back to Manual: the level kept here could not be confirmed.`

A9. **A press on its top line closes the control to one line**, and opens it again (GRIM-573). The line is a button with the arrow of the page's groups, 36 px high at least. Closed, it reads `Autonomy: Turbo`, `since 14:14`, and at Turbo with no goal `No goal set`; after a fall as in A8 it ends with `Set back: the level kept here could not be confirmed`. It keeps its amber at Turbo. The level cannot change there. A refusal or a note about the level stands under the line. While the goal box is open there is no button, so the words in the box are never out of sight. The part turns at the press, and a save that is late or fails does not turn it back (GRIM-800). The service remembers the choice, for every page on the computer and every lead. A joined phone keeps its own: closed at first, and as it was left from then on, since the open part takes half of its screen. The change moves as X6 says.

### The mic line

M1. It shows only while `mic` holds a state, which is while Incantation's listener runs, whoever started it: `The mic is open` with **Mute** and **Stop**, or `The mic is muted` with **Unmute** and **Stop**. It shows no loudness and no button for the voice. The [page of voice itself](../../voice/DESIGN.md) has those.

M2. The line goes away with the first answer whose `mic` is null. The service counts a mic that is gone for less than a second as there still, as its listener writes its file anew.

M3. **Stop** ends voice, with no question first: it closes the mic, and the owner can start voice again. The line goes away when the service says that the listener has ended, and the live region says `The mic is closed.` An older answer that comes after that does not bring the line back.

M4. **Mute** and **Unmute** change only when a new state says so. If the service refuses a press, its words stand under the line for 10 seconds. After a **Stop** that got no answer they say that the mic may still be open, and the line stays for as long as the listener says that it runs.

### The plan usage

U1. It shows what is used of each plan or quota group, between the mic line and the Autonomy control. Claude has one entry. Antigravity has one entry for its two quota groups, `Gemini` and `Claude and GPT`. Codex has one entry, from its app server. Each entry appears only when figures are available. When a read of Antigravity or Codex fails, the entry keeps its last figures until each limit resets. A quota window that has yet to start shows `starts on use` when opened and has no pace.

U2. **Closed**, an app is one button: two rings, its name, and the limit that is used the most, such as `week 32%` or `5h 93%`. The outer ring is the week and the inner one the 5 hours. An app with one limit has one arc and an empty ring. Antigravity's button shows the group with the limit that is used the most.

U3. **A press opens it.** The opened part takes the place of its button, before the plans that are closed, so no figure shows twice. A press on it closes it, and its name is a button for the keyboard, which has the focus after the press. Each app opens for itself. Antigravity opens as two parts, `Antigravity: Gemini` and `Antigravity: Claude and GPT`, and a press on either closes both. They are closed each time the page loads, and what a press opened stays open while that page is there, whichever lead it shows (GRIM-785).

U4. **Opened**, it has large rings and a line for each limit: its sign, its name, the percent, and `resets in 4d`. The pace stands under that line, level with the name, and on it where the row itself has room for the longest pace, 28 em, whatever the window's width (GRIM-685). The names take 48 px, so the paces start at one place. It says where the limit lands at its reset if it goes on as it has since its window began: `on pace for 58%`, or past 100% `runs out about 2h early`, in amber. On the ring a faint arc runs on from the limit's arc to that landing point, and fills the ring when it runs out. A short, soft tick across each ring marks how much of that limit's window has passed, so the arc and the time can be read together; a window that starts on use has no tick, and the closed button's rings have neither tick nor pace arc. The pace is left out until a tenth of the window has passed, for a limit at 0% or one that has run out, and in the closed button. The panel keeps no samples of the figures, so its pace is the percent over the part of the window that has passed. The Claude pane measures its 5 hours over recent samples, so the two can differ early in a window.

U5. **From 90%** the limit's arc, its pace's arc and its line are amber, and the warning sign stands on its line and beside the name on the button.

U6. **Old figures.** While the panel is open, Antigravity and Codex are read every 30 minutes, and every 5 once a 5-hour limit of the app is past 80%, whatever its week says, or after a failed read. A limit that resets sooner is read again at its reset, but no sooner than 5 minutes after the last read. Figures read more than 15 minutes ago say so in the opened part: `read 3h ago`. A limit whose reset has passed is not in the data.

### The lead picker

L1. With `fallbackMode` and more than one lead or, on the page in a browser, another open chat, the whole panel is the picker: `Which lead?` and `The app did not say which conversation this panel belongs to.`

L2. Each lead is one row of two lines. The first is the chat's session title at 600, or `Untitled chat`, cut at two lines. The second, in `small` `soft`, has the app, the folder and when the chat was last active, such as `Codex · harbour · 3 h ago`, `working now`, or `started 2 h ago` for a chat with no title. The start of the lead's id, 8 characters or as many as it takes to differ, comes last, only when two rows read the same. The voice page's lists use the same two lines.

L2a. On the page in a browser the list has up to three parts, each under a heading. `Leading now`: each lead with its session count in the second line and **Open**. Right under it stands **Start a new head chef**, over the full width. Its form has **App** first, with Claude Code picked, then the fields that the app takes, one small paragraph that says what the press does, and **Start**, **Open in Codex** or **Open in Antigravity** beside **Not now**. An app that can't start one has its reason in amber in place of the fields and the button. After a press for Codex or Antigravity, what to do next stands over the closed form's button, on that page alone. `Other open chats`, under `Make lead types /head-chef in that chat for you.`: each open Claude Code chat that does not lead, with **Make lead**. After a press the button says `Asking` and is disabled; once the chat has taken it a line in its place says when it leads; when nothing came of it the line says what to do and the button is back. A chat that leads moves up, and nothing opens by itself. Under them, when either app is there, `Recent in Codex and Antigravity`, one closed line with how many there are, since nothing here can act on one. Opened, it has the chats used in the last 24 hours, in the same two lines with the app's name first in the second, and no button, under notes that say that they are recent and not open, how to lead from one, and when an Antigravity chat shows. A failed read of Codex has a line with its next step under the closed line, always in sight.

L2b. **The width.** The list, and every page that stands in place of a lead, fills a screen up to 640 px. On a wider one it is 640 px wide in the middle, as the page for joining is. A sentence is at most 60ch wide. At the foot, under a line, stand **Remote**, **Install Brigade** and **Sign out**; their words start where the text starts. The headings on these pages are 13 px, and a closed line has 12 px over it.

L3. After the choice a bar at the top shows the title, the app with the folder, and **Change**. Under 640 px the title has a line of its own, and the app, the folder and the buttons stand under it, the buttons at the right. With one lead the panel takes it without asking and still shows the bar. With `fallbackMode` the bar always shows, because nothing else says whose panel this is.

L4. **Change** forgets what was open, chosen, skipped and searched, so nothing of one lead can act on another. Some of it waits while the page is open, and shows only when its own lead is chosen again: a message or a goal that was typed and not sent, a press on its way with its answer, and what was dismissed. No lead tool reads it. The warning of A6 belongs to its lead. It is kept while the page is open, and shows only when that lead is chosen.

L5. With no lead: `No lead yet`, then `A lead is a chat that starts other sessions for you, briefs them, and brings what needs you here.` and `In an Antigravity conversation, ask the agent to load the head-chef skill. Its work then shows here.` In Codex: `In a Codex chat, ask for the head-chef skill. Its work then shows here.` If the chosen lead leaves the list, the service refuses the next question with `lead: none of the leads the panel shows, or not the conversation this call comes from`. In fallback mode the panel then does what **Change** does, asks again without a lead, and shows the picker, also when one lead is left.

L6. Outside fallback mode the panel never names its lead. It stands beside that conversation.

### In the chat

R1. An app can draw the page in the chat, where it moves with the text above it. There the page is the small form: the counts in one line, as `open_brigade` gives them to the lead, and under it `Press Expand to open Brigade beside this chat.` Where the app says it can put the page beside the chat, one button follows, **Expand**, which asks it to; elsewhere there is no button. When the app keeps the page where it is, `The app kept this page in the chat. Open it with the app's own Expand button.` stands under the button. The small form asks once, and is only as high as what is in it. Without an answer it has no counts.

R1a. In Claude's chat the small form begins with who waits on you, by name, and the time it asked, since it asks once: `Waiting on you: tide-tables (as of 14:20)` or `No session waits on you (as of 14:20)`. Its last line names the app's own sign, and it never has **Expand**: `To see all of Brigade beside this chat, press the app's own Show in another pane.` It is at most 640 px high (GRIM-767). When its one question gets no answer, it says `The Brigade service does not answer.` and, in place of the last line, `If this lasts, the chat may have lost it. Type /brigade browser for a panel that works.` Beside the chat, the texts of E2 and E3 end with that line too.

R2. When the page moves beside the chat, it asks for everything at once and is the panel. It opens as a new one does, on Sessions.

R3. When it goes back into the chat, it drops all that it held, what was typed and what the live region said too, and is the small form again.

### In a browser

On Windows, macOS and Linux the owner can open the same panel in an ordinary browser ([brigade-panel C31](../../../docs/spec/brigade-panel/04-claims.md)). It looks the same, in the panel's own colours, and W1 to W5 are what a wide window gets. These rules are what it adds. `browser.js` takes the place of `bridge.js`.

B1. **Open in browser** is a text button at the end of Sessions, in the Antigravity and the Codex app. **Remote** stands beside it, and opens the popover that the Incantation page has (I36); on the page in a browser, a phone's included, it stands with the page's own buttons. It is there when the service can open a browser and the app names its conversation. Beside it stands what came of the press: `Opened the Brigade panel in your browser.` or, in amber, `The browser could not be opened on this machine.`

B2. **One lead at a time.** The page starts on the lead that asked for it. The bar of L3 always shows, with the lead's app and folder after its title. The list of L2 has the title `Which lead?`. It holds the leads that are open now, each with its app. A lead whose last activity is not known has no time. With none and no other open chat: `No lead is open`, what a lead is (L5), and **Start a new head chef** as the solid button. Behind the closed line `A chat of yours is missing here?` stand `A conversation in the Antigravity or the Codex app shows here once its agent has used Brigade or its Brigade panel is open.` and `An open Claude Code chat shows here by itself. One that was open before you updated grimoire shows once you open it again.` The page in a browser, a phone's included, draws the list in the parts of L2a, and with no lead and no other open chat it has the closed line of the recent ones under the button. When the lead on the page has gone, the list comes back by itself (L5).

B3. **The end of the page** is the whole page, and the page asks nothing more. A button to go on is not there, because only the lead's side can open a new page. It comes when the page was signed out, its chat opened a newer one, the pop-out sign (B5a) was pressed again and opened another in its place, a ninth page took its place, the link was used before, or the service ended: `This page has ended.` and `To go on, open the panel again from your lead.` A page that is loaded again goes on.

The page also ends after twelve connections in a row that failed, about half a minute. One that only takes too long is E2.

B4. **The level** goes up and down as in the app, with a goal at Turbo. After a lower level the notice of A6 goes to the lead through the service, and the warning comes when nothing took it.

B5. **Sign out** is a text button below the list of leads and below `No lead is open`, with **Install Brigade** beside it where the browser can install the page. The lead's bar has neither: **Change** goes to the list. **Sign out** asks nothing first: the owner can open the page again at once, and nothing is lost. While the installed app has no sign-in, **Keep the app signed in** stands under the lead's bar too, with why when one could not be kept.

B5a. **The pop-out sign** stands only on the page in Claude Desktop's Browser pane (docs/security/brigade.md, "The Brigade panel in a browser"): an icon button with a box and an arrow out of it, named **Open in your browser**, at the right end of the lead's bar, and at the top right of the page where no lead is chosen. Its press opens the same panel in the default browser, on the lead shown, and the page in the pane goes on beside it. A second press opens a new page in place of the one opened before. Its answer, `Opened the Brigade panel in your browser.` or that it could not be opened, or why it was refused, shows under it. The second click of a double click does nothing.

B6. **A link is an ordinary link.** It opens in a tab of its own, to the same two places as in the app, and tells them nothing of this page. There is no address to copy as in E6. On the page in Claude Desktop's Browser pane, a press has the service open the link in the default browser instead. The page then says `Opened in your browser.` under the link, as Windows keeps the browser behind the app. One that does not open shows its address as in E6.

B7. **What is not there:** Incantation's line, because what the microphone hears can count as the owner's words.

B8. **Back and forward**, of the browser or the mouse, go through the places the owner was at: a lead, a tab and an open chat. A fold, an opened card and a search are no places, and the list of leads is one only until a lead is chosen there. Neither undoes or repeats an act. A place that is gone is skipped. A chat closed by its button does not come back at the next back. When it was opened from another chat, that one does. From the first place back leaves the page, and coming back shows it at its place. The address stays the same. In an app the panel has no history.

### Errors, waiting and old data

E1. **The service restarted.** The page goes on with the new one by itself. The level is as it was (A8), and sessions other than Claude Code's have ended.

E2. **The service does not answer.** The last data stays, with an amber line above the tabs: `Last updated at 14:18. The service does not answer. The panel keeps trying.` It shows after two questions in a row failed, with no answer or a refusal, and goes after one that did not. The time is that of the last answer that was no refusal, also when nothing had changed. While it shows, every button that calls the service is off, and so is **Send it**, because the card may have changed.

E3. **First load.** Nothing for 500 ms, then `Connecting to the Brigade service.` If that fails twice, `The Brigade service does not answer. The panel keeps trying.` When the service refused, its own words stand there, as for a call that names no chat.

E4. **A damaged file.** The view that needs it shows a red box with the service's words. The other views work. The words are in the snapshot's `header.errors`, by tab. With both `errors.sessions` and `errors.pullRequests` the roster is damaged: the box in Sessions starts `To-dos and cards can't be shown: ` and ends `Sessions that the service runs are still listed.`, and `Waiting on you` shows requests only. With `errors.sessions` alone only the ticks are damaged: cards and to-dos are drawn, the boxes of the to-dos are off, and the red box starts `Ticks can't be read, so done to-dos may show again: `. When cards, to-dos or what waits came in a form that is not known here, the box in Sessions starts `Part of this tab can't be shown: ` and the rest is drawn. With `errors.decisions` it starts `Decisions can't be shown: `. With `errors.pullRequests` it starts `Pull requests can't be shown: `. With `errors.usage` the box stands in the foot, where the plan usage would, and starts `Plan usage can't be shown: `. A snapshot of another major version draws the one line `OTHER_VERSION` of `brigade/view-shape.mjs` and nothing of the lead.

E5. **A refused press.** The service's words stand beside the control that was pressed, until the next press there or for 10 seconds, whichever is later. The panel never shows a message that floats over the page.

E6. A link that the app cannot open shows its address under the link as text to copy.

### Keyboard, screen readers and movement

X1. Everything that can be pressed is a real `<button>`, checkbox, text box or link. The tabs are a tab list, and the Autonomy choices are a group of radio buttons. In both, arrow keys move the focus. In the Autonomy group a level changes only on Enter or Space, not when the focus passes.

X2. Focus always shows as a 2 px ring, 2 px outside the control, or inside it where an edge would cover it. On the chosen level it takes the colour of the label, because `you-line` is too weak on that fill. In a contrast theme of the system the chosen level uses `Highlight`, and only the chosen tab has its line.

X3. When the item with the focus leaves, the focus goes to the heading of its group. Escape closes the question that is open and puts the focus back on the button that opened it.

X4. One polite live region speaks a new request (`tide-tables asks for permission`), the result of a press, what a search found (`3 decisions found.` or `Nothing matches.`), and the warnings of A6, B3 and E2. Other answers say nothing. What comes together is spoken together. The buttons of a request are described by its heading, so a screen reader names the session that asks.

X5. A refresh changes only what changed. It keeps the typing, the caret, the selection, the focus, the scroll position, and what was open or folded.

X6. **Motion follows a real change, and is quiet** (GRIM-586). It never delays a press or typing, a redraw with no change starts none, and a change on the way goes on from where things are seen. The page is laid out in its new place at once, and then what changed moves there by `transform`, `opacity` and a clip, down the page only. A card that opens shows its row of buttons only once the clip has passed it, and one that closes hides the row at once, so no button is seen cut (GRIM-787). What leaves stays for its time to be seen, out of reach of the pointer, the keyboard and a screen reader. The tabs and a change of view do not move, and the foot moves only when its Autonomy part opens or closes (A9). DESIGN.md has the easing and the distance.

| Change | What moves | Time |
| --- | --- | --- |
| A row or a section arrives | It fades in, uncovered from its top, and rises 8 px | 320 ms |
| A row or a section leaves | It fades out, covered from its foot | 260 ms |
| A card's state changes | Its sign and word fade in, its rings move to their new length and colour, and the card glides to its new place | 320 ms |
| A card, a section, an entry, a question or a note opens or folds | It fades and is uncovered or covered, and the opened card's fill grows or shrinks with it | 280 ms |
| The Autonomy part opens or closes | The foot slides from where it stood to its new height, and the levels fade and are uncovered or covered | 280 ms |
| A chat opens, closes or gives its place to another | It fades. On the way in it slides 24 px from the right, and on a narrow page the list slides back from the left. The old page is gone at 40% of the time | 280 ms |
| A message comes | It fades in and rises 8 px as the older ones glide up. The chat's line and box stand still | 320 ms |
| The "now" line or the stage changes its words | The old words fade out 4 px up, the new ones in from 4 px below | 240 ms |
| A box is ticked or cleared | The box fills, its mark is drawn from left to right, and a to-do's words dim as their line fades in | 200 ms |

What a change pushes aside glides for the time of that change, and for 320 ms when nothing else moved. Where the system asks for less movement, only what enters fades in, for the same times: nothing travels, glides or is cut, what leaves is gone at once, and the rings and the mark do not move.

Nothing moves by itself, with one exception: the pulse line of a working session, in its dial, is drawn faint and a brighter part runs along it once every 2.8 seconds, then rests. It is CSS alone, with no timer of the page. Where the system asks for less movement, the line stands still at full strength, and the word `working` says the same. An idle moon is drawn in `soft`, so the working pulse is the brighter sign. Idle, waiting and failed signs never move; they differ by shape (moon, hourglass, the words `waits for a permission`, `!`) as well as by colour.

X7. After any press that calls the service or the app, the pressed button and those beside it are off until the answer comes or the call runs out of time. So a double press does one thing. Where the control is on again before a second click can come, it ignores the second click of a double click. When a call to the service ran out of time, the words beside the control are `No answer came. It may have worked, so look before you press again.`

X8. **With touch, a press reaches 44 px around a small target**: the box of a to-do, a to-do's link, a pull request's number and a failed session's **Dismiss**. They look the same as with a mouse, and the area around them is part of them.

X9. **A next step reads as a sentence.** A refusal of the service marks it with `NEXT:`, for a model and a terminal. No text on the page, and nothing its live region says, shows that mark.

### What it wrote

C17. **An opened row ends with its buttons.** Its **Chat** button, the first of them, opens the member's chat, which [A member's chat](#a-members-chat) describes. It is not on the card whose chat is open beside the list. It comes back when the chat closes, and takes the focus.

C17a. **The buttons are icons with a short word under each**, on every screen (GRIM-744, GRIM-758): `Ask` for **Ask lead**, `Terminal` for **Open in terminal**, `Open` for the app's button, and the others whole. They are one quiet bar over the card's whole width, under a thin line. **Chat** alone has a box, as wide as the others, **Stop** is red, and each is 48 px high. They share the width evenly, each at most 88 px on a wide card, so they stay together at the left. The accessible name has the full words, which are also the tooltip where they say more than the short one. While a press is on its way, its word stands under the icon, such as `Opening`, and no button moves.

C17b. **They stand on one row from 340 px up.** The most that show at once is six, as a member has **Stop** or **Take over**, and **Open in terminal** or **Take back**. On a page under about 340 px those six stand three and three, as a phone's wide font would push the last one down alone.

### A member's chat

The owner approved mock-up v8 (GRIM-538, boards "C refined"), and its look as it is here on 2026-12-21 (GRIM-568, version A with the round 2 chat). The chat is where the owner reads a member's whole conversation and writes to it.

M1. **One line at the top** stays in sight, on `picked` with a hairline under it: the member's name in 14 px, its state words small, and **Stop** in red with no border, whose question opens under it on the same fill. When a live member has written a `▸ Stage:` line, a quiet second row inside the same sticky header shows `Stage` in `soft` and the stage text in 12 px, wrapping up to two lines, separated by a 1 px `line` hairline; it stays visible while the live member is idle or waiting, and is hidden when there is no stage line or the member has ended (GRIM-585). **Below 900 px the chat takes the pane** in place of the tabs and the list. A back arrow named `All sessions` then stands before the name, with the number that waits on the owner, and goes back to the list, and so does Esc.

M2. **From 900 px** it is the right-hand column (W1a), and a close icon named `Close the chat with <name>` ends its line. The card whose chat is open is the selected one (C8a). A press on another row switches the chat to it. Esc puts the focus back on the row.

M3. **The conversation runs oldest first**, and the chat opens at its newest message. It stays at its end as messages come, until the owner scrolls away. A short one stands at the bottom, over the box. The member's messages stand at the left and are as wide as the message box, each under the member's name and the clock time. Messages are 16 px apart. A message's Markdown is drawn, the member's and the owner's: 13 px, with 8 px between blocks. Headings are 13 px at 600. Lists stand 20 px in, 4 px between items, with `soft` markers. Inline code is 12 px mono on `picked`, corners 4 px, and on `ground` in the owner's message. A code block is 12 px mono on `raised` with a 1 px `line` border, corners 6 px. A table has `line` hairlines. A code block and a table scroll inside themselves and take the focus. A link is underlined, with the site it opens after it in small `soft`, unless its words are the address itself; its tooltip is the whole address. A message that is too long or takes too long to read is drawn as typed. HTML in a message stays the letters that were typed, an image is a link, and none of a message stands in a button. Where older text went, at the top, stands `Older text is no longer kept.` A blue rule reading `N new` stands before the first message this page had not drawn; the page keeps that in its own memory, so a fresh page shows no rule. A live member with no message has `It has written nothing yet.`, one that ended with none has, `No messages are kept of it.`, and a failed read with nothing to show has `The messages can't be read now. The panel keeps trying.` While a working member has a live step (`member.now`), a quiet line sits at the end of the conversation (replacing `It has written nothing yet.` when empty, unless the read failed) with the X6 `beat(...)` pulse icon, the short label in `soft`, and a locally ticking elapsed time in `tabular-nums`; it clears immediately when the member is idle, waiting, done, failed, or stopped (GRIM-585).

M4. **What the owner wrote** stands at the right on `said`, at most 84% of the width. Under it, small and soft, stands `<time> · <delivery>`. A screen reader hears `You:` first. The delivery reads `delivered`, `read at its next step`, `held until it is idle`, `held while it is paused`, or `not delivered: the session or the service ended`. Once the lead took its copy the line adds an eye and `lead saw it`; when no live lead had a copy, `lead has not seen it`. The page asks again every 2.5 seconds while one of these can still change.

M5. **The box** always stands at the bottom, over the foot, in an app's panel and in a browser. It is one bordered part: the text field, which reads `Write to <name>` while it is empty and grows from one line to 120 px, and under it the hint `Your lead sees it too. Enter sends.` with **Send** at the right, an arrow up that turns solid once something is typed. From 440 px the hint reads `Your lead sees it too. Enter sends, Shift+Enter makes a new line.` With the focus in the field the border is `text` and 2 px wide. It holds at most 20,000 characters. It carries `spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" writingsuggestions="false"`, and the in-app page is `translate="no"`, so no spelling, writing or translation service sees what the owner types. While the call runs the box and **Send** are off (X7). A refused send keeps its text, and the reason and its next step stand under the box. A sent one empties it. The draft and the marks of M3 live in the page's memory alone. So does the open chat in an app; in a browser the tab's history has its member's id too (B8). No lead tool reads any of them.

M6. **A member that has ended** keeps its conversation. In the box's place, in a dashed border and with no field and no **Send**, stands `<name> has ended, so it takes no message.`

M7. **A permission the member waits on** stands between the conversation and the box, the same block and the same presses as in **Waiting on you**. Over the conversation, a chat that opens at its newest message would hide it.

M8. **The lead's own chat** (GRIM-869) has the same frame, on a page in a browser and on a phone. **Chat**, with its icon and solid, stands before **Change** in the lead's bar, as high as what is beside it, and is away while the chat is open. The head reads **Lead** and, small, `idle`, `working` or `waits for an answer`, with no **Stop**. The lead's messages are as a member's (M3), the owner's in the bubble (M4) with the time alone, and another person's has their name over it. What Brigade brought is one line in the middle, small and soft: `Brigade: tide-tables wrote · 14:21`. **Show older** stands over the first message as a text button, and the message that was at the top stays in its place. While the lead works, the last line is that of a working member. The box is a member's (M5), with `Write to the lead`, and its hint starts at `Enter sends`. A message that was sent stands last, in the owner's bubble, and under it, small, `on its way`, `goes in when its step ends` or `goes in after the lead has its answer`. One that was not seen has `Not seen in the lead's chat`, **Put it back in the box** and **Forget it**. Over the box stands, while the lead waits, `The lead waits for an answer or a permission. Give it in Claude Code. What you send here goes in after that.` Esc closes this chat at every width, since it has no row to go back to, and the focus goes to **Chat**. For a Codex lead (C265) the head has no state and no line stands over the box, the words on where to look name Codex, a message that was taken reads `goes in once the lead has finished its turn`, and one not seen after ten minutes `Not seen in the lead's chat yet. It may still wait over the box in Codex`. With no panel open there: `Not sent. Codex takes a message only while the Brigade panel is open beside the lead's chat. Open it there and send its first sentence if it asks for that. Then press Send again. Your text stays in the box.` With no answer: `The app did not answer. Look above and in Codex before you send this again.` After a send the screen reader hears `Sent to Codex`. For an Antigravity lead (C266) the head has no state either, the words name Antigravity, and a message that was taken reads `on its way`. With no panel open there: `Not sent. Antigravity takes a message only while the Brigade panel is open beside the lead's chat. Open it there, then press Send again. Your text stays in the box.` Before the service knows where the record is, `The conversation shows after the lead's next answer.` stands in the messages' place.

## Do's and Don'ts

They are in [DESIGN.md](../DESIGN.md), and are changed there.

## What the data cannot show

The design draws only what `panel_snapshot` holds. These things would help the owner, and the data lacks them. None is needed for version 1.

| Missing | What the panel does instead |
| --- | --- |
| The latest report of a session, and how many there are | It shows the work, the status and the age. The owner asks the lead. |
| Why a session failed | It says `failed` only. |
| Which repository GitHub did not answer for | One sentence for all of them (G3). |
| A later answer to a waiting question that is not loaded | It says `The lead asked you` (D6). |
| That a session ended more than a day ago, when the lead did not update its card | It shows the card's own word. |
| A code on a refusal | It compares the exact words of one refusal (L5). |
| Whether the lead was told of a lower level, after the panel was closed | Nothing. The warning ends with the page (A6). |
| The lead's name outside fallback mode | It shows none (L6). |
| Which colours Antigravity sends | Not known until the panel runs there. K4 works for all cases. |

## Where the safety rules are

| Rule | Here |
| --- | --- |
| Text stays text, links are rebuilt | P8, C3, C7, M3, G2, Do's and Don'ts |
| No `<form>` | X1, Do's and Don'ts |
| Patching keeps typing, focus and scroll | X5 |
| 500 ms delay, and no Allow for an input not kept whole | P3, P7 |
| Hidden characters drawn | P8, P9, P10 |
| The short id of a lead, where it shows, is never cut | L2, T4 |
| Quick actions in two steps, bound to `quickDigest` | Q1, Q2, Q3 |
| **Stop** in two steps | C9 |
| A drop that the lead was not told of | A6 |

## What the owner approved

The owner approved these beyond the first spec of the panel, which Git keeps (docs/spec/README.md).

1. The order of the tabs: Sessions, Decisions, Pull requests (F3). That spec listed Pull requests second.
2. Turbo takes two presses, because the goal comes first (A2).
3. **Mark all as read** asks once before it marks (D8).
4. After the card changes, the panel says `The card changed, so nothing was sent.` (Q2).
5. The half second starts again when the buttons move or the page comes back (P3).
6. **Allow once** stands under the input drawn, with no scrolling box (P2).
7. The app's colours are used as a full set or not at all (K4).
8. A decision that the lead flagged adds no number to the Decisions tab (F3).
9. The dial, with no graph of how the context grew, and the plan usage with its time tick and its pace (C13 to C16, U1 to U6).
10. A colour for each app and for each state of a pull request (K9, K10).
11. No button at the right of a row (C5, Q1). That the button goes into the opened row was the lead's pick, from the owner's words.
12. A failed row's sign dismisses it, rows are chosen together in `Working and idle`, a dismiss can be undone, the lead's name has a line of its own on a narrow page, and a working pulse line moves (C10a, C10b, C11, L3, X6), from the owner's words of 2026-12-09.
13. Changes move, and the scroll bar always shows (X6, F7a), from the owner's words of 2026-12-22 on a prototype.
14. The Autonomy part slides open and shut, and back in a browser goes to the place before (X6, A9, B8), from the owner's words of 2026-12-23.

B1 to B7 are not among them yet. The owner looks at the page in a browser before the change that brings it is merged.
