# The Brigade page keeps its own renderer

Decided in GRIM-820.

**The need.** The page redraws at each answer of the service, and several of its
bugs showed up at a redraw. The owner, 2026-12-26: "should we consider preact now or
still doesn't fit brigade?" The question had come up four times and had no written answer.

**Decision.** The page does not move to Preact, nor to a smaller package. It draws with
[`brigade/panel/draw.js`](../../brigade/panel/draw.js), which already works the way Preact
does: the page describes what it should show, and `draw.js` changes only what
differs. Preact would have prevented one of the nine bugs below, and that one was on the voice page.

**"Is that the only advantage from moving to the framework?"** (the owner, 2026-12-27) No,
but the others are small here. The session list was built both ways as a throwaway to see.

- **It keeps the focus when rows change places.** Measured. But when the focused row itself moves to or from a place out of sight, Preact
  makes the page jump after it. `draw.js` keeps both the focus and the place, since GRIM-832. Preact also
  redraws slightly faster, as the second table shows.
- **Adding to it.** Measured: 2.9 KB of code today, 4.4 KB with Preact, of which 0.9 KB joins
  it to the page's `motion.js`. The Preact version needed two fixes to its focus and its redraws before
  it behaved; today's needed none, but it was copied from the page. Judgement: a card that
  keeps its own state reads better in Preact, and that would count for more in new parts than in this one.
- **Testing it** is no advantage. Read, not run: most of the page's 202 tests run on a small stand-in document that lacks
  parts Preact needs, such as `parentNode`, and they press buttons through `onclick`, which
  Preact does not set. A move changes that first. After it, judgement: neither is easier to test. The tests that run in a real Chrome would stay.
- **Agents know it.** Judgement, not measured: agents have seen far more Preact than `draw.js`, so they
  would guess less. But `draw.js` is 4 KB, read in one go, and its calls look like Preact's `h`. What
  agents got wrong in the bugs below was mostly state, measuring and style, which Preact leaves to them too.

