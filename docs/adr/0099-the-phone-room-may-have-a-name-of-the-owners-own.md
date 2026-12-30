# The phone room may have a name of the owner's own

Decided in GRIM-792. It adds to
[ADR 0029](0029-incantation-admits-phones-on-a-private-network.md) and
[ADR 0086](0086-off-windows-the-phone-room-holds-to-one-network.md).

**The need.** A phone installs a web app in full only from a page whose certificate it
trusts, and the certificate that the computer makes for itself brings a warning. The owner,
2026-12-26: "is there a way to make brigade an installable web app so I can open it from
my phone homescreen?"

**Decision.** The room may have one DNS name of the owner's own, with a certificate from an
authority that browsers trust. It is optional. With none, the room is as it was.

- **The owner's own tool gets the certificate and renews it. Brigade reads two files.** It
  holds no token of a DNS provider and asks no authority. `phoneName` in the Brigade
  service's `settings.json` holds the name and the paths of the two files. No page and no tool sets it.
- **A pair is used only when a phone would take it.** It parses, holds the name, has
  begun and has not ended, its key is its own, and its chain leads to an authority in
  Node's list. Both files are looked at every 30 seconds, so a renewed pair needs no restart. A
  pair that fails leaves the last good one in use.
- **One server, two certificates.** A connection that asks for the name gets the name's
  certificate, or none while that is not good. Any other gets the computer's own. What
  the page's `Host` may say follows from what that connection asked for.
- **The link takes the name while its certificate is good and it leads to this computer.**
  Otherwise it is the address, with words of its own. Brigade looks the name up for that. The answer
  never closes the room.
- **A join code and a key each count on one way,** by address or by the one name. A code or a key
  taken at the address's certificate warning does not open the name. Such a key can still read the
  current link by address, and whoever holds it can join by that.
- **A good certificate for the name keeps the room open** while the computer's own is refused.
- **Brigade knows nothing of a VPN.** Which one brings the phone to the home network is
  each person's own choice.

**What it costs.**

- **Whoever controls the domain can pose as Brigade, with no warning on the phone,** and
  then do what the owner can. That is the DNS provider's account, the registrar, a stolen token and
  a domain that lapses. A private address and a VPN do not stop it, because the phone itself is the way in.
- The name is public for good: each certificate goes into public logs, and the DNS record
  shows the computer's private address.
- The name goes to the computer's DNS server, and with the join link to the chat's
  provider and claude.ai. Chrome has a Google server build the installed app, so the name probably goes there too.
- For 90 days after a visit, a phone's browser refuses the name without a valid certificate.
- The token and the certificate's key are plain files on the computer.

The owner said yes to these on 2026-12-26, relayed by the lead, who had named them. The owner's VPN keeps
strangers from the computer, but it does not cover the first one.

**What was not chosen:**

- **Brigade asks the authority itself.** It would hold a token that can change a whole domain, and
  need a package for it and an adapter for each DNS provider.
- **A web server in front of the room.** Every phone would come from one local address, so the
  limits by address would break. Tailscale says whose each request is, so its way in has one
  ([ADR 0104](0104-a-phone-may-come-over-the-persons-own-tailscale-network.md)).
- **An authority of one's own on the phone.** Nobody has to install a trust root (0029).
- **A page that works offline.** It is a script that stays on the phone and could only list the reasons the
  guide lists.
