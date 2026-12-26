# A joined phone stays paired, and the service asks for the mod's proof

Recorded in GRIM-588, from the GRIM-575 spec, revision 2. It adds to
[ADR 0029](0029-incantation-admits-phones-on-a-private-network.md). The lead
approved the spec on its own picks (decisions 874 and 875), for the owner to
review.

**The need.** The owner wants to open the room's address on their own phone and
talk, without pairing it again each time.

**Decision.**

- On Windows, `off`, a restart and an update keep every joined phone used within 90 days.
  Its cookie lasts 90 days and is sent again with each ticket.
- Through its `status` tool, the Brigade service takes `on`, `link`, `renew` and
  `erase` only with a proof the mod makes with its key. `off`,
  `disconnect` and the list need none, so the room can always be shut. The
  voice page's own switch is outside this rule: it rests on the page's sign-in.
- `disconnect` makes a new join code.

**What it costs.** A lost, unlocked phone that joined can come back to later rooms,
and do there what the owner can, until someone removes it. A Claude Code mod that holds no key can't switch
the room on until the session starts again.

**Alternatives.** An `off` that forgets every phone leaves the owner pairing at each `on`.

macOS and Linux keep only the phones that joined by the owner's own name, as
[ADR 0086](0086-off-windows-the-phone-room-holds-to-one-network.md) says.

## How this was decided

- **2026-12-22.** GRIM-588. Before it, `off` forgot every phone.
- **2026-12-23.** GRIM-589 had added `link` to what needs a proof (0092), and GRIM-614
  wrote it here.
- **2026-12-25.** GRIM-678 took the Brigade pane out, and its words here with it.
- **2026-12-25.** GRIM-724 pairs every joined phone, where only the one marked **This is
  me** stayed. A list that an older version left is kept, and one that can't be read is set
  aside and named in the status (GRIM-726).
- **2026-12-26.** GRIM-792 keeps the phones that joined by the owner's own name on macOS and
  Linux too.
