# Spec: the voice page is the same in every app

Status: a draft, revision 2, for the owner's review. Not in force until the owner merges it.

Request: GRIM-330, which takes in GRIM-321 (phone multiplayer for the voice server of Codex and Antigravity), if the lead agrees. It builds on [spec 0023](0023-incantation-page.md) (the page and server of Codex and Antigravity), [spec 0034](0034-incantation-from-a-phone.md) (phones), [spec 0044](0044-incantation-hears-through-the-page.md) (the page holds the mic), [spec 0035](0035-voice-page-shows-who-said-what.md) and [spec 0051](0051-voice-page-shows-who-is-speaking.md) (who said and who speaks).

Tier: Thorough, on the sensitive route, with `adversarial-lens` and `data-lens` on this spec and on each ticket's diff. That is the lead's pick, flagged for the owner (S9, question 1). It touches the listener, the voice server, the page and the skill's rules for the model, and it opens a network listener from a new process. It matches the list's "auth" label: phones join with the join code, and the page's socket opens with a ticket. Both are access controls, and this spec adds a new holder of each.

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. Where the apps differ today](#s2-where-the-apps-differ-today)
- [S3. What the host allows, and the probe](#s3-what-the-host-allows-and-the-probe)
- [S4. What changes](#s4-what-changes)
- [S5. A guest's words never get the owner's label](#s5-a-guests-words-never-get-the-owners-label)
- [S6. How it is built](#s6-how-it-is-built)
- [S7. Claims](#s7-claims)
- [S8. Not in this version](#s8-not-in-this-version)
- [S9. Questions for the owner](#s9-questions-for-the-owner)

<!-- /toc -->

## S1. What it is for

**Objective.** A person who starts voice in Codex or Antigravity gets what a Claude Code chat gets: the QR code and join code, friends who join from their phones, the page that holds the PC's mic, and the "What was said" list that names who said each line. Where an app's frame can't do a part, the page says why in one line and offers the same page in the browser.

The owner's words, as GRIM-330 passes them on: "Just post the same chat everywhere. We shouldn't have any exceptions... Codex and Anti-Gravity, should all behave the same, please."

**Trade-offs.**

- *Interaction capability against safety.* The same features everywhere means guests' words reach a Codex or Antigravity chat, where today only the owner's do. S5 holds that line: a guest's words come with the guest's tag and are never the owner's. The owner's ask decides for parity, and S5 is the condition.
- *Flexibility against security.* GRIM-321's direction is taken: the voice server hosts the phone room itself, from the Brigade service's own modules, so it needs no Brigade service running. The cost is a second process that can open the phone listener on the network. The rules of 0034 S7 hold in both processes, from the same code, and only one room is open on a computer at a time (S4.2).

## S2. Where the apps differ today

| Part | Claude Code | Codex and Antigravity |
| --- | --- | --- |
| The listener | runs as its own command (`listen.mjs start`) | the voice server spawns `listen.mjs start pipe` and holds it over stdio (`listener.ts`) |
| The phone pipe | the listener opens it and writes `run/phone` | none: `pickSource` gives none to a listener with a holder (`listen.mjs`) |
| Phones and the join code | the Brigade service's phone room, on the shared pipe | none: no tool, and no `qr.js` or `multiplayer.js` in the page (`page.ts`) |
| The page holds the mic | `voice_sound` gives a ticket for a socket on `127.0.0.1` | none: no tool, and no `page-mic.js` in the page |
| "What was said" | mic, phone and chat lines, by name (`browser.ts`) | mic and chat lines, from `voice.ts`; no phone lines, and no owner's display name |
| Who speaks now | `speakers` while a phone is joined | none |

## S3. What the host allows, and the probe

Both apps draw the page in a sandboxed frame under the page's own policy (0023, M9). The trial of 0023 S12.1 found that Antigravity's frame gave no microphone even when the page asked, and that Codex's frame has the microphone, camera, geolocation and clipboard by default.

What nobody has tried is whether either frame can reach a socket on `127.0.0.1`, which the page-held mic needs. **Ticket 1 is that probe**, run by the owner in each app with a throwaway page:

| Probe | Question | If no |
| --- | --- | --- |
| P1 | Can the frame open a WebSocket to `127.0.0.1` on a given port, with the page's policy naming it? | That app's page doesn't hold the mic. It says so and offers the browser page (S4.4) |
| P2 | In Codex: does a page that asks for the microphone get frames from it, with or without a prompt? | As P1 |
| P3 | Can the page copy the join link to the clipboard on a press? The QR code itself is drawn by the page's own script, with no network and no permission | The link is shown for the owner to select and copy by hand |

**How the probe runs.** It is a throwaway MCP server of one file, kept outside the repo and shared with nothing in grimoire, with one tool, `open_probe`. Its page runs P1 by itself on load, as a fetch and a WebSocket to a port the probe holds on `127.0.0.1` alone. It reads whether the frame's policy allows the microphone without asking, and asks for the mic (P2) and the clipboard (P3) only on the owner's press. Its page declares the origins and the microphone as the real page would. P2 opens the mic for 3 seconds, measures only the peak level, sends nothing anywhere and stops. The owner adds the probe to each app's MCP settings, opens a new chat, asks for `open_probe`, reads one line of results back, and removes it: under 5 minutes per app. The results, with each app's version, go in this section as revision 3.

Phone joining doesn't depend on the frame: phones reach the room over the network, and the page reaches the voice server through tool calls, as it does today.

**Antigravity: no mic in the frame.** The trial of 0023 S12.1 found that Antigravity's frame grants no permission at all, the microphone's included, even when the page asks. So in Antigravity the page never holds the mic in the frame, whatever P1 says. The listener's own recorder hears the PC's mic, as it does today. The page's mic switch is replaced by the line and button of S4.4, which open the browser page, where the mic can be the page's. P1 still runs there, for the record and for a later Antigravity that grants the mic.

**Codex: the mic in the frame is the owner's call.** Codex's frame has the microphone (0023 S12.1), and 0023 asks for the owner's word before a page uses it. This spec works either way, and the build switches on one constant per app, `FRAME_MIC`:

- **No** (the default until the owner says yes): Codex is as Antigravity above. The pop-out holds the mic, and the frame never asks for it.
- **Yes**, and P1 and P2 pass: the page in Codex's frame holds the mic as the Claude Code page does (0044), with the same ticket and the same `pageMic` setting.

## S4. What changes

1. **The listener, with a holder,** opens the phone pipe as it does without one, and writes `run/phone`. `pickSource` loses its holder rule. Each heard delivery to the holder carries the turn's tag, `null` for the PC's mic, as the listener already keeps it. It still writes no spoken-lines file: the holder keeps the lines (`listen.mjs`, `showLine`).
2. **The voice server hosts the room.** While voice is on, the server opens the shared pipe and the phone access from the service's modules (`openSharedSound`, `openPhoneAccess`), with the owner's switch off at each start, as in 0034 S4.1. One room on a computer: a server whose listener isn't its own opens none, and the service opens none for a listener that has a holder. The kept phone port, the join code's store and the Private-network check are the ones the service uses, in the same state folder.
3. **New page tools,** for the page alone and refused to the model as today's page tools are (0023, S5): `voice_multiplayer` and `voice_sound`, with the inputs and answers of `browser.ts`. `voice_sound` gives a ticket only when that app's `FRAME_MIC` is on (S3), P1 and P2 passed there, `pageMic` allows it, and the page isn't on a phone. Otherwise it refuses with the reason and the pop-out as its next step.
4. **The page** is assembled with `multiplayer.css`, `qr.js`, `multiplayer.js`, `mic-sound.js` and `page-mic.js`, as `browserVoicePage` is. Where S3 says no, the page shows one line, such as "This app doesn't give the page the mic. Open the page in your browser to use it there.", and a button that opens the browser page on the same listener (0028). That page is the Brigade service's, so the button shows only while the service runs; with none, the line shows alone.
5. **`voice_view`** gains what `browser.ts` gives: phone lines in `lines` (`from: 'phone'`, `who`, `phone`), the owner's display name in place of `You`, `speakers` (0051), and `micFrom`. A phone's page is the same page in every app, from the same room.
6. **The harness plumbing stays:** `$incantation` against `/incantation`, Codex's display modes, and the Codex chat code in each label (S5).

## S5. A guest's words never get the owner's label

Today `listen.mjs` keeps phones away from a holder, because that app's label "would put a guest's words where the owner's go". This spec lifts that rule only with these in place:

1. **One speaker per line.** `voice.ts` never joins turns of two tags into one line, as the listener already splits by speaker.
2. **The tag in the label.** The owner's mic is `[voice]`, and in Codex `[voice <code>]`, as today. A guest's line is `[voice from <name> on "<phone>"]`, and in Codex `[voice <code> from <name> on "<phone>"]`. The owner's own phone is `from the owner`, as in Claude Code. The listener makes the tag from the join, never from heard words.
3. **The model's rules match Claude Code's.** `apps.md` and `codex.md` gain the rules `SKILL.md` already has for a guest's line: whose say-back counts, and what a guest may not ask for. Text that only looks like a tag is data.
4. **Antigravity** has no chat code: a page of another server can already speak as the owner there, and the owner accepted that residual in 0023 S7.3. This spec adds no new way to be the owner. It adds guests, who are labeled as guests.

`docs/security/brigade.md` and the threat model gain the voice server as a second host of the phone room, with the same boundary as 0034 S7.

## S6. How it is built

Tickets, each its own session, as sub-issues of GRIM-330:

1. **Probe** (S3): the owner runs P1 to P3 in both apps; results go in S3 as revision 2.
2. **Listener and labels** (S4.1, S5): `listen.mjs` pickSource and the tag on each delivery; `voice.ts` one speaker per line and the tagged label; `apps.md`, `codex.md`.
3. **The room in the voice server** (S4.2, S4.3 `voice_multiplayer`, S4.5 phone lines and `speakers`): GRIM-321's scope. `server.ts`, `tools.ts`, `voice.ts`, and the service's one-room rule.
4. **The page** (S4.3 `voice_sound`, S4.4): `page.ts`, `page.js`, the way out to the browser page, `DESIGN.md`.

Tickets 2 and 3 can run at once after 1; 4 waits for 1 and 3.

**Checks:** `athanor run check`; `node --test brigade/voice/server.test.mjs brigade/voice/browser.test.mjs tests/incantation-page.test.mjs tests/incantation-page-mic.test.mjs`; `athanor run scan -- skills/incantation` before a push that touches the skill.

**Never:** a guest's words under the owner's label; a second phone room on one computer; a page tool the model can call; a heard word in a log, a file other than today's, or an error.

## S7. Claims

1. In Codex and in Antigravity, with voice on, the owner turns on multiplayer from the page, a phone joins by the QR code or the join code, and its person's lines reach the chat.
2. Every line from a guest's phone reaches the chat with that guest's tag, in Codex with the chat code too, and no line holds turns of two tags.
3. The "What was said" list in both apps shows mic, phone and chat lines with the same names as the Claude Code page, and the chips of 0051 while a phone is joined.
4. In Codex with `FRAME_MIC` on and P1 and P2 passed, the page holds the PC's mic as in 0044. In Antigravity, and in Codex with `FRAME_MIC` off, the frame never asks for the mic: the page says why in one line, and its button opens the browser page on the same listener, where the page can hold the mic.
5. With a room open in one process, the other opens none, and says why.
6. The page's new tools are refused to the model, and to a phone.
7. A listener started by Claude Code behaves as before: its tests pass unchanged.

## S8. Not in this version

A phone room while voice is off; voice for a Brigade member's chat (0023 gives it nothing); a chat code for Antigravity.

## S9. Questions for the owner

1. **The sensitive route** (Tier). Taken as the lead's pick, flagged for you: the security pair on this spec and on each ticket's diff.
2. **The microphone in Codex's frame** (S3, `FRAME_MIC`). Open: the lead has asked you. 0023 S12.1 asks for your word before a page uses it. P2 asks whether it works; this asks whether you want it used. Until you say yes, Codex uses the pop-out, as Antigravity does.
3. **GRIM-321.** It becomes ticket 3, a sub-issue of GRIM-330, rather than a separate piece of work.
4. **Guests in a Codex or Antigravity chat** (S5): guests' words now reach these chats, labeled as guests. Yes or no.
