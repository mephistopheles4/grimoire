# Any session sends to any live member

Recorded in GRIM-374 from specs 0042 and 0007, still in force.

**The need.** Members need to talk to each other without the lead relaying
every line. The machine and the account are inside the trust boundary, so a
brigade's members need no wall between them.

**Decision.** Any session that reaches the service may send to any live
member but itself. The message's first line names the sender. Each member has
one inbox, held in the service's memory. A member idle for over an hour takes a
send only when the first line is `COLD WAKE: <reason>`, so a stale session does
not wake by accident. Other members' messages wake one member at most 30 times
an hour; past that they wait, and a lead's message goes at once.

**What it costs.** A member's text is data to its reader: a message can carry
instructions from any session, and the reader must weigh them as such.

**Alternatives.** Inboxes walled per brigade would make every exchange go
through the lead. An inbox in a file would outlive the service and add a store
to protect.
