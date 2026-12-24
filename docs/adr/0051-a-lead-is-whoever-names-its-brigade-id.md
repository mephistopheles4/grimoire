# A lead is whoever names its Brigade id

Recorded in GRIM-374 from spec 0055, still in force.

**The need.** A lead needs a name that outlasts its connection, so members can
write to it, the start prompt can name it, and it gets its members back after a
reconnect or a service restart. Before spec 0055 a lead was only its
connection, and only `take_over` brought its members back.

**Decision.** The service mints each lead an id of 32 hex digits at its first
call, and keeps a record of it in `lead-ids.json` in its own folder for 30
days unseen. A lead whose app gives a conversation id is found again by it.
Any other lead takes its id back with `join_as_lead`, and its members come
back with it. The service takes the caller's word: whoever names a lead's id
is that lead, on any harness, and the newer of two connections wins. A member
is refused. The id is for addressing and messages; it turns no tool on or off.

**What it costs.** Any local session that names a lead's id gets that lead's
powers, its members' steering and `take_over` included. The owner accepted
that on 2026-12-09, and the threat model records it as a residual on text into
a session. A lead's powers include `admit`: it may let a session back in as an ended
member it started or took over last (brigade-service C34). The threat model
lists that with the forged asker, under its open issues.

**Alternatives.** A check that the caller is the session that made the lead
was rejected on the owner's words: no guards against the owner's own agents.
Naming the lead by its session title broke when a session was renamed, and
gave the service's own start no lead to name.
