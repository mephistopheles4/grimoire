# Spec: Incantation on the PC hears and speaks through the page

Status: Draft, revision 1, 2026-12-07. The head-chef lead took the eleven picks of the first grilling round as drafted (decision 701), not yet the owner's words; the owner confirms them at this spec. Nothing is built before the probes of S10.

Request: GRIM-218. The owner's direction, by voice on 2026-12-06, as the item quotes it: "I don't think that's just an idea that 100% should be the way to go because doing that echo cancelling has been a pain in the butt for real." The item asks that the Incantation page in a browser open the mic with the browser's echo cancelling and noise suppression on, send 16 kHz frames to the listener and play the voice, as a phone does since GRIM-213; that recognition, turn detection and the voice stay on the PC; that the ffmpeg capture and the echo stack retire or stay only as a fallback; and that it work on Windows, macOS and Linux alike.

It changes [spec 0028](0028-voice-page-in-a-browser.md): S2's "The page opens no mic", S5.4's "Windows only" and S8's "Never: a mic that the page opens". It uses the sound path of [spec 0034](0034-incantation-from-a-phone.md), S8, with a third holder of the mic beside the PC's mic and a phone. What it does not name stays as it is there.

Route: Thorough, on the sensitive route. The page's server gets a new way to sign in a socket (S6), which matches the label "auth" of the owner's sensitive list; the threat model's control "It opens no microphone" goes (S9). The spec pair and the security pair read this spec, and the security pair reads each ticket's diff.

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. Today](#s2-today)
- [S3. The shape](#s3-the-shape)
- [S4. Who holds the mic](#s4-who-holds-the-mic)
- [S5. Sound](#s5-sound)
- [S6. The socket and its sign-in](#s6-the-socket-and-its-sign-in)
- [S7. Where the page runs, and its port](#s7-where-the-page-runs-and-its-port)
- [S8. Every OS](#s8-every-os)
- [S9. Security and data](#s9-security-and-data)
- [S10. Probes](#s10-probes)
- [S11. Tickets, checks and rollback](#s11-tickets-checks-and-rollback)
- [S12. Claims](#s12-claims)
- [S13. For the owner](#s13-for-the-owner)
- [S14. Not in this version](#s14-not-in-this-version)

<!-- /toc -->

## S1. What it is for

**Objective.** Incantation stops hearing itself, on every OS, without grimoire's own echo tuning. While voice is on in a Claude Code chat and its Incantation page is open, the page holds the mic: it opens the PC's mic in the browser with the browser's echo canceller, noise suppression and gain control on, sends 16 kHz samples to the listener, and plays the chat's lines itself. The browser cancels echo well because it plays and records the same sound. Recognition, turn detection and the voice stay in the listener, as for a phone.

**What the owner does.** Nothing new. They type `/grimoire:incantation`; the page opens beside the chat, as today (spec 0028). The first time on a computer, the browser asks for the mic once; they allow it. From then on the page hears and speaks, with the speakers on. When they close the page, voice goes on through ffmpeg, as today.

**Driver.** The owner's direction above: the browser route is the way to go. **Trade-offs:**

- **Reliability against maintainability.** Version 1 keeps the ffmpeg capture and the echo stack, untouched, as the fallback when no page holds the mic (lead's pick, Q2), so two capture paths live side by side for a while. The cheaper to reverse wins: retiring them is a later item, once the page path has held (S14).
- **Interaction capability against security.** The page opens the mic with no press of its own (lead's pick, Q3): the owner's start of voice is the consent, as it is for ffmpeg today. So the local web server, which opens no mic today, now carries the room's sound (S9).

## S2. Today

- **Capture.** The listener (`skills/incantation/scripts/listen.mjs`) spawns ffmpeg with one row per OS (`capture/ffmpeg.mjs`): `dshow` on Windows, `avfoundation` on macOS, `pulse` then `alsa` on Linux, always `-ac 1 -ar 16000 -f s16le`. `feed` cuts 30 ms frames; the mic's clock paces the player and the echo reference.
- **The echo stack.** A WebRTC AEC3 worker (`engines/aec-worker.py`), a reference from what the player writes (`RefFeed`), a loopback of the output on Windows (`engines/loopback.ps1`), barge-in rules that read how much the canceller removed (`gate.mjs`), and a text match that drops a heard line that repeats what was said (`echo.mjs`, `isEcho`). It was tuned on Windows; on a Mac, Incantation kept hearing itself.
- **The phone path (spec 0034, S8).** A phone's page takes the mic with `getUserMedia` (`brigade/voice/phone.js`), turns it into 16 kHz frames in an `AudioWorklet` (`brigade/voice/worklet.js`), and plays each line in the same `AudioContext`. The Brigade service carries frames up and WAVs down over a socket (`brigade/service/phone.ts`), and talks to the listener over a pipe (`brigade/service/phone-sound.ts`, `skills/incantation/scripts/phone.mjs`): `take`, `samples`, `leave` up; `wav`, `stop` down; `played`, `failed` up. Phone frames skip the canceller. The pipe already has a Unix-socket form off Windows, used only by tests; the listener opens it only on Windows.
- **The PC page (spec 0028).** Served on `127.0.0.1` over plain HTTP by `brigade/voice/browser.ts` through `brigade/service/web.ts`, on a new port at each link, signed in by a one-time link and a bearer token. It opens no mic. The service opens a browser for it only on Windows (`web.ts`, `canOpen`); the Browser pane of Claude Desktop is opened by the mod.
- **No PC code opens a browser mic today**, and the voice server of Codex and Antigravity (spec 0023) opens none either.

## S3. The shape

```mermaid
flowchart LR
  page["The PC's Incantation page<br/>127.0.0.1: mic, speaker, canceller"]
  svc["Brigade service<br/>browser.ts, web.ts"]
  lis["The listener<br/>Parakeet, turn, Phonon"]
  ff["ffmpeg capture and echo stack<br/>the fallback"]
  chat["The chat with voice on"]
  page -- "samples up, lines down<br/>one WebSocket" --> svc
  svc -- "the pipe of 0034 S8.2" --> lis
  ff -. "only when no page holds the mic" .-> lis
  lis -- "the relay, as today" --> chat
```

1. **The listener stays the only thing that hears.** It gets a third holder of the mic, `page`, beside `pc` (ffmpeg) and `phone` (S4).
2. **The service carries the sound**, as for a phone, but on the page's own server on `127.0.0.1`: no TLS, no network, no join code. The socket's frame code moves out of `phone.ts` into one module both use (S6.6).
3. **The page is the same page** (`page.js`, `page.css`), with the capture and the player of `phone.js` moved into a module both pages load.
4. **Words stay where they are.** Samples and lines pass through the service's memory and are never written; heard words are made in the listener alone.

## S4. Who holds the mic

1. **Voice starts on ffmpeg**, as today. Nothing waits for the page.
2. **The page takes the mic by itself**, with no press, when all of these hold: voice is on and its listener is a Claude Code chat's (not one Codex or Antigravity holds); the page is signed in, and is the newest page (spec 0021: a new link ends the old one); the browser has granted the mic; and no phone holds the mic. The page asks the browser for the mic only once it sees voice on, never before. If the browser refuses or has no mic, the page says `This browser can't use the mic, so the PC's mic is used.`, and ffmpeg keeps it.
3. **On the take**, the listener ends a turn the PC's mic had open, closes ffmpeg, and hears the page's frames with no tag: they are the PC's mic, the owner's words, `[voice]`, as today. Mute and unmute words work from the page as from ffmpeg. The band and the page show the mic as `this page`. A mute the person set holds through the take.
4. **A phone takes it over** by **Use this phone**, as in spec 0034, S6.7: the newest press wins. When that phone leaves, the listener mutes, as 0034 S8.3 says. **Unmute** at the PC then gives the mic to the open page if one would take it (point 2), and else to ffmpeg.
5. **The page leaves** when its socket closes, it sends `leave`, no frame comes for 5 seconds (the page sends silence while its own mute is on), or the service restarts. Then the listener ends the turn heard so far as a turn, reports a line that was playing on the page as failed (its text is already in the chat), and opens ffmpeg again within 2 seconds. It does not mute: the page and ffmpeg are the same computer's mic. A mute the person set holds.
6. **Device.** The page uses the mic and output the browser gives it. The device saved for ffmpeg is not passed to the browser (S14).

## S5. Sound

1. **Capture.** `getUserMedia` with `echoCancellation`, `noiseSuppression` and `autoGainControl` on and one channel, as `phone.js` asks. The worklet turns it into 16 kHz mono 16-bit samples in frames of 20 ms (the phone keeps 100 ms). P5 decides whether noise suppression stays on.
2. **Playback in the same `AudioContext`** as the capture, so the browser's canceller has what the page plays as its reference. While the page holds the mic, every line plays in the page and none on the PC's own player. Lines arrive as the PC's player gets them: whole WAVs, as for a phone, unless P4 shows that this breaks the budget of point 6, in which case the socket carries the stream player's chunks.
3. **The pipe.** The pipe of spec 0034, S8.2, unchanged but for one message: up, `g`, "the page takes", with no body. A phone's `t` carries its tag; `g` carries none, so no tag string can stand for the page. `leave`, `samples`, `wav`, `stop`, `played` and `failed` are as there.
4. **The echo stack is off while the page holds the mic**, as for a phone: no canceller on the page's frames, no reference fed for its lines, no loopback. Barge-in uses the gate's rule for frames that no canceller ran on (`gate.mjs`), as a phone's frames do. The text match of `isEcho` stays on, as a net.
5. **The dip** of spec 0018 stays: other programs' sound goes down while a line plays. The browser that plays the line is left out of it, so the voice is not lowered with the rest.
6. **Speed.** From the end of what the owner says to the first sound of the answer, the page path adds no more than 100 ms to the ffmpeg path on the same computer and chat (P4).
7. **Loudness.** The page's frames feed the meter and `run/levels`, as a phone's do, so the band and the page show the level.

## S6. The socket and its sign-in

1. **One WebSocket** on the Incantation page's own server, at `/sound`. The Brigade panel's server has none.
2. **A ticket.** The page calls `voice_sound`, signed in with its bearer token, and gets a ticket of 256 bits, good once and for 30 seconds, tied to that page's token. It sends the ticket in `Sec-WebSocket-Protocol`, never in the address.
3. **The upgrade needs** a `Host` of exactly `127.0.0.1:<port>`, an `Origin` of exactly `http://127.0.0.1:<port>`, and a ticket of the page signed in now. One socket at a time: a second upgrade is refused while one is open. A new link ends the old page, and its socket closes with it.
4. **Frames:** masked only, no fragments, a frame's length read from its header and refused over 64 KiB before it is read, control frames of 125 bytes at most, and more than 64 KiB of samples a second closes the socket; pings count toward that rate. Up: binary samples, and the text `played`, `failed` or `leave`. Down: a binary line (a 4-byte line number and the WAV), and the text `stop` or `ended`.
5. **Errors.** Every socket error is caught, so no request stops the service. A refused upgrade gets a fixed line that names its next step, as the repo's refusal rule asks (`AGENTS.md`, Refusals); the service logs counts by reason, never an address or sound.
6. **One frame reader.** `frameOf`, `readFrames` and the rate cut move from `phone.ts` into `brigade/service/sound-socket.ts`, which `phone.ts` and `browser.ts` both use, with no change to the phone's behaviour (claim 12).
7. **Why a socket and not a call per frame.** Fifty frames a second as calls would each carry the token and a request, and lines down would wait on the long poll. The ticket is the phone's, already reviewed and tested.

## S7. Where the page runs, and its port

1. **Where.** As spec 0028, S5, has it: in Claude Desktop, the Browser pane beside the chat; elsewhere, the default browser. No new window. If P1 shows that the pane cannot hold the mic (no grant, or no sound while it shows another tab or is hidden), the mod opens the voice page in the default browser in Claude Desktop too. When no page is open, ffmpeg holds the mic: closing the page never stops voice.
2. **A fixed port.** A browser keeps a mic grant per origin, and the origin has the port. The page's server listens on a fixed port, `pagePort` in the owner's settings, default `47614`, so the browser asks once and not at every link. It still listens only on demand, from a link until the page ends (spec 0028, S6). If the port is taken, it takes a free one as today, and the page says the browser may ask for the mic again.
3. **Sign-in is unchanged:** the one-time link of spec 0021, for 60 seconds, then the bearer token.

## S8. Every OS

1. **The listener opens the pipe on every OS**: the named pipe on Windows, the Unix socket in the run folder elsewhere (`phone.mjs` has both). The service joins either.
2. **The page opens on macOS and Linux.** `web.ts` lets `canOpen` hold on `darwin` (`/usr/bin/open`) and `linux` (`/usr/bin/xdg-open`), each by full path and with no shell, as `explorer.exe` is on Windows. Spec 0028's "Windows only" goes for the Incantation page; the Brigade panel keeps it until its own change.
3. **The phone listener** of spec 0034 stays Windows only (its S4.8): its network checks and certificate are Windows'.
4. **Linux** is covered by the tests; its live check runs if a Linux computer is at hand, and is marked untested otherwise.

## S9. Security and data

**A control goes, for the owner (S13, question 1).** The threat model's boundary "A request to the local web server" says of the Incantation page: "It opens no microphone." That changes to: it opens the PC's mic only while voice is on in a Claude Code chat, in the page itself, and its sound goes only to the listener, through the service's memory.

| From the In side | What they want | What stops them |
| --- | --- | --- |
| A website in any browser on the computer | Open the socket and hear the room, or play into the chat | Exact `Host` and `Origin`, a ticket that only a signed-in page gets with its bearer token, one socket (S6). The page runs only its own script and style, by hash |
| A steered model in the same chat, in Claude Desktop | Hear the room through the page in the Browser pane | It can read and press the page today, **Unmute** and **Start listening** included (spec 0028, question 1). The page's policy runs no script but its own, so a model in the pane reads what the page shows, not the sound. Unchanged residual |
| A program of the owner's account | Read the sound, the token or the ticket | The machine: out of scope, as for the service's other memory |

**Data.** No new flow leaves the machine: the sound goes from the browser to `127.0.0.1` and to the listener's pipe. The browser shows its own sign that the mic is on. No sound, ticket or heard word is in a file, log, answer or run file.

**Docs.** `docs/security/threat-model.md`, the boundary above; `docs/security/brigade.md`, the Incantation page's section: the mic, the socket, `voice_sound` and the ticket; spec 0028's lines of S2, S5.4 and S8 get a note that points here.

**Notes, not built** (a guard names its attacker): a check that the page's origin is the newest page's, beyond the ticket; a cap on how long one socket lives. Each sits past a control that holds.

## S10. Probes

With the owner, on their Windows PC and their Mac, in a throwaway folder, with no code kept. Each result goes on GRIM-218. A host that fails P1, P2 or P3 keeps ffmpeg and the echo stack (lead's pick, Q7), and this spec says so before its tickets start.

| | Question | If not |
| --- | --- | --- |
| P1 | In Claude Desktop's Browser pane, on Windows and macOS, does a page on `http://127.0.0.1:<port>` opened by `preview_start` get the mic (with or without a question, and macOS's own question for the app), play sound with no press, and go on hearing and playing while the pane shows another tab, is hidden, or the app is in the background? | The default browser in Claude Desktop too (S7.1) |
| P2 | In the default browser (Chrome and Edge on Windows; Safari and Chrome on macOS; Chrome or Firefox on Linux if at hand): is the mic grant kept for a fixed port across links and restarts? Does a page opened with no press play sound? Does it go on while its tab is hidden or the window is minimised? | No grant kept: the owner allows it at each link, noted. No sound without a press: the page shows one **Start sound** press. Stops when hidden: that browser is not served |
| P3 | With the speakers on at the owner's usual volume, does the browser remove the page's own voice: over ten answers of 20 seconds or more, with the owner silent, does the listener hear no turn of its own? Does the owner talking over an answer cut it in at least 8 of 10 tries? The same, on the same computer, with ffmpeg and the echo stack, for comparison | That host keeps ffmpeg |
| P4 | From the end of what the owner says to the first sound of the answer, over ten turns each, how much does the page path add to the ffmpeg path? | Over 100 ms: 20 ms frames are measured against 10 ms, and the stream player's chunks against whole WAVs (S5.2); then the budget comes back to the owner |
| P5 | Does Parakeet hear ten sentences as well from the page, with the browser's noise suppression and gain control, as from ffmpeg? | Noise suppression off, then gain control off, measured again |

## S11. Tickets, checks and rollback

**Tickets,** each its own session, each with the Thorough route and the security pair on its diff. Tickets 1 and 2 share only the pipe's `g` message of S5.3 and can run in parallel; ticket 3 waits for both.

1. **The listener: the page as a holder.** In `listen.mjs` and `phone.mjs`: the `g` take, the hand-back to ffmpeg of S4.5, the hand-over rules of S4.2 to S4.4 on the listener's side, the meter, the echo stack off, the pipe on every OS. **Done when** claims 1 (the listener's half), 3, 4, 5 and 9 pass with a fake page on the pipe, in `tests/incantation-phone.test.mjs` or a new `tests/incantation-page-mic.test.mjs`, on Windows and on CI's other OSes.
2. **The service and the page.** `sound-socket.ts` out of `phone.ts`; `/sound`, `voice_sound` and the ticket in `browser.ts` and `web.ts`; the fixed port; the shared capture and player module and the take in `page.js`; the dip's exception. **Done when** claims 1 (the page's half), 2, 6, 7, 8 and 12 pass in `brigade/voice/browser.test.mjs`, `brigade/service/web.test.mjs` and `brigade/service/phone.test.mjs`, the socket driven by a Node client, and the page's take by headless Chrome where `web.test.mjs` finds it, with a fake mic.
3. **Every OS, the docs, the live check.** The openers of S8.2, the docs of S9, the skill's contract and the files made from it, `brigade/voice/DESIGN.md`, and the live check with the owner on Windows and the Mac. **Done when** claims 10, 11 and 13 pass, 11 with the owner.

**Checks:** `athanor run check`, `athanor run plugin-test`, `athanor run validate`, and `athanor run scan -- skills/incantation` before a push under `skills/`.

**Rollback.** A setting, `pageMic`, on by default once ticket 3 lands, off by `/incantation page-mic off`, which the mod answers itself and counts only typed at this computer (origin `composer`), as `/incantation browser off` (spec 0028, S5): with it off the page never takes the mic, and everything is as before this spec. Reverting the tickets removes the socket; the fixed port then goes back to a new port per link.

**Never:** a mic the page opens before voice is on or for a listener another app holds; the PC's mic left closed and unmuted with no holder; sound, a ticket or a heard word in a file, log, answer or run file; a socket on the Brigade panel's server; a ticket in an address; a change to the phone's behaviour.

## S12. Claims

1. With voice on in a Claude Code chat and its page open with the mic granted, the page holds the mic within 2 seconds of both: ffmpeg is closed, the band and the page show the mic as `this page`, words heard there come in as `[voice]`, and the chat's lines play in the page and not on the PC's player.
2. With no page, with the mic refused by the browser, with a listener that Codex or Antigravity holds, or with a phone holding the mic, the page takes nothing and voice works as before this spec. The page never asks the browser for the mic while voice is off.
3. When the page leaves (socket closed, `leave`, 5 seconds with no frame, or a service restart), the turn heard so far ends as a turn, a line playing on the page is reported failed, and ffmpeg holds the mic again within 2 seconds, unmuted unless the person had muted. At no time is the mic unmuted with no holder.
4. A phone's **Use this phone** takes the mic from the page. When that phone leaves, the listener mutes; **Unmute** at the PC gives the mic to the page if it would take it, and else to ffmpeg.
5. The person's mute holds through every take and hand-back. A mute or unmute word heard from the page does what it does from ffmpeg.
6. A `/sound` upgrade with a wrong `Host` or `Origin`, no ticket, a ticket used twice or older than 30 seconds, a ticket of a page that has ended, or while a socket is open, is refused. A frame unmasked, fragmented or over 64 KiB, a control frame over 125 bytes, or more than 64 KiB of samples a second closes the socket. A new link ends the old page and closes its socket. The Brigade panel's server answers no upgrade. No malformed request stops the service.
7. No sound, ticket or heard word is in a file, a log, an answer or a run file.
8. The page's server listens on `pagePort` (default `47614`) while a page is signed in, and on a free port, with the page's line, when that one is taken.
9. The listener opens the pipe on Windows, macOS and Linux, and a fake page on it takes the mic and is heard, on each OS CI runs.
10. On macOS and Linux the page opens in the default browser, through `/usr/bin/open` and `/usr/bin/xdg-open`, with no shell.
11. Live with the owner, on Windows and the Mac, speakers on: ten answers with the owner silent bring no turn of the listener's own; talking over an answer cuts it in at least 8 of 10 tries; and the page path adds no more than 100 ms to the ffmpeg path (S5.6).
12. The phone path does what spec 0034 says: its tests pass unchanged, with the frame reader moved.
13. With `/incantation page-mic off`, the page takes nothing, and spec 0028's tests pass with only the page's mic line added.

## S13. For the owner

1. **The page opens the mic.** The local web server, which opens no mic today, carries the room's sound from the page to the listener while voice is on, on `127.0.0.1` only, behind the page's sign-in and a one-time ticket. A steered model in Claude Desktop's Browser pane can already press **Unmute** and **Start listening** there; it reads what the page shows, not the sound. Drafted: yes, the threat model's line "It opens no microphone" changes as S9 says.
2. **The lead's picks** (decision 701), for your yes or your change: version 1 is the Claude Code page only (Q1); ffmpeg and the echo stack stay as the fallback, retired later (Q2); the page takes the mic with no press and hands back to ffmpeg, not to a mute, and a phone keeps it (Q3); the Browser pane, else the default browser (Q4); a fixed port (Q5); one socket with a ticket (Q6); probes first, a failing host keeps ffmpeg (Q7); a page closed mid-turn ends the turn and cuts the line (Q8); macOS and Linux open the page too (Q9); 100 ms over today at most (Q10); the dip stays and leaves the browser out (Q11).

## S14. Not in this version

The voice pages of Codex and Antigravity (spec 0023), which keep ffmpeg; retiring the ffmpeg capture and the echo stack, a later item once the page path has held; the phone listener on macOS and Linux; a window of its own for the page; choosing the mic or the output in the page, which the browser's own settings do; the Brigade panel opening on macOS and Linux.

Signed: echo-218
