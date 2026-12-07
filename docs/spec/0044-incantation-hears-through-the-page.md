# Spec: Incantation on the PC hears and speaks through the page

Status: Draft, revision 3, 2026-12-07, after the second and final round of the spec pair and the security pair; revision 2 took in the first. Each finding and what was done with it are on GRIM-218. Revision 1 took the eleven picks of the first grilling round as the head-chef lead answered them (decision 701), not yet the owner's words; the owner confirms them at this spec (S13). Revision 2 changes one of them in method, not outcome: the dip lifts the line rather than leaving the browser out (S5.5). Nothing is built before the probes of ticket 0 (S10).

Request: GRIM-218. The owner's direction, by voice on 2026-12-06, as the item quotes it: "I don't think that's just an idea that 100% should be the way to go because doing that echo cancelling has been a pain in the butt for real." The item asks that the Incantation page in a browser open the mic with the browser's echo cancelling and noise suppression on, send 16 kHz frames to the listener and play the voice, as a phone does since GRIM-213; that recognition, turn detection and the voice stay on the PC; that the ffmpeg capture and the echo stack retire or stay only as a fallback; and that it work on Windows, macOS and Linux alike.

It changes [spec 0028](0028-voice-page-in-a-browser.md): S2's "The page opens no mic", S3.3's five calls (a sixth, `voice_sound`), S5.4's "Windows only" for the Incantation page, S6's new port at each link, and S8's "Never: a mic that the page opens". It uses the sound path of [spec 0034](0034-incantation-from-a-phone.md), S8, with a third holder of the mic beside the PC's mic and a phone. What it does not name stays as it is there.

Route: Thorough, on the sensitive route. The page's server gets a new way to sign in a socket (S6), which matches the label "auth" of the owner's sensitive list; the threat model's control "It opens no microphone" goes, and its boundary for the local web server reaches past Windows (S9). The spec pair and the security pair read this spec, and the security pair reads each ticket's diff.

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

**What the owner does.** Nothing new. They type `/grimoire:incantation`; the page opens beside the chat, as today (spec 0028). The first time on a computer, the browser asks for the mic once; they allow it. From then on the page hears and speaks, with the speakers on. When they close the page, voice goes on through ffmpeg, as today, and the band says so.

**Driver.** The owner's direction above: the browser route is the way to go. **Trade-offs:**

