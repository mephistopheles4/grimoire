# The owner's phone stays paired, and the service asks for the mod's proof

Recorded in GRIM-588, from the GRIM-575 spec, revision 2. It amends
[ADR 0029](0029-incantation-admits-phones-on-a-private-network.md), under which
`off` forgot every phone. The lead approved the spec on its own picks
(decisions 874 and 875), for the owner to review.

**The need.** The owner wants to open the room's address on their own phone and
talk, without pairing it again each time.

**Decision.**

- On Windows, `off` keeps a phone marked **This is me** and used within 90 days.
  Its cookie lasts 90 days and is sent again with each ticket.
- The Brigade service takes `on`, `renew`, `erase` and This is me only with a
  proof the mod makes with the pane's key. `off`, `disconnect`, `not-me` and the
  list need none, so the room can always be shut.
- `disconnect` makes a new join code.

**What it costs.** A lost, unlocked phone that is marked can join later rooms
until the owner disconnects it. A Claude Code mod that holds no key can't switch
the room on until the session starts again.

**Alternatives.** Keeping `off` as it was leaves the owner pairing at each `on`.

macOS and Linux keep no pairing, as
[ADR 0086](0086-off-windows-the-phone-room-holds-to-one-network.md) says.
