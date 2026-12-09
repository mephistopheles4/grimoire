# Brigade panel design patterns

## One view, two drawings

The rules for which cards show, their groups, their words and the level's
words live in one shared file that imports nothing. The mod loads it in Claude
Code, the service loads it to build a lead's snapshot, and the panel's page
gets the same file wrapped as a script. Each surface keeps its own drawing.
[Shared view](../../adr/0048-the-pane-and-the-panel-share-one-view.md)

## The page loads only itself

The panel's page is one document whose policy names its own script and style.
It loads nothing else, makes no markup from a string, and keeps hostile text as
text. A link opens only on a press, through the app, to a plain `https`
address. [Panel design](../../../brigade/panel/DESIGN.md)

## Only a press acts for the owner

The page's own tools are hidden from the model and refused to it. A press in an
app's panel goes through those tools; a press in the Claude Code pane carries
an HMAC with the pane's key. A press that came after its buttons moved, or on a
card that changed, does nothing. A browser page denies and leaves, and allows
nothing. [Owner allows](../../adr/0036-only-the-owner-allows-a-members-request.md) ·
[Pane key](../../adr/0045-a-pane-key-comes-back-only-by-the-shims-proof.md)

## The level is the owner's, and a raise must be logged

The autonomy level changes only by a slider press or the owner's typed
`/brigade manual`, `/brigade auto` or `/brigade turbo`. A raise that cannot be
logged does not happen, while a lowering happens logged or not. A reload of the
mod keeps a level whose record passes its check, and a clear or a resume ends
it. The lead reads the level through `read_autonomy`.

## A lead's records are its own

Each lead's roster, decision log, marks and level are its own: by session id in
Claude Code, and by conversation in an app the service serves. The Decisions
tab and the cards draw nothing from another lead's files.
[Decisions tab](../../adr/0017-the-decisions-tab-draws-only-the-current-leads-log.md)

## Watches note once and keep memory only

The quiet watch, the pull request watch and the roster reminder are plain
TypeScript modules with no engine import, so `node --test` runs them. They
keep their state in module memory, hand the lead one note when something
changes, tell nothing while the lead works, and only what still stands after.
[No idle rule](../../adr/0019-the-brigade-mod-holds-no-idle-rule.md)

## Reads are checked, capped and drawn as text

The mod reads what the service, the roster tool and the transcript wrote with
a strict shape check and a size cap. A file that fails is told of in its own
tab, and the rest still draws. Control sequences and hidden characters do not
reach the pane, and the page draws each hidden character visibly.

## Refusals name their next step

The mod's tools and commands refuse with a fixed line and a `NEXT:` line, and
a refused call changes no file.
[Refusals rule](../../../AGENTS.md#refusals)
