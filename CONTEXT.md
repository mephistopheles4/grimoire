# grimoire

Skills, agents and a Claude Code mod that help one owner run AI work, with
the owner's judgment kept above the agents'.

**Part**:
A boundary of the app with its own folder under `docs/spec/`.
_Avoid_: module, component, area

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [Brigade](#brigade)
- [mirari](#mirari)
- [Incantation](#incantation)

<!-- END doctoc -->

## Brigade

**Lead**:
The session that starts, briefs and relays between the other sessions of a
brigade, under the head-chef skill.
_Avoid_: head session, orchestrator

**Brigade lead id**:
A lead's lasting id in the Brigade service, 32 hex digits, minted at the
lead's first call of a service tool. Members and other leads reach the lead
by it with the service's `send`.
_Avoid_: lead name, session title

**Member**:
A session that the Brigade service runs for a lead, from its start until it
ends. It has a name, a worktree and one lead at a time; one whose lead's chat
is gone keeps that lead on its record, marked as gone. Resuming it goes on
with the same member.
_Avoid_: worker, agent, subagent

**Message**:
What someone sends with the service's `send`, or the owner types to a member on
the Brigade page. It goes to one member or one lead, and its first line names
who sent it. What the service itself tells a lead or a member is a note.
_Avoid_: prompt, ping

**Held**:
Taken by the service and not yet delivered. The sender is told so, with the
reason, such as: the member works, is paused or is resuming, or the message is
for a lead, whose inbox holds it.
_Avoid_: queued, pending, waiting message

**Delivered**:
Given to the member's program or to the lead's chat. It says nothing of
whether it was read: one delivered mid-work is read at the member's next tool
call, and a pause or an interrupt before then can drop it.
_Avoid_: received, read, sent

**Restart**:
A Brigade service ends on the owner's word and a new one takes its place, with
a hand-over between them. A service that crashes, or ends by itself once no
member is live, leaves no hand-over, so what follows it is no restart.
_Avoid_: reload, relaunch, update

**Hand-over**:
What a service that restarts leaves for the next one: the members to resume,
the held messages, what no lead has read yet, and the oracle. It is used once
and lasts 10 minutes. When a member goes to another lead, that is a take-over.
_Avoid_: handoff, migration, state file

**Oracle**:
The session that holds the big picture across active work for the owner, under
the oracle skill, and sends a lead short notes. It steers no member. One may
register with the Brigade service, which then wakes it.
_Avoid_: second lead, supervisor

**Sitting note**:
The note the Brigade service or the Brigade mod gives a lead when a member has
sat idle for 20 minutes.
_Avoid_: idle ping, heartbeat, poll

**Quiet note**:
The one turn the Brigade mod hands the lead naming `working` members whose
session vanished, or whose run finished or failed, with no report since its
last message to them.
_Avoid_: silent stop, nudge

**Pull request note**:
The one turn the Brigade mod hands the lead naming members, and pull requests with no session, whose pull request
has failed checks, a conflict, an approval or a new review, has had no CI run on
its head, is ready to merge, is approved and green but still a draft or blocked,
had its target branch move, or can't be read.
_Avoid_: PR alert, Auto-fix event

**Autonomy level**:
How far the lead may decide on its own in one lead session: Manual, Auto
or Turbo. Only the owner sets it, or whoever joined over Remote: by a
press on the Brigade page, or with the `/brigade manual`, `/brigade auto` or `/brigade turbo` command.
_Avoid_: auto mode, autonomy switch

**Remote**:
The one place on this computer that phones join, for voice, the Brigade page or both. It has two ways in: at home, over the home network or its VPN, and away from home, over Tailscale once somebody chose that.
Joining is its only gate: whoever joined can do everything the owner can.
People read **Remote**. Code, the fixed lines to a lead, the specs' own text, the ADRs and the security documents may say the phone room. Where people read it, Claude Code's own feature is **Claude's Remote Control**.
_Avoid_: Multiplayer voice, multiplayer session, lobby; Remote Control alone

**Join link**:
The address of one of Remote's two pages, `/voice` or `/brigade`, with the room's join code after `#join=`, as text and as a QR code. Opening it and pressing Join lets a phone in. Each way in has a link and a code of its own.
_Avoid_: one-time link, invite

**Decision log**:
The lead's record of each decision taken or relayed, one entry per decision,
newest first.
_Avoid_: decision register, audit log

**Decision archive**:
The entries a full decision log moved out unread or flagged, kept beside it in
parts the Decisions tab still draws, until the owner reads them without flagging them.
_Avoid_: overflow, backlog

**Decision source**:
Who a decision log entry says decided: Owner (a press on the Brigade page, by the owner or by someone who joined by phone, whom the entry then names, or the
owner's `/brigade manual`, `/brigade auto` or `/brigade turbo` command), Pane (a level set back to Manual because a reload, a reopening of the chat or a start of the Brigade service could not confirm it), Not from a press (a level change no press made; the mod reads
it in an old log and writes none), Lead (the lead's own pick) or Relayed (the
owner's answer as the lead passed it on).
_Avoid_: author, origin

## mirari

**Meta note**:
A small block about how the person and the agent are thinking, not about the work
itself.
_Avoid_: feedback, slip, catch

**Move**:
A step in thinking with a name, such as linking two things or asking what
something is for.
_Avoid_: technique, pattern

**Ledger**:
The person's private file of meta notes, moves and doubts, one entry a line, with
one file for each app.
_Avoid_: log, journal, memory

## Incantation

**Voice room**:
A voice chat that up to three other chats may join. The listener places each turn with
one of them.
_Avoid_: conference, party; multiplayer, which is people on phones

**Room chat**:
The chat that runs voice in a voice room.
_Avoid_: first chat, host

**Joined chat**:
A chat that was brought into a voice room, beside the room chat.
_Avoid_: guest, second Wisp
