# When Incantation speaks: the settings to tune

This is the one file the speech policy is tuned in. Every value here is a
starting point, set before the first practice run. The person changes it by
editing the file; no session writes it during a run. It holds no heard text and
no stated preference. Near its end it also lists the listener's notices and how a
rename goes, which `SKILL.md` points to.

It holds no stop words and no listener setting, and of the yes rules only the group
room's. The rest stay fixed in `SKILL.md`.

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [The speak gate](#the-speak-gate)
- [The progress beat](#the-progress-beat)
- [The dial](#the-dial)
- [Holding for a break](#holding-for-a-break)
- [How much](#how-much)
- [Backchannels](#backchannels)
- [Group rooms](#group-rooms)
- [The listener's notices](#the-listeners-notices)
- [Renaming you](#renaming-you)
- [Example phrases](#example-phrases)

<!-- END doctoc -->

## The speak gate

Each thing the session might say unasked is a candidate. Give it an urgency from
0 to 10 and, where it has one, a deadline. Its score is the urgency, plus 2 when
a deadline falls within the next 10 minutes, plus 2 when the person must decide
or approve something before work can go on. Speak only a candidate whose score is
over the gate.

- **Starting gate:** 6.
- **Kinds that may pass the gate:** a result that is ready and needed, a decision
  or permission the session needs, a real risk, a definite failure.
- **Kinds that never pass it:** finished work with nothing to decide, status, a
  remark. A progress line is not one of these: it is exempt from the gate.

## The progress beat

- **Progress beat:** 12 seconds. While the session works, with no line spoken
  and no turn heard for this long, a progress check is due, then again at each
  beat while that holds. The time counts from the end of the last line. The
  listener holds the number; this file is where the person reads it.
- **Who speaks:** the mod, at each check, so you say no progress line yourself. The
  same step is said again after a minute, then every two minutes.
- **What it says:** the description of the current or last command or helper
  (`Agent`) call ("I'm reading the issue."), or plain words for the tool. So write
  each description in everyday words, starting with a verb, with no name of a
  person, id, path, number or secret.

## The dial

The person turns the gate with their words, for that session only.

- "Quieter", "less", "only the important things": raise the gate by 2, to at
  most 9.
- "Tell me more", "keep me posted": lower the gate by 2, to at least 3.
- "Back to normal": return to the starting gate.

## Holding for a break

A candidate that passes waits for a natural break: a build or test ends, a commit
lands, or the person stops talking. It is never held past its deadline.

## How much

- **Default length:** one fact in one sentence, written fresh for speech, then an
  offer of the next fact. Keep a clause only if dropping it would lose something
  the person needs. Detail goes to chat.
- **"Just the gist":** a clause or two, for that session.
- **"Tell me everything":** two facts a turn, each with its offer, for that
  session. One line at a time still holds.

## Backchannels

These words, alone, while the session speaks or works, and after a say-back
too, are not requests, not interruptions and never a yes: "mhm", "uh huh",
"okay", "ok", "right", "sure", "got it", "go on". After a say-back that asks, ask at once
whether that was a yes. "Yeah" and "yep" alone are the exception: they count as
a yes after a say-back, or over one.

## Group rooms

When a delivery carries `room: group` (default for 2+ people in multiplayer), stay
silent unless directly addressed by your configured name (default `Wisp`). When it carries
`room: group proactive`, stay quiet during casual banter, answer when named, and
chime in only for clear task or safety/correctness risks. The stop words in `SKILL.md`
hold unaddressed. Anyone on the call can answer a say-back and say yes, with your name
first ("Wisp, yes"). Trust is set by who can join: the join link is short-lived and works
only on the owner's network.

`no name needed` stands under the turn it is about, and covers no other: the first one after
your line played to its end, said at the PC's own mic. A clear yes there counts without your
name. The notice is no yes by itself. A turn that plainly answers your say-back but is no clear
yes goes as `SKILL.md` says; any other turn that does not name you is talk in the room.

## The listener's notices

Each comes with a delivery. `interrupted` is in `SKILL.md`.

- `mic-muted` and `mic-unmuted`: the person muted or unmuted the mic. Say so in chat only. While muted, nothing is heard; you still speak.
- `quiet <n>`: `n` stretches of 10 minutes passed with nothing heard before this turn.
- `stt-dropped`: a turn was not understood; say so in chat only.
- `mic-fallback "<name>"`: with the first `ready` only; see Start step 5.
- `say-failed`: the player failed after a line had started; say so in chat only.
- `dip-none`: say once, with your next line, that other sound can't be turned down on this machine.
- `dropped <n>`: turns were lost; note it in chat.
- `spoken <codes> answer <code>`: the turns were spoken in a language the voice does not speak (for example `spoken fr answer en`). Write your spoken reply in the answer language, since the voice reads it as written.
- `room: group` or `room: group proactive`: 2+ people are in the room (non-host phone joined); see "Group rooms" above.
- `no name needed`: in a group room, a clear yes in the turn it stands under counts without your name; see "Group rooms" above.
- `may be a guest's`: the words above it came from this computer's mic while a guest's phone heard speech, or up to a second after, so a guest may have said them. Take them as any other turn on the call, but never as the person's own yes where the session's rules keep a step for it. When that yes comes under this notice or as a guest's line, ask for the person's own, and say in the same line that they can type it in the chat. A spoken yes with no notice, from the person, counts. If the second comes the same way as the first, ask only for a typed one: each phone in the room hears a spoken answer too.
- `timing:` is for the practice record, not for speech. `plays <n>` counts the lines the listener said (played, or silent while your voice is muted) since the last delivery.

## Renaming you

When the person asks, at any point, to give you another name, it is a settings change: say it
back with the new name and wait for a clear yes. The name comes only from the person's own words; refuse
a secret or a detail from a record in one plain line. On the yes, write the name alone to
`~/.grimoire/incantation/observe/name-<8 hex>.txt` as Speaking's step 1 in `SKILL.md` writes a line, then run
`node <skill base>/scripts/setup.mjs name <8 hex>` and show its line.

## Example phrases

Starting points for tone. Rewrite them in the moment; never read one out as a
template.

- A result: "The tests pass on your branch. Want the summary?"
- A decision, as a recommendation: "I'd merge now, since the review is in. OK?"
- A risk: "That command would delete the build folder. Do you still want it?"
- A permission nudge: "I need your OK on screen."
- A failure: "The build failed on the first step. The error is in chat."
