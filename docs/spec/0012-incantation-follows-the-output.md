# Incantation: the steady player follows the output device

Status: Draft. It is in force when the owner merges it.

Tier: Standard. This is a delta on `0001-incantation-from-the-prototype.md`,
S5.8, and everything it does not name stays as it is there.

<!-- toc -->

- [S1. Objective and driver](#s1-objective-and-driver)
- [S2. What was measured](#s2-what-was-measured)
- [S3. The player (`stream.mjs`, `makeStreamPlayer`)](#s3-the-player-streammjs-makestreamplayer)
- [S4. Seeing the change](#s4-seeing-the-change)
- [S5. Acceptance claims](#s5-acceptance-claims)
- [S6. Trade-offs](#s6-trade-offs)
- [S7. Out of scope](#s7-out-of-scope)

<!-- /toc -->

## S1. Objective and driver

The listener keeps one ffplay for the whole session, so the speaker delay stays
put and the echo canceller finds it once. Two things go wrong with that:

- The person changes the output, and lines go on playing to the old device.
- The output stops taking audio, as when earbuds go back in their case. The
  line is reported as played and nobody heard it. Once ffplay has exited, no
  later line plays either.

After this change a line goes to the output in use when it is said, and a line
the output lost is reported as failed.

**Driver.** `AGENTS.md` names no business driver, so open choices lean to what
is cheaper to reverse. No dependency, setting or install step is added.

## S2. What was measured

On the pinned Windows ffplay (a 2026-09-30 build), fed as the listener feeds it
and with SDL's `disk` audio driver set to stop pulling:

- ffplay goes on reading its input for more than two seconds after the output
  stops. A watch on the pipe filling up therefore cannot answer within a second.
- `-stats` makes ffplay print a line about every 30 ms, also with
  `-loglevel quiet`. Its `aq=` field is the audio waiting to be played. It stays
  at 0 KB while the output pulls, and grows by about 48 KB a second when it
  does not. The line's first field, the clock, is `nan` until the first pull.
- With an output that pulls all the time and a listener frozen for 1.2 s or more
  while a line played, the missed audio came in one burst. It then waited at 20 KB
  for over 300 ms with no fall printed. Transcribing a 20 s turn freezes the
  listener for about a second.
- ffplay reads no more than about 104 KB ahead. On an output that had all but
  stopped, `aq=` stayed level there.
- With no audio device at all ffplay exits with code 1 within 30 ms.
- ffplay reaches its first pull on 300 ms of audio alone, in about 100 ms.
- Audio queued while the output opens stays queued: with 1500 ms more than the
  lead written before the first pull, 44 KB still waited 4 s later. The speaker
  would run that late until the next restart.

Not measured: a real unplug, a slow Bluetooth output, and any ffplay on macOS.
SDL may go on pulling after a device is removed and throw the audio away; the
stall rule sees nothing then, and only the watcher's `lost` does.

## S3. The player (`stream.mjs`, `makeStreamPlayer`)

A line is *started* from its first sample written until it settles.

- **The first ffplay** still starts on the mic's first frame, as S5.8 of 0001
  says. Before that, `changed()` and `lost()` start nothing.
- **`changed()`**: the default output is another one. The player is *stale*
  until it starts a new ffplay, which it does at the next mic frame with no line
  started. A started line finishes on the old ffplay. A line not yet started
  waits for the new one.
- **`lost()`**: the output in use before the last change is gone. If the player
  is still stale, the started line settles `failed` and the new ffplay starts at
  the next mic frame. If the player has already moved, nothing happens.
- **Opening.** A new ffplay after the first is given `leadMs` of silence and
  nothing more until its first pull. Lines wait, so nothing queues up behind a
  slow output. The stream's own time runs on, and the reference gets silence
  meanwhile. From the first pull on it is fed as before.
- **An output that never opens**: 3 s after ffplay started with no pull, it
  counts as gone. This holds for the first ffplay too.
- **A stall**: after the first pull, the waiting audio has grown by 12 KB or
  more over 300 ms or more, without falling once and without staying level for
  250 ms. ffplay then counts as gone. The stream is written all the time, so a
  level means the output is taking audio. A listener that was busy for a second
  writes what it missed in one burst, and that burst can wait at one level with
  no fall ever printed. Two kinds of level do not count: one at 92 KB or more,
  where ffplay's queue is nearly full and cannot grow by 12 KB, and one read
  after a gap of more than 100 ms, until 250 ms of new readings have shown it. A
  listener that was frozen reads all the old lines at one moment.
- **`ended` waits for the output.** A line does not settle `ended` before its
  ffplay's first pull, nor while the waiting audio is above the reading at its
  last fall or level (or at the first pull, with neither since). The stall rule,
  or the next fall or level, decides it. If none comes within 3 s of when the
  line would have ended, ffplay counts as gone.
- **ffplay gone**: it exited, stalled, never opened or left a line undecided. It
  is killed if it still runs. The started line settles `failed`; if none is
  started, the line that waited for this ffplay to open does. If more lines are queued, a new ffplay
  starts for the next one. Otherwise the next `play()` or `changed()` starts it.
  Nothing restarts on its own, so a machine with no output does not loop.
- **An ffplay that prints no `-stats` line** within 3 s is taken as open, is
  never found stalled, and settles its lines on time alone.
- **The reference** gets silence for audio that will never sound.
- Events of an old ffplay are ignored. `close()` is final, as before.

## S4. Seeing the change

Both watchers print fixed words, one a line: `changed`, then `lost` when the
output used before is no longer there. The Windows one also prints `closed` and
`open`, below. `lost` may come later than `changed`.
When the output goes and no other takes its place, both words are printed, and
the watcher goes on asking; an output that comes back is a `changed`. Any other
line is ignored. They send no device name or id.

- **Windows**: `engines/loopback.ps1` already holds the default output open. It
  now also asks for the default output every 500 ms, and prints the words on
  stderr. It moves its own capture to the new output in the same process, so the
  canceller's reference follows too. While it has no capture, the player's own
  samples are the reference: it prints `closed` and `open` for that. A capture
  error does not end the script: it prints `closed` and tries again at the next
  500 ms, so it goes on watching. While the
  player is stale, the player's own samples are the reference too, and the
  capture's are dropped: the line still sounds on the old output.
- **macOS**: `engines/output-worker.py`, run by the runtime's Python, asks
  CoreAudio through `ctypes` for the default output every 250 ms and prints the
  words on stdout. It imports the standard library only, opens no audio stream,
  and exits when its stdin closes.
- **Linux**: no watcher. PulseAudio and PipeWire move a playing stream
  themselves. The stall and the restart of S3 hold there too.
- A watcher that is missing or fails is a missing layer, as in S5.8: the
  listener goes on with what S3 does alone.

**Where this departs from S5.8 of 0001.** The macOS watcher loads no ONNX
runtime, so it does not import `onnxruntime` to turn its telemetry off. The
loopback script's and ffplay's stderr are read, for the fixed words and the
`-stats` numbers only, and never kept. The build updates these in the same
change: S5.8's steady player and loopback rows, its worker rules and its "not
tested" note, the README's player and echo paragraphs, and the loopback's
`stdio` in its test.

## S5. Acceptance claims

1. After `changed()` with no line playing, a new ffplay is started, the old one
   is killed, and the next line's samples go to the new one. `changed()` before
   the first mic frame starts none, and that frame starts one.
2. A line playing at `changed()` ends on the old ffplay and settles `ended`. A
   line queued behind it goes whole to the new one. Until the new one starts,
   the reference holds the player's samples and not the capture's.
3. One change starts one ffplay. Lines after it start none. This is the
   automated half of "the canceller finds its delay once after a switch".
4. A new ffplay gets the lead and nothing more until its first pull, however
   late that comes. A line then runs the lead ahead of the mic. The reference
   has the same number of samples as with no restart.
5. `lost()` during a line settles it `failed` and the next line plays on a new
   ffplay. `lost()` after the player has moved changes nothing.
6. An output that stops taking audio:
   - the line settles `failed` within about a second of the stall, and the next
     line starts a new ffplay;
   - a stall in a line's last 200 ms settles it `failed`, not `ended`;
   - a stall is found too when the listener freezes just after it, and when
     ffplay's queue is full;
   - a 500 ms line on an ffplay that never pulls settles `failed` at 3 s;
   - a line whose ffplay prints one reading above the last fall and then nothing
     settles `failed` 3 s after its due end, and the next line starts a new
     ffplay;
   - queued audio that still drains, a burst of it included, is not a stall, and
     a lasting backlog under 92 KB that stays level, or one that rises and falls,
     does not hold a line from `ended`;
   - an ffplay that prints no `-stats` line gets its lines after 3 s, and they
     settle `ended`.
7. When ffplay exits, the line settles `failed` and the next line starts a new
   one. With no line and no change, nothing is started. With no output at all,
   each line settles `failed` once.
8. The Windows watcher's words reach the player, and its capture's `closed` and
   `open` switch the reference to the player's samples and back.
9. The macOS watcher starts as every worker does (no shell, `-I`, named
   environment, state folder), and only on macOS. The macOS job in CI runs the
   real script: it reads CoreAudio with no error and exits when its stdin closes.

**Needs the owner, before the merge,** on real devices, on Windows and on
macOS. The pull request lists these as steps, and nobody says the device
behaviour works until they are done:

- Switch the output with no line playing: the next line is heard on the new one.
- Switch it during a line: that line finishes, and the next is on the new one.
- On open speakers, switch, then let three lines play without speaking. The
  first may leak. The second and third cut nothing off and make no false turn.
- Put the earbuds away, or unplug the output, during a line: `say-failed` comes
  within about a second, and the next line is heard where the sound now goes.
- The same with no other output left: the next line is heard once one is back.

## S6. Trade-offs

- **Reliability over a steady delay.** Each change of output costs the canceller
  one new search for the delay.
- **The barge-in warm-up is not started again.** The gate holds barge-in back for
  the first 3 s played in a session, while the canceller first converges. After a
  switch only its 1.5 s grace per line is left, so the first line on a new output
  may cut itself off. The gate stays as it is; the owner's third step watches it.
- **No idle-time restart.** With a watcher, a restart after a long silence
  would only cost delay searches. Without one (a Mac
  with no Python layer, or a watcher that failed) a switch is not followed while
  the old output goes on working. That is accepted: a Mac without that layer has
  no speaking engine either.
- **A short line on an output that never opens fails at 3 s,** not within a
  second, because a Bluetooth output may need that long to open.
- **A line cut by a lost output is not said again.** It is reported `failed`, and
  the session decides, as for any failed line.
- **Two watchers, not one.** The Windows script already holds the COM plumbing
  and has to follow the output for the reference anyway.

## S7. Out of scope

- A change of input device.
- A slow output at the start of a session. The first ffplay is fed from its start, so
  the backlog S2 measured can still form there.
- A listener frozen for about three seconds or more. The missed audio fills
  ffplay's queue, and a full queue looks the same on an output that works and on
  one that stopped. The line can then settle `failed` and ffplay restart on an
  output that works. The other choice would lose every later line in silence.
- A device that goes on pulling audio and does not sound it. Nothing here can
  see that.
- The one-shot players used when ffplay is missing: each line opens the output
  anew.
