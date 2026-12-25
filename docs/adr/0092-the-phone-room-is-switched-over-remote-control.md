# The phone room is switched over Remote Control, and a new phone gets a one-time link

Recorded in GRIM-589, from the GRIM-575 spec, revision 2. It adds to
[ADR 0023](0023-multiplayer-voice-everyone-steers-talks-and-hears.md). The lead approved the spec on its own picks (decisions 874 and 875),
for the owner to review.

**The need.** A person away from the computer turns the phone room on and joins
it from a phone, with an address they can tap in chat.

**Decision.**

- A phone command typed over Remote Control (origin `bridge`) counts as one typed
  at the computer (`composer`), but for `me`, `renew` and `erase`, which stay at
  the computer. Every other origin is refused.
- `/incantation phone link` answers a link that works once, for 10 minutes, and
  joins a guest. The service keeps its hash, in memory alone, and its
  `status` tool takes `link` only with the mod's proof, as it takes `on`. The link that a
  page makes rests on the page's sign-in, as the page's own switch does.
- `/brigade` typed over Remote Control answers a one-time link to the Brigade page
  (GRIM-712), and the room's popup on the computer copies one, by **Copy join link**.
- Asked for the phone's address, the agent gives the plain address, never a code
  or a one-time link.

**What it costs.** The account's sign-in stands where the computer's keyboard
stood. The one-time link goes to claude.ai and the chat's model provider, and one copied
on the page to whatever syncs the clipboard.
Whether another session's agent can arrive as `bridge` was not measured, and that
is accepted (the lead's decision 919, for the owner to review).

**Alternatives.** Keeping the gate at the keyboard leaves a person away from the
computer unable to open the room.

In Codex and Antigravity the room is switched on a page: the voice page for the voice
server's room, and the Brigade page for the Brigade service's.

## How this was decided

- **2026-12-22.** GRIM-589. Before it, the owner switched the room only at the
  computer.
- **2026-12-23.** GRIM-614 reworded the line on ADR 0023, which says this itself now.
- **2026-12-25.** GRIM-712 added the link that `/brigade` answers and the one a page copies.
  The owner: "We should just allow joins from anywhere."
