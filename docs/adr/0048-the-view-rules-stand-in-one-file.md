# The view rules stand in one file

Recorded in GRIM-374 from spec 0032. Its part on two surfaces went with the
Brigade pane, in [ADR 0096](0096-the-brigade-page-is-the-one-view.md).

**The need.** The rules of which cards show, their groups and their words are
used by the Brigade page, by the service that makes a lead's snapshot, and by the
mod, for the lead's notes. While each kept a copy, the copies drifted.

**Decision.** One file, `brigade/view-model.mjs`, holds those rules and
the level's words, and imports nothing. The service loads it for a lead's
snapshot, the mod loads it, and the page gets it wrapped as a script.

**What it costs.** The file must run in Node and in a page alike, so it can
use neither's own features.

**Alternatives.** Separate copies drifted.

## How this was decided

- **2026-12-25.** GRIM-678 took the Brigade pane out, and with it the
  words and rules that the file kept for each surface.
