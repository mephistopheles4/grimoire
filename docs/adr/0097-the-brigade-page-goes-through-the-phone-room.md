# A phone gets the Brigade page through the phone room

Decided in GRIM-680. It adds to
[ADR 0023](0023-multiplayer-voice-everyone-steers-talks-and-hears.md) and
[ADR 0029](0029-incantation-admits-phones-on-a-private-network.md), and changes who
allows in [ADR 0036](0036-only-the-owner-allows-a-members-request.md).

**The need.** The Brigade page is the one view of a lead
([ADR 0096](0096-the-brigade-page-is-the-one-view.md)), and it opened only on the
computer itself. The owner, 2026-12-25: "the mod pane can't be seen on mobile and we
can use a similar mechanism to incantation for remote or outside control".

**Decision.** The phone room has two pages behind one door. `/voice` is voice,
and `/brigade` is the Brigade page. One join, one key and one switch serve both.
Voice need not be on, and the page asks for no mic.

- **Everyone who joined uses the page**, and steers with it. The owner, asked on
  2026-12-25 whether guests may press Allow and change the level: "of course they
  should have full access because the guest most of the time is gonna probably me."
- **Each press carries who made it.** The service names the person from the joined
  phone's own record, never from what the phone sends. The lead, the members, the
  decision log and the page show that name, the phone's, and a mark of four signs that
  tells two phones with the same names apart.
- **A press counts as the owner's**, whoever joined and made it. The lead and the members are
  told to take it as the owner's own words, a yes that their rules keep for the owner
  included.
- **One popup on every page.** The room's switch, the QR code, the link and the list of who
  joined are the same popup on every Brigade and voice page, on the computer, in an app and on
  a joined phone. No model can call it.
- **Each page is an app of its own on the home screen**, Brigade and Incantation. Each app covers its
  page's path alone, since a browser offers no install of an app inside another's scope. `/` leads to
  `/voice`, so older links and codes still join. A link from one page to the other leaves its app. In
  Chrome on Android, with both installed, it opens the other's window. A phone that installed Brigade while
  its app covered both pages has to remove it and install it again before it is offered Incantation.
- **One link lets a phone in** ([ADR 0092](0092-the-phone-room-is-switched-over-remote-control.md)).
- **`/brigade` typed over Remote Control answers with such a link** to the page, and
  opens nothing on the computer. The lead's chat is in the page for as long as the room is on.
- **A phone's page outlasts a lost network.** It says that nothing answers, keeps trying
  and goes on by itself. Only the answer that the room is off ends it, so a phone out of
  reach when the room goes off shows what it last had until its page is closed or the
  computer answers again.
- **What a phone may call is a list.** A new call of the page reaches no phone until
  it is on it. Left out are the pop-out and the opening of a link on the computer,
  and the one-time command that opens a member's terminal.
- **An update changes nothing about the room.** It stays on or off as it was, and the phones
  that joined stay joined, as far as each system keeps them (0091).

The room of Codex's and Antigravity's voice server has voice alone, because the page
belongs to the Brigade service. `/brigade` says so there.

**What it costs.**

- Anyone who joins can do everything the owner can, here and in voice. The popup says it in
  one line.
- A joined person's name and words go into messages, chats and the decision log, and so to the
  providers of those chats. **Erase** does not reach them, and says so.
- A joined phone that is lost can do all of it until it is removed.

**Alternatives.** A second listener for the page alone meant a second switch, code and
certificate to keep right. A page for phones that only shows gave up what the owner
asked for. A relay outside the network was not built: it would put the page on a
server of somebody else's.

## How this was decided

- **2026-12-28.** GRIM-842 moved voice from `/` to `/voice` and made it an app of its own. Before it one
  app, Brigade, covered both pages. The owner, about Incantation: "Would I be able to install that app on my homepage on the
  phone and join from the phone that way too?"
- **2026-12-25.** GRIM-712. Before it, the switch and the QR code were in the computer's own
  browser alone, a phone could share the room from its voice page alone, and its Brigade page
  ended after about a minute with no answer. The owner: "We should just allow joins from
  anywhere."
- **2026-12-25.** GRIM-724 made a joined person's press count as the owner's, gave phones the
  computer's popup, and let an Antigravity member open from one. Until then **This is me**
  marked the phone that counted as the owner. The owner, on the phones' own share part: "why
  did we make this layout this way instead of using the same popover that we're using in
  incantation?"
- **2026-12-25.** GRIM-726 kept the room and its phones over an update. The version before had
  turned a room from a voice-only version off, once, and forgotten its phones.
