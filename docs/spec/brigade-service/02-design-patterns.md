# Brigade service design patterns

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [One service, many shims](#one-service-many-shims)
- [The hello settles who is calling](#the-hello-settles-who-is-calling)
- [Every harness through one adapter shape](#every-harness-through-one-adapter-shape)
- [A start is a fixed sequence](#a-start-is-a-fixed-sequence)
- [A request is held, never allowed by a model](#a-request-is-held-never-allowed-by-a-model)
- [Messages wait in an inbox](#messages-wait-in-an-inbox)
- [A session asks to come back](#a-session-asks-to-come-back)
- [The owner takes a member into a terminal](#the-owner-takes-a-member-into-a-terminal)
- [A lead's inbox is a queue into its chat](#a-leads-inbox-is-a-queue-into-its-chat)
- [A voice room's turn takes the routes a message takes, and none of its rules](#a-voice-rooms-turn-takes-the-routes-a-message-takes-and-none-of-its-rules)
- [One oracle is woken with facts](#one-oracle-is-woken-with-facts)
- [A lead's view is gathered once](#a-leads-view-is-gathered-once)
- [A change is told by a held call](#a-change-is-told-by-a-held-call)
- [Code tools read local disks and run nothing of the worktree's](#code-tools-read-local-disks-and-run-nothing-of-the-worktrees)
- [An edit's errors are found by comparison](#an-edits-errors-are-found-by-comparison)
- [Refusals come from fixed tables](#refusals-come-from-fixed-tables)
- [Pinned runtime packages load without bare specifiers](#pinned-runtime-packages-load-without-bare-specifiers)
- [Skill pages share the service without needing a brigade](#skill-pages-share-the-service-without-needing-a-brigade)

<!-- END doctoc -->

## One service, many shims

Each harness starts a shim as its MCP server. The shim passes each message to
the account's one service over a pipe, and starts the service when none
answers, from the newest copy of the plugin an app has installed, so an older
session brings back no older service. The service outlives the session that started it and exits when no
connection or member needs it. A test copy of the plugin gets its own service
and data folder, so a new version can be tried while sessions use the
installed one. A newer shim gets a service of its version once no member is
live.
An app may also rewrite a copy in place at the same version, and then no newer
shim asks for a restart. So the service takes a print of its own `brigade`
folder as it starts and looks again once a minute. Once the print has changed
and held still from one look to the next, the service counts as an older copy:
it waits until no member is live and ends, and the next service starts from the
new files. A lead whose copy is another build of the running version can also
restart the service from its own copy with `restart`, on the owner's word.
When none of these holds, a confirmed `restart` starts the service's own copy again:
the service starts the next one itself, so its environment is the one this
service had, and it tells no chat's shim to start one. It does the same when
the chat whose copy would start the next service has closed by then.

With `wait` beside `confirm`, a restart lets the turns under way end first. It
looks each time a member's state changes, and restarts once no member is
mid-turn or starting. Until then a message to a member is held, for an idle one
too, and none is steered into a turn; service notices and what is said in the
voice room still go out. After 15 minutes it gives up, hands out what was held
and tells each lead that asked.

A confirmed restart ends the members that speak the Agent Client Protocol.
Once their programs have ended, it writes the hand-over file, `hand-over.json`,
when the copy that starts next is this one's version or newer, and today's
`resume.json` alone toward an older copy. The hand-over file carries the members
it can resume, by id, with the lead key each is filed under; the registered
oracle; each lead's waiting messages from members and leads, with the numbers
they had; the messages held for each member; and whether its lead had paused
it. The owner's held messages and
a member's unread output go only as marks into the member's own messages
record: an entry's number and a SHA-256. The next service takes the file by
rename before any member resumes, reads it once as outside input and deletes
it. It rebuilds every first line from the sender's kind, which is never the
owner's or the service's, quotes every text as a send's, takes an owner's
message only when the record still holds it undelivered, registers the oracle
only past `join_as_lead`'s checks, and gives nothing to a lead or member that is
not there; a carried member it cannot resume is named to its lead, with what
it loses.

A carried member stays its lead's. The old service's `bye` tells each shim the
connection it had, the shim says so as it reaches the next one, and the lead is
filed under its new key with its id, its inbox and its members, also when the restart carried no member. A lead that does not come back
in 10 minutes leaves them as left. Until a member's turn to resume, and while it
resumes, it lists as `resuming` and holds what is sent to it. One that does not
resume keeps those messages, is listed with one of four fixed reasons, and each
sender's lead is told how many it holds back. Held calls answer as a confirmed
restart begins, and the calls under way get 10 seconds. A file over 10 minutes old, of a shape it does not know, or failing
its shape is deleted unused: the log gets a fixed word and the shape number,
and the next lead that calls is told in a fixed sentence. With no hand-over file, a
`resume.json` of today's shape is read as before. The members' own sessions are
then opened again one at a time. What an agent replays of an opened session is
dropped, because it is not news. A harness opens a session on settings of its
own choice, so each resume sets the model and effort of the member's start
again, and says so where the harness does not take them. A resume that fails
puts the member's record back as it was. A service that stops by itself, or
crashes, writes neither file.

News of lost messages crosses a restart too, as a member's id and a count that
the next service puts in its own words. For a crash, `holding.json` keeps, by ids
and counts alone, what no record shows: the ended members that still hold
messages, those that news on its way to a sender is about, and the news no lead
has taken. The next service reads it when it has no hand-over file that it can
use. It also keeps why a restart did not bring a member back, for the next
service to list and to tell the lead, after a restart too.
[One service decision](../../adr/0042-one-service-per-account-and-one-per-test-copy.md) ·
[Outside the app's job](../../adr/0083-windows-starts-the-brigade-service-outside-the-apps-job.md) ·
[Restart decision](../../adr/0039-the-service-restarts-on-the-owners-word.md) ·
[Hand-over decision](../../adr/0089-a-confirmed-restart-hands-the-brigades-state-to-the-next-service.md)

## The hello settles who is calling

A connection is settled once, at the hello: a member by the id its shim
brings or by a launch folder inside a live member's worktree, a lead
otherwise, and a stranger when the id is unknown. A lead's first call of any
tool mints its Brigade id, and a later call with the same conversation id, or
`join_as_lead` with the id, is that lead again. What a caller may see and
steer follows from that: a lead steers the members it started or took over,
and a member's connection never gets `view`, `answer`, `take_over` or `admit`. A
stranger may call nothing.
[Who may do what](../../security/brigade.md#the-brigade-service) ·
[Lead id decision](../../adr/0051-a-lead-is-whoever-names-its-brigade-id.md)

## Every harness through one adapter shape

Antigravity, Codex, Claude Code and an agent the owner names each run as a
child of the service that speaks the Agent Client Protocol, one JSON-RPC
message a line. The pinned `@agentclientprotocol/sdk` carries the protocol:
its framing, request ids, dispatch, `$/cancel_request`, the 64 MiB line limit
(its `maxMessageBytes`), and its answers to what it cannot take. An agent that
writes a line over that limit, a message nested deeper than 10,000 levels, or
one a handler of the service throws on, is ended, as before the SDK: the
service closes the connection, and ends the program of a connection that closed
while it runs. No request waits on an agent that has ended. Each
adapter only says where it may start, how its program is found and what its
agent reports. The rules for callers, inboxes and requests
live in one place, the same for every harness.
[Claude Code on ACP](../../adr/0041-claude-code-members-run-over-acp.md)

## A start is a fixed sequence

A start checks the folder and the harness's trust, fetches origin, makes a
locked worktree at the fetched commit, installs the repository's packages
from its lockfile, sets the model, the effort and then the mode, and sends a
fixed first turn. A worktree that cannot be made, or an agent that does not
open, ends the start in fixed words and leaves no lock. A failed fetch or
install is told in the answer, and the start goes on.

The pact may name a model whose id holds its effort. It is set as a model and an
effort where the agent offers them apart, and else by that id.

What an agent offers is known only once its session is open in the worktree,
so a model or an effort can be refused only after the worktree is made. When a
start fails there, after its worktree was made and before the service sent any
prompt, the one that turns Remote Control on included, the service takes back
what it made. It does so only when all of this holds:

- the agent's program has ended, and neither a stop, a restart nor a crash cut
  the start short;
- the worktree is a real folder, on its own branch, and the branch is still at
  the commit the start made it from;
- the folder holds no link, the install's included;
- on Windows, no program has its working folder or an open file there after 3
  seconds. Windows refuses to move such a folder, so the service moves it to
  `<name>.moving` beside it and back at once. A program that only runs from a
  file there is not seen. Linux and macOS have no such check.

It then runs `git worktree remove` with no force, for at most 2 minutes. Git
refuses for a changed or untracked file, whatever the owner's settings say of
untracked files, and for another's lock. The branch goes only if it is still at
that commit when git deletes it. Ignored files, such as installed packages, go
with the folder.

If anything does not fit, both stay, and only another's lock stays on. If git
stops partway, as it can on Windows at a program that runs from a file there
or at a path of over 260 characters, or the folder cannot be moved back within
3 seconds, the service tries nothing again and leaves what is left. The name
is called free only once the folder and the branch are both gone. The
refusal's `NEXT:` line keeps the reason's own next step and says whether the
name is free or the start needs another, and the service log says why
something stayed, in fixed words. A worktree that could not be made is left as
git left it, for the service cannot tell how far git came. The service removes
no other worktree. It names the ones that a lead's ended members left in that
lead's snapshot, for as long as it keeps their records, by looking whether each
folder is still there.
[Start decision](../../adr/0043-a-start-fetches-origin-and-installs-from-the-lockfile.md) ·
[Harness trust](../../adr/0037-a-member-starts-only-where-its-harness-trusts.md) ·
[Failed start decision](../../adr/0078-a-start-that-fails-before-its-first-prompt-takes-its-worktree-back.md)

An Antigravity member's stop ends the turn and closes the session before the
program's input. Each start of Antigravity's Remote Control, which `agy` makes
by itself at a sign-in to Windows once it was turned on, resumes what `agy`
counts as cut off. The service does not turn Remote Control on.

## A request is held, never allowed by a model

A member's permission request is held whole. The lead reads it and denies it
with a reason or passes it to the owner; either way the member carries on. Only
a press on the Brigade page allows, by the owner or whoever joined the phone room, and
the pass covers exactly the input they saw.
The service's own allow covers two fixed cases: a member code tool, called by
an Antigravity member or by a Claude Code member under the plugin's adapter, and
`voice_room`, called by a member that is in the voice room ([below](#a-voice-rooms-turn-takes-the-routes-a-message-takes-and-none-of-its-rules)).

**The pane key after a restart.** A Claude Code lead's mod signs its report, its
asks for the snapshot and the owner's phone commands with a key, the pane key,
which has its name from the Brigade pane that used it first. The service forgets
its keys when it ends,
and a first key is given to whoever asks first on a connection. After a restart
a lead's model has had turns, so the first ask then may be the model's. The mod
therefore proves that it held the key before:

1. With the first key, the service gives the lead's shim a renewal secret, which
   is worked out from the key. It adds no new secret to what a holder of the key
   could work out, and the shim never passes it on.
2. On the new connection, the waiting list carries a fresh nonce. The mod sends
   the nonce and a proof under the secret, and the shim checks the proof. The
   secret itself never travels, because a tool call's arguments can reach the
   owner's telemetry.
3. After a yes, both the shim and the mod replace the secret with the next one,
   worked out from the old secret and the nonce. So a program that saw a proof
   cannot use it again.

Each connection has one try. A second key ask on a connection contests its key,
and a contested connection renews nothing. In each failed case the lead's page and
phone commands are off, and every place that says so names one step, from one
source in the mod: restart Claude for a new key. An app restart starts a new shim, whose first
connection gets a key, an older running service included, so the step works in
the contested and the spent state alike; a chat whose copy the service says is
not its own is told to update the plugin too if the key stays off. No step names
`restart` with `confirm`, which ends members and which a model can ask for
(GRIM-561). That favours security over keeping the page: no business driver decides
it, and allowing more tries later is easy.
[Owner allows](../../adr/0036-only-the-owner-allows-a-members-request.md) ·
[Pane key](../../adr/0045-a-pane-key-comes-back-only-by-the-shims-proof.md) ·
[Code tools allow](../../adr/0044-member-code-tools-run-on-the-services-own-allow.md)

## Messages wait in an inbox

Each live member has one inbox in the service's memory, which a confirmed
restart hands to the next service in the hand-over file. A send to an idle
member is delivered; to a working member whose harness takes steering, it is
taken into the turn at the next tool call; otherwise it is held and goes out
in order when the member is idle. The lead alone interrupts or pauses a member
it steers. A member idle for over an hour takes a send only when the first line
names a cold wake.

A member that ends takes nothing more, so each sender of what it still held is
told. A crash leaves nothing that says whose messages were held. The next
service therefore tells every lead which members were live, beside the lead's
next answer.

While one message is being taken into a turn, nothing goes out as a prompt, so
no younger message jumps ahead of an older one. An Antigravity member takes a
message as a second prompt: `agy` answers the one before it at once and works on
under the new one, so the turn ends only when no prompt is open. While a
permission request waits, `agy` refuses the second prompt and the message is
held. A member on an `agy` older than 1.6.3 takes no message mid-work. Nor does a
Claude Code member on an adapter older than 0.117.0: its steer makes Claude Code
refuse the tool calls that wait, in the user's name. A version that can't be read
counts as older.

A pause or an interrupt waits at most 10 seconds for the turn to end. When the
member waits on a permission request, that request is answered as cancelled, and
so is one that arrives before the turn has ended: the agent may have sent it
before it read the cancel.
The mark of a pause goes when the member ends. A restart hands it to the next
service; a crash loses it.
[Inbox decision](../../adr/0040-any-session-sends-to-any-live-member.md) ·
[Mid-work decision](../../adr/0047-a-message-reaches-a-working-member-at-its-next-tool-call.md) ·
[Tool calls finish first](../../adr/0084-a-message-waits-for-a-working-claude-members-tool-calls.md)

## A session asks to come back

A session that was a member, and that a person stopped or opened again outside
the brigade, can ask to `rejoin`. Its lead sees the request as the asker's own
word, unverified, and decides with `admit`. An admission ties the session to the
member's record, and it makes the session no member: the tie lets it `report` and
nothing more, and what it could do before does not change.

- **How its words arrive.** A report, at most 20,000 characters, comes to the
  lead's `read` of that member under a fixed heading of the service's, and ends a
  `wait`. It is kept in memory alone.
- **What goes back.** The lead's `send` to a rejoined session ships switched off
  (`LEAD_SENDS_TO_REJOINED`) until the owner turns it on.
- **Who may allow.** The lead that started the member, or the last one to take it
  over, may allow, with one request open and from another connection than its
  own. So a new lead, and any lead after a restart of the service, allows once
  it has taken the member over, or taken its lead's id back with `join_as_lead`
  or after a confirmed restart; until then it may not. A request open while the
  member has no lead shows once a lead takes the member over, and the take-over
  leaves it open. With two or more requests open the lead can only refuse, and
  the owner's own press, under Waiting on you on the page, chooses
  one and refuses the others. The owner may also press where the lead could
  decide. Nothing admits by itself.

## The owner takes a member into a terminal

On a press by the owner, or by whoever joined the phone room, the service opens a terminal window that runs the holder
(`main.ts terminal <ticket>`). The holder claims its ticket over the pipe, and
only then does the member's own program end. While the owner has it, the member
keeps its worktree, its messages and its pause, its record on disk says
`stopped`, and `terminals.json` says the rest. See
[ADR 0094](../../adr/0094-a-terminal-claims-a-member-before-its-program-ends.md).

- **Two programs never run one session.** Each step waits until the other
  program is known to have ended. A process the system does not name counts as
  running.
- **The way back.** When the harness in the window ends, the service resumes the
  session. The member gets one line that says so, then what waited for it. Its
  lead gets one note. A member that was stopped before the press is stopped
  again.
- **Which pick counts.** The session's last answer since the window opened says
  the model and the effort: in Codex its adapter says them, in Claude Code the
  session's file does, and in Antigravity the transcript its own hook named. An
  effort counts only after a message with no skill or `ultrathink` that sets one.
  An effort that an environment variable forces, and a model that Claude Code
  itself moved to, read as picks. For a member that started on `default`, an
  answer on the model that `default` stands for is a pick of that model.
- **No pick is kept** where a file is missing or unreadable, where Antigravity
  runs without the plugin or the service restarted after its hook named the
  transcript, where the last answer is on a model the adapter does not offer by
  a plain name (Claude Code's long-context `[1m]` ones) or is over 32 MiB from
  the file's end, where a stopped member's service restarted before its next
  resume, or where Codex's adapter sets a model or an effort itself. A second
  window, opened before a stopped member is resumed, opens on what was kept, and
  a message in it decides.
- **When no window opens** within 20 seconds, the member works on, and the owner
  who pressed gets the holder's command to paste into a terminal. A phone never gets it.

## A lead's inbox is a queue into its chat

Each lead has an inbox of at most 20 messages in the service's memory, which a
confirmed restart hands to the next service with each entry's number, and
the panel's wake notes join it there. A deliverer that waits on the queue,
the Brigade page or the Brigade mod, brings each entry into the lead's chat
and says when the chat took it; only then does the entry leave. After three
failed tries an entry goes to the pull. While no deliverer waits, the inbox
rides beside the lead's next answer of any tool, except a call that carries
`engine`, whose answer goes to code. `wait` with no member waits on the inbox.

What the owner types reaches a chat only between two tool calls, so a `wait`
holds it back (GRIM-824). While a deliverer waits, a lead's `wait` answers at
once: a note wakes that chat. With none, it ends within 10 seconds. That
favours the owner's words over the turns a lead spends asking again. A member
has no deliverer, and its `wait` on a helper lasts up to 50 seconds.

A lead's inbox never turns its oracle away, and the lead can read it whole
(GRIM-558). `read` with no member takes every entry that waits, whatever the
cap, the routine rule or a deliverer would do. Past the hourly cap, a member's
message rides beside the lead's next answer and wakes it no more until a wake
leaves the hour. The oracle's messages have a room of their own, of 20, that
drops its oldest and says how many; they wake the lead at most once a minute.
At three quarters of the 20, and on each refused send, the service keeps one
note in the inbox that says how many wait, who was refused, and to call
`read`; it wakes the lead at most once in 5 minutes. A lead's `status` gives
the same two counts, with no message text. Each entry has a sender kind:
member, lead, oracle, owner's copy, service or note.

Only what matters wakes a lead (GRIM-403). A member's message that says only
moving, begins `PROGRESS:`, or repeats one it sent that lead in the last hour
is routine. A deliverer is not handed a routine message until a message that
wakes the lead goes with it, the Brigade mod says the lead's turn runs, or 15
minutes pass. The routine kinds are a closed list: every other message wakes
the lead, and needs no tuning.

The rule lives once, in [`routine.ts`](../../../brigade/routine.ts), which the
lead inbox, the panel's wake notes and the Brigade mod import (GRIM-425). A
pull request note the mod's rule calls routine waits as a
routine message does. A page sees no turn of its lead's to ride, so it goes
with the next wake note that wakes the lead, right after an inbox line that
wakes it goes to the page, or once it has waited 15 minutes. A message
to a lead from a session the service runs no member for carries the folder
that session's connection gave, beside its text and never in it, so the
Brigade mod can match it to a session it tracks by file.
[Delivery decision](../../adr/0052-brigade-lines-reach-the-leads-chat-by-incantations-path.md)

## A voice room's turn takes the routes a message takes, and none of its rules

Up to three chats can be in the voice room with the chat that runs voice.
Incantation's listener decides who answers. The service only carries: turns to
each joined chat, and its lines back. A listener of an older version lets nobody in:
it closes the link, or answers `closed`.

- **One link for each chat, from the service's side.** On `voice_room` with `do: invite`, or a press
  on **Add** on the voice page (incantation C124), the service connects to the listener's loopback channel, with the token from
  `run/listen.json`. The listener never connects to the service. A link holds
  one chat, and any message that is not exactly one of the shared ones ends it.
  A dropped link takes that chat out and no other, and nothing reconnects. The
  listener's answer to an invite brings the chat's name, and a turn may come right
  behind it, so the service keeps the name as it reads that line.
- **Lists of its own.** A turn goes by a lead's queue or a member's prompt or
  steer, but waits in a list beside the inbox. So it counts for no cap, no
  hourly limit and no cold-wake rule, and is in no messages file, no copy to a
  lead, no answer beside a tool call and no hand-over file. It goes ahead of
  the messages that wait. When the chat is out, the list is emptied, and a
  lead's deliverer is told which numbers to drop.
- **Taken, waiting or lost.** The service tells the listener what became of each
  turn. One that a lead's chat refuses is offered three times. One for a member
  that is paused, ending or in a terminal is lost at once.
- **The delivery speaks for the owner in one place.** Its heading stands for the
  `Heard` part alone. Each background part names its speaker, and quoted words
  can't end their quotes, start a line or hide a character.
- **The newest number is the key.** `say` and `working` need the number of the
  newest turn the chat took. An older one, or one it never got, is refused here
  and reaches no listener.
- **A member speaks with no permission request.** The service allows that call
  once, only when it knows the call by the marks that C31 trusts and only while
  that member is in the room. It denies any other request that names the tool,
  and holds none, since a held request keeps the line's words. Codex sends no
  request for the tool, because the tool's annotations say that it destroys nothing
  and stays on this computer.

## One oracle is woken with facts

The oracle keeps the big picture and steers nobody. One lead session registers
as it, in memory and across a confirmed restart in the hand-over file, and the
monitor's look wakes it: every 30 minutes while a
member works, and once for a problem its lead was told of 30 minutes ago that
is still there. The service supplies the moment and the facts. Whether a note
to the lead is worth it is the oracle's judgment, and what to do is the lead's.

A wake is the service's own message in the oracle's inbox, so it arrives as any
lead's message does. At most one waits there: the next one due writes it anew,
so the oracle reads the state of now and not a list of old ones. While it is
registered, the service refuses the session every tool that steers.
[Oracle decision](../../adr/0085-the-service-wakes-one-registered-oracle.md)

## A lead's view is gathered once

The service builds each lead's snapshot, `brigade.view/1`, from what it holds
or reads: member records and figures, requests and the owner's list, an app
lead's roster, ticks, log, marks and level, its `gh` results and its usage
sources. No adapter reads a file, runs `gh` or asks a host for lead data on its
own. A lead's members come from one query, by its connection and its
conversation when it has one, and each card's final word and group from the
shared `cardLook`.

Some of a lead's state is kept by its own host: a Claude Code lead's mod keeps
its roster, log, marks, ticks and level. That host reports them whenever they
change, proven by its pane key, and stays their writer. The service keeps the
last report in memory while the host is connected, and shows its time. A
harness that alone can give a figure gives it in the same neutral field, and
where a harness has none the field is absent.

A snapshot carries a header (schema, epoch, version, lead, audience, build
time, what was left out and which sections failed). It holds no path, session
id, token, key or link with a code in it, and names no harness or operating
system as a key. Each member lists the acts the service would take now; the act
itself still goes through its tool.
[One snapshot decision](../../adr/0074-every-brigade-adapter-reads-one-snapshot.md) ·
[Caps decision](../../adr/0076-a-snapshot-is-capped-and-names-what-it-left-out.md) ·
[Shape decision](../../adr/0077-the-snapshot-shape-lives-in-code-and-changes-by-major.md)

**What each adapter reads.** The service builds the snapshot, and every adapter
reads it:

- The page holds one call at a time, in an app and in a browser.
- A Claude Code lead's mod reports its state, signed with its pane key, when it
  changed, with or without a page. The page in a browser and the lead's own `view`
  read it.
- The lead's `view` answers for a lead on every harness. It says
  that the roster, log and level are not there for a lead that names no
  conversation and whose mod has reported nothing.
- A Claude Code lead's mod asks for its lead's snapshot too, signed with its pane
  key, holding one call at a time. It draws nothing from it: `read_context` takes
  the members' figures from it, and the pull request watch its reading. The
  level, which `read_autonomy` answers, stays the mod's.
- The decisions, with the search, the skipped ones and History's pages that the
  page names in its ask, are the service's work on the log, archive and marks in
  the mod's report.
- The service gathers what the Sessions tab draws of a Claude Code lead's cards:
  each session's live word and name, its model, its cache, its context and burn,
  and its last report. They are in the snapshot of a page. The mod's has the last
  context figure alone, and the lead's own `view` leaves them out and says so.
- The mod's snapshot has only what the mod reads, and a cap of its own under the
  size at which Claude Code saves an answer to a file (GRIM-756).
- The service hands that mod what its one query read of the lead's own open
  pull requests, for the pull request watch, which writes the lead's notes in the
  mod and asks GitHub nothing (GRIM-691). With no service there are no notes and
  one line that says so: a query of the mod's own for that time would keep a second
  reader, with its own bounds.
- A mod that holds no pane key, as when another call asked for the connection's
  key first, can neither report nor ask. `/brigade` then says that the page did not
  open and names the step back to a key (GRIM-561). A plugin reload keeps the key: the mod takes it back
  from its session state (GRIM-523).

## A change is told by a held call

Each snapshot has a version, a number that names its content for that lead,
and the service has an epoch for each start. An adapter asks with what it last
drew, and the service answers once the snapshot differs, or after 20 seconds
with no change. While a call is held the service builds the snapshot again
twice a second, because some changes come with no notice. A held call holds up
no restart. The reads of `gh` and usage keep their own pace, once for all
adapters.
[Held call decision](../../adr/0075-an-adapter-learns-of-a-change-by-a-held-call.md)

## Code tools read local disks and run nothing of the worktree's

The code tools take a file's full path from any chat, open only local paths,
and run language servers the service installed. A project's own TypeScript
runs only for Claude Code, in a checkout Claude Code's list trusts. A member changes
only its own worktree. A Claude Code lead changes its own, and any other change
needs the caller's own app to trust that checkout. A change that would touch a file
outside, through a link, or changed meanwhile changes nothing.

**Answers are fresh, and say when they are partial.** A language server watches
nothing by itself, so each call first looks through the project and sends the
server what is new or changed. A server is given at most 2,000 source files of
a project, each of at most 1 MiB, and an answer says when there are more or
larger ones. One server serves one language of one project in one worktree. It
ends after 15 idle minutes, or 2 for a project's own TypeScript 7, and at most 6
run at once.

**A rename reaches one project.** When the symbol is defined in another project
of the worktree, or is a method that overrides or implements one there, the
rename changes nothing and says so, because that project's other files are not
searched. pyright does not report a base class outside the project, so a rename
in Python warns that such a class is left as it was. Where an edit keeps the old
name for other code, as in `new as old`, the answer counts it.
[Code tools](../../security/brigade.md#the-brigade-service)

## An edit's errors are found by comparison

After an edit, the service asks the language server about the file's old text
and its new text in one use, and tells the agent the difference. So an error
that another file's change brought, or whose line only moved, is not told as
this edit's. No edit is held up: a late answer is silent, and its errors come
with the chat's next edit.
[Why](../../adr/0080-an-edits-errors-come-unasked-and-hold-nothing-up.md) ·
[The hooks and what an app runs](../../security/brigade.md#the-brigade-service)

## Refusals come from fixed tables

Every refusal, start failure and restart notice is a fixed sentence from the
service's word tables, followed by a `NEXT:` line. An agent's or a program's
own error text goes to the service log, never into an answer, a record or a
start log.
[Refusals rule](../../../AGENTS.md#refusals)

## Pinned runtime packages load without bare specifiers

The service uses `@modelcontextprotocol/sdk`, `@modelcontextprotocol/ext-apps`,
`@agentclientprotocol/sdk`, `vscode-jsonrpc`, `ws`, `smol-toml`, `parse5`, `qrcode-generator`, `marked`, `@peculiar/x509` and `reflect-metadata` from a pinned non-manifest lockfile pair in `brigade/deps/` (mirrored
in `tests/container/` for the container image). `deps.ts` checks
`GRIMOIRE_DEPS_DIR`, else installs atomically with `--ignore-scripts
--omit=optional` into `<data>/deps/<lockSha256_16>/` (a caller that passes
`canInstall: false`, as the voice server does, only reads that folder and
refuses when it is missing), and loads modules by
resolved path so the root `package.json` holds scripts only, with no dependency, and no
import that runs is a bare specifier. `BrigadeTransport` (`wire.ts`) and the pre-dispatch shim in
`tools.ts` delegate MCP JSON-RPC handling to the SDK `Server` while preserving
`brigade:` control lines, `C51` socket flush commits, pre-`initialize` calls,
repeated `initialize`, raw `params._meta`, and exact JSON-RPC error codes.

## Skill pages share the service without needing a brigade

`skill-pages.ts`, `skill-page-tools.ts`, and `skill-web.ts` let any lead or
standalone session open, read, drive, and close interactive `eagle-eye`,
`contract`, and `groundtrack` pages without a Brigade roster or spawned
members, while isolating members and strangers. Submissions in Claude Code enqueue
through `members.enqueueLeadNotice` (`[brigade]` non-routine notice) for
immediate `lead-relay` delivery, and held MCP App `poll` calls release
immediately on restart. `page-files.ts` has each page file checked in a worker process with a
memory limit and a deadline, so the service parses none. [Skill-page decision](../../adr/0081-skill-pages-on-brigade-mcp-and-mcp-apps.md) ·
[Page-link modules](../page-link/03-modules.md)
