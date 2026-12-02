# Incantation: the steady player follows the output device

Status: Draft. It is in force when the owner merges it.

Tier: Standard. This is a delta on `0001-incantation-from-the-prototype.md`,
S5.8, and everything it does not name stays as it is there.

<!-- toc -->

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
- With no audio device at all ffplay exits with code 1 within 30 ms.

## S3. The player (`stream.mjs`, `makeStreamPlayer`)

- **`changed()`**: the default output is another one. The player marks its
  ffplay stale. It starts a new one at the next moment no line is being written
  or waiting to finish sounding. A line already started finishes on the old
  ffplay. A line not yet started waits for the new one.
- **`lost()`**: the output in use before the last change is gone. If the ffplay
  is still stale, the started line settles `failed` and the new ffplay starts at
  once. If the player has already moved, nothing happens.
- **A stall**, read from `-stats`: the waiting audio has grown by 12 KB or more
  over 300 ms or more without falling once. The started line settles `failed`
  and the ffplay is killed. Before the first pull (`nan`), a stall counts only
  3 s after ffplay started, because opening a Bluetooth output takes a while.
  An ffplay that prints no such line is never found stalled.
- **ffplay gone**: it exited, or was killed for a stall. The started line
  settles `failed`. The next `play()` or `changed()` starts a new one. Nothing
  restarts on its own, so a machine with no output does not loop.
- **A new ffplay gets the lead again.** It is first given `leadMs` of silence, so
  it runs as far ahead of the mic as the old one did. The stream's own time does
  not move, and the reference gets silence for audio that will never sound.
- `close()` is final, as before.

## S4. Seeing the change

Both watchers speak in two fixed words, one a line: `changed`, then `lost` when
the output used before is no longer there. `lost` may come later than `changed`.
Any other line is ignored. They send no device name or id.

- **Windows**: `engines/loopback.ps1` already holds the default output open. It
  now also asks for the default output every 500 ms, and prints the words on
  stderr. It moves its own capture to the new output in the same process, so the
  canceller's reference follows too. While it has no capture, the player's own
  samples are the reference: it prints `closed` and `open` for that.
- **macOS**: `engines/output-worker.py`, run by the runtime's Python, asks
  CoreAudio through `ctypes` for the default output every 250 ms and prints the
  words on stdout. It imports the standard library only, opens no audio stream,
  and exits when its stdin closes.
- **Linux**: no watcher. PulseAudio and PipeWire move a playing stream
  themselves. The stall and the restart of S3 hold there too.
- A watcher that is missing or fails is a missing layer, as in S5.8: the
  listener goes on with what S3 does alone.

## S5. Acceptance claims

1. After `changed()` with no line playing, a new ffplay is started, the old one
   is killed, and the next line's samples go to the new one.
2. A line playing at `changed()` ends on the old ffplay and settles `ended`. A
   line queued behind it goes whole to the new one.
3. One change starts one ffplay. Lines after it start none.
4. A new ffplay is given the lead again, and the reference stays in step: the
   same number of samples as with no restart.
5. `lost()` during a line settles it `failed` and the next line plays on a new
   ffplay. `lost()` after the player has moved changes nothing.
6. A stalled ffplay's line settles `failed` within about a second of the stall,
   and the next line starts a new ffplay. Queued audio that still drains, a burst
   of it included, is not a stall.
7. When ffplay exits, the line settles `failed` and the next line starts a new
   one. With no line and no change, nothing is started.
8. The Windows watcher's words reach the player, and its capture's `closed` and
   `open` switch the reference to the player's samples and back.
9. The macOS watcher starts as every worker does (no shell, `-I`, named
   environment, state folder), only on macOS, and on a real Mac it reads the
   default output and exits when its stdin closes.

**Needs the owner**, on real devices, on Windows and on macOS: claims 1, 2, 5
and 6 as heard. The pull request lists the steps. Nobody says the device
behaviour works until then.

## S6. Trade-offs

- **Reliability over a steady delay.** Each change of output costs the canceller
  one new search for the delay. No idle-time restart is added: the earlier note
  on the item allowed one after a long silence, but with a watcher on both
  platforms it would only cost delay searches.
- **A line cut by a lost output is not said again.** It is reported `failed`, and
  the session decides, as for any failed line.
- **Two watchers, not one.** The Windows script already holds the COM plumbing
  and has to follow the output for the reference anyway.

## S7. Out of scope

- A change of input device.
- A device that goes on pulling audio and does not sound it. Nothing here can
  see that.
- The one-shot players used when ffplay is missing: each line opens the output
  anew.
