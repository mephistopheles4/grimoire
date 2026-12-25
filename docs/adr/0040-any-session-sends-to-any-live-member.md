# Any session sends to any live member

Recorded in GRIM-374 from specs 0042, 0007 and 0055.

**The need.** Members need to talk to each other without the lead relaying
every line. The machine and the account are inside the trust boundary, so a
brigade's members need no wall between them.

**Decision.** Any session that reaches the service may send to any live
member but itself, and to any lead by its Brigade id or name. The message's
first line names the sender. Each member has one inbox, held in the service's
memory. A member idle for over an hour takes another session's send only from a
lead, and only when the first line is `COLD WAKE: <reason>`, so a stale session
does not wake by accident. The owner's own message from the Brigade panel wakes
it with no such line. Other members' messages wake one member at most 30 times an hour;
past that they wait, and a lead's message goes at once. While a confirmed restart waits for
turns to end, every message to a member is held ([ADR
0039](0039-the-service-restarts-on-the-owners-word.md)).

A lead has an inbox of its own, with no cold-wake rule
([ADR 0052](0052-brigade-lines-reach-the-leads-chat-by-incantations-path.md)).
Past the hourly cap a member's message to its lead still arrives, beside the
lead's next answer, and only waking is capped
([ADR 0090](0090-a-leads-inbox-lets-every-message-reach-it.md)).

A confirmed restart toward a version that can read it hands the waiting messages
to the next service in a file that is deleted once read
([ADR 0089](0089-a-confirmed-restart-hands-the-brigades-state-to-the-next-service.md)).
No other file holds what another session sent and is still waiting. The owner's
own messages to a member are kept in that member's record.

**A name that lists twice is refused.** This is for Claude Code's own message
tool, which reaches sessions the service doesn't run. A session with Remote
Control lists twice under one name: on this machine, and as its Remote Control
row. The Brigade mod refuses a lead's message to such a bare name, and the
refusal names the row to use, as `name [ref]`, for the lead to send to itself.
The mod never changes the address: auto mode judges the input the lead wrote,
and it blocked every message whose address the mod had changed (GRIM-298).

**What it costs.** A member's text is data to its reader: a message can carry
instructions from any session, and the reader must weigh them as such. A cloud
session neither sends nor receives, because it has no shim that reaches this
service. A route for one would cross the machine's boundary, and needs a decision
and a security review of its own.

**Alternatives.**

- **Inboxes walled per brigade** would make every exchange go through the lead.
- **An inbox always kept in a file** would add a lasting store to protect.
- **Checking a sender against the engine's status files,** as members once did
  for their lead. It stopped no attacker, since a process of the same user can
  plant a status file. It stalled sessions when a file lagged, and cost about a
  third of a member's start prompt. Who counts as a lead, and the risk the
  owner accepted there, is in
  [ADR 0051](0051-a-lead-is-whoever-names-its-brigade-id.md).

## How this was decided

- **2026-10-30.** Issue 450: the owner chose to drop the status-file check
  ("Yes, name only", relayed by the lead).
- **2026-12-07.** GRIM-298: the mod stopped changing a message's address.
- **2026-12-09.** GRIM-374 recorded the decision.
- **2026-12-23.** GRIM-612 folded in ADRs 0089 and 0090 and what still held of
  ADR 0013, and corrected which session can wake a cold member: a lead, never a peer.
- **2026-12-25.** GRIM-741: messages are held while a restart waits.
