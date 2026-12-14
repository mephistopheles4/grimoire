# Incantation admits phones on a Private network

Changed for macOS and Linux by
[ADR 0086](0086-off-windows-the-phone-room-holds-to-one-network.md): there
the room holds to the network it was turned on for, and its certificate stays in
memory. This ADR stands as it is on Windows.

The owner wants people in the room to join from a browser with no app or
trust root to install. The PC hosts HTTPS on the selected Windows Private
interface while multiplayer is enabled, and admits devices by a join code.
The local certificate lets the phone browser ask for its mic. Joining from
a phone therefore involves a certificate warning and trust on first use.
The room caps connections, sound sockets and failed join attempts by
address. App answers omit the code and the local browser shows it.

The Brigade service and page-app voice server share the room implementation
and contend for one host lock. That gives the room a single writer for phone
identity and its owner mark, even when both servers run. The owner's
mark is how a phone participates as the owner. A join code grants room
access and guest speech. The
[multiplayer decision](0023-multiplayer-voice-everyone-steers-talks-and-hears.md)
holds the reason for guest steering and simultaneous mics.
