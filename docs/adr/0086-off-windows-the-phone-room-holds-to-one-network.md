# Off Windows the phone room holds to one network

Changes [ADR 0029](0029-incantation-admits-phones-on-a-private-network.md) for
macOS and Linux. On Windows ADR 0029 stands as it is.

**The need.** The phone room opens only on a network that Windows marks as
Private. macOS and Linux have no such mark, so the **Multiplayer voice** switch
was off there. The owner wants it to work on all three systems.

**Decision.** On macOS and Linux the room works on the network the computer was
on when the owner turned it on, and on no other.

- **Only turning it on chooses the network.** The network is the interface, this
  computer's address and range, the router's address and, when the system knows
  it, the router's hardware address. When one of them changes, the room closes.
  Back on that network it opens again.
  Turned on at another network, it forgets who joined before: they join again with
  the new code.
- **A sleep closes the room until the network is read again.** When the router's
  hardware address is not known, two networks can look the same. Then any
  sleep, failed read or other network keeps the room closed until the owner
  turns it on again.
- **A connection from outside the network's range is closed before TLS.** macOS
  and Linux may let a device on a second link or a VPN reach the address.
- **The switch, the network, the certificate and its key are in memory alone.**
  A restart ends the room, and it never opens by itself.
- **Node makes the certificate, and a new one each time the owner turns the room
  on.** It holds the address and no computer name.
- **The system is asked, not the network.** macOS answers through
  `/usr/sbin/scutil`, Linux through files in `/proc` and `/sys`. No packet is
  sent, so macOS needs no Local Network permission for it.

**What it costs.**

- The room can be turned on in a café. Windows would refuse that. Here a line
  beside the switch, or in the reply to the typed command, is the warning, and
  the join code is what stands before the chat.
- A network built to copy the one it was turned on for is taken for it.
- Each phone goes past the certificate warning again after each time the room is
  turned on. A person who always sees the warning won't notice the one that
  means an impostor.

The owner chose this with those costs written out (GRIM-279, 2026-12-14).

**What was not chosen:**

- **A list of trusted networks.** It needs a button, a file of networks and more
  ways to refuse. It stops neither a copied network nor a model misled into
  pressing the switch. It can be added on top later.
- **`arp` for the router's hardware address on macOS.** Two projects report that
  on macOS 27 it shows nothing to a program that an app started.
- **`openssl` or a package for the certificate.** Not every Linux computer has
  the first, and the second is new code to trust.
- **This rule on Windows too.** It would replace a reviewed check that works.
