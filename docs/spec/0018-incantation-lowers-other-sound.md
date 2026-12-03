# Incantation: other sound goes down while it speaks

Status: Draft: in force only when the owner merges it.

Base: `26e06326`. Request: GRIM-102. Tier: Standard. A delta on
[0001](0001-incantation-from-the-prototype.md), S5.8, and
[0012](0012-incantation-follows-the-output.md). What it does not name stays.

<!-- toc -->

- [S1. Objective](#s1-objective)
- [S2. What was measured](#s2-what-was-measured)
- [S3. The route on each system](#s3-the-route-on-each-system)
- [S4. The worker, `engines/dip-worker.py`](#s4-the-worker-enginesdip-workerpy)
- [S5. The listener](#s5-the-listener)
- [S6. The echo canceller and a change of output](#s6-the-echo-canceller-and-a-change-of-output)
- [S7. Turning it off](#s7-turning-it-off)
- [S8. Text that changes](#s8-text-that-changes)
- [S9. Acceptance claims](#s9-acceptance-claims)
- [S10. Trade-offs](#s10-trade-offs)
- [S11. Out of scope](#s11-out-of-scope)

<!-- /toc -->

## S1. Objective

While incantation speaks a line, the other sound on the machine goes down a little, so the
person can hear the line. When the line ends it comes back. It works on Windows, macOS and
Linux.

**Driver.** The owner's words: "slightly lower all the audio on my P C while you are
responding to me to make sure that I could hear you properly", and "it has to be compatible
on all my runtimes." And on 2026-12-03: "when you are talking, the whole audio should be
going a little lower. Right now there could be multiple apps playing". So all other sound
goes down together, whatever output it plays on. Open choices lean to what is cheaper to
reverse. No dependency and no install step is added.

**A dip** is one lowering and the putting back that follows it.

## S2. What was measured

On the owner's Windows 11 PC (reading every program's level, writing only to a silent test
program), and on GitHub's macOS 15 and Ubuntu 24.04 runners with a virtual output. The probe
is on branch `probe-grim-102`, which never merges.

| Measured | Result |
|---|---|
| Windows: one pass over all 26 sound sessions on 6 outputs, from the runtime's Python with its standard library only | 10 to 15 ms |
| Windows: a program killed while lowered, then started again | it starts at the lowered level: Windows keeps it |
| Windows: that PC's outputs | one headset shows as two outputs (Game and Chat); two other outputs are software ones (`ROOT`), hardware ones say `USB` |
| Linux, PulseAudio 16.1 and PipeWire 1.0.5: `pactl set-sink-input-volume` to 52016 of 65536 | the program is 6.0 dB lower, a second stream from ffplay is untouched, 9 to 13 ms |
| Linux, both: a program killed while lowered, then started again | it starts at the lowered level |
| Linux, PipeWire: streams not made with the PulseAudio library (`pw-play`, `aplay`) | their level can be set, but the program's binary is on their client and not on the stream; loopback streams have no client and a `node.link-group` |
| macOS: the output's volume in dB (`vold`), set 6 lower through `ctypes` | the program is 6.0 dB lower; a tone made 6 dB louder measures the same as before, −24.1 dB both times |
| macOS: Apple's voice processing | would not start on the runner (error −10875), so its dip is not measured |
| macOS: a process tap | it is made and starts with no error, and no sound ever arrives |
| Phonon's voice, ten lines | peaks −12.7 to −3.6 dBFS; 6 dB louder, at most 0.07% of samples pass full scale |

**Only read, not measured.** Voice processing lowers every sound not played through its own
audio unit, so the ffplay voice too, and has no "off". A tap needs macOS 14.2 and a
recording permission the host program must declare; refused, it gives silence, so a muting
tap would mute the person's music.

**Not measured:** any real Mac, any real Linux desktop, a mixer program in use (such as
Elgato Wave Link) on any system, S3's test for one, several outputs on a Mac, and what the
dip sounds like.

## S3. The route on each system

The dip is **6 dB**: half the signal, heard as about a third quieter. It is a number in
`gate.mjs`'s `KNOBS` (`dipDb: 6`).

| System | What is lowered | The number set |
|---|---|---|
| Windows | each program's sound session | level × 0.501 |
| Linux | each program's stream, through `/usr/bin/pactl` | each channel × 0.794 (the scale is cubic) |
| macOS 13 and later | the volume of each output, and the line is made louder by the same amount | `vold` − 6 |

macOS has no public volume per program. Lowering the output and lifting the line leaves the
voice where it was and everything else 6 dB lower. It needs no permission, works on every
macOS the README lists, and the voice has room for it. The owner accepted this route (the
decision on GRIM-102, 2026-12-03).

**The rule on every system:** all other sound goes down, on every output, once. The one
exception is a *mixer program* (Wave Link, NVIDIA Broadcast, EasyEffects) that plays the
whole mix, our voice in it: lowering it would lower the voice, and lower the rest twice.

**Windows.** Each output has an enumerator name, `PKEY_Device_EnumeratorName`; `ROOT` and
`SWD` are software, anything else is hardware.

- Default output hardware: every session on every hardware output. Our voice goes there
  directly. A program on a software output is heard through the mixer's own session on the
  hardware, so it goes down with that, once.
- Default output software: every session on every output, except those of a mixer. On a
  hardware output, that is a process that also has an active session on a software output or
  on any input. On a software output, it is one that also has an active session on a
  hardware output.

Never lowered: a session whose program is `ffplay.exe` or `powershell.exe` (our player, the
fallback player and the loopback capture), one that is muted, one at level zero. The file
name is read from the session identifier, between its last `\` and `%b`. System sounds and
calls are lowered.

**Linux.** Every stream on every sink. A stream's program is its own
`application.process.binary`, else that of its client (`pactl list clients`), since a
program that speaks PipeWire or ALSA directly has it only there. Never lowered: `ffplay`,
`pacat`, `aplay`; a stream of the sound server itself, which has an owner module, a
`node.link-group` or no program by either route; a muted one; one at 0; one of a program
that also records a sink's monitor, which is the mixer (`pactl list source-outputs`, on a
source whose name ends in `.monitor`).

**macOS.** The default output and every other hardware output, unless it is muted, when the
default is hardware. An output is software when its transport type
(`kAudioDevicePropertyTransportType`) is `virt` or `grup`. With a software default, only the
default is lowered: what plays into it comes out of a hardware output too, and would go down
twice, our voice with it. `vold` on element 0, else on elements 1 and 2 together. A default
with no settable `vold` means no way, and then nothing is lowered.

**What stays loud.** The README lists these:

- Windows, with a mixer as the default output: a program that plays straight to the hardware
  and also has a microphone open, which is what a call looks like, or that plays on a
  software output too. It can't be told from the mixer.
- Windows: a program that takes the output for itself (exclusive mode), since Windows
  applies no level to it.
- Linux: the sound of a program that records a sink's monitor, such as a screen recorder.
- macOS: a program on a second output that has no volume of its own (an HDMI screen), and
  any program on another output while the default is software.

The other way round, a mixer these rules don't recognise is lowered, and our voice with it.
Turning the dip off (S7) is the way out.

## S4. The worker, `engines/dip-worker.py`

One script for the three systems, run by the runtime's Python like the other workers: no
shell, `-I`, pipes, the state folder as its working folder, a named environment, stderr
discarded. Standard library only; it opens no connection. On Linux its environment also gets
`XDG_RUNTIME_DIR`, `PULSE_SERVER` and `PULSE_COOKIE` when set, or `pactl` cannot find the
sound server. Windows COM is called through `ctypes`; `probe/com.py` on the probe branch is
a working start.

**Why a process of its own.** It outlives a listener that is killed alone: its stdin closes,
it puts everything back and exits. It ignores SIGINT and SIGTERM, so Ctrl-C does not end it
first.

**Words.** In, one a line: `down <n>`, `up`. Out, one a line: `ready` once the first pass is
done; for each `down <n>`, `down <n> <dB>` or `none <n>`. `n` counts up, so a late answer is
never taken for the next one's. `dB` is what the line must be lifted by: `0` on Windows and
Linux; on macOS what the output in use is lowered by **now**, read back, so `0` when the
person has moved it in this dip. `none` means this machine has no way. It never writes a
program's or a device's name. Stdin is read on a thread of its own: `select` does not work
on a Windows pipe.

**The saved levels.** `run/dip.json`: a list of `{ id, before, lowered }`, at most 100,
oldest dropped. `before` and `lowered` are lists, one number a channel (one on Windows), so
a balance off centre comes back as it was. `id` is the HMAC-SHA-256, with the state folder's
`key`, of what the system itself remembers the level by: the session identifier on Windows,
`module-stream-restore.id` on Linux (else the program's name and binary), the device's UID
on macOS. So no name is in the file, as for the mic. It is written whole, through a
temporary name, **before** the levels it names are changed. A file that cannot be read or
holds a level out of range is removed and ignored.

**Which stream an entry belongs to.** Two streams of one program share an `id`. The worker
also keeps, in memory only, the live stream each entry was made for: the session instance
identifier on Windows, the sink input's index on Linux, the device's UID on macOS. An entry
with a live stream that is still there belongs to that one alone. An entry with none (after
a restart, or when its stream went) is matched by `id` and `lowered` to a stream that has no
entry, one to one.

**One pass** looks at every stream there is:

- **while down**: a stream whose entry matches and whose level is `lowered` stays, as long
  as S3 still names it. When S3 no longer does (a mixer that starts playing during the dip,
  a default that went from hardware to software) it gets `before` and its entry goes, so
  nothing is lowered twice. One whose own entry says otherwise was changed by the person:
  its entry goes, and the stream is left alone until the next dip. Any other stream S3 names
  gets an entry, then the new level. The level is read back and the entry corrected if the
  system rounded it.
- **while up**: a stream at its entry's `lowered` gets `before`, whatever S3 says of it now,
  and the entry goes. An entry whose own stream is at another level is dropped: the person
  chose that level. After a restart, an entry left over is dropped when a stream with its
  `id` is there and matched nothing. Any other entry stays, for when its stream returns.

A level counts as the same when every channel is within 0.002 on Windows, 64 of 65536 on
Linux and 0.05 dB on macOS.

**Failures.** A program can close between being listed and being set. A stream that cannot
be read or set is skipped and its entry kept. A pass that fails as a whole, as when the
sound server restarts, is tried again at the next beat. If `dip.json` cannot be written,
nothing is lowered. None of these ends the worker.

**When.** At start, one pass up: this is the repair after a crash. At `down` and at `up`,
one. While down, every 500 ms, so a program that starts during a line is lowered too. While
up with entries left, every 5 s. At the end of stdin, one pass up, then exit. On macOS only
a `down` lowers or applies S3 again, and each `down` looks at the outputs again: one that
appears during a line waits for the next. The answer is for the output that is the default
then.

**Settled while building.** These fill gaps the plan left:

- A second stream of a program that starts during a dip can be given the remembered level,
  which is the lowered one. When it has the `id` and `lowered` of an entry, it gets an entry
  with the same `before` and is not lowered again.
- At 100 entries, the oldest one with no live stream goes. If all have one, the next stream
  is not lowered.
- On Linux a live stream must also have the entry's `id`: a restarted sound server counts
  its indexes from the start again.
- `none` is said only while no pass has ever worked, or on macOS when the default has no
  volume. A later pass that fails answers `down <n> 0`.
- It ignores SIGHUP and SIGBREAK too, so closing the terminal does not end it first.
- S3's "owner module" is one that differs from the client's own. PulseAudio gives every
  program's stream the module its client came in through, so the rule as planned lowered
  nothing there. The CI step found it.
- `pactl` answers in JSON, which needs PulseAudio's tools from version 15. Older ones mean
  no way.
- The skill scanner's `AST4` (a program is run) is accepted for `dip-worker.py`, which runs
  `pactl`, in both baselines, their pinned test and `docs/security/`.

## S5. The listener

`scripts/dip.mjs`, `makeDip({ home, platform, ... })`, starts the worker at the listener's
start and returns `down()`, `up()` and `close()`. The worker starts with the dip turned off
too: it may have a crash to repair. The key is made first when there is none (`ensureKey`).

- **`down()`** resolves the dB to lift the line by. With no answer to its number in 250 ms
  it sends `up` and resolves 0: the line is never held up and never lifted without a dip.
- **`up()`** sends `up` 600 ms later, unless a `down()` comes first. Lines said back to back
  keep one dip. On macOS this also covers a cut line: ffplay may still hold 300 ms of lifted
  voice, which would come out louder than before if the volume went up at once.
- **`close()`** ends stdin at once, waits up to 1 s for the worker to exit, then kills it.

In `speakOne`, after the wait for the person to finish, and only for a line that is about to
play: `down()`, then look again at whether the line may still play, since the person may
have spoken meanwhile. If it may not, `up()` and wait again or drop it, as today. `up()` is
called whenever the line is over: ended, failed, cut by a barge-in, cut by a kept turn.
`finish` closes the dip after the player.

The spinner word makes no dip and gets no lift: it is under a second, and the sound would go
down and up twice in each exchange. A muted voice makes none.

**The lift.** `liftWav(wav, dB)` in `dip.mjs` returns the line louder by `dB`. Up to 0.8 of
full scale it only multiplies; above that a soft curve (`tanh`) keeps it under full scale.
The player takes both, `play(wav, heard = wav)`: `heard` is what sounds, through ffplay or
the fallback player alike, and `wav` is the canceller's reference. Both have the same
length.

**The notice.** The first `none`, or a worker that cannot start or exits, raises `dip-none`
once per listener. It rides with the next delivery, as `say-failed` does, and wakes nobody.
It is added to `WAIT_LINE`. With the dip turned off it is never raised.

## S6. The echo canceller and a change of output

- **Windows.** The reference is what the speaker plays, taken after each program's level. A
  dip changes the reference and the echo by the same amount at the same moment, so the path
  the canceller learned stays right.
- **Linux.** The reference is our own samples and their level does not change.
- **macOS.** The output is 6 dB lower and the voice 6 dB louder, so the voice's echo is as
  loud as before. That is why the reference gets the line without the lift.
- On all three, what is left of other sound in the mic is 6 dB lower during a line. No gate
  number changes.
- **The output changes during a line.** Windows: sessions on every output of the same kind
  are already down, and a new one is found within 500 ms. Linux: the sound server moves the
  streams and they keep their level. macOS: every hardware output is already down, so the
  lifted voice is as loud on the new one. An output plugged in during the line is not
  lowered until the next. If the default goes from software to hardware during a line, the
  rest of that line is up to 6 dB louder on macOS: accepted. An output that is gone keeps
  its entry until it returns or the next start.

## S7. Turning it off

On by default. `settings.json` gains `dip`, a boolean, written only when it is `false`, so a
grimoire from before this change still reads the settings of someone who never turned it
off. An older one refuses a file that holds it, with its usual settings error, and
`/incantation install` there mends that. `setup.mjs choose` keeps it.

`listen.mjs dip-off` and `dip-on` write it and print their own name; with no settings file
they print `listener error settings`. They need no running listener. The listener reads the
setting before each line, so it holds from the next one.

The person types `/incantation dip off` or `/incantation dip on`, or asks for it in plain
words while voice runs ("stop turning my music down"). Like a mute, it needs no say-back.

## S8. Text that changes

- **`CONTRACT.md`**, version 0.7.0, with its change log row, and `SKILL.md` built from it:
  the two commands under "Steps in" and in the description; under Limits, "nothing else
  touches the speaker" gains "while a line plays the listener turns other programs' sound
  down a little and then puts it back"; the mute row of Actions gains the dip; the notices
  gain `dip-none`: say once, with the next line, that other sound can't be turned down on
  this machine. `SKILL.md` is at 489 lines: stay under 500.
- **`README.md`**: the Commands table; the platform table's text (macOS: a screen, HDMI
  output or sound card with no volume of its own can't be lowered), S3's "What stays loud";
  "Player, echo layers" gains the dip; "Who hears, privacy & data kept" gains the worker,
  which reads which programs have sound open, in memory only, and `run/dip.json`; "Stopping,
  removing" says that a program killed with the listener in the middle of a line stays lower
  until voice next starts.
- **0001**: S5.8's table gains the worker, and the named environment its three names.
- **`docs/spec/README.md`**: this spec's line.
- **`docs/security/brigade.md`**: nothing. The mod is not touched, and the notice holds no
  text from outside.
- **The threat model**: nothing to rule on. Everything starts and ends on the owner's
  machine. Nothing new is fetched, sent or asked permission for, and no control is removed.
  A heard voice could turn the dip on or off, which the accepted class "Ambient speech
  steers a session" holds.

## S9. Acceptance claims

Claims 1 to 5 run the real `dip-worker.py` pass with made-up streams in place of the system
(a small harness that imports the script, under the `python3` the check container has;
skipped with a message where there is none).

1. `down` lowers each stream once and by the dip, a stream with unequal channels too; a
   second `down` does not lower it again; `up` puts every level back exactly.
2. A level changed during a dip is kept, is not lowered again in that dip, and is lowered
   from the new level in the next. With two streams of one program, moving one leaves the
   other to be put back. On macOS a second `down` in the same dip then answers `0`, and one
   after a change of output answers for the new output.
3. The file names a level before it is changed. A worker killed while down, and started
   again, puts every level back; a level changed in between is kept.
4. A stream gone at `up` is put back when it returns. Two streams with one `id` and
   different levels each get their own back, also when one closes during the dip and returns
   later. A stream that fails when set does not stop the others or the next word. A broken
   file is removed and changes nothing. The file holds no name.
5. S3's rules, one case each. On every system, with a hardware default, two ordinary
   programs on two outputs both go down, and once. Windows: a hardware default with a
   program on a software output; a software default with a mixer, a program on the software
   output and one straight on the hardware. Linux: a mixer, a program named only on its
   client, a loopback stream. A mixer that becomes active after `down`, and a default that
   goes from hardware to software between two `down`s: each program is lowered exactly once.
   macOS: a hardware and a software default, and a default with no volume. Our own programs,
   muted and 0; a new program during a line.
6. `dip.mjs` with a fake worker: the spawn shape and environment on each system; a late
   answer gives 0 and an `up`, and is not taken for the next `down`'s; two lines back to
   back make one dip; `close` ends stdin, and kills only after 1 s.
7. In the listener, `up` follows a line that ended, failed, was cut by a barge-in or by a
   kept turn, and a stop closes the dip after the player. A person who starts speaking
   during `down()` is not spoken over. A spinner word and a muted voice make no dip.
8. The lift: below the knee, exactly the dB asked for; never over full scale; ffplay or the
   fallback player gets the lifted samples and the reference the plain ones, with the same
   count.
9. `dip-off` and `dip-on` hold from the next line, survive `choose`, and leave no key in the
   file when on. `dip-none` comes once, rides with another line, and never with the dip off.
10. CI, with the real worker under the runtime's Python, as a step after "Start each
    Incantation part once" in the `check` and `macos` jobs of `check.yml`. On Linux,
    PulseAudio, installed on the runner only, with a null sink and a real stream; on macOS,
    the runner's own output volume, through `vold`. On both: it goes down, comes back at
    `up`, comes back when the worker is killed while down and started again, and a level
    changed while down is still there after `up`. Both path patterns in that file gain
    `dip\.mjs`.

**Needs the owner, before the merge.** The pull request lists these as steps, and nobody
says they work until they are done.

- **Windows:** music and a video on in two programs, a line is said: both go down, the voice
  does not, both come back. The same for a call on the headset's Chat output; talking over a
  line; moving a program's slider during a line; stopping voice during a line; ending the
  listener from the task manager during a line and starting voice again; closing the session
  during a line and starting voice again. On open speakers a long line is not cut off by its
  own echo. Switching the output during a line leaves both at their old level. If Wave Link
  or NVIDIA Broadcast is the output, the voice stays as loud.
- **A real Mac,** the only place these show: the voice is as loud with the dip as without,
  on the built-in speakers and on a Bluetooth headset; no volume picture on screen; no jump
  at the start or end of a line or when it is cut; a long line on the speakers is not cut
  off by its own echo; a volume key pressed during a line is kept; switching the output
  during a line leaves both at their old level; an HDMI screen gives the notice and speaks
  as before.
- **A real Linux desktop:** music and a video go down and come back, and a slider moved
  during a line is kept.

If no Mac or Linux desktop is at hand, the README says those two were tried on CI only, as
it does for replies today.

## S10. Trade-offs

- **Interaction over reliability.** Changing other programs' levels can leave them wrong.
  The file, the worker that outlives the listener and the pass at start hold that. What is
  left: the listener and its worker killed together during a line leave the sound 6 dB low
  until voice next starts.
- **One Python worker, not three scripts.** Saving and restoring is the risky part, so it
  exists once. The price is COM through `ctypes`.
- **macOS lowers the output, not each program.** Voice processing would lower our voice too
  unless the steady player and the canceller were replaced; a tap asks for a recording
  permission and can mute the music when refused.
- **On macOS the spinner word can be 6 dB quieter** when it plays inside a dip, over a line
  or just after one. Lifting it would need the dip to wait for it.
- **The voice over a call.** With a mixer as the Windows default, a program with a
  microphone open is left alone, so the voice is never lowered by mistake and a call on the
  hardware stays loud.
- **A setting, not a level.** One number suits a first version; the knob is there.

## S11. Out of scope

The spinner word; choosing which programs are lowered; pausing music; a fade; plain ALSA,
which has no level per program (`dip-none`); repair when voice is never started again.
