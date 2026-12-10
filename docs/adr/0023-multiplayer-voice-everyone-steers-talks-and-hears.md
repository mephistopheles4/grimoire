# Multiplayer voice: everyone who joins steers the session, every mic is open, and every device plays everything

Accepted when the owner merges it, from GRIM-213 and GRIM-302 and
[spec 0034](https://github.com/mephistopheles4/grimoire/blob/90aed2d0/docs/spec/0034-incantation-from-a-phone.md), revision 15. It changes
[spec 0044](https://github.com/mephistopheles4/grimoire/blob/90aed2d0/docs/spec/0044-incantation-hears-through-the-page.md), S4.4: a phone
no longer takes the mic from the PC's page.

**The driver.** The owner: multiplayer is for everyone in the room to give
the session instructions (GRIM-213). Everyone can talk to the session at the
same time, and everyone hears all of it (GRIM-302, relayed by the head-chef
lead). The owner asked for this to be stated clearly in the specs and the
decision records.

**What multiplayer is.**

1. **Everyone who joins can instruct and steer the session.** Steering is the
   reason multiplayer exists, and not a risk that comes with it. The popup's
   warning says it before multiplayer is turned on: anyone on this Wi-Fi who
   has the code can join, their words steer the chat, and the chat can run
   commands on this PC.
2. **A guest's words are instructions.** The agent acts on them as it acts on
   the owner's, within the session's rules. It never asks the owner to vouch for
   them or to pass them on. Each line comes in tagged with who said it and on
   which phone, so the session knows whose instruction it acts on.
3. **All mics are open at once.** The PC's mic and the mic of every joined
   phone are heard together, each turn with its own device's tag. No device
   holds the mic, and none takes it from another.
4. **Every device plays everything.** Each line the chat says, and each
   person's voice, plays on the PC and on every joined phone at once. The PC's
   mic is included while it is on and unmuted. A person's own voice never plays
   back on their own device.

**What stays the owner's.** A guest steers the session, but does not become the
owner. The owner alone:

- turns multiplayer on or off, and disconnects or erases, at this computer;
- marks a phone **This is me**, which is the only way a phone speaks as the owner;
- gives the yes for a step that the session's rules keep for the owner's own yes.

The owner's display name never enters a tag (spec 0034, S6.8).

**What held before.** In revisions 5 to 14 of spec 0034, everyone who joined
steered the session, but one device at a time held the mic, and the chat's
lines played only on that device. A phone's voice played nowhere.

**Why open mics and not turns.** People in a room talk over each other. A rule
that one device holds the mic made people press to talk, and took the mic from
the person who had it. The listener's gate is per stream, so each device gets
its own gate and speech detector, and the recognizer is shared. Spec 0034, S8.3
has the details, and probe P8 measures the cost.

## Consequences

- Anyone with the join code hears every speaker live while multiplayer is on.
  That includes the room at the PC while its mic is open and unmuted, people who
  have not joined included. The band says `Joined phones hear this mic.`, and the
  PC's mute stops it. The owner is asked to accept this in spec 0034, S14
  question 7.
- Devices in one room hear each other. An echo canceller takes out only what
  its own device plays. A line heard back is dropped, and a person heard by two
  mics comes in once, under the phone's tag. A voice played back late can still
  garble a turn. Each phone's **Sound** switch and each device's mute are what
  is left.
- The limits on a guest are held by the skill's text, as before (spec 0034, S9).
  That text is a route for outside words into a session. It does not stop a
  guest from steering the session, because steering is the point.
- The threat model's boundary for a device on the local network (GRIM-270)
  carries these flows when it is written.
