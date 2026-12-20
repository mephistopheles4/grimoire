# Any session sends to any live member

Recorded in GRIM-374 from specs 0042, 0007 and 0055, still in force.

**The need.** Members need to talk to each other without the lead relaying
every line. The machine and the account are inside the trust boundary, so a
brigade's members need no wall between them.

**Decision.** Any session that reaches the service may send to any live
member but itself, and to any lead by its Brigade id or name. The message's
first line names the sender. Each member has one inbox, held in the service's
memory. A member idle for over an hour takes a send only when the first line is
`COLD WAKE: <reason>`, so a stale session does not wake by accident. Other
members' messages wake one member at most 30 times an hour; past that they
wait, and a lead's message goes at once. A lead has an
inbox of its own, under the same cap and with no cold-wake rule
([ADR 0052](0052-brigade-lines-reach-the-leads-chat-by-incantations-path.md)).

**What it costs.** A member's text is data to its reader: a message can carry
instructions from any session, and the reader must weigh them as such. A cloud
session neither sends nor receives, because it has no shim that reaches this
service. A route for one would cross the machine's boundary, and needs a decision
and a security review of its own.

**Alternatives.** Inboxes walled per brigade would make every exchange go
through the lead. An inbox in a file would outlive the service and add a store
to protect.

Amended by [ADR 0089](0089-a-confirmed-restart-hands-the-brigades-state-to-the-next-service.md): a confirmed restart hands lead inboxes, held messages and the oracle's registration to the next service in a file it deletes once read.

Its sentence that puts a lead's inbox under the members' hourly cap is superseded by [ADR 0090](0090-a-leads-inbox-lets-every-message-reach-it.md): past the cap, a member's message rides beside the lead's next answer.
