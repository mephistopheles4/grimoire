# Incantation admits phones on a Private network

The owner wants people in the room to join from a browser with no app or
trust root to install. A phone may keep Brigade and Incantation on its home screen, and never has to. The PC hosts HTTPS while multiplayer is on, and admits
devices by a join code, which the join link and its QR code carry
([ADR 0092](0092-the-phone-room-is-switched-over-remote-control.md)).

On Windows it does so on the selected interface, which Windows must mark as
Private. macOS and Linux have no such mark, and
[ADR 0086](0086-off-windows-the-phone-room-holds-to-one-network.md) says what holds
the room there.

The local certificate lets the phone browser ask for its mic. Joining from
a phone therefore involves a certificate warning and trust on first use. On
Windows the certificate is kept between rooms; elsewhere it is new each time.
With a name of the owner's own and its certificate there is no warning
([ADR 0099](0099-the-phone-room-may-have-a-name-of-the-owners-own.md)).
A phone away from home may come over the person's own Tailscale network
([ADR 0104](0104-a-phone-may-come-over-the-persons-own-tailscale-network.md)).
The room caps connections, sound sockets and failed join attempts by
address. Every page shown to a person has the link; a model's own look at the room has none.

The Brigade service and page-app voice server share the room implementation
and contend for one host lock. That gives the room a single writer for phone
identity, even when both servers run. On Windows a joined phone stays
paired after the room is turned off
([ADR 0091](0091-the-owners-phone-stays-paired-and-the-service-asks-for-proof.md)).
A join code grants room access, speech and, in the Brigade service's room, the Brigade page (0097). The
[multiplayer decision](0023-multiplayer-voice-everyone-steers-talks-and-hears.md)
says what whoever joined can do, and why every mic is open.

## How this was decided

- **2026-12-09.** GRIM-363 recorded it, for Windows.
- **2026-12-14.** GRIM-502 brought the room to macOS and Linux (0086).
- **2026-12-22.** GRIM-588 kept the owner's phone paired (0091), and GRIM-589 added
  the one-time link (0092).
- **2026-12-23.** GRIM-614 folded those three into the page.
- **2026-12-25.** GRIM-680 put the Brigade page behind the same door (0097).
- **2026-12-25.** GRIM-724 dropped the one-time link and the owner's mark (0023, 0092).
- **2026-12-26.** GRIM-792 gave the phone's pages an icon and a web app manifest, and the
  room an optional name of the owner's own (0099).
- **2026-12-29.** GRIM-505 gave it a second way in, over Tailscale (0104).
- **2026-12-28.** GRIM-842 gave the voice page an app of its own beside Brigade
  ([0097](0097-the-brigade-page-goes-through-the-phone-room.md)).
