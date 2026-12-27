# Brigade panel design patterns

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [One snapshot, one page](#one-snapshot-one-page)
- [The lead reads what the page shows](#the-lead-reads-what-the-page-shows)
- [The page loads only itself](#the-page-loads-only-itself)
- [Allow and the level are a person's presses](#allow-and-the-level-are-a-persons-presses)
- [A raise of the level must be logged](#a-raise-of-the-level-must-be-logged)
- [A lead's records are its own](#a-leads-records-are-its-own)
- [Watches note once and keep memory only](#watches-note-once-and-keep-memory-only)
- [The page and the mod deliver the lead's queue](#the-page-and-the-mod-deliver-the-leads-queue)
- [Reads are checked, capped and drawn as text](#reads-are-checked-capped-and-drawn-as-text)
- [Refusals name their next step](#refusals-name-their-next-step)

<!-- END doctoc -->

## One snapshot, one page

The rules for which cards show, their groups, their words and the level's
words live in one file that imports nothing. The service loads it to build a
lead's snapshot, the mod loads it for its notes, and the page gets the same file
wrapped as a script.
[Shared rules](../../adr/0048-the-view-rules-stand-in-one-file.md)

The service runs `cardLook` for each card and puts the final word and group in
the snapshot. The page draws what it is given and works out no look from a raw
state. It holds one call for the snapshot, which the service answers on a
change. A Claude Code lead's mod holds one too, for its pull request watch and
`read_context`, and makes it, and its report of the lead's state, through one
client that meets a missing service, a refusal and a bad answer the same way each
time. The service keeps which cards are dismissed and where History was cleared, for every page of a lead. A press on
the page for a Claude Code lead goes to that lead's mod, which checks it against its own files,
writes it there and reports.
[What each adapter reads](../brigade-service/02-design-patterns.md#a-leads-view-is-gathered-once) ·
[One snapshot](../../adr/0074-every-brigade-adapter-reads-one-snapshot.md) ·
[Held call](../../adr/0075-an-adapter-learns-of-a-change-by-a-held-call.md)

Each answer redraws the whole page through `draw.js`, a small keyed renderer that the
voice page uses too, which changes only what differs.
[Own renderer](../../adr/0100-the-brigade-page-keeps-its-own-renderer.md)

## The lead reads what the page shows

The lead's `view` tool answers the same snapshot as the page, built for the
lead: capped at 24 KiB, by section on request, with outside text that no lead
tool gave before (a pull request's title) left out and named as omitted.
Every cut is named in the snapshot's header. A request's whole input and a
member's messages stay reads of their own. One section asked for alone has the
whole cap. When it is still too long it loses rows, and is never left out
whole. The level to act by comes
from `read_autonomy`, whose answer carries the rules for it.
[Caps decision](../../adr/0076-a-snapshot-is-capped-and-names-what-it-left-out.md)

## The page loads only itself

The panel's page is one document whose policy names its own script and style.
It loads nothing else, makes no markup from a string, and keeps hostile text as
text. A link opens only on a press, through the app, to a plain `https`
address. [Panel design](../../../brigade/panel/DESIGN.md)

## Allow and the level are a person's presses

A member's request, or an entry on the owner's list, is allowed only by a
press on the page, by the owner or whoever joined the phone room: in an app's panel
through the page's own tools, in a browser, or on a joined phone. A model can
drive a browser page; whether a lead presses Allow there is left to its
judgment and the owner's auto mode, with no rule of the panel's. The same goes
for what the owner writes to a member and presses for the lead (GRIM-566), and
for Admit and Refuse on a request to rejoin.
[Owner allows](../../adr/0036-only-the-owner-allows-a-members-request.md) ·
[Mod's key](../../adr/0045-a-pane-key-comes-back-only-by-the-shims-proof.md)

## A raise of the level must be logged

The autonomy level changes only by a press on the page or the owner's typed
`/brigade manual`, `/brigade auto` or `/brigade turbo`. A raise that cannot be
logged does not happen, while a lowering happens logged or not. A reload of the
mod and a reopening of the chat keep a level whose record passes its check, and
a clear ends it. The lead reads the level through `read_autonomy`.

A reload and a reopened chat still hold what the owner said, so the level goes
on there, however long the chat was closed. A clear loses the chat and the goal
in it, so the level ends. A level counts after a reopening only while the entry
that set it is the last one for the level in the decision log, so a lowering
still holds when only one of the log and the stored record could be written. In doubt it is Manual, which one press
undoes.

## A lead's records are its own

Each lead's roster, decision log, marks and level are its own: by session id in
Claude Code, and by conversation in an app the service serves. The Decisions
tab and the cards draw nothing from another lead's files.
[Decisions tab](../../adr/0017-the-decisions-tab-draws-only-the-current-leads-log.md)

A full log archives before it writes. The archive part goes first and the log
after it: a failed archive write leaves the log unwritten, and a failed log
write leaves the moved entries in both, where the tab draws them once. A damaged
newest part is never written; the next number takes the entries. An older damaged
part is left as it is, and its entries do not draw. A part that reading has
emptied stays on disk, so the later parts are still found. One refusal is
left, when the log holds only open waits, their answers and the Owner, Pane and
alarm entries, which neither drop nor move.
[Archive decision](../../adr/0046-a-full-decision-log-archives-and-never-drops-the-level.md)

## Watches note once and keep memory only

The quiet watch, the pull request watch and the roster reminder are plain
TypeScript modules with no engine import, so `node --test` runs them. They
keep their state in module memory, hand the lead one note when something
changes, tell nothing while the lead works, and only what still stands after.
A member that goes idle is noted once, by the sitting watch
([`sitting.ts`](../../../brigade/sitting.ts)), after 20 minutes with no send
from the lead. The quiet watch notes only a member whose session vanished or whose run
finished or failed. A member it
follows by its session file counts as heard when it messages its lead through
the service: the relay hands the watch the launch folder its queue entry
carries, once an entry, and the card whose one session row ran there is heard.
That folder is the sender's own word, as a cross-session message's name is.

The quiet watch waits 2 minutes after a member vanished, finished or failed, and leaves
at least a minute between two notes. Some members it never names: one that was
stopped, which is the lead's own doing; one that waits on a permission request,
which shows as waiting; one in the cloud or on another machine, which has no row
here; a crashed session whose file still says `busy`; one whose service no
longer answers; and any after a read that was not complete.

Claude Desktop's own Auto-fix does not replace the pull request watch. Only a
Desktop session is offered its tools, it refuses a pull request that the account
signed in to `gh` did not open, and it has no event for "ready to merge".

The watch has accepted gaps. In an organisation's repository no review
counts as the owner's approval, because GitHub gives `OWNER` only to the account
that a repository belongs to. Checks that never finish give no note, and neither
does a run that is queued and never starts. The note of a missing CI run also
comes, once per head, for a pull request whose files or target branch no workflow
covers. It does not come where none of the 5 most recently updated merged pull
requests ran CI, and where CI is not GitHub Actions another app's check can hide a
missing run. A reload starts its count over.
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

A wake note for an app's lead waits until the finish or failure it names has stood for 5
seconds and the lead has made no Brigade call for 15, nor, in Antigravity, an edit
that its hook tells the service of. The service sees no other work, so a note can
cut a turn that uses only other tools; the head-chef skill says how to go on. Checks and reviews are read for these notes only while
a page is attached. While the page is closed, `status` says that automatic notes
are paused.

How a wake shows differs by app. In Claude Code a wake is the mod's prompt, and
its row draws as one dim line naming what woke the lead, such as `Brigade:
worker wrote` or `Brigade: build-1 stopped`, in every form of the chat: the engine puts a
plugin's prompt under a speaker label and calls a short one expanded, so the
full text shows in no view of the chat, while the stored prompt and what the
lead reads keep it. A member's own words never reach that line. In Codex and
Antigravity the page puts the wake note's text into the chat as the app draws
any such message, with its `[brigade]` tag, and no plugin draws it shorter.
[Delivery decision](../../adr/0052-brigade-lines-reach-the-leads-chat-by-incantations-path.md)

## Reads are checked, capped and drawn as text

The mod reads the files it keeps for the lead, before it reports them, with a
strict shape check and a size cap. The page checks
the snapshot with the shared `checkView`, and a section
that fails is told of in its own tab while the rest still draws. A snapshot of
a shape version the page does not read draws one fixed line and no lead
data. [Shape decision](../../adr/0077-the-snapshot-shape-lives-in-code-and-changes-by-major.md) The page draws each hidden character visibly.

## Refusals name their next step

The mod's tools and commands refuse with a fixed line and a `NEXT:` line, and
a refused call changes no file.
[Refusals rule](../../../AGENTS.md#refusals)
