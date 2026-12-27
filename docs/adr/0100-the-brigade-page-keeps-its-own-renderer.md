# The Brigade page keeps its own renderer

Decided in GRIM-820.

**The need.** The page redraws at each answer of the service, and several of its
bugs showed up at a redraw. The owner, 2026-12-26: "should we consider preact now or
still doesn't fit brigade?" The question had come up four times, with no written answer.

**Decision.** The page does not move to Preact. It draws with
[`brigade/panel/draw.js`](../../brigade/panel/draw.js), which already works the way Preact
does: the page describes what it should show, and a keyed comparison changes only what
differs. The words, focus, caret and scroll of a text box stay through an update.

**The bugs Preact would have prevented: one of nine.** These are the page's bugs in the
tickets of December 2026 that lost typing, focus or place, or drew at the wrong time.

| Bug | Cause | Preact |
| --- | --- | --- |
| Letters typed in a text box were dropped (GRIM-342) | `draw.js` let a handler's `false` cancel the key | Yes: it ignores what a handler returns |
| The search box went away with what was typed (GRIM-475) | An emptied search was paired with the old answer's count | No: it would draw the same wrong state |
| Dismissing a row scrolled the page away (GRIM-476) | Undo was put at the top of the group, and focused | No |
| The page shifted sideways when a scroll bar came (GRIM-586) | Style sheet | No |
| The Autonomy part jumped open and shut (GRIM-598) | It had no motion | No: Preact has none for what leaves |
| Opened usage plans were open again after a load (GRIM-785) | The service kept the choice | No |
| A card's buttons were cut as it opened (GRIM-787) | The motion's clip | No |
| The phone room popup scrolled back up (GRIM-788) | Measuring it lifted its height limit | No: the measuring is the page's own |
| The Autonomy part turned seconds after the click (GRIM-800) | It waited for the service | No |

**One small part, built both ways.** The session list, with opening, dismissing, Undo, a
text box and the page's own `motion.js`, on made-up sessions in Chrome 159:

| | Today | Preact 11.3.0 with hooks |
| --- | --- | --- |
| Code of the part | 2.9 KB | 4.4 KB, with what joins `motion.js` to Preact |
| Text box as other words on the page change | Keeps all | Keeps all |
| Focus when a row above moves below it | **Lost** | Kept |
| Dismissed card after Undo | Open, as it was | Closed: its state went with it |
| One redraw on a desktop, 30 and 200 cards | 1.1 and 7.5 ms | 0.9 and 6.4 ms |

The lost focus is a fault of `draw.js` that nobody had reported. Preact moves fewer rows,
and moves them with the browser's `moveBefore`, which keeps the focus. With `moveBefore`
in `draw.js`, one more line, today's version kept it too. In a browser without `moveBefore`, each
version loses the focus in some moves.

**What a move would cost.**

- **Size is no reason against it.** Preact and its hooks add 15.6 KB and `draw.js` gives back
  2.9 KB: 4% more on the browser's page of 320 KB, 2% on the app's of 660 KB.
- **No build step.** Preact is one file that can go inline as the page's other packages do.
  Only JSX would need a build.
- **The package is no reason against it** ([ADR 0088](0088-packages-are-the-default.md)). It is MIT,
  has no dependencies, and would be pinned and audited with the others.
- **The rewrite is the cost.** `panel.js` has about 325 element calls and 55 calls to
  redraw. The motion, focus and half-second rules are tied to one redraw of the whole page. The
  voice page draws with `draw.js` too, so it moves as well or the plugin keeps two renderers.
- **Every place needs a new look:** a browser, Claude's chat, Codex, Antigravity and a phone.
  Nothing in Preact depends on the operating system. The comparison ran in Chrome on
  Windows alone, without the page's content policy.

**What had changed since the last answer.** Packages are the default (ADR 0088), the
page is the one view ([ADR 0096](0096-the-brigade-page-is-the-one-view.md)), and it shows in Claude's
chat. These make a move easier. None makes it fix more bugs.

**When to ask again.** On one of these, and not before:

- a second bug whose cause is in `draw.js` and that Preact does not have, once
  `draw.js` moves rows with `moveBefore`;
- the page needs a ready-made component, or a part that redraws on its own;
- a redraw takes over 16 ms with the sessions an owner really has.

**Alternatives.** Moving the whole page, for the one bug above and the lost focus. Moving
one part at a time, which keeps two renderers on one page until the last part has moved.
