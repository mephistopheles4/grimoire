# The phone room is switched over Remote Control, and one link lets a phone in

Recorded in GRIM-589, from the GRIM-575 spec, revision 2. It adds to
[ADR 0023](0023-multiplayer-voice-everyone-steers-talks-and-hears.md). The lead approved the spec on its own picks (decisions 874 and 875),
for the owner to review.

**The need.** A person away from the computer turns the phone room on and joins
it from a phone, with an address they can tap in chat.

**Decision.**

- A phone command typed over Remote Control (origin `bridge`) counts as one typed
  at the computer (`composer`), whichever command it is. Every other origin is refused.
- There is one join link for each of the room's two pages: the page's address with the join code after `#join=`. It is
  the QR code, the line under it and its **Copy**, the reply to `/incantation phone on` and
  to `/incantation phone link`, and, typed over Remote Control, the reply to `/brigade` for the
  Brigade page and to `/incantation browser` for the voice page. Opening it and pressing **Join** is all that joining takes.
- The code after `#` never goes to a server in the address, and the phone's page takes it
  off its address at once. The service's `status` tool gives the link only with the mod's
  proof; a page's link rests on the page's sign-in, the phone's key or, in an app, on the app's
  mark of who called.
- **Remove** and turning the room on make a new code, which ends the links before it.
- Asked for the phone's address, the agent gives the plain address, and names the command
  that gives the link.

**What it costs.** The account's sign-in stands where the computer's keyboard
stood. The link stands in chat replies and clipboards, so claude.ai, the chat's model
provider, an app and whatever syncs the clipboard may keep it. Whoever has it and can reach
this computer can join while the room is on and the code holds.
Whether another session's agent can arrive as `bridge` was not measured, and that
is accepted (the lead's decision 919, for the owner to review).

**Alternatives.** A link that worked once, for 10 minutes, was easy to spend or outlive
before the phone was in, and the code behind it still had to be typed. Keeping the gate at the keyboard leaves a person away from the
computer unable to open the room.

In Codex and Antigravity the room is switched on a page: the voice page for the voice
server's room, and the Brigade page for the Brigade service's.

## How this was decided

- **2026-12-22.** GRIM-589. Before it, the owner switched the room only at the
  computer.
- **2026-12-23.** GRIM-614 reworded the line on ADR 0023, which says this itself now.
- **2026-12-25.** GRIM-712 added the link that `/brigade` answers and the one a page copies.
  The owner: "We should just allow joins from anywhere."
- **2026-12-25.** GRIM-724 put the join code in the link and took the one-time link out. The
  owner: "Can we put the code of joining the room directly in the QR code and in the link to
  join it? Right now, it's really hard to join the room when things are like that." It also
  let `renew` and `erase` count over Remote Control, and `/incantation browser` answer with the
  link there.
- **2026-12-28.** GRIM-842 gave each of the room's two pages a join link of its own, since voice moved
  to `/voice`. The plain address still leads there.
