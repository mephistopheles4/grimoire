# The sheet asks the design system for a role, never for a mark colour

A call-graph sheet reports two conditions — something broke and has not
resolved, and it resolved — and the design system now names them: `--vl-path`
and `--vl-path-caught`, with `--vl-state-rule` for the stroke that carries walk
state. `groundtrack` asks for those roles wherever a mark reports one of those two
conditions — the error path, the effect outcome, and the node box and leaders
that draw them. It keeps reaching for the raw marks where it is reporting
something else: a cut edge, the added and removed lines of a diff, and the
provenance stamp are not walk conditions, and their exceptions are argued
where they are declared. The two roles are the same amber and green in the
sheet theme, so most of this is invisible; the point is the theme that answers
differently. In the site theme caution folds to plain ink, so a sheet asking for
caution got nothing where it needed a mark most, and asking for the path gets
redline — which is what an error in flight actually is.

## Considered Options

**Colour by node role was asked for, and is declined.** Issue #77 reported the
tree as hard to scan and asked for hue by node type. The answer is no, and it is
measured rather than tasteful. Under deuteranopia this palette has one axis,
yellow to blue: amber and green sit at the yellow end 1.16:1 apart, and syntax
sits at the blue end. Every candidate fifth hue lands within 1.34:1 of something
already in use, and violet lands on syntax at 1.03:1. Amber and green survive
that gap only because each carries a glyph and there are two of them. A node's
role is also an **open vocabulary** — any word, which the page prints and
nothing branches on — so there is no closed set to assign hues to even if there
were hues to spend. The answer to a sheet that reads monochrome is these two
hues **in more places**, never more hues, which is what the effect-outcome chip
and the path outline are.

**Adding a token in the tool was rejected.** #79 forbade it and this keeps that
rule: the sheet declares no colour of its own. A role that only groundtrack
needs is still a system-wide decision, because the value it resolves to has to
differ per theme, and only the theme knows what it carries.

**Replacing `state` with a fourth value was rejected** in favour of a second
field. The tree now tells the frame the walk is *in* from the frames waiting
under it, which is most of the rows on a deep stack. Making that a fourth
`state` would have changed what `--text` prints and what the checks read, for a
distinction only the page draws. `top` is a boolean beside `state`, and `path`
is one word beside the full `error.how`, for the same reason: the marks that can
only say one thing get their own field, and the exhaustive record stays.

## Consequences

**`caught` is a colour now, and in the sheet theme it is green.** #84 drew it in
full ink only because it had no token to reach for. Where the path stops is
exactly what `path-caught` names, and the same role paints an effect that
landed, so a listing and the tree beside it mark one outcome the same way. In
the site theme it folds back to ink, as green is not part of that theme and a
walk sheet is not a licence to import one.

**No position depends on hue, and this is load-bearing.** Each carries three
channels: an outline inset just within the row's box, a glyph before the name,
and the word itself in a chip after it. Read the sheet in one ink and the path is
still a path. The outline is whole and not a stripe down one edge, which Vellum
refuses. It sits just inside the walk-state border, which is drafting order: the
object outline outermost, its annotation within.

**One consequence accepted rather than overlooked**, and the design system's own
note anticipates it: in the site theme the state rule and the caught outline are
both ink, so on a row that is both the running frame and the one that caught,
the two abut into a single box line and stop being separable. The glyph and the
word carry the position there, which is the whole reason every position has a
second channel.

**The drawing is not left entirely alone, and #84's "the drawing is unchanged"
stops being true here.** Its node box and its effect leaders report the same two
conditions the tree does, so they ask for the same roles. In the sheet theme that
is the same amber and green; in the site theme the node that raised goes from
plain ink to redline, because caution folded to ink there and the path does not.
That is the change working as intended rather than a regression — a node that
raised had no mark in the site theme and now has one — but it is a visible
change to the drawing and it is recorded rather than slipped through.

**A box that throws does not rely on its border colour.** While the error is in
flight it carries the tree's lozenge and the word `thrown`, or `threw` once its
frame has left. That word takes the place of `running` or `waiting`.

**The drawing's on-stack outline wears the state rule (#85).** Ink 30 measures
1.94:1 on sheet paper, 1.89:1 on site paper and 2.25:1 on dark, under the 3:1 a
stroke carrying a signal is held to. So it takes `--vl-state-rule` (3.92:1,
3.68:1 and 5.18:1), the stroke the tree already uses. `.nd--active` is set per
node, so one box can stand for several call sites and the running-frame
distinction the tree makes has no box to land on. The drawing says only that a
box has an open frame; the chip on the box, summed over its sites, says running
or waiting, except on a box that throws. The open box keeps its own outline when
it is also on the stack, which it is on every step: `.nd--sel` is declared after
`.nd--active`, and the two rules have the same weight, so the later one wins.
The open box then loses its on-stack ring, and the chip still says which frame
is running. The cold box, the unwalked wire and their arrowheads stay at ink 30
as construction ink: they mark a call that has not happened, not a position, and
the system holds hairlines and leaders to no floor.

**One word per row is read off the filtered path, never off the fold's raw
entries.** The fold records a throwing frame twice — thrown, then passed through
as it unwinds — so the last raw entry for that site says *passed through* and
would strip the mark off the one row a reader looks for first.
