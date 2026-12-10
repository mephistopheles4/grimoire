# The pane and the panel share one view

Recorded in GRIM-374 from spec 0032, still in force.

**The need.** The Claude Code pane and the Brigade panel in the apps kept their
own copies of which cards show, their groups and their words, and the copies
drifted.

**Decision.** One shared file, `brigade/view-model.mjs`, holds those rules and
the level's words, and imports nothing. The mod loads it, the service loads it
for a lead's snapshot, and the panel's page gets it wrapped as a script. Each
surface keeps its own drawing.

**What it costs.** The file must run in Node and in a page alike, so it can
use neither's own features.

**Alternatives.** One drawing for both surfaces would fight the pane's terminal
and the page's HTML. Separate copies drifted.
