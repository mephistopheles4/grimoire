# A message reaches a working member at its next tool call

Recorded in GRIM-374 from spec 0052.

**The need.** A correction that waits until a working member's turn ends can leave the work
going the wrong way for minutes.

**Decision.** When a member's harness offers steering over the Agent Client Protocol, a
message to it while it works is taken into its turn. Claude Code's and Codex's adapters
offer it. A Claude Code member reads the message once the tool calls under way finish, and
is steered only through adapter 0.117.0 or later ([ADR
0084](0084-a-message-waits-for-a-working-claude-members-tool-calls.md)). Where a message
cannot be taken in, it is held, the sender is told why, and it goes at the next idle.

Only the lead that steers a member can also `interrupt` it, ending the turn and handing the
message as the next prompt, or `pause` it. A pause lasts until that lead's next send, or
until the member begins a turn of its own; a message from the owner or a peer does not end
it. Both keep the member's session.

Antigravity offers no steering, so its members take a message only when idle. Its hook on a
tool's result could carry one, but nobody has measured whether that hook runs under
`agy acp`, and it would start a process at every tool call of every Antigravity session.

**What it costs.** A member reads a message mid-task, so a careless one can derail good
work.

**Alternatives.** Holding every message to the turn's end kept members on a wrong path.
Letting any session interrupt would let members stop each other.

## How this was decided

- **GRIM-489.** Claude Code members are steered only through adapter 0.117.0 or later (ADR
  0084).
- **2026-12-23.** GRIM-613 took that into this page.
