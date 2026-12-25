# Incantation philosophy

Incantation lets one owner work hands-free with a chat in Claude Code, Codex,
or Antigravity. The owner can ask for work, interrupt a reply, and hear what the
chat does. The chat's rules still decide what it can do and which decisions
wait for the owner. Voice is for working with the chat and for sharing that
work with people who join by phone. It does not record audio and cannot answer a harness
permission prompt.

The driver is the owner's ability to work by voice in whichever app holds
the chat, with control over when listening begins and whose approval counts.

- **The owner opens the mic.** In the page apps (Codex and Antigravity), the
  starter page requires a start action. In Claude Code, the typed invocation
  rule belongs to the skill and the harness. The mod binds a matching shell
  start without proof of typing. [Starting voice](../../adr/0028-incantation-follows-each-apps-start-boundary.md)
- **Speech processing stays on the CPU on this machine.** One local runtime
  keeps support and installation on a single path. [Local runtime](../../adr/0025-incantation-uses-one-local-speech-runtime.md)
- **The owner's Install press is the yes to download.** Setup happens in the
  voice page. A heard turn never starts a download, and nothing asks for a
  sign-in or a token. [Install decision](../../adr/0049-incantation-installs-on-the-owners-press-in-the-page.md)
- **The voice path keeps no recording, and keeps heard words only in debug
  mode.** Heard words go into the chat, where the app can retain them and send
  them to its provider. The turn trace keeps timings and outcomes, and keeps
  the words only while the owner has debug mode on. Temporary reply files
  support the mic band and fallback playback. [Data flows](../../security/brigade.md#what-leaves-the-machine) · [Turn trace decision](../../adr/0087-incantation-keeps-a-turn-trace-with-words-only-in-debug-mode.md)
- **Joining is the only gate.** Whoever joined the phone room can do and say
  yes to everything the person at the computer can. Names are shown, and limit
  nobody.
  [Multiplayer decision](../../adr/0023-multiplayer-voice-everyone-steers-talks-and-hears.md)
  · [Group address](../../adr/0035-incantation-distinguishes-room-talk-from-address.md)

A heard yes can stand in for typing at a say-back. When an action is easily
undone and the session's rules allow it, the chat can say it back and go on.
This keeps small work moving while preserving the owner's say over work that
waits. [Say-back decision](../../adr/0027-incantation-matches-the-say-back-to-the-act.md)

The owner can follow a reply over background sound, and keep other audio at
its usual level by turning the dip off. The steady player follows changes of
output so voice stays with the device the owner uses.
[Dip decision](../../adr/0031-incantation-dips-other-sound-for-replies.md) ·
[Output decision](../../adr/0032-incantation-follows-the-current-output.md)
