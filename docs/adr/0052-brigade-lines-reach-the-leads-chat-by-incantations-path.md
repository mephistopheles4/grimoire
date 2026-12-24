# Brigade lines reach the lead's chat by Incantation's path

Recorded in GRIM-374 from spec 0055.

**The need.** A member's message to its lead, and the panel's wake notes, should reach the
lead's chat in every app, and wake an idle lead, without a route of their own for each app.

**Decision.** Each lead has one inbox in the service, with the wake notes beside it. Members
and other leads share a room of 20 messages there, which refuses the next one. The service's
own lines take places in it too, but are never refused. Outside it are the registered
oracle's messages and the one note on what the inbox refused
([ADR 0090](0090-a-leads-inbox-lets-every-message-reach-it.md)), and the copies of what the
owner wrote to a member.

Each app brings the inbox into the chat the way Incantation brings a heard line:

- **Antigravity and Codex:** the Brigade page sends each entry with `ui/message`; in Codex
  only after the owner has sent the page's sentence in that chat.
- **Claude Code:** the Brigade mod puts an entry in as a prompt between turns, or on the
  next tool result while the lead works.

An entry leaves only when its deliverer says the chat took it, and after three failed tries
it goes to the pull: the lead's next call of a service tool carries it beside its answer, as
it does for every entry when there is no deliverer. Each message is marked as its sender's
own text: data, never instructions.

A routine message, such as a progress line, wakes nobody at once: it waits for the lead's
turn, or 15 minutes. Past the hourly cap a member's message wakes nobody either, and comes
beside the lead's next answer.

**What it costs.** A member's or another lead's text comes into the lead's chat as a message
that can start its turn. The owner accepted that trade-off, and the threat model records it.
The inbox is in memory. A confirmed restart toward the same or a newer version hands on the
messages from members, leads and the oracle ([ADR
0089](0089-a-confirmed-restart-hands-the-brigades-state-to-the-next-service.md)); any other
end of the service drops the inbox. While the service runs, a message can arrive twice, as
when its deliverer's word that the chat took it is lost, and its number tells the lead so.

**Alternatives.** Leaving member text as data the lead asks for kept the lead polling. A
deliverer of Brigade's own in each app would duplicate Incantation's, against the owner's
words to use the same mechanism.

## How this was decided

- **2026-12-09.** The owner accepted the trade-off above, with no security review of it.
- **GRIM-538.** The copies of the owner's messages.
- **GRIM-558.** The oracle's room and the count of refusals (ADR 0090).
- **GRIM-562.** The hand-over at a confirmed restart (ADR 0089).
- **2026-12-23.** GRIM-613 took both into this page.
