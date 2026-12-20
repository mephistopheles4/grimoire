# Brigade lines reach the lead's chat by Incantation's path

Recorded in GRIM-374 from spec 0055, still in force.

**The need.** A member's message to its lead, and the panel's wake notes,
should reach the lead's chat in every app, and wake an idle lead, without a
route of their own for each app.

**Decision.** Each lead has one queue in the service: its inbox, at most 20
messages, with the wake notes beside them. Each app brings the queue into the
chat the way Incantation brings a heard line. In Antigravity and Codex the
Brigade page sends each entry with `ui/message`; in Codex only after the owner
has sent the page's sentence in that chat. In Claude Code the Brigade mod puts
an entry in as a prompt between turns, or on the next tool result while the
lead works. An entry leaves only when its deliverer says the chat took it, and
after three failed tries it goes to the pull. With no deliverer, the lead's
next call of any service tool carries the inbox beside its answer. Every entry
is marked as the sender's own text: data, never instructions.

**What it costs.** A member's or another lead's text comes into the lead's
chat as a message that can start its turn, where before it came only when the
lead asked. The owner accepted that trade-off on 2026-12-09 with no security
pair, and the threat model records it. The inbox is in memory, so a service
restart drops it. While the service runs, a message can arrive twice, as when its
deliverer's word that the chat took it is lost, and its number tells the lead so.

**Alternatives.** Leaving member text as data the lead asks for kept the lead
polling. A deliverer of Brigade's own in each app would duplicate
Incantation's, against the owner's words to use the same mechanism.

Amended by [ADR 0089](0089-a-confirmed-restart-hands-the-brigades-state-to-the-next-service.md): a confirmed restart hands lead inboxes, held messages and the oracle's registration to the next service in a file it deletes once read.

Amended by [ADR 0090](0090-a-leads-inbox-lets-every-message-reach-it.md): the oracle's messages and the service's note have rooms of their own, and `read` with no member takes the whole inbox.
