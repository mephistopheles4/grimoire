# Brigade bounds its members by settings no tool writes

Recorded in GRIM-374 from specs 0017 and 0042.

**The need.** Members start helpers and message each other. Without bounds a loop of
messages, or a chain of members that start members, could run until the machine or the
account gives out.

**Decision.** The service holds these limits:

| Limit | Default | Setting |
| --- | --- | --- |
| How deep members start members | 2 | `maxDepth` |
| Messages held for one member, and in one lead's inbox | 20 | `maxHeld` |
| Other members' wakes of one member or lead in an hour | 30 | `maxWakesPerHour` |
| Idle minutes before the service exits | 10 | `idleExitMinutes` |

The owner can change each in the data folder's `settings.json`, which the service reads when
it starts. No Brigade tool writes that file, so no session can raise a limit through
Brigade. Nothing limits how many members are live ([ADR
0093](0093-nothing-limits-how-many-members-are-live.md)).

**What it costs.** Work that needs a deeper tree waits for the owner to edit the file.

**Alternatives.** Limits a lead could set by a tool would let a model lift its own bounds.
Fixed limits with no setting would make the owner patch the code.

## How this was decided

- **GRIM-233.** The limit of 8 live members went, for the reasons in ADR 0093.
- **2026-12-23.** GRIM-613 rewrote the page to what holds.
