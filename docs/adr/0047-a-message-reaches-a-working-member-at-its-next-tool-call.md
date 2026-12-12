# A message reaches a working member at its next tool call

Recorded in GRIM-374 from spec 0052, still in force.

**The need.** A correction sent to a working member waited until its turn
ended, by which time the work could have gone the wrong way for minutes.

**Decision.** When a member's harness offers steering over the Agent Client
Protocol, a message to it while it works is taken into its turn, to read at its
next tool call. Where it cannot be, the message is held, the sender is told
why, and it goes at the next idle. The lead that steers a member can also
`interrupt` it, ending the turn and handing the message as the next prompt, or
`pause` it until the lead's next send. Both keep the member's session.

Antigravity offers no steering, so its members take a message only when idle. Its
hook on a tool's result could carry one, but nobody has measured whether that
hook runs under `agy acp`, and it would start a process at every tool call of
every Antigravity session.

**What it costs.** A member reads a message mid-task, so a careless one can
derail good work. Interrupt and pause are the lead's alone.

**Alternatives.** Holding every message to the turn's end kept members on a
wrong path. Letting any session interrupt would let members stop each other.
