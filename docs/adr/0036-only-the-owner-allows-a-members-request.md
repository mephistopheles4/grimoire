# Only the owner allows a member's request

Recorded in GRIM-374 from spec 0033, still in force.

**The need.** A member's permission request used to wait for an owner who
might be away, and a lead could allow at its own autonomy level. The owner
wanted no session to wait on them, and no model to widen what a member may do.

**Decision.** The Brigade service holds each request whole. The lead denies it
with a reason that says what to do instead, or passes it to the owner; either
way it is denied at once and the member carries on. A request nobody answers is
denied at its deadline, five minutes by default. Passed and timed-out requests
go on the owner's list. Only the owner's press allows: in the Claude Code pane
with the pane's key, or in an app's panel through tools the model cannot call.
An Allow is a one-time pass for the same member, tool and input, for at most a
day, and no pass outlives a restart. A browser page allowed nothing until
GRIM-369 (below).

**What it costs.** A member whose work needs a new right stops on a denial
until the owner looks at the list. The lead cannot unblock it.

**Alternatives.** The lead allowing at its autonomy level made a model the
judge of its own reach. A Claude Code permission hook routed requests on one
harness only, and went with Claude Code's move to the Agent Client Protocol.

Holding a passed request until its time runs out, in case the owner is there,
kept the member waiting on them. A denial that ends the member's turn would bring
the reason at once, and cost it the rest of its turn. Standing allow rules were
not built: a process on the machine can get a pane's key, and a rule would give it
more than one pass. An allow by voice was not built either: the owner's voice reaches
the lead as text in its own chat, so it would be the lead's own call.

## Changed since

The voice room's tool is the service's own to answer (brigade-service C169). A
member that is in the room speaks with no request to anyone: the service allows
that call once. It denies any other request that names the tool at once and holds
none, since a held one would show the lead what was to be said aloud.

GRIM-369 (pull request 973) lets a page of the panel in a browser allow, as the
pane does, with the same one-time pass for at most a day, once that page has
loaded the whole input. A model can drive a browser page. Whether a lead
presses Allow there is left to its judgment and the owner's auto mode, with no
rule of the panel's.
