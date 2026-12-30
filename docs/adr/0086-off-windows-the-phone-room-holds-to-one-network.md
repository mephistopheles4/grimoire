# Off Windows the phone room holds to one network

This is the phone room on macOS and Linux. On Windows it is
[ADR 0029](0029-incantation-admits-phones-on-a-private-network.md).

**The need.** On Windows the phone room opens only on a network that Windows marks
as Private. macOS and Linux have no such mark. The owner wants the room to work on
all three systems.

**Decision.** On macOS and Linux the room works on the network the computer was
on when the owner turned it on, and on no other. A phone may come from anywhere that
reaches the computer there, as on Windows.

- **Only turning it on chooses the network.** The network is the interface, this
  computer's address and range, the router's address and, when the system knows
  it, the router's hardware address. When one of them changes, the room closes.
  Back on that network it opens again.
  A read that fails closes nothing by itself, while this computer's addresses are the
  same, it did not sleep and the router's hardware address is known.
  Turned on at another network, it forgets who joined by its address before: they
  join again with the new code.
- **A phone that joined by the owner's own name stays joined.** That name's certificate
  ([ADR 0099](0099-the-phone-room-may-have-a-name-of-the-owners-own.md)) names the
  computer and not the network, so its phones come back after the room was off, after a
  restart and at another network, as on Windows, until the owner removes them or they
  go unused for 90 days. One that joined by address is forgotten each time the room ends.
- **The way in over Tailscale holds to no network,** since it opens on none, and its phones
  stay joined as those of the owner's own name do ([ADR 0104](0104-a-phone-may-come-over-the-persons-own-tailscale-network.md)).
- **A sleep closes the room until the network is read again.** When the router's
  hardware address is not known, two networks can look the same. Then any
  sleep, failed read or other network keeps the room closed until the owner
  turns it on again.
- **Where a phone comes from is no test.** A home VPN gives a phone an address outside
  the network's range, and it joins with the same link or code and the same
  certificate warning.
- **The switch, the network, the certificate and its key are in memory alone.**
  A restart ends the room, and it never opens by itself. Since GRIM-505 the switch is
  kept while the way in over Tailscale is chosen, and a restart opens that way alone
  ([ADR 0104](0104-a-phone-may-come-over-the-persons-own-tailscale-network.md)).
- **The certificate is new each time the owner turns the room on or renews it.** A
  pinned package, `@peculiar/x509`, makes it with Node's own cryptography. It holds
  the address and no computer name.
- **The system is asked, not the network.** macOS answers through
  `/usr/sbin/scutil`, Linux through files in `/proc` and `/sys`. No packet is
  sent, so macOS needs no Local Network permission for it.

**What it costs.**

- The room can be turned on in a café. Windows would refuse that. Here a line
  beside the switch, or in the reply to the typed command, is the warning, and
  the join code is what stands before the chat.
- Any device with a way to this computer's address on that network reaches the join
  page: over a VPN, this computer's own included, from a second link or a neighbouring
  range, or from the internet, where the network gives out public addresses and no
  firewall stops it, or where the router forwards the port to this computer. The join
  code stands before the chat, and the limits on connections and wrong codes count by
  address.
- A network built to copy the one it was turned on for is taken for it.
- While the reads of the network fail, the room stays open on another network that
  gives the same address.
- A phone taken while unlocked, or a key taken at a certificate warning that someone
  clicked past and then used to join by name, lasts until the owner removes that phone,
  and so does each device it let in. Turning the room off ends none of them.
- By address, each phone goes past the certificate warning again after each time the room is
  turned on. A person who always sees the warning won't notice the one that
  means an impostor.

**What was not chosen:**

- **A list of trusted networks.** It needs a button, a file of networks and more
  ways to refuse. It stops neither a copied network nor a model misled into
  pressing the switch. It can be added on top later.
- **`arp` for the router's hardware address on macOS.** Two projects report that
  on macOS 27 it shows nothing to a program that an app started.
- **`openssl` for the certificate.** Not every Linux computer has it.
- **This rule on Windows too.** It would replace a reviewed check that works.
- **A list of the ranges that VPNs use.** They differ from home to home, so it would
  need a setting, and it would still turn some phones away.

## How this was decided

- **2026-12-14.** The owner chose this with those costs written out (GRIM-279), and
  GRIM-502 built it.
- **2026-12-18.** GRIM-521 had a pinned package make the certificate, which this page
  had turned down as new code to trust.
- **2026-12-23.** GRIM-614 wrote that into the page, and that a renewal makes a new
  certificate too.
- **2026-12-25.** GRIM-745 let in phones from outside the network's range, which the
  room had closed before TLS. The owner: "We should just allow joins from anywhere."
- **2026-12-26.** GRIM-792 kept the phones that joined by name, with that cost
  written out. The owner's yes to it was relayed by the lead.
- **2026-12-27.** GRIM-830 let the room outlive a read that fails. On a busy computer
  such reads had closed it by themselves.
- **2026-12-29.** GRIM-505 added the way in over Tailscale (0104).