**"The standard really bugs me a little bit because I feel like we're reinventing the wheel a little bit."**
(the owner, 2026-12-27) A little, yes: 51 of the 80 lines of code in `draw.js` compare and place elements, as many packages do.
But with a package, our 80 lines become 68, plus 486 of the package's.
[Snabbdom](https://github.com/snabbdom/snabbdom) is the closest one, so it was put behind the same `h` and `fill`, with no change to the pages.

- **It fits.** Measured, with our focus rule added: all 202 of the page's tests pass, the motion and the page's content policy
  included, after the pretend document that the tests use was extended. Typed words, focus and place stay as they do now.
  So a later move to it is known to work.
- **It saves little.** It replaces those 51 lines, but about 39 new ones have to join it to our pages: a key for each child,
  what the motion must hear, and the focus. With the package's 486, that is
  15 KB more on the page, or 7 KB if a build step shrinks them. This is the reason to stay.
- **The requirement it misses,** as [ADR 0088](0088-packages-are-the-default.md) asks for one: the row with the focus is never moved.
  As they come, Snabbdom drops the focus when that row moves, and Preact can make the page jump. In Snabbdom
  our rule for it takes about six lines; in Preact it was not tried.
- **It is sound.** MIT, no dependencies, hooks for what enters and leaves. Its last release is 3.6.4 of 17 June 2026, about
  one a year since 2024, with four people who can publish. So a later need can still pick it.

Others were read, not tried. superfine and petit-dom have had no release since 2021. Inferno
is a whole framework, as Preact is, with dependencies. udomdiff only puts a list in order. morphdom and idiomorph compare with real elements, so
the page would have to build itself anew at each answer; idiomorph can put a lost focus back. lit-html and ivi draw from templates, so every page would be rewritten.

**"I wonder if adopting the new framework is gonna cause problems."** (the owner, 2026-12-27)
It could, in these places. This is judgement, but for what the throwaway did:

- **Where the page runs:** a browser, Claude's chat, Codex, Antigravity and a phone. Each would have
  to be checked again. Nothing in Preact depends on the operating system. The throwaway ran in Chrome on Windows
  alone, without the page's rules on which scripts may run.
- **Typing and focus.** The page keeps unsent words, open cards and the focus itself. State that
  moves into a component goes when the component does: in the throwaway, a dismissed card came back
  closed after Undo, where today it comes back open. Unsent words kept that way would be lost.
- **Pages open during an update** are the small risk. An open page keeps its old script until it is loaded
  again, and a new renderer does not change the snapshot it reads. Unsent words go at that load, as they do today.
- **The time when half is moved** is the largest. Two renderers would share one page, and the motion,
  the focus and the half second before Allow all count on one redraw of the whole page. Preact
  draws a change of state later and by itself, so the throwaway had to force it to draw at once.

**The bugs.** These are the bugs in the tickets of December 2026 that lost typing, focus or place, or drew
at the wrong time, on the page or on the voice page, which draws with `draw.js` too. The last column is judged from
each bug's cause and fix; none was replayed in Preact.

| Bug | Cause | Would Preact have prevented it? |
| --- | --- | --- |
| Letters typed in a text box of the voice page were dropped (GRIM-342) | The box's own key handling answered `false`, and `draw.js` let that cancel the letter | Yes: it ignores what a handler returns |
| The search box went away with what was typed (GRIM-475) | An emptied search was paired with the old answer's count | No: it would draw the same wrong state |
| Dismissing a row scrolled the page away (GRIM-476) | Undo was put at the top of the group, and focused | No |
| The page shifted sideways when a scroll bar came (GRIM-586) | Style sheet | No |
| The Autonomy part jumped open and shut (GRIM-598) | It had no motion | No: Preact has none for what leaves |
| Opened usage plans were open again after a load (GRIM-785) | The service kept the choice | No |
| A card's buttons were cut as it opened (GRIM-787) | The motion cut the card to its size on the way | No |
| The phone room popup scrolled back up (GRIM-788) | Measuring it lifted its height limit | No: the measuring is the page's own |
| The Autonomy part turned seconds after the click (GRIM-800) | It waited for the service | No |

**How the versions behaved,** on made-up sessions, in Chrome 159, with Preact 11.3.0 and its hooks. Snabbdom stands
here as it comes and, after the slash, with our focus rule in the glue:

| | `draw.js` before GRIM-832 | `draw.js` with it | Preact | Snabbdom 3.6.4 |
| --- | --- | --- | --- | --- |
| Text box as other words on the page change | Keeps words, focus, caret and scroll | The same | The same | The same |
| Focus when a row above moves below it | **Lost** | Kept | Kept | Kept |
| Focus when the focused row moves | Lost in some moves | Kept | Kept | **Lost** / kept |
| The page's place as the focused row moves to or from out of sight | Kept, or off by one row | Kept | **Jumps after the row** | Kept |
| One redraw on a desktop, 30 and 200 cards | 1.7 and 9.3 ms | 1.9 and 11.2 ms | 1.4 and 8.0 ms | 1.5 and 8.6 / 1.4 and 9.7 ms |

The times are medians of 200 redraws each, taken by turns on a busy computer. No row moves in them, so GRIM-832's
rule does not run, and small differences are chance. The jump comes with the browser's
`moveBefore`, which Preact uses: it keeps the focus and scrolls to it. So `draw.js` leaves the focused row where it is and puts the others around it.

**What a move would cost.**

- **The rewrite.** `panel.js` has about 325 element calls and 55 calls to redraw. The voice page
  draws with `draw.js` too, so it moves as well or the plugin keeps two renderers.
- **Not size, a build step or the package.** Preact with its hooks adds 15.6 KB and `draw.js`, without its
  comments, gives back 3.2 KB: 4% more on the browser's page of 320 KB, 2% on the app's of 660 KB. It is one file that can go
  inline as the page's other packages do, and only JSX, an optional way to write the page's elements, would need a build. It is MIT, has no
  dependencies, and [ADR 0088](0088-packages-are-the-default.md) favours packages.

Packages as the default and one view in place of two ([ADR 0096](0096-the-brigade-page-is-the-one-view.md))
make a move easier, but neither makes Preact fix more of these bugs.

**When to ask again.** On one of these, and not before:

- a bug after GRIM-832 whose cause is in `draw.js` and that at least one of Preact and Snabbdom does not have;
- the page needs a ready-made component, or a part that redraws on its own (Preact), or `draw.js` has to grow by
  something that Snabbdom has;
- a redraw takes over 16 ms with the sessions an owner really has.

**Alternatives.** Moving the whole page at once, or one part at a time. Both pay the costs above
for one bug in nine. Snabbdom behind the same two calls, which the pages would not notice: it saves 12 lines, brings 486, and still needs our focus rule.
