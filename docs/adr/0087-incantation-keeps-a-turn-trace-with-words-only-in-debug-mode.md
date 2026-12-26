# Incantation keeps a turn trace, with words only in debug mode

Changes incantation C39, which said that Incantation keeps no heard-turn log.

**The need.** A turn the listener drops leaves no record today. The gate drops
short turns, and the listener drops fragments, echoes, its own cue words heard
back and turns heard twice, so a word that never reached the chat, such as a
clipped "okay", cannot be traced to the stage that dropped it. The owner tunes
the gate in use and needs to see why a turn went.

**Decision.** The listener writes one JSON line for each turn a gate opens, on
the PC's mic and on every phone, to `~/.grimoire/incantation/run/trace.jsonl`
(incantation C80, C128).

- **A line holds stages, not words.** When the turn opened, where it came from
  (`pc` or `phone <n>`, never a name), its voice and length, the quiet that ended
  it and the pause before it, what the gate made of it, Smart Turn's answer, the time to text, the number of words, and what
  became of it with its delivery time.
- **Words only in debug mode.** A switch in Wisp settings, **Debug mode**
  (`debugTrace`, off by default), adds the words heard to each line, and lets
  the gate report a sound that came close and opened no turn. Every page has the
  switch, a joined phone's included. While it is on, each of them shows a **Debug mode** badge beside the status word, so a guest
  knows their words are kept.
- **A voice room adds its own lines.** With another chat in, there is one for
  each placed turn, each state of a turn and each spoken line, in numbers and
  fixed words, debug mode or not (incantation C112).
- **Off deletes the trace.** Turning debug mode off deletes both trace files,
  in the settings change and in a running listener. A listener that starts with
  it off and finds a trace with words in it deletes both files.
- **Two files at most.** At 2 MB the file is renamed to `trace.1.jsonl` and a
  new one starts.
- **The trace never holds a turn up.** A write that fails is skipped.
- **It stays on this computer.** No Brigade tool, lead tool, page or relay
  reads or sends it. The owner opens the file.

**What it costs.**

- With debug mode on, guests' words are on disk until it is turned off. The
  badge on their page is the notice. People in the room with no page, and a
  call's far side, get no notice.
- A secret spoken near a mic lands in the file as plain text while debug mode
  is on.
- Turning debug mode off deletes the files on this computer, not a copy that a
  backup or sync of the home folder already took.
- The words that this computer's own mic hears while it is muted are never written,
  debug mode or not: the person muted the mic for them.
- `delivered` means the listener kept the turn. A PC turn kept first and then
  given up for a phone's copy of the same words still reads `delivered`, and
  its delivery time is to when the listener queued it, not to when the chat
  took it.

**Considered and not chosen.**

- **Words always.** A dropped turn is easiest to diagnose with them, but it
  breaks C39's promise for everyone who never asked for a trace.
- **No words at all.** The stages alone cannot show what a fragment or an echo
  was heard as, which is the question when a real word is dropped.

## How this was decided

- 2026-12-23, GRIM-622: added the voice room's lines, so the owner can see which
  chat a turn was placed for.
- 2026-12-25, GRIM-724: a joined phone has the switch too, as whoever joined can do
  everything the person at the computer can.
