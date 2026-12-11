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

## Allow and the level are the owner's presses

A member's request, or an entry on the owner's list, is allowed only by the
owner's press: in an app's panel through the page's own tools, in a browser
page, and in the Claude Code pane with an HMAC from the pane's key. A model can
drive a browser page; whether a lead presses Allow there is left to its
judgment and the owner's auto mode, with no rule of the panel's.
[Owner allows](../../adr/0036-only-the-owner-allows-a-members-request.md) ·
[Pane key](../../adr/0045-a-pane-key-comes-back-only-by-the-shims-proof.md)

## A raise of the level must be logged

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
The quiet watch holds the service's routine rule
([`routine.ts`](../../../brigade/routine.ts); GRIM-425): a note that names only
members whose record says their turn ended on a routine word goes to the lead
relay as routine, and waits as a routine message does. A member the watch
follows by its session file counts as heard when it messages its lead through
the service: the relay hands the watch the launch folder its queue entry
carries, once an entry, and the card whose one session row ran there is heard.
That folder is the sender's own word, as a cross-session message's name is.
[No idle rule](../../adr/0019-the-brigade-mod-holds-no-idle-rule.md)

## The page and the mod deliver the lead's queue

The lead's queue lives in the service. In Antigravity the page waits on it
with `panel_next_wake`, sends each entry into the chat with `ui/message`, and
reports with `panel_wake_sent` whether the chat took it. In Codex the page
first shows the owner a sentence with a code, and delivers only after the
owner says it was sent in that chat; a service that starts again names a new
code, and the page asks again. In Claude Code the mod's lead relay holds the
queue call and puts each entry in as a prompt between turns, or on the next
tool result while the lead works, one prompt after another with Incantation's
voice relay. The mod's own notes take the same path.

How a wake shows differs by app. In Claude Code a wake is the mod's prompt, and
its row draws as one dim line naming what woke the lead, such as `Brigade:
worker wrote` or `Brigade: build-1 went quiet`, in every view: the engine puts a
plugin's prompt under a speaker label and calls a short one expanded, so the
full text shows in no view of the chat, while the stored prompt and what the
lead reads keep it. A member's own words never reach that line. In Codex and
Antigravity the page puts the wake note's text into the chat as the app draws
any such message, with its `[brigade]` tag, and no plugin draws it shorter.
[Delivery decision](../../adr/0052-brigade-lines-reach-the-leads-chat-by-incantations-path.md)

## Reads are checked, capped and drawn as text

The mod reads what the service, the roster tool and the transcript wrote with
a strict shape check and a size cap. A file that fails is told of in its own
tab, and the rest still draws. Control sequences and hidden characters do not
reach the pane, and the page draws each hidden character visibly.

## Refusals name their next step

The mod's tools and commands refuse with a fixed line and a `NEXT:` line, and
a refused call changes no file.
[Refusals rule](../../../AGENTS.md#refusals)
