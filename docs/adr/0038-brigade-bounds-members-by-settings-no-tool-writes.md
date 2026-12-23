# Brigade bounds its members by settings no tool writes

Recorded in GRIM-374 from specs 0017 and 0042, still in force.

Amended by [ADR 0093](0093-nothing-limits-how-many-members-are-live.md): the limit on live members is gone; the others stay.

**The need.** Members start helpers and message each other. Without bounds a
loop of starts or messages could run until the machine or the account gives
out.

**Decision.** The service caps nesting at depth 2, live members at 8, messages
held for one member at 20, and other members' wakes of one member at 30 an
hour; it exits after 10 idle minutes. The owner can change each in the data
folder's `settings.json`. No tool writes that file, so no session can raise its
own limits.

**What it costs.** Work that needs a deeper tree or more members waits for the
owner to edit the file.

**Alternatives.** Limits a lead could set by a tool would let a model lift its
own bounds. Fixed limits with no setting would make the owner patch the code.
