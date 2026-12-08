# Spec: the voice page is the same in every app

Status: a draft, revision 6, for the owner's review. Not in force until the owner merges it. The owner approved revision 4 and its four tickets ("approved", as the lead passed it on). Revision 3 answered the first review round on the spec (adversarial, data, executability and unstated lenses), and revision 4 the second and final one (adversarial and data); their findings and what became of each are in the record of GRIM-330. Revision 5 adds the probe's results (S3) and what follows from them. Revision 6 corrects Codex's mic result after the lead's recheck.

Request: GRIM-330, with GRIM-321 (phone multiplayer for the voice server of Codex and Antigravity) as its sub-issue and ticket 3. It builds on [spec 0023](0023-incantation-page.md) (the page and server of Codex and Antigravity), [spec 0034](0034-incantation-from-a-phone.md) (phones), [spec 0044](0044-incantation-hears-through-the-page.md) (the page holds the mic), [spec 0035](0035-voice-page-shows-who-said-what.md) and [spec 0051](0051-voice-page-shows-who-is-speaking.md) (who said and who speaks).

Tier: Thorough, on the sensitive route, with `adversarial-lens` and `data-lens` on this spec and on each ticket's diff. That is the lead's pick, flagged for the owner (S10, question 1). It touches the listener, the voice server, the page and the skill's rules for the model, and it opens network listeners from a new process. It matches the list's "auth" label: phones join with the join code, the owner's phone is marked as the owner's, and the page's socket opens with a ticket. Each is an access control, and this spec adds a new holder of each.

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. Where the apps differ today](#s2-where-the-apps-differ-today)
- [S3. What the host allows, and the probe](#s3-what-the-host-allows-and-the-probe)
- [S4. What changes](#s4-what-changes)
- [S5. A guest is never the owner](#s5-a-guest-is-never-the-owner)
- [S6. What leaves the machine, and what reaches a phone](#s6-what-leaves-the-machine-and-what-reaches-a-phone)
- [S7. How it is built](#s7-how-it-is-built)
- [S8. Claims](#s8-claims)
- [S9. Not in this version](#s9-not-in-this-version)
- [S10. Questions for the owner](#s10-questions-for-the-owner)

<!-- /toc -->

## S1. What it is for

**Objective.** A person who starts voice in Codex or Antigravity gets what a Claude Code chat gets: the QR code and join code, friends who join from their phones, the page that holds the PC's mic, and the "What was said" list that names who said each line. Where an app's frame can't do a part, the page says why in one line and offers the same page in the browser, which the voice server serves itself (S4.4).

The owner's words, as GRIM-330 passes them on: "Just post the same chat everywhere. We shouldn't have any exceptions... Codex and Anti-Gravity, should all behave the same, please."

**Trade-offs.**

- *Interaction capability against safety.* The same features everywhere means guests' words and names reach a Codex or Antigravity chat, and so OpenAI or Google, where today only the owner's do. S5 and S6 hold the line: a guest's words come as a guest's, never clear a say-back, never end voice, and never get the owner's label. The owner's ask decides for parity, with S5 and S6 as its condition, and the owner says yes or no to the flows in S6 before tickets 2 and 3 start (S10, question 4).
- *Flexibility against security.* GRIM-321's direction is taken: the voice server hosts the phone room itself, from the Brigade service's own modules, so it needs no Brigade service running. The cost is a second process that can open the phone listener on the network. One lock keeps one room on a computer (S4.2), and the rules of 0034 S7 hold in both processes, from the same code.
- *The driver,* where the two above don't settle a choice: what is cheaper to reverse. The room in the voice server stays behind a switch that is off until claim 8 passes (S7).

## S2. Where the apps differ today

| Part | Claude Code | Codex and Antigravity |
| --- | --- | --- |
| The listener | runs as its own command (`listen.mjs start`) | the voice server spawns `listen.mjs start pipe` and holds it over stdio (`listener.ts`) |
| The phone pipe | the listener opens it and writes `run/phone`, with its token | none: `pickSource` gives none to a listener with a holder (`listen.mjs`) |
| Phones and the join code | the Brigade service's phone room, on the shared pipe | none: no tool, and no `qr.js` or `multiplayer.js` in the page (`page.ts`) |
| The page holds the mic | `voice_sound` gives a ticket for a socket on `127.0.0.1` | none: no tool, and no `page-mic.js` in the page |
| "What was said" | mic, phone and chat lines, by name (`browser.ts`) | mic and chat lines, from `voice.ts`; no phone lines, and no owner's display name |
| Who speaks now | `speakers` while a phone is joined | none |

## S3. What the host allows, and the probe

Both apps draw the page in a sandboxed frame under the page's own policy (0023, M9). The early trial of 0023 S12.1, on older versions of both apps, found that Antigravity's frame grants no permission at all, the microphone's included, even when the page asks, and that Codex's frame has the microphone, camera, geolocation and clipboard by default.

**Ticket 1 is the probe,** and it gates every other ticket. The owner runs it in each app:

| Probe | Question | If no |
| --- | --- | --- |
| P1 | Can the frame open a fetch and a WebSocket to `127.0.0.1` on a port the page's policy names? Also on one it doesn't name? What `Origin` and `Host` does the frame send? | That app's page doesn't hold the mic in its frame (S4.4). An `Origin` of `null`, or one every app page shares, is a named weakening of the sound socket's check, for the owner before ticket 4 |
| P2 | Does the frame's policy allow the microphone? In Codex, on a press: does a page that asks get sound from it? | As P1 |
| P3 | Can the page write a fixed text to the clipboard on a press? | The page shows the join address, never the code, for the owner to select by hand |
| P4 | Does the app keep the answer of a page-only tool on this computer? The probe's page calls `probe_marker`, whose answer holds a random marker. The session then searches the app's own data folders for it, binary files included, with a search that lists matching file paths only (`rg -l -uu --binary` or the like): it prints no content, opens no file it found, and names each hit's kind from its path or extension alone. It reports whether the marker was found, the kinds, and each store it could not read (compressed or encrypted) | S6.2: the join code and the ticket go into no page answer |

**How the probe runs.** The session of ticket 1 writes it: one file, an MCP server with the tools `open_probe` and `probe_marker`, kept outside the repo and shared with nothing in grimoire. It listens on `127.0.0.1` alone, on two ports, one named in the page's policy and one not, and answers each request with `pong` and the `Origin` and `Host` it was sent. The page declares the origins in `_meta.ui.csp.connectDomains` (and Codex's `openai/widgetCSP`) and the microphone in `_meta.ui.permissions`, as the real page will. It runs P1, P2's policy read and P4 by itself on load. Only on the owner's press does it open the mic for 3 seconds, measuring the peak level alone, and write a fixed text to the clipboard. It never reads the clipboard, keeps nothing and sends nothing beyond `127.0.0.1`. The owner adds it to each app's MCP settings, opens a new chat, asks for `open_probe`, copies back the one line of results, and removes it: under 5 minutes per app. Revision 5 records in this section, per app, the app's version, each answer as yes or no, the shape of the `Origin` seen (its scheme, and whether it is `null`, fixed per app, or differs per install, never a per-install value itself), and the SHA-256 of the probe file that ran. The results line's browser string stays out of the repo.

**Results (revision 5).** The lead ran the probe once in each app on 2026-12-08, on Windows, through computer use, with the probe file of SHA-256 `26628fcb39dab5ee28391d7bcf53b348eafc0fa43cb67c3997e6c59689d756c0`. Both apps' settings were restored afterwards and checked byte for byte.

| | Codex (Windows app 26.1130 and 26.1201 packages installed) | Antigravity 2.39.0 (Electron 44.9.1), in the side pane |
| --- | --- | --- |
| P1, named port | **No.** Fetch and WebSocket both fail | **Yes.** Fetch and WebSocket both reach it |
| P1, unnamed port | No | No: the page's policy is enforced |
| P1, `Origin` and `Host` | none seen: nothing connected | `https`, on a subdomain of `scf.usercontent.goog` whose label is a long random-looking string and a number; `Host` is `127.0.0.1:<port>`. Not `null`. Whether the label is fixed per server, per page or per install is unknown from one run |
| P2, policy | allows the microphone | allows the microphone |
| P2, on the press | **A stream, after Codex's own prompt** ("wants to: Use your microphones", with allow while visiting, allow this time, or never). On the first run the next click dismissed the prompt, which gave `NotAllowedError`. On a recheck with "Allow this time", the stream came. The peak was 0.000 in a quiet room, so sound itself is unproven | **A stream, with no prompt.** The peak was 0.000 over 3 seconds in a quiet room with nobody speaking, so sound itself is unproven |
| P3 | No (`NotAllowedError`) | No (`NotAllowedError`) |
| P4, the marker | not found | not found |
| P4, readable? | **No.** The probe's tool name, which the chat certainly holds, was not found in any readable file either. The chat stores are compressed or packed (about 56 compressed files, 9 LevelDB and SQLite stores in the app's package, and SQLite under its home folder) | **No,** for the same reason: neither the marker nor the tool name in any readable file (LevelDB and SQLite stores, about 600 SQLite files under its home folder) |

What follows from them:

- **These change 0023 S12.1 for both apps.** Codex's frame reaches no `127.0.0.1` port, and gives the mic only after a prompt of its own. Antigravity 2.39's frame grants the mic and reaches the port its policy names. The constants below follow these results, and each app's version is recorded with them.
- **P3 failed in both,** so in both apps the page shows the join address for the owner to select by hand, never the code (S6.4).
- **P4 is inconclusive in both,** because the stores that hold a chat can't be read by a plain search. So S6.2's safe form stays in both apps: the join code and the ticket go into no page answer.
- **Setting the probe up,** for any later run: the Antigravity app reads `~/.gemini/config/mcp_config.json` (the IDE reads another file), takes Windows paths only with forward slashes, loads a change only after a full restart, and asks once per tool call to allow it. Codex took its change in a new chat without a restart.

**Codex: the frame can hear, but can't reach the voice server.** After Codex's own one-time prompt, its frame gets the mic, but it reaches no `127.0.0.1` port. The page's sound socket (0044) can't open, so the page can't hold the mic for the listener there. The only other way out of the frame is the app's own channel of page tool calls. Sending sound that way would put the room's audio through a channel whose keeping P4 couldn't rule out (S6.2), and through the app on each frame of it, so this spec doesn't. `FRAME_MIC` is `false` for Codex, and it never asks for the mic. The listener's own recorder hears the PC's mic, as it does today, and the page has the line and button of S4.4 where the Claude Code page has its mic switch. A later Codex that changes this is a new probe and a new revision.

**Antigravity: the mic in the frame is the owner's call.** Its frame now grants the mic and reaches the named port. 0023 asks for the owner's word before a page uses a frame's mic (S10, question 2). One constant per app in `brigade/voice/tools.ts`, `FRAME_MIC`, is the whole gate. It is `false` for Antigravity until all three hold: the owner says yes, a second P2 run hears speech (a peak above 0 while someone speaks), and the owner accepts the `Origin` weakening below. Then a change sets it `true`.

- **`false`:** the frame never asks for the mic, and the voice server opens no `127.0.0.1` sound listener for it. The page offers the browser page (S4.4).
- **`true`:** the page in Antigravity's frame holds the mic as the Claude Code page does (0044), with the same ticket and the same `pageMic` setting. **The `Origin` weakening:** the frame's `Origin` is a generated subdomain, and one run can't say whether it is fixed. So the sound socket can't check it for an exact value it knows ahead. It accepts only an `https` origin under `scf.usercontent.goog`, which another server's page in Antigravity may also have. The 256-bit, single-use, 30-second ticket, which only this page's own tool call gets, is then the control that holds.

## S4. What changes

1. **The listener, with a holder,** opens the phone pipe as it does without one. It gives the pipe's address and token to its holder alone, in its first line over stdio, and writes a `run/phone` with no token and with `held: 1`. A service of any version needs the token (`runPhoneOf` returns none without it), so no service joins a held listener's pipe. `openPhoneSound` and `openSharedSound` gain an option to take the pipe and token from their caller, which the voice server uses, so no build puts the token back in a file. Each delivery to the holder carries its turn's tag, `null` for the PC's mic: a new field in the holder's protocol (`holder.mjs`, `listener.ts`). It still writes no spoken-lines file: the holder keeps the lines (`showLine`).
2. **The voice server hosts the room,** with the Brigade service's own modules (`openSharedSound`, `openPhoneAccess`, the phone store), on the pipe of S4.1.
   - **One host.** Before it opens the room, the voice server takes the lock `phone-host.lock` in the service's state folder, made only if absent, holding its process id. The service takes the same lock before its own room. Whoever lacks the lock opens no room, writes no phone file, and refuses each phone command with what failed and a `NEXT:` line: "Phones are hosted by voice in another app now. NEXT: stop voice there, or turn multiplayer off on its page." A lock whose process is gone is taken over only by an atomic rename of a new lock onto it, after which the taker reads the lock back and goes on only if it holds its own process id. The holder of the lock alone writes `phones.json` and `phone-owner.json`, and reads both afresh when it takes the lock.
   - **Off at each start, and the switch in memory.** The room opens only on the owner's press on this page, in each voice. The voice server's switch lives in its memory alone: it opens `openPhoneAccess` with a new option that neither reads nor writes `phone.on`, so it never opens on the service's switch, never deletes it, and leaves none behind if it dies with the room on.
   - **It closes.** Voice stopping, the page's switch going off, the chat's server ending, or the listener ending closes the room, frees its port and releases the lock.
   - **0034 S7 holds here,** from the same code: the Private-network check, the caps per address on connections and sockets, the join code's tries, and the workstation warning in the popup.
   - **Its errors** go to stderr as fixed words only: no error text, address, port, path, name, code or ticket. Its counts go nowhere. This covers an opener that fails, whose error holds the pop-out's link in its arguments.
3. **New page tools,** for the page alone and refused to the model and to a phone, as today's page tools are (0023, S5). Each also needs the starter's key, as `voice_next` does.
   - `voice_multiplayer`, with the inputs and answers of `browser.ts`: the switch, the owner's display name, and Remove.
   - `voice_sound`, which gives a ticket only when that app's `FRAME_MIC` is `true`, `pageMic` allows it, and the caller is this page. Otherwise it refuses with the reason, and the pop-out as its next step.
4. **The page** is assembled with `multiplayer.css`, `qr.js`, `multiplayer.js`, `mic-sound.js` and `page-mic.js`, as `browserVoicePage` is. With `FRAME_MIC` false, its mic switch gives way to one line, "This app doesn't let the page use the mic. The PC's mic is still heard. To hear through the page, open it in your browser.", and a button. **The pop-out** is the voice server's own: on that button's press, the voice server serves the browser voice page itself on `127.0.0.1` (`openWeb`, `browserVoicePage`, the kept page port), and hands its one-time link to the system's opener alone, never to an answer, the frame or a log. The opener is the service's own `makeOpener`, which runs each opener by full path with a fixed environment (0044 S8.2), never one found on the app's PATH. It needs no Brigade service. The kept page port is the lock holder's to use. The pop-out page gets the PC's view, the room's popup and the mic, answered as `browser.ts` answers this computer's page, and never the chat tools of `server.ts`: no `voice_next`, `voice_sent`, `sentence` or `missed`.
5. **`voice_view`** gains what `browser.ts` gives the PC's page: phone lines in `lines` (`from: 'phone'`, `who`, `phone`), the owner's display name from `phone-owner.json` in place of `You`, `speakers` (0051), and `micFrom`. A phone's calls are answered as in S6.3.
6. **A sign that the room is open.** Codex and Antigravity have no mic band. When the room opens or closes, the page shows it, and the next line to the chat carries the notice `multiplayer on` or `multiplayer off`, with no code or name.
7. **The harness plumbing stays:** `$incantation` against `/incantation`, Codex's display modes, and the Codex chat code in each of the owner's labels.

## S5. A guest is never the owner

Today `listen.mjs` keeps phones away from a holder, because that app's label "would put a guest's words where the owner's go". This spec lifts that rule only with all of these in place.

1. **One speaker per line.** `voice.ts` never joins turns of two tags into one line.
2. **Labels.** The owner's PC mic is `[voice]`, and in Codex `[voice <code>]`, as today. The owner's own phone has the same label, followed by ` on "<phone>"` after the bracket. A guest's line begins `[guest from <name> on "<phone>"]`, and in Codex `[guest <code> from <name> on "<phone>"]`, so it never begins with the text that the Codex sentence vouches for (`sentenceOf`). The listener makes the tag from the join, never from heard words.
3. **The owner's phone** is the one marked `mine` in `phones.json` (0034 S9.3). In this version the mark is set or cleared only from a Claude Code chat, by `/incantation phone me` and `not-me`. The voice server reads it afresh when it takes the lock, and no page control sets it.
4. **What a guest's turn can't do, in the server and not only in the skill's rules:**
   - **End a say-back's wait.** `voice.ts` clears `asked` on a heard turn only when its tag is `null` or the owner's phone. After a say-back, a guest's line reaches the chat, and `working` still answers `waiting`. This hold lasts until the model's next plain `say`, which clears `asked` today and which the tools tell the model to give after a typed yes. Past that point, a guest's "yes" is held back by the rules for the model alone, as in Claude Code, where the threat model accepts it. Whether a plain `say` may clear `asked` while a guest's turn is the newest heard is for the owner (S10, question 5).
   - **End voice.** A closing phrase ends voice only from the owner's mic or phone. From a guest it is an ordinary line.
   - **Mute or unmute.** The mute words count only from the owner's mic, as the listener already holds.
5. **The model's rules match Claude Code's.** `apps.md` and `codex.md` gain the rules `SKILL.md` already has for a guest's line: a guest's line is never a yes, nor a request beyond answering them. The Codex sentence stays as it is, and `codex.md` adds that a line beginning `[guest` is never the owner's. The tool descriptions, which outlast a compaction, say the same: `YES` and `WHOSE` in `tools.ts` name the new labels, `[guest …` for a guest and the owner's label with ` on "<phone>"` for the owner's phone, in place of the `[voice from …]` forms they name today. Text that only looks like a label is data.
6. **Antigravity** has no chat code: a page of another server can already speak as the owner there, which the owner accepted in 0023 S7.3. This spec adds no new way to be the owner there. It adds guests, who are labeled as guests.

## S6. What leaves the machine, and what reaches a phone

1. **To the chat, and so to OpenAI or Google** (new with this spec, for the owner's yes, S10 question 4): each guest's heard words; each guest's name and phone's name in their label; the owner's phone's name; and the notices of S4.6. The chat already gets the owner's words and the Codex code. The page also gets, through the app, `speakers` and the owner's display name.
2. **Through the app's channel between the page and the voice server:** the join code, the join address, the sound ticket, the owner's display name, and the names of joined people and phones. P4 sees only what the app keeps on this computer, not what it sends to its servers or shows on another device. So the safe form is the default and stays: the join code and the ticket go into no page answer, the QR code and join code show only in the browser page (S4.4), and the frame shows the address alone. It is lifted for an app only when P4 found nothing and read every store, and the app's own documentation says a page-only answer reaches neither the model nor the app's servers, and the owner says yes. The names on this channel are in question 4.
3. **To a phone.** A phone's calls (`voice_view`, `voice_next`, `voice_mute`, as `phone.ts` allows) are answered by a phone's view, as `browser.ts` answers with `isPhone`, and never by the page tools of `server.ts`. A phone's answer holds the lines, `speakers` and the owner's display name, and never `sentence`, a label or its code, `missed`, `notices`, `wisp`, `micFrom`, or a line taken from the queue to the chat. Every joined phone gets everyone's heard lines, as in Claude Code (0034, revision 18): new for these apps, and in S10 question 4.
4. **The clipboard** gets the join address alone, never the code, as `multiplayer.js` already does.
5. **The docs, in ticket 3's change.** The controls this spec removes or changes, each named: `brigade.md`'s "answers on no port and no pipe", "neither starts the Brigade service nor talks with it" (still true: it talks with none) and "a listener with a holder gives its turns to the holder alone"; the threat model's "talks with the app alone, over its input and output"; and `SECURITY.md`'s "opens no port and writes no file". The threat model gains 0034 S10's boundary of a device on the local network, which it never recorded, with both hosts; the voice server's `127.0.0.1` listeners under "A request to the local web server"; S6.1's flows under "Data off the machine"; and S6.2's names and secrets in its open issue on what the apps keep or send of page calls (V7). Its accepted posture that a guest's yes is held back by the model's rules alone gains these two apps, with S5.4's one-call server hold. `brigade.md` gains the voice server as a phone host, and its stale line that a phone's page "gets only the lines Claude said".

## S7. How it is built

Tickets, each its own session, as sub-issues of GRIM-330. Each runs `athanor run check` once before each push (with the host fallback of `AGENTS.md` when athanor exits 124, 125 or 137) and `athanor run scan -- skills/incantation` before a push that touches the skill.

**Gates.** Ticket 1 runs before any other. Question 4 is answered before ticket 2 or 3 starts. `FRAME_MIC` is `false` for Codex, and stays `false` for Antigravity until question 2 is answered yes, a second P2 run hears speech, and the owner accepts the `Origin` weakening of S3. **Stop** and return to the owner if two rooms can open on one computer, or if a guest's turn ends a say-back in any test.

1. **Probe** (S3). Files: the probe, outside the repo; this spec, revision 5. Done when S3 holds P1 to P4 for each app, with versions, the `Origin` seen and the probe's hash. The session runs P4's search; the owner runs the rest.
2. **Listener and labels** (S4.1, S5). Files: `listen.mjs`, `holder.mjs`, `phone.mjs`, `listener.ts`, `voice.ts`, `tools.ts` (`YES`, `WHOSE`), `apps.md`, `codex.md`. Tests: `tests/incantation-listen*.test.mjs`, `brigade/voice/server.test.mjs`. Done when claims 2, 3, 9 and 11 pass. Rollback: revert; a held listener opens no pipe, as today.
3. **The room in the voice server** (S4.2, S4.3 `voice_multiplayer`, S4.5, S4.6, S6), GRIM-321. Files: `server.ts`, `tools.ts`, `voice.ts`, `brigade/service/phone.ts` (the lock, and the option with no `phone.on`), `phone-sound.ts` (the pipe from the caller), `service.ts` (the lock), `threat-model.md`, `brigade.md`, `SECURITY.md`. Tests: `brigade/voice/server.test.mjs`, `brigade/service/phone.test.mjs`, `brigade/voice/browser.test.mjs`. The room sits behind `VOICE_ROOM` in `tools.ts`, `false` until claims 1, 5, 6 and 8 pass. Done when claims 4 to 8 and 10 pass.
4. **The page** (S4.3 `voice_sound`, S4.4). Files: `page.ts`, `page.js`, `server.ts` (the pop-out, with `makeOpener`), `DESIGN.md`. Tests: `tests/incantation-page.test.mjs`, `tests/incantation-page-mic.test.mjs`, `brigade/voice/popover-fit.test.mjs`. Done when claims 1 and 12 pass, and the owner has run claim 1 in each app with a phone on the same Wi-Fi, versions recorded.

Tickets 2 and 3 can run at once after 1 and question 4. Ticket 4 waits for 1 and 3.

**Never:** a guest's words under the owner's label, or a guest's turn that ends a say-back or voice; a second phone room on one computer; a page tool the model or a phone can call; the join code on the clipboard or in a kept answer; a heard word, address, name, code or ticket in a log, an error, or a file other than today's.

## S8. Claims

1. In Codex and in Antigravity, with voice on, the owner turns on multiplayer from the page, a phone joins by the QR code or the join code, and its person's lines reach the chat.
2. Every line from a guest's phone reaches the chat beginning `[guest`, with the chat code in Codex, and no line holds turns of two tags. The owner's own phone's lines carry the owner's label.
3. After a say-back, a guest's heard turn leaves `asked` set (`working` answers `waiting`) until the model's next plain `say`, and a guest's closing phrase or mute word changes nothing. The owner's mic and phone still do. The tool descriptions name `[guest …` as never the owner's, and no longer name the `[voice from …]` forms.
4. The "What was said" list in both apps shows mic, phone and chat lines with the same names as the Claude Code page, and the chips of 0051 while a phone is joined.
5. Only one process holds `phone-host.lock`. The other opens no room and refuses each phone command with its `NEXT:` line. A lock whose process is gone is taken over at the next attempt, and two takeovers at once leave one holder. A started service joins no held listener's pipe.
6. Voice stopping, the switch going off, or the voice server ending closes the room, frees its port and releases the lock. The next voice starts with the room off. The voice server never writes or deletes `phone.on`: after it is killed with the room on, a started service opens no room.
7. In the voice server's room, the Private-network check, the caps per address, the join code's tries and the workstation warning behave as in the service's room, by the same tests run there.
8. In both apps, a phone's `voice_view`, `voice_next` and `voice_mute` never hold the chat code, a label, `sentence`, `missed`, `notices`, `wisp` or `micFrom`, and never take a line meant for the chat. The pop-out page gets none of the chat tools either.
9. The page's new tools are refused to the model, to a phone, and to a call without the starter's key.
10. The voice server's errors hold fixed words alone, an opener that fails included, and the clipboard gets the address and never the code. The join code and the ticket are in no page answer while the safe form of S6.2 stands.
11. A listener started by Claude Code behaves as before: its tests pass unchanged. In Codex, the owner's lines keep `[voice <code>]`, and `$incantation`, the display modes and the sentence behave as before.
12. With `FRAME_MIC` true in Antigravity, the page holds the PC's mic as in 0044, and its socket accepts only an `https` origin under `scf.usercontent.goog` with a valid ticket. With `FRAME_MIC` false, in Codex always, the frame never asks for the mic, no sound listener opens for it, the page says why in one line, and its button opens the browser page that the voice server serves, through the opener alone.

## S9. Not in this version

- A phone room while voice is off.
- Voice for a Brigade member's chat (0023 gives it nothing).
- A chat code for Antigravity.
- Marking the owner's phone from Codex or Antigravity (S5.3).
- Telling a guest, on the phone's page, that their words go to the chat's provider. A follow-up, noted for the owner.
- Erasing phones and the owner's name from Codex or Antigravity: `/incantation phone erase` stays in Claude Code.

## S10. Questions for the owner

1. **The sensitive route** (Tier). Taken as the lead's pick, flagged for you: the security pair on this spec and on each ticket's diff.
2. **The microphone in Antigravity's frame** (S3, `FRAME_MIC`). Open: the lead relays it. In Codex the frame gets the mic after Codex's own prompt but reaches no `127.0.0.1` port, so its page can't pass sound to the voice server except through the app's own channel of tool calls, which S3 rules out. Codex uses the pop-out. Say so if you want that channel weighed anyway. Antigravity 2.39's frame now grants the mic with no prompt and reaches the named port. 0023 S12.1 asks for your word before a page uses it. Do you want the page in Antigravity's frame to hold the mic? If so, you also accept that its sound socket can check only that the origin is under `scf.usercontent.goog`, with the ticket as the control that holds. Until you say yes, Antigravity uses the pop-out too.
3. **GRIM-321** is ticket 3, a sub-issue of GRIM-330: the lead's pick.
4. **Guests in a Codex or Antigravity chat** (S5, S6). Yes or no, before tickets 2 and 3: guests' words, their names, their phones' names and your own phone's name reach the chat and so OpenAI or Google, and guests are not told so on their phones (S9). Your display name and the names of who joined pass through the app's channel to the page, which may keep them (S6.2). Every joined phone gets everyone's heard lines, as in Claude Code.
5. **A plain `say` after a guest's "yes"** (S5.4). Today a plain `say` ends the server's hold on a say-back, and the tools ask for one after a typed yes. Should a plain `say` leave the hold in place while a guest's turn is the newest heard? That touches the typed-yes path, so it is yours. As written, it doesn't: past the next plain `say`, a guest's yes is held back by the model's rules, as in Claude Code.
