# The service restarts on the owner's word

Recorded in GRIM-374 from spec 0017.

**The need.** A plugin update brings a newer shim while members still run on the older
service. A restart ends every live member's program.

**Decision.** A newer shim's restart waits until no member is live, and the older service
goes on serving meanwhile. A lead can restart sooner with `restart`. It first says what a
restart now would end, and acts only with `confirm`, given on the owner's own words after
they have seen that. With the same `confirm`, a lead can also restart into another build of
the same version, or into the same copy again when nothing newer waits. A member cannot restart the service, nor can the registered oracle.

**What `wait` does.** A restart ends the turns under way, and `restart` names the members in one.
With `wait` beside `confirm`, those turns, and starts under way, end first. Meanwhile a message to a member is held, so no
new turn starts from one, and it crosses with the other held messages. Notices of the service and
what is said in the voice room still go out, since they cannot cross. If a turn is still under way
after 15 minutes, nothing restarts: what was held goes out, and each lead that asked is told whose turn it is. Toward an older
version, which would lose the held messages, `wait` is refused.
A `confirm` without `wait` restarts at once, also while another restart waits.

**What a confirmed restart does.** Calls under way have 10 seconds to finish. Every member's
program ends, and the next service resumes those it can from their sessions; the others stay
stopped, and their lead is told. Toward the same or a newer version, what members, leads and
the oracle wrote to a lead, held messages, unread output and the oracle's registration cross
in a file, and each resumed member stays under its lead ([ADR
0089](0089-a-confirmed-restart-hands-the-brigades-state-to-the-next-service.md)). Toward an
older version those are lost, and each member waits for a lead to take it over; the service
refuses that restart while the owner has a member in a terminal ([ADR
0094](0094-a-terminal-claims-a-member-before-its-program-ends.md)).

**What it costs.** A program that a member left running in the background, such as a test run,
ends with the member, waited for or not, and the service cannot see it. A fix in a new version can wait behind a long-running member. Any
confirmed restart loses a lead's copies of the owner's messages and the service's own lines
in its inbox, the open requests to rejoin, the ties of rejoined sessions with what
they reported unread, and the owner's one-time passes, and a page open in a browser stops
working.

**Alternatives.** An automatic restart would end members without anyone deciding. Never
restarting would leave a lead on an old service until every member ends.

## How this was decided

- **GRIM-300.** A restart into another build of the same version, on `confirm` alone, since
  nothing says which build is newer.
- **GRIM-562.** The state that crosses. Before it, a restart dropped what members wrote that
  nobody had read.
- **2026-12-25.** GRIM-741: a restart at the same version, and one that waits for turns: the owner asked for a
  way to restart without losing work.
- **2026-12-23.** GRIM-613 rewrote the page to what holds.