- **Reliability against maintainability.** Version 1 keeps the ffmpeg capture and the echo stack, untouched, as the fallback when no page holds the mic (lead's pick, Q2), so two capture paths live side by side for a while. The cheaper to reverse wins: retiring them is a later item, once the page path has held (S14).
- **Interaction capability against security.** The page opens the mic with no press of its own (lead's pick, Q3): the owner's start of voice is the consent, as it is for ffmpeg today. So the local web server, which opens no mic today, now carries the room's sound (S9). Where the page sits in a pane that the chat's model can script, the page does not hold the mic (S7.1).

## S2. Today

- **Capture.** The listener (`skills/incantation/scripts/listen.mjs`) spawns ffmpeg with one row per OS (`capture/ffmpeg.mjs`): `dshow` on Windows, `avfoundation` on macOS, `pulse` then `alsa` on Linux, always `-ac 1 -ar 16000 -f s16le`. `feed` cuts 30 ms frames; the mic's clock paces the player and the echo reference.
- **The echo stack.** A WebRTC AEC3 worker (`engines/aec-worker.py`), a reference from what the player writes (`RefFeed`), a loopback of the output on Windows (`engines/loopback.ps1`), barge-in rules that read how much the canceller removed (`gate.mjs`), and a text match that drops a heard line that repeats what was said (`echo.mjs`, `isEcho`). It was tuned on Windows; on a Mac, Incantation kept hearing itself.
- **The dip** (spec 0018, `dip.mjs`) lowers other programs' sound while a line plays. Where lowering other sound lowers the line's own player too (macOS), the line is lifted by the same dB first (`liftWav`).
- **The phone path (spec 0034, S8).** A phone's page takes the mic with `getUserMedia` (`brigade/voice/phone.js`), turns it into 16 kHz frames in an `AudioWorklet` (`brigade/voice/worklet.js`), and plays each line in the same `AudioContext`. The Brigade service carries frames up and WAVs down over a socket (`brigade/service/phone.ts`), and talks to the listener over a pipe (`brigade/service/phone-sound.ts`, `skills/incantation/scripts/phone.mjs`): `take`, `samples`, `leave` up; `wav`, `stop` down; `played`, `failed` up. Phone frames skip the canceller. The pipe already has a Unix-socket form off Windows, used only by tests; the listener opens it only on Windows (`listen.mjs`, the `win32` test where it opens the phone pipe).
- **The PC page (spec 0028).** Served on `127.0.0.1` over plain HTTP by `brigade/voice/browser.ts` through `brigade/service/web.ts`, on a new port at each link (the new server binds before the old one ends), signed in by a one-time link and a bearer token. It opens no mic. The service opens a browser only on Windows (`web.ts`, `canOpen`, which the Brigade panel shares); the Browser pane of Claude Desktop is opened by the mod with the app's own tools.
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

1. **Voice starts on ffmpeg**, as today. Nothing waits for the page. A listener whose own capture never opened (no mic on that computer, as on a remote host) ends as today, so no page takes its mic.
2. **The page takes the mic from ffmpeg by itself**, with no press, whenever ffmpeg holds it and all of these hold: the listener is a Claude Code chat's (not one Codex or Antigravity holds); its settings have `pageMic` on (S11, Rollback); the page is signed in and is the newest page (spec 0021: a new link ends the old one); and the browser has granted the mic. The page reads who holds the mic from `voice_view`: the listener writes `page` into `run/mic` on a take, as it writes `phone` for a phone, and no word there means ffmpeg holds it; the service reads that file, as it reads the band's, and `voice_view` carries it as `micFrom` (`pc`, `page`, `phone` or `none`). It asks the browser for the mic only then, never while voice is off. If the browser refuses or has no mic, the page says `This browser can't use the mic, so the PC's mic is used.`, and ffmpeg keeps it.
3. **On the take**, the listener ends a turn the PC's mic had open, closes ffmpeg, and hears the page's frames with no tag: they are the PC's mic, the owner's words, `[voice]`, as today. Mute and unmute words work from the page as from ffmpeg. The band and the page show the mic as `this page`. A mute the person set holds through the take.
4. **A phone takes it over** by **Use this phone**, as in spec 0034, S6.7: the newest press wins. When that phone leaves, the listener mutes, as 0034 S8.3 says. **Unmute** at the PC opens ffmpeg, as today, and the page then takes it from ffmpeg by point 2.
5. **The page leaves** when its socket closes, it sends `leave`, no frame comes for 5 seconds (the page sends silence while its own mute is on; the same knob as a phone's, `phoneQuietMs`), or the service restarts. Then the listener ends the turn heard so far as a turn, reports a line that was playing on the page as failed (its text is already in the chat), and opens ffmpeg again within 2 seconds. It does not mute: the page and ffmpeg are the same computer's mic. A mute the person set holds. The band says `The page let go of the mic, so the PC's mic is used.` (After a service restart the page has no token until a new link; ffmpeg holds until then.)
6. **The page lets go of the mic fully.** When voice ends, the listener goes, a phone takes the mic, the page leaves, `pageMic` is off, or the page's host is ruled out, the page stops every track of its stream within 2 seconds, so the browser's own sign that the mic is on goes off, and sends nothing more up the socket.
7. **Device.** The page uses the mic and output the browser gives it. The device saved for ffmpeg is not passed to the browser (S14).

## S5. Sound

1. **Capture.** `getUserMedia` with `echoCancellation`, `noiseSuppression` and `autoGainControl` on and one channel, as `phone.js` asks. The worklet turns it into 16 kHz mono 16-bit samples in frames of 20 ms (the phone keeps 100 ms). P5 decides whether noise suppression stays on.
2. **Playback in the same `AudioContext`** as the capture, so the browser's canceller has what the page plays as its reference. While the page holds the mic, every line plays in the page and none on the PC's own player. Lines arrive as whole WAVs, as for a phone, unless P4 shows that this breaks the budget of point 6, in which case the socket carries the stream player's chunks; ticket 0 settles which before ticket 2 starts.
3. **The pipe.** The pipe of spec 0034, S8.2, with one more message up: `g`, "the page takes", with no body. A phone's `t` carries its tag; `g` carries none, so no tag string can stand for the page. `leave`, `samples`, `wav`, `stop`, `played` and `failed` are as there. A listener that hears `g` from no page, or with `pageMic` off, answers a new down message, `r` ("refused"), and stays on ffmpeg; the service then tells the page `let-go`.
4. **Versions.** A listener that knows `g` writes `"page": 1` into `run/phone` beside the pipe's name and token. The service offers `voice_sound` (S6.2) only to a listener that wrote it; else it refuses with `The voice running now predates the page's mic.` and the `NEXT:` step `Stop voice and start it again.`, and the page stays on ffmpeg. A missing `pageMic` reads as its default (S8.4); a missing `pagePort` is picked and written as at the first open (S7.2).
5. **The echo stack is off while the page holds the mic**, as for a phone: no canceller on the page's frames, no reference fed for its lines, no loopback. Barge-in uses the gate's rule for frames that no canceller ran on (`gate.mjs`), as a phone's frames do. The text match of `isEcho` stays on, as a net.
6. **The dip** of spec 0018 stays: other programs' sound goes down while a line plays. The browser that plays the line is one of those programs, so while the page holds the mic each line is lifted by the dip's dB (`liftWav`), as on macOS today, and the voice keeps its level. (Revision 1 left the browser out of the dip; no way to pick out one browser's stream was found, and lifting is what macOS already does.)
7. **Speed.** From the end of what the owner says to the first sound of the answer, the page path adds no more than 100 ms to the ffmpeg path on the same computer and chat (P4).
8. **Loudness.** The page's frames feed the meter and `run/levels`, as a phone's do, so the band and the page show the level.

## S6. The socket and its sign-in

1. **One WebSocket** on the Incantation page's own server, at `/sound`. The Brigade panel's server answers no upgrade.
2. **A ticket.** The page calls `voice_sound`, signed in with its bearer token, and gets a ticket of 256 bits, good once and for 30 seconds, tied to that page's token. It sends the ticket in `Sec-WebSocket-Protocol`, never in the address.
3. **The upgrade needs** a `Host` of exactly `127.0.0.1:<port>`, an `Origin` of exactly `http://127.0.0.1:<port>`, and a ticket of the page signed in now. One socket at a time: a second upgrade is refused while one is open. A new link ends the old page, and its socket closes with it.
4. **Frames:** masked only, no fragments, a frame's length read from its header and refused over 64 KiB before it is read, control frames of 125 bytes at most, and more than 64 KiB of samples a second closes the socket; pings count toward that rate. Up: binary samples, and the text `played`, `failed` or `leave`. Down: a binary line (a 4-byte line number and the WAV), and the text `stop`, `ended` or `let-go` (S4.6).
5. **Errors.** Every socket error is caught, so no request stops the service. A refused upgrade gets a fixed line that names its next step, as the repo's refusal rule asks (`AGENTS.md`, Refusals); the service logs counts by reason, never an address, a frame's text or sound.
6. **One frame reader.** `frameOf`, `readFrames` and the rate cut move from `phone.ts` into `brigade/service/sound-socket.ts`, which `phone.ts` and `browser.ts` both use, with no change to the phone's behaviour (claim 12). `readFrames` is a closure inside `openPhoneAccess` today, so it becomes a function that takes its limits and callbacks.
7. **Why a socket and not a call per frame.** Fifty frames a second as calls would each carry the token and a request, and lines down would wait on the long poll. The ticket is the phone's pattern, already reviewed and tested; here it is tied to the bearer token instead of the phone's cookie.

## S7. Where the page runs, and its port

1. **Where.** As spec 0028, S5, has it: in Claude Desktop, the Browser pane beside the chat; elsewhere, the default browser. No new window. **A pane the chat's model can script does not hold the mic.** P1 lists the pane's tools in the Claude Desktop version tested. If any of them runs script in the page, reads its console or reads its network traffic, and through it gets samples, a line, the ticket or the token, or if the pane gives the mic to a second origin with no question, then in Claude Desktop the mod never opens the voice page in the pane: it opens it in the default browser. The probe's result, with the version and the tool list, goes into this section before ticket 2 starts. If P1 clears the pane, the mod still compares, at each opening, the names of the pane's tools in the session with the list P1 recorded; any name not on it sends the page to the default browser, and so does a session whose tool names the mod cannot read (ticket 0 checks that it can). When no page is open, ffmpeg holds the mic: closing the page never stops voice.
2. **A port kept per install.** A browser keeps a mic grant per origin, and the origin has the port. At its first open the service picks `pagePort` at random from 20000 to 29999, below every OS's ephemeral range, and keeps it in `page-port.json` in its state folder; the owner can change it there. So the browser asks once, and no two installs share one default port. A website can still scan for it, and a port kept per install is a value a site could know this computer by while the page is open (S9). It still listens only on demand, from a link until the page ends (spec 0028, S6). **At a new link the old page's server closes before the new one binds**, and then the new one binds `pagePort`; the old page ends at that moment anyway (spec 0021). If the port is taken by another program, it takes a free one as today, and the page says `The browser may ask for the mic again: its usual port was busy.`
3. **Sign-in is unchanged:** the one-time link of spec 0021, for 60 seconds, then the bearer token.

## S8. Every OS

1. **The listener opens the pipe on every OS**: the named pipe on Windows, the Unix socket in the run folder elsewhere (`phone.mjs` has both). The service joins either.
2. **The Incantation page opens on macOS and Linux.** `canOpen` becomes an option of each server that `openWeb` makes: the Incantation page's holds on `win32`, `darwin` (`/usr/bin/open`) and `linux` (`/usr/bin/xdg-open`); the Brigade panel's stays `win32` alone. Each opener runs by full path and with no shell of ours, and gets a fixed environment, not the service's, on every OS. Off Windows: `PATH=/usr/bin:/bin`; `HOME` from the account record (`os.userInfo().homedir`), not the environment; `XDG_CONFIG_HOME` and `XDG_DATA_HOME` under that home, and no `XDG_*_DIRS`; `XDG_RUNTIME_DIR` as `/run/user/<uid>`, and the session bus from it; `DISPLAY`, `WAYLAND_DISPLAY` and `XDG_CURRENT_DESKTOP` as the service has them, each only in a local form (ticket 3, from the security pair), so no new window opens on another computer's display; never `BROWSER` or `BASH_ENV`. On Windows, the folder of `explorer.exe` comes from the system, not from `SystemRoot` in the environment, and the child gets the same kind of fixed environment. (`xdg-open` is itself a shell script that picks its program from files under the home folder; the fixed environment is what keeps a session's settings from choosing the program that gets the link, which now leads to the mic socket.)
3. **The phone listener** of spec 0034 stays Windows only (its S4.8): its network checks and certificate are Windows'.
4. **Defaults.** The tests cover every OS on CI. `pageMic` is on by default only for the browser engines P3 passed on that OS; the page reports its engine with `voice_sound`, and the service answers a refusal for any other, with the `NEXT:` step `/incantation page-mic on`. On Linux it is off until P3 has run there (S13, question 3). When P3 later passes for another OS or engine, a follow-up item, recorded on GRIM-218, adds it to the defaults.

## S9. Security and data

**The boundary changes, for the owner (S13, question 1).** The threat model's boundary "A request to the local web server" says of the Incantation page: "It opens no microphone", "It can call five names", and that the service listens "on Windows". Those change to: it opens the PC's mic only while voice is on in a Claude Code chat and ffmpeg could open a mic there, in the page itself, never in a pane the chat's model can script (S7.1), and its sound goes only to the listener, through the service's memory, unless the owner lets a model or extension drive that browser (the row below); it can call seven names (`voice_multiplayer` of spec 0034 is the sixth, `voice_sound` the seventh); the Incantation page is served on Windows, macOS and Linux, the Brigade panel on Windows alone.

| From the In side | What they want | What stops them |
| --- | --- | --- |
| A website in any browser on the computer | Open the socket and hear the room, or play into the chat | Exact `Host` and `Origin`, a ticket that only a signed-in page gets with its bearer token, one socket (S6). The page runs only its own script and style, by hash, and no other page may frame it. A website can scan for the port and see that the page is open; that stays in the threat model's open issue |
| A steered model in the same chat, in Claude Desktop | Hear the room through the page in the Browser pane, or speak into the chat as the owner's untagged `[voice]` | The page's script policy does not hold against the app's own tools, which can run script in the page. So the page holds the mic in the pane only if P1 finds no tool that reaches its sound, its ticket or its token, and no mic given to a second origin with no question; else the voice page opens in the default browser (S7.1). Pressing **Unmute** and **Start listening** in the pane stays the residual the owner took in spec 0028 |
| A model or extension the owner lets drive the default browser (a browser-driving extension, a tool attached to the browser's debugger) | Run script in the page: hear the room with the browser's standing grant, read the ticket and the token, send made-up samples as the owner's `[voice]`, and with them lift the owner's mute by a spoken "unmute" (claim 5) | No control. The threat model accepts that such a model can read and press a linked page; hearing the room is more, so it comes to the owner (S13, question 1). P2 notes whether such a tool is attached in the browsers tested |
| A session's settings, which set the service's environment | Choose the program that gets the one-time link, on any OS, and with it the page, its lines and the mic | The fixed environment of the opener, and a home folder and a Windows folder taken from the system (S8.2) |
| A program of the owner's account | Read the sound, the token or the ticket; take `pagePort` while the service is not on it and inherit the browser's grant | The machine: out of scope, as for the service's other memory. Notes, not built: `run/phone` and the Unix socket kept to the owner's account alone off Windows; the one-time link kept out of the opener's arguments |

**Data.** No new flow leaves the machine: the sound goes from the browser to `127.0.0.1` and to the listener's pipe. The browser shows its own sign that the mic is on. No sound or ticket is in a file, a log, a run file or an answer a model is sent; the ticket is only in `voice_sound`'s answer to the signed-in page, and heard lines only where spec 0035 puts them. Two cases are named, not built: a browser's or Claude Desktop's own crash reports can carry the page's memory, sound and token included, to their maker, as they can for any page (for the owner, S13, question 1); and a chat whose service runs on another computer opens no page mic, because its listener opens no capture there (S4.1).

**Docs.** `docs/security/threat-model.md`: the boundary above, and its open issue "a website can find out that something listens" for the page's port. `docs/security/brigade.md`, the Incantation page's section: rows for the room's sound (page, socket, service memory, pipe, listener), `voice_sound` and the ticket, `run/phone` on macOS and Linux, and the crash reports above. Spec 0028's lines that this spec changes get a note that points here.

**Notes, not built** (a guard names its attacker): a check that the page's origin is the newest page's, beyond the ticket; a cap on how long one socket lives. Each sits past a control that holds.

## S10. Probes

**Ticket 0, in its own session, with the owner**, on their Windows PC and their Mac, in a throwaway folder, with no code kept. It starts as soon as the owner has said yes to this spec; the head-chef lead sets the session with the owner. Tickets 1 and 2 start when its results are on GRIM-218 and in this spec. A host or browser that fails P1, P2 or P3 keeps ffmpeg and the echo stack (lead's pick, Q7).

| | Question | If not |
| --- | --- | --- |
| P1 | In Claude Desktop's Browser pane, on Windows and macOS, does a page on `http://127.0.0.1:<port>` opened by `preview_start` get the mic (with or without a question, and macOS's own question for the app), play sound with no press, and go on hearing and playing while the pane shows another tab, is hidden, or the app is in the background? **Which tools does the chat have for the pane**, by name, in this version; can any of them run script in the page, or read its console or network traffic, and so get samples, a line, the ticket or the token? **Does a second origin** opened in the pane get the mic with no question? | The default browser in Claude Desktop (S7.1) |
| P2 | In the default browser (Chrome and Edge on Windows; Safari and Chrome on macOS): is the mic grant kept for `pagePort` across links and restarts? Does a page opened with no press play sound? Does it go on while its tab is hidden or the window is minimised? | No grant kept: the owner allows it at each link, noted. No sound without a press: the page shows one **Start sound** press. Stops when hidden: that browser is not served |
| P3 | With the speakers on at the owner's usual volume, does the browser remove the page's own voice: over ten answers of 20 seconds or more, with the owner silent, does the listener hear no turn of its own? Does the owner talking over an answer cut it in at least 8 of 10 tries? The same, on the same computer, with ffmpeg and the echo stack, for comparison | That host or browser keeps ffmpeg |
| P4 | From the end of what the owner says to the first sound of the answer, over ten turns each, how much does the page path add to the ffmpeg path? How much processor do the browser's tab and the listener use, against the ffmpeg path? | Over 100 ms: 20 ms frames are measured against 10 ms, and the stream player's chunks against whole WAVs (S5.2); then the budget comes back to the owner. Clearly more processor: brought to the owner |
| P5 | Does Parakeet hear ten sentences as well from the page, with the browser's noise suppression and gain control, as from ffmpeg? | Noise suppression off, then gain control off, measured again |

## S11. Tickets, checks and rollback

**Tickets,** each its own session, each with the Thorough route and the security pair on its diff. Ticket 0 first. Tickets 1 and 2 share only the pipe's `g` message and `run/phone`'s `"page": 1` (S5.3, S5.4), and run in parallel; ticket 3 waits for both.

0. **The probes of S10**, with the owner. **Done when** each probe's result is on GRIM-218, and S5.2, S7.1 and S8.4 say what it decided.
1. **The listener: the page as a holder.** In `listen.mjs` and `phone.mjs`: the `g` take, the hand-back to ffmpeg and its band line (S4.5), the hand-over rules of S4.2 to S4.4 on the listener's side, `pageMic` read from incantation's settings, `"page": 1` in `run/phone`, the meter, the echo stack off, the lifted line (S5.6), the pipe on every OS. **Done when** claims 1 (the listener's half), 3, 4, 5, 9 and 13 (the listener's half) pass with a fake page on the pipe, in a new `tests/incantation-page-mic.test.mjs`, on Windows and on CI's other OSes.
2. **The service and the page.** `sound-socket.ts` out of `phone.ts`; `/sound`, `voice_sound` and the ticket in `browser.ts` and `web.ts`; `pagePort` and the close-then-bind of S7.2; `canOpen` as a per-server option; the shared capture and player module, the take and the let-go in `page.js`; `/incantation page-mic on` and `off` in the mod. **Done when** claims 1 (the page's half), 2, 6, 7, 8, 12, 13 and 14 pass in `brigade/voice/browser.test.mjs`, `brigade/service/web.test.mjs` and `brigade/service/phone.test.mjs`, the socket driven by a Node client, and the page's take and let-go by headless Chrome with a fake mic. On CI's Linux job, where Chrome is installed, that test fails rather than skips when it finds no Chrome.
3. **Every OS, the docs, the live check.** The openers and their fixed environment (S8.2), the docs of S9, the skill's contract and the files made from it, `brigade/voice/DESIGN.md`, and the live check with the owner on Windows and the Mac, which the lead sets when tickets 1 and 2 have merged. **Done when** claims 10 and 11 pass, 11 with the owner.

**Checks:** `athanor run check`, `athanor run plugin-test`, `athanor run validate`, and `athanor run scan -- skills/incantation` before a push under `skills/`.

**Rollback.** `pageMic` in incantation's settings, read by the listener at each voice start. `/incantation page-mic off` and `on` are answered by the mod itself, count only typed at this computer (origin `composer`), as `/incantation browser off` (spec 0028, S5), and write the setting; the next voice start reads it. With it off the listener refuses `g` and the page never takes the mic: everything is as before this spec. Reverting the tickets removes the socket; the port then goes back to a new one per link. The browser keeps its mic grant for the old port; the reply to `off` says `To forget it, remove this site's mic permission in the browser.`

**Never:** a mic the page opens before voice is on, for a listener another app holds, or in a pane P1 ruled out; a page mic left open after S4.6's events; the PC's mic left closed and unmuted with no holder; sound or a ticket in a file, log, run file or an answer a model is sent; a socket on the Brigade panel's server; a ticket in an address; the service's environment passed to an opener, on any OS; a change to the phone's behaviour.

## S12. Claims

1. With voice on in a Claude Code chat and its page open with the mic granted, the page holds the mic within 2 seconds of both: ffmpeg is closed, the band and the page show the mic as `this page`, words heard there come in as `[voice]`, and the chat's lines play in the page and not on the PC's player.
2. With no page, with the mic refused by the browser, with a listener that Codex or Antigravity holds, with a phone holding the mic, or with `pageMic` off, the page takes nothing; in Claude Desktop, with P1's ruling against the pane or a pane tool not on P1's list, the mod opens the voice page in the default browser and never in the pane, and voice works as before this spec. No mic track of the page is open while voice is off, while a phone holds the mic, or after `leave`: the page stops every track within 2 seconds of each event of S4.6 and sends nothing more.
3. When the page leaves (socket closed, `leave`, 5 seconds with no frame, or a service restart), the turn heard so far ends as a turn, a line playing on the page is reported failed, ffmpeg holds the mic again within 2 seconds, unmuted unless the person had muted, and the band says `The page let go of the mic, so the PC's mic is used.` At no time is the mic unmuted with no holder.
4. A phone's **Use this phone** takes the mic from the page. When that phone leaves, the listener mutes; **Unmute** at the PC opens ffmpeg, `voice_view`'s `micFrom` reads `pc` within a second, and the page takes the mic from there by S4.2.
5. The person's mute holds through every take and hand-back. A mute or unmute word heard from the page does what it does from ffmpeg.
6. A `/sound` upgrade with a wrong `Host` or `Origin`, no ticket, a ticket used twice or older than 30 seconds, a ticket of a page that has ended, or while a socket is open, is refused, with a line that names its next step. A frame unmasked, fragmented or over 64 KiB, a control frame over 125 bytes, or more than 64 KiB of samples a second closes the socket. A new link ends the old page and closes its socket. The Brigade panel's server answers no upgrade. No malformed request stops the service.
7. No sound or ticket is in a file, a log, a run file or a `status` answer; a malformed text frame leaves only a count in the log. The ticket is in `voice_sound`'s answer to the signed-in page alone.
8. The page's server listens on `pagePort`, picked once per install from 20000 to 29999 and kept in `page-port.json`, while a page is signed in; with that file missing it picks and writes one; after a second link it is still on `pagePort`; when another program holds that port, it listens on a free one and the page says so.
9. The listener opens the pipe on Windows, macOS and Linux, and a fake page on it takes the mic and is heard, on each OS CI runs.
10. On macOS and Linux the Incantation page opens in the default browser through `/usr/bin/open` and `/usr/bin/xdg-open`, by full path; with `BROWSER`, an odd `PATH` and a false `HOME` set in the service's environment, the opener gets no `BROWSER`, the fixed `PATH` and the account's real home. On Windows, a false `SystemRoot` in the service's environment does not change which `explorer.exe` runs. The Brigade panel's server still answers `unsupported` off Windows.
11. Live with the owner, on Windows and the Mac, speakers on: ten answers with the owner silent bring no turn of the listener's own; talking over an answer cuts it in at least 8 of 10 tries; and the page path adds no more than 100 ms to the ffmpeg path (S5.7).
12. The phone path does what spec 0034 says: its tests pass unchanged, with the frame reader moved.
13. With `/incantation page-mic off`, the listener refuses `g` and the page takes nothing; spec 0028's tests pass with only the page's mic line added. A missing `pageMic` reads as its default for the OS and engine (S8.4), and a page in an engine P3 did not pass is refused `voice_sound` with its `NEXT:` step.
14. A service whose listener's `run/phone` has no `"page": 1` refuses `voice_sound` with a line and its `NEXT:` step, and the page stays on ffmpeg.

## S13. For the owner

1. **The boundary for the local web server changes.** The page, which opens no mic today, carries the room's sound to the listener while voice is on, on `127.0.0.1` only, behind the page's sign-in and a one-time ticket; it never does so in a Claude Desktop pane that the chat's model can script, which P1 settles (S7.1). The Incantation page also opens on macOS and Linux, and calls a seventh name, `voice_sound`; the Brigade panel stays on Windows. Two residuals come with it, for your yes: a model or browser extension you let drive the default browser can run script in the page, hear the room through the browser's standing grant and speak as you, a spoken "unmute" that lifts your mute included, which the threat model accepts today only for reading and pressing (S9); and the browser's or Claude Desktop's crash reports can carry the page's memory to their maker. Drafted: yes, the threat model changes as S9 says. The other way, for the first residual: the page holds the mic only in a browser profile with no such extension, which you keep. **Answered (ticket 3, GRIM-269):** yes, the threat model changes as S9 says, with both residuals accepted (the head-chef lead's pick for the owner at level 3, for the owner's review, decision 749). The security pair on ticket 3's diff added two residuals, accepted the same way: the service itself runs with the environment of the session that started it, so the opener's fixed environment closes only the road through the opener (decision 747); and the one-time link is the opener's argument, so a managed host's telemetry of command lines could carry it, rated medium since the owner's machines are unmanaged (decision 748).
2. **The lead's picks** (decision 701), for your yes or your change: version 1 is the Claude Code page only (Q1); ffmpeg and the echo stack stay as the fallback, retired later (Q2); the page takes the mic with no press and hands back to ffmpeg, not to a mute, and a phone keeps it (Q3); the Browser pane, else the default browser (Q4), now with the pane ruled out if its tools reach the sound; a port kept per install (Q5, now picked at random per install, not one shared default); one socket with a ticket (Q6); probes first, a failing host keeps ffmpeg (Q7); a page closed mid-turn ends the turn and cuts the line (Q8); macOS and Linux open the page too (Q9); 100 ms over today at most (Q10); the dip stays, and the line is lifted to keep its level (Q11, revised in method).
3. **Linux.** The item asks for Linux alike. Drafted: Linux gets the page path and its tests on CI, but `pageMic` is off there by default until the echo probe has run on a Linux computer, since nobody has heard it there; `/incantation page-mic on` turns it on. The other way is on by default everywhere.

## S14. Not in this version

The voice pages of Codex and Antigravity (spec 0023), which keep ffmpeg; retiring the ffmpeg capture and the echo stack, a later item once the page path has held; the phone listener on macOS and Linux; a window of its own for the page; choosing the mic or the output in the page, which the browser's own settings do; the Brigade panel opening on macOS and Linux.

Signed: echo-218
