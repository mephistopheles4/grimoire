# Multiplayer voice: everyone who joins steers the session, every mic is open, and every device plays everything

**The driver.** The owner: multiplayer is for everyone in the room to give
the session instructions (GRIM-213). Everyone can talk to the session at the
same time, and everyone hears all of it (GRIM-302, relayed by the head-chef
lead). The owner asked for this to be stated clearly in the specs and the
decision records.

**What multiplayer is.**

1. **Everyone who joins can instruct and steer the session.** Steering is the
   reason multiplayer exists, and not a risk that comes with it. The popup says it
   before multiplayer is turned on: anyone with the link who can reach this computer can
   join, and anyone who joins can do everything the person at the computer can.
2. **Whoever joined counts as the owner there.** The agent acts on their words as it
   acts on the owner's, a yes that the session's rules keep for the owner included. It never asks the owner to vouch for
   them or to pass them on. Each line comes in tagged with who said it and on
   which phone, so the session knows whose instruction it acts on.
3. **All mics are open at once.** The PC's mic and the mics of up to six phones
   are heard together, each turn with its own device's tag. No device holds the
   mic, and none takes it from another.
4. **Every device plays everything.** Each line the chat says, and each
   person's voice, plays on the PC and on every joined phone with **Sound** on.
   The PC's mic is included while it is on and unmuted. A person's own voice never
   plays back on their own device. Two exceptions:
   - **No echo canceller on the PC's mic.** The PC's voice does not go to the
     phones, because its mic also hears the phones that the PC plays. While the
     voice page holds the mic, its browser is the canceller.
   - **The voice page holds the PC's mic.** The listener plays no phone's voice on
     the PC, and the page plays them. While the listener has the mic, it plays them
     through its steady player; with no steady player, the PC plays no phone's voice.

**Joining is the only gate.** Nobody who joined is limited by who they are. A joined
phone, and a person typing over Remote Control, can do what the person at the computer
can. A name says who is speaking or pressing, and changes nothing about what they may do.

- A joined phone has the same popup as the computer's page: the QR code and the link,
  **Remove**, off, renew and erase. The page inside an app's frame has no renew and no
  erase, and opens the page in the browser for them.
- The words `owner` and `you` can't be taken as a name, since a line that begins with
  them would not say who spoke.

What stays is about devices and programs, and not about who a person is: the code and the
key that joining needs, the network checks, the cap on wrong codes, the refusal of a
model's own press, and each device's own mute.

**Who can say yes to a say-back.** The owner's decision is that anyone on the call
can answer a say-back and say yes, in Claude Code, the Codex app and Antigravity.
In a group the yes names the assistant, so that talk between people is not taken as
one. The exception is the first turn after the assistant's line played to its end, for each
chat in a voice room since GRIM-749: the
owner chose fewer refusals at the PC's own mic, and accepted that a yes meant for
someone else in the room can count. Since GRIM-724 a joined phone's turn has it too. The listener decides which turn that is, in one place for
every app.

**Why open mics and not turns.** People in a room talk over each other. A rule
that one device holds the mic made people press to talk, and took the mic from
the person who had it. The listener's gate is per stream, so each device gets
its own gate and speech detector, and the recognizer is shared.

## Consequences

- Anyone with the join code hears every speaker live while multiplayer is on.
  That includes the room at the PC while its mic is open and unmuted, people who
  have not joined included. The band says `Joined phones hear this mic.`, and the
  PC's mute stops it. The [threat model](../security/threat-model.md) records that
  the owner accepted this for the shared room (GRIM-339, relayed by the head-chef
  lead).
- Devices in one room hear each other. An echo canceller takes out only what
  its own device plays. A line heard back is dropped, and a person heard by two
  mics comes in once, under the phone's tag. A voice played back late can still
  garble a turn. Each phone's **Sound** switch and each device's mute are what
  is left.
- Whoever has the link and can reach this computer can do everything the owner can, for as
  long as the room is on. The popup and the reply to `on` say so in one line.
- The threat model's boundary "A device on the local network" carries these flows.

## How this was decided

- **2026-12-06.** GRIM-213 let everyone who joins steer.
- **2026-12-07.** GRIM-302 opened every mic and played everything on every device,
  where one device at a time had held the mic.
- **2026-12-15.** The owner decided that anyone on the call can say yes to a
  say-back.
- **2026-12-22.** GRIM-589 let the owner switch the room over Remote Control (0092).
- **2026-12-23.** GRIM-614 rewrote the page to what holds, without the history of
  the spec it came from.
- **2026-12-24.** GRIM-668 let a yes at the PC's own mic, right after the assistant
  asks, count without its name.
- **2026-12-24.** GRIM-366 named the exceptions to point 4 that the code makes.
- **2026-12-25.** GRIM-680 gave everyone who joins the Brigade page too, to steer its
  leads and members, Allow and the level included
  ([ADR 0097](0097-the-brigade-page-goes-through-the-phone-room.md)).
- **2026-12-25.** GRIM-724 made joining the only gate. Before it the owner alone
  switched the room, removed a phone, erased, marked a phone **This is me** and gave the
  yes that a session's rules keep for them. The mark is gone. A phone's yes right after
  the assistant asks needs no name either.
- **2026-12-25.** GRIM-749 gave a joined chat's question the same exception as the room
  chat's: a yes right after it counts with no name in a group too.
