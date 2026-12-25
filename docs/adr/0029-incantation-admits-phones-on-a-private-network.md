# Incantation admits phones on a Private network

The owner wants people in the room to join from a browser with no app or
trust root to install. The PC hosts HTTPS while multiplayer is on, and admits
devices by a join code, or a guest by a one-time link
([ADR 0092](0092-the-phone-room-is-switched-over-remote-control.md)).

On Windows it does so on the selected interface, which Windows must mark as
Private. macOS and Linux have no such mark, and
[ADR 0086](0086-off-windows-the-phone-room-holds-to-one-network.md) says what holds
the room there.

The local certificate lets the phone browser ask for its mic. Joining from
a phone therefore involves a certificate warning and trust on first use. On
Windows the certificate is kept between rooms; elsewhere it is new each time.
The room caps connections, sound sockets and failed join attempts by
address. App answers omit the code and the local browser shows it.

The Brigade service and page-app voice server share the room implementation
and contend for one host lock. That gives the room a single writer for phone
identity and its owner mark, even when both servers run. The owner's
mark is how a phone participates as the owner, and on Windows a marked phone stays
paired after the room is turned off
([ADR 0091](0091-the-owners-phone-stays-paired-and-the-service-asks-for-proof.md)).
A join code grants room access, guest speech and, in the Brigade service's room, the Brigade page (0097). The
[multiplayer decision](0023-multiplayer-voice-everyone-steers-talks-and-hears.md)
holds the reason for guest steering and simultaneous mics.

## How this was decided

- **2026-12-09.** GRIM-363 recorded it, for Windows.
- **2026-12-14.** GRIM-502 brought the room to macOS and Linux (0086).
- **2026-12-22.** GRIM-588 kept the owner's phone paired (0091), and GRIM-589 added
  the one-time link (0092).
- **2026-12-23.** GRIM-614 folded those three into the page.
- **2026-12-25.** GRIM-680 put the Brigade page behind the same door (0097).
