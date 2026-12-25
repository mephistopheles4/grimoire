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

Antigravity offers no such request. Its release notes name another way, from 1.5.0 on: a
second prompt steers the running turn. `agy` answers the prompt before it at once and works
on under the new one, so the service reads the member as working until no prompt is open. No
running tool or shell command is cancelled. The answer to `initialize` does not say that `agy`
can do this, so the service goes by its version: from 1.6.3, the first one tried. On an older
one, or one whose version can't be read, the message is held.

Only the lead that steers a member can also `interrupt` it, ending the turn and handing the
message as the next prompt, or `pause` it. A pause lasts until that lead's next send, or
until the member begins a turn of its own; a message from the owner or a peer does not end
it. Both keep the member's session.

While a confirmed restart waits for turns to end, no message is taken into a turn, and an
interrupt's message is held too ([ADR 0039](0039-the-service-restarts-on-the-owners-word.md)).

**What it costs.** A member reads a message mid-task, so a careless one can derail good
work. `agy` refuses a second prompt while a permission request waits, so a message sent then
is held until the member is idle. A second prompt that `agy` neither takes nor refuses in 5
seconds counts as delivered, so that it never goes out twice. One refused later than that
would be lost; in the trials `agy` answered in about 0.1 seconds.

**Alternatives.** Holding every message to the turn's end kept members on a wrong path.
Letting any session interrupt would let members stop each other.

## How this was decided

- **GRIM-489.** Claude Code members are steered only through adapter 0.117.0 or later (ADR
  0084).
- **2026-12-23.** GRIM-613 took that into this page.
- **2026-12-25.** GRIM-741: messages are held while a restart waits.
- **GRIM-629.** Antigravity members take a message mid-work. It was tried on Windows
  with `agy` 1.6.3, during a shell command, between commands and while it wrote, and with
  1.6.4, during a shell command and while a permission request waited. Release notes after
  1.5.0 fix faults in cancelled and steered turns, so the service does not steer the versions
  between.
