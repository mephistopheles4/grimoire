# A phone gets the Brigade page through the phone room

Decided in GRIM-680. It adds to
[ADR 0023](0023-multiplayer-voice-everyone-steers-talks-and-hears.md) and
[ADR 0029](0029-incantation-admits-phones-on-a-private-network.md), and changes who
allows in [ADR 0036](0036-only-the-owner-allows-a-members-request.md).

**The need.** The Brigade page is the one view of a lead
([ADR 0096](0096-the-brigade-page-is-the-one-view.md)), and it opened only on the
computer itself. The owner, 2026-12-25: "the mod pane can't be seen on mobile and we
can use a similar mechanism to incantation for remote or outside control".

**Decision.** The phone room has two pages behind one door. `/` is voice, as it was,
and `/brigade` is the Brigade page. One join, one key and one switch serve both.
Voice need not be on, and the page asks for no mic.

- **Everyone who joined uses the page**, and steers with it. The owner, asked on
  2026-12-25 whether guests may press Allow and change the level: "of course they
  should have full access because the guest most of the time is gonna probably me."
- **Each press carries who made it.** The service names the guest from the joined
  phone's own record, never from what the phone sends. The lead, the members, the
  decision log and the page show that name, the phone's, and a mark of four signs that
  tells two phones with the same names apart. A phone marked **This is me** presses as
  the owner.
- **A guest's press is no yes of the owner's.** What a session's rules keep for the
  owner's own yes still waits.
- **The room stays the owner's**, as ADR 0023 lists it. Its switch and the list of who
  joined are on every Brigade page of the computer: in the browser, in Claude Desktop's
  Browser pane and in the Codex and Antigravity apps. No phone and no
  model can call it. The app's page shows the plain address alone, as the app may keep
  what a call answers, and sends the owner to the browser for the QR code and the code.
- **Whoever is in can bring in another.** A joined phone shows the QR code and the code
  from the Brigade page too, as it did from the voice page.
- **A link to send joins one phone.** **Copy join link** in the room's popup copies a
  one-time link ([ADR 0092](0092-the-phone-room-is-switched-over-remote-control.md)).
- **`/brigade` typed over Remote Control answers with such a link** to the page, and
  opens nothing on the computer. The lead's chat is in the page for as long as the link waits
  or a phone is in the room.
- **A phone's page outlasts a lost network.** It says that nothing answers, keeps trying
  and goes on by itself. Only the answer that the room is off ends it, so a phone out of
  reach when the room goes off shows what it last had until its page is closed or the
  computer answers again.
- **What a phone may call is a list.** A new call of the page reaches no phone until
  it is on it. Left out are the switch, the pop-out and the opening of a link on the computer,
  and the one-time command that opens a member's terminal. A guest opens no
  Antigravity member in a terminal, which ADR 0073 keeps for the owner.
- **A room kept on from before starts off once**, and its guests join again: they
  joined for voice alone.

The room of Codex's and Antigravity's voice server has voice alone, because the page
belongs to the Brigade service. `/brigade` says so there.

**What it costs.**

- Anyone who joins can allow a member's command on this computer, and can set Turbo
  with a goal. The popup says it before the switch is pressed.
- A guest's name and words go into messages, chats and the decision log, and so to the
  providers of those chats. **Erase** does not reach them, and says so.
- A marked phone that is lost presses as the owner on every lead until it is removed.

**Alternatives.** A second listener for the page alone meant a second switch, code and
certificate to keep right. A page for phones that only shows gave up what the owner
asked for. A relay outside the network was not built: it would put the page on a
server of somebody else's.

## How this was decided

- **2026-12-25.** GRIM-712. Before it, the switch and the QR code were in the computer's own
  browser alone, a phone could share the room from its voice page alone, and its Brigade page
  ended after about a minute with no answer. The owner: "We should just allow joins from
  anywhere."
