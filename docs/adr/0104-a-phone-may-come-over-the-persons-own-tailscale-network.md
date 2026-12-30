# A phone may come over the person's own Tailscale network

Decided in GRIM-505. It adds a second way into the phone room of
[ADR 0029](0029-incantation-admits-phones-on-a-private-network.md),
[ADR 0086](0086-off-windows-the-phone-room-holds-to-one-network.md) and
[ADR 0099](0099-the-phone-room-may-have-a-name-of-the-owners-own.md), and changes nothing of
the way over the home network.

**The need.** Anyone who installs Grimoire can open Brigade and talk to it from a phone away
from home, with Tailscale on both devices and very little else: no router setup, no domain, no
certificate to renew and no warning in the phone's browser.

**Decision.** Brigade runs `tailscale serve` itself, in the foreground, once a person has said yes to the
name it makes public. Tailscale takes the phone's HTTPS connection with a certificate that phones trust, and
hands each request to a plain listener of the phone room on `127.0.0.1`.

- **Two ways in, one room.** Each way has its own listener, limits and join code, and closes without the
  other. The checks, the rooms, the list of phones and the switch are the same. The join code stays
  the only gate, and whoever joins can do what the person can.
- **The route lives as long as Brigade.** It ends when the command does, after a crash too. Only when
  the service and the program that holds the command are both killed does it run on, until the next start of the service. Brigade
  changes no other route, and never runs `serve reset`, `off` or `--bg`.
- **What the listener asks of each request,** before it reads a body: the exact `Host`, one address in
  `X-Forwarded-For`, and no `Tailscale-Funnel-Request`. Tailscale sets the last two itself, over anything a caller
  sent. Then come the checks of the home way.
- **Limits count by the address in `X-Forwarded-For`,** since every connection comes from this computer.
  They count requests, for Tailscale makes a connection for each, and have the home way's numbers. The home
  listener ignores these headers: there they are a stranger's text.
- **A code, a key and a ticket each count on one way.** A phone that joined at home joins once more over
  Tailscale. It then stays joined as by a name of the owner's own, on every system: until **Remove**,
  **Erase** or 90 days unused.
- **The yes is kept with its name,** in `phone-tailscale.json`, for both programs that host the room, until
  somebody stops that way or erases multiplayer. On macOS and Linux the Brigade service then keeps the room's switch too.
  A restart opens the way over Tailscale alone there, since nobody said which home network the room may open on.
- **Tailscale's words on who its user is are not read.** Joining stays by the code.
- **Never open to the internet.** No route starts on 8443 or 10000, the ports of those a person can set
  that Tailscale can open to it.

**What it costs.** Approving GRIM-505's pull requests accepts these:

- The computer's Tailscale name becomes public for good, in the certificate logs.
- The name goes with the link to the chat's AI provider and claude.ai when a person types for a link, to the
  Codex or Antigravity app that shows the popup, and probably to Google when Chrome installs the app. Tailscale
  knows the devices, their names and when they connect, but not what is said.
- Every device in the person's Tailscale network can open the join page, and whoever gets into their Tailscale
  account can pose as Brigade to a phone. A name of the owner's own has the same kind of trust.
- A lost, unlocked phone that joined can reach Brigade from anywhere until it is removed in Brigade.
- On Linux, and for a Mac account that is no administrator, Tailscale wants one command run once. After
  it every program the person runs can change Tailscale's settings, until they undo it.
- After a rename in Tailscale, a phone's key counts on the old name for up to an hour. Open Brigade
  from the new link and delete the old one from the phone.
- A few devices in the network can fill the way's connections and keep phones out, as at home.
- For 90 days after a visit, the phone's browser opens no plain web page at the computer's full Tailscale
  name, other programs' pages included.

**What was not chosen:**

- **A relay of our own, or Funnel.** One is a server and an account of somebody else's, and the other opens the room to the internet.
- **A listener on the Tailscale address, with files from `tailscale cert`.** It needs a daily job to renew them, a
  firewall question on Windows, and three systems' rules on which adapter counts.
- **`--tls-terminated-tcp` with the PROXY protocol.** It has the same trust, with a protocol to parse ourselves.
- **A Tailscale node inside Brigade.** It is a program to ship for three systems and one more device to sign in.
- **A route to the home address.** Somebody approves it in the admin console, and the certificate warning stays.
