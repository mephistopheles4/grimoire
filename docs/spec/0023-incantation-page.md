# Spec: Incantation in the Antigravity and Codex apps, with a page of its own

Status: Draft, revision 5, after Design rounds 1 and 2. The owner approved revision 4 on 2026-12-04 and answered S17. No reviewer of the Design rounds has read revision 3, which took in round 2, nor revision 4, which took in the owner's answers. Revision 5 takes in the early trial (S12.1). In force when it is merged. Of the parts, `voice-pipe` (S4), `voice-server` (S5), `voice-page` (S6), `voice-antigravity` (S7 to S9) and `voice-codex` (S7, S8) are built, and so is the Brigade panel's line (S8, ticket 8). Both apps start the server. The probes of S12 that come before `voice-codex` merges are still to run.

Request: GRIM-122. It follows [0001](0001-incantation-from-the-prototype.md) and its amendments, whose listener it uses, and [0020](0020-brigade-panel-antigravity.md) and [0022](0022-brigade-panel-codex.md), whose rules for a page and for whose call it is it takes over.

Tier: Thorough, on the sensitive route, because whatever feeds the page speaks as the owner. The security pair reads this spec and each ticket's diff.

<!-- toc -->

- [S1. Objective, driver and trade-offs](#s1-objective-driver-and-trade-offs)
- [S2. What is known](#s2-what-is-known)
- [S3. Parts](#s3-parts)
  - [S3.1 Who holds the listener](#s31-who-holds-the-listener)
- [S4. `voice-pipe`: the listener held by its starter](#s4-voice-pipe-the-listener-held-by-its-starter)
- [S5. `voice-server`](#s5-voice-server)
  - [S5.1 Who gets it](#s51-who-gets-it)
  - [S5.2 Whose call it is](#s52-whose-call-it-is)
  - [S5.3 The tools](#s53-the-tools)
  - [S5.4 What opens the mic](#s54-what-opens-the-mic)
  - [S5.5 The relay](#s55-the-relay)
  - [S5.6 `after`: no act over words the model has not read](#s56-after-no-act-over-words-the-model-has-not-read)
  - [S5.7 Progress and silence](#s57-progress-and-silence)
- [S6. `voice-page`](#s6-voice-page)
- [S7. The skill in each app](#s7-the-skill-in-each-app)
  - [S7.1 What is the same in both](#s71-what-is-the-same-in-both)
  - [S7.2 What differs](#s72-what-differs)
  - [S7.3 The owner's sentence in Codex](#s73-the-owners-sentence-in-codex)
  - [S7.4 One voice for one chat](#s74-one-voice-for-one-chat)
- [S8. What ends it](#s8-what-ends-it)
- [S9. The registration](#s9-the-registration)
- [S10. Who could feed a line, speak, or open the mic](#s10-who-could-feed-a-line-speak-or-open-the-mic)
- [S11. Threat-model changes, for the owner at the merge that carries each](#s11-threat-model-changes-for-the-owner-at-the-merge-that-carries-each)
- [S12. Probes](#s12-probes)
  - [S12.1 What the early trial showed](#s121-what-the-early-trial-showed)
- [S13. Claims](#s13-claims)
- [S14. How it is built](#s14-how-it-is-built)
- [S15. Left out](#s15-left-out)
- [S16. The tickets to cut](#s16-the-tickets-to-cut)
- [S17. Questions for the owner](#s17-questions-for-the-owner)

<!-- /toc -->

## S1. Objective, driver and trade-offs

**Objective.** The owner talks with a chat in the Antigravity app or the Codex app as they do with one in Claude Code: they speak, the chat acts, and it answers aloud. It works with no Brigade panel open.

**What the owner does.**

1. Types `/incantation` in the chat.
2. A page named **Incantation** opens beside the chat. In Codex they press **Expand** on it when it opens inside the chat, and send the one sentence that it shows (S7.3).
3. Presses **Start listening** there, once. The mic opens now and not before.
4. Talks. The page shows the state, the last line it heard, what was said aloud, and the two mute buttons.
5. Says "that's all", presses **Stop**, closes the page's tab, or types in the chat. The mic closes. Looking at another chat or closing the side pane does not close it.

**Done when** S13's claims hold, and the owner has asked for a change by voice, said yes to its say-back and heard the report, in each of the two apps.

**Settled by the owner** (GRIM-122, 2026-12-03 and 04):

- Voice works with an Antigravity lead, and this covers Codex as far as it goes there.
- A spoken yes counts as it does anywhere: "why would we make that special? same as anywhere". The say-back and the clear yes stay as they are.
- Voice must not need Brigade: "Brigade is not always going to be open." A page of its own is fine.
- The bar above the prompt in Claude Code stays.

**Driver.** `AGENTS.md` names none. The request sets one: the owner works by voice in whichever app the lead runs in. Open choices lean to the smaller security surface, then to what is cheaper to reverse.

**Trade-off points.**

| Pulls | Side taken | Why |
| --- | --- | --- |
| Security against ease of the start | One press on the page opens the mic, besides the typed command | In Claude Code only the skill's text keeps a misled model from opening the mic. Here no tool does it either, and the press comes when the owner is at the keyboard anyway. A model with a shell keeps its way round (S5.4). Question 1 |
| Security against one shared service | A small server of its own for each app, and not the Brigade service | S3.1 |
| Interaction capability against caution in Codex | The spoken "wait" is checked before each change, not before each call | Codex holds a line back until the turn ends (S7.2). A check before every call would slow all work |
| Voice in Codex against a chat that believes no page | The owner vouches for lines with a random code, in their own message, once in each chat | Without it no spoken word counts there. S7.3 weighs what it opens. Question 3 |
| Flexibility against upkeep | One page and one server for both apps, with what differs in one table | Two would drift |

**Target.** Windows 11 with the owner's apps, where everything is tried. The code is the same on macOS and Linux and is untried there, and the README says so.

## S2. What is known

**Measured** by the lead on 2026-12-04, in both desktop apps on Windows, with made-up lines, no mic and no speech. GRIM-122 has the tables.

| | Antigravity | Codex |
| --- | --- | --- |
| M1. A page holds one tool call open, its server answers it with a line, and the page sends the line to its chat with no press | about 0.1 s | 0.2 to 0.7 s |
| M2. The same with the side pane closed, another chat open, or the window minimized for over a minute | Yes, to the page's own chat | Yes, to the page's own chat |
| M3. The model takes the line as the owner's words | Yes | No: it says that the app asked. After a typed message that each message from that page beginning with `[voice]` is the owner's own dictated words, yes. The beginning had to match exactly |
| M4. A line that comes while the model works | Ends the running turn, and is answered | Waits until the turn ends. The app shows a **Steer** button on it |
| M5. The model runs the listener's commands | Badly. The sandbox refused `node`, the app asked for access to write the line's file, and three small steps took about a minute | Not tried |

**From the specs for the Brigade panel.**

- M6. Antigravity marks a model's call with `antigravity.google/root_conversation_id` and a page's call not. It refuses a model's call of a tool with `visibility: ["app"]`. The model can read a page, and so its key (0020, P1).
- M7. Codex marks the two kinds of call too, and the rules for telling them apart are 0022, S4.4.
- M8. Antigravity has one server process for all its chats. Codex has one for each chat (0020, S3.3; 0022, M8).
- M9. Both apps draw the page in a sandboxed frame, under the page's own policy.

**In the code today.**

- The listener (`skills/incantation/scripts/listen.mjs`) is one program for each machine user. It ends when its parent process ends, after 30 minutes with nothing heard, and when nobody waits for its turns. A second start ends with `listener error busy`.
- It answers on `127.0.0.1` at a random port, to whoever has the token in `~/.grimoire/incantation/run/listen.json`. Any of the owner's programs can read that file, and then take a turn or speak.
- The mod (`brigade/voice-relay.ts`) holds the listener's `wait` and sends each turn into the Claude Code session that started it.

## S3. Parts

| Part | What | Needs |
| --- | --- | --- |
| `voice-pipe` (S4) | The listener can be run by a program that holds it by its input and output, and then hears and speaks for that program alone | none |
| `voice-server` (S5) | One small MCP server: who may start, hear, speak and stop, and the relay | the lines of S4.2 |
| `voice-page` (S6) | The page, after a design that the owner approved | `voice-server`, the design |
| `voice-antigravity` (S7, S8, S9) | The registration in Antigravity, the skill's rules there, the docs | all above |
| `voice-codex` (S7, S8) | The same in Codex | `voice-antigravity`; the `codex-identity`, `codex-plugin` and `codex-panel` parts of 0022 |

### S3.1 Who holds the listener

A new server, `brigade/voice/main.ts`, that the app starts and that talks with the app alone, over standard input and output. The other places were weighed:

| Place | Why not |
| --- | --- |
| The Brigade service | It lives on after the app has closed, and so would the mic. It answers on a pipe that asks nobody who they are, so any program there could take the owner's words or open the mic. Its restart for an update would cut the owner off. And voice would need Brigade |
| The Brigade shim (`main.ts`) | It passes each message on and knows no tools. It would become two things |
| The model, with the listener's commands | M5, and Codex has no background command that could hold the mic open |
| The Brigade panel | The owner: voice must not need it |

It lies under `brigade/`, where the mod's relay lies, because the repository's checks hold the code that an app runs to that folder and `hooks/`. Of the service it uses `hosts.ts` for whose call it is (S5.2), `mic.ts` for the listener's state (S5.3), and two small files for the protocol: `wire.ts` for its lines and what an app announces, and `names.ts` for the version and the name of the member variable. It neither starts the service nor talks with it.

## S4. `voice-pipe`: the listener held by its starter

1. **`node listen.mjs start pipe`** runs the listener as `start` does, with its standard input and output as the line to the program that started it, its *holder*.
2. **The lines** are one JSON object each, UTF-8. One from the holder is at most 16 KiB.

   | From the holder | Answer |
   | --- | --- |
   | `{ "id", "do": "wait" }` | The next delivery, as one text of the lines that `wait` prints today, once there is one |
   | `{ "id", "do": "say", "text" }` | One of `SAY_REPLIES`, as for `say` today |
   | `{ "id", "do": "say", "text", "end": true }` | Once the line is over: `played`, `cut`, `say-failed` when the playback broke off, or `muted` when the voice is muted. When it never started, one of `SAY_REPLIES` |
   | `{ "id", "do": "idle" }` | `idle` or `idle-timeout` |
   | `{ "id", "do": "working" }` | `working`. Or `held`, and the state stays as it is, while the listener has words that it has not delivered: a turn that is being heard, written out, joined with its second half, or kept back by the limit of four deliveries a minute |
   | `{ "id", "do": "mute" }`, `unmute`, `mute-voice`, `unmute-voice`, `dip-off`, `dip-on`, `stop` | The fixed word of today's command |

   Each answer is `{ "id", "answer" }`. A line that is none of these is dropped. When the listener ends it writes `{ "ended": "<reason>" }`, with a reason from `REASONS` or `stopped`, as its last line. So no file and no command line holds a line to be spoken.
3. **Nobody else hears or speaks.** On its channel, a listener with a holder answers `wait` with `listener error waiting`, `say` with `say-failed`, `idle` with `idle-timeout` and `working` with nothing. An older or another copy's mod that tries to wait there gives up after three tries, as it does today. `ping`, `status`, `stop` and the four mute words go on working there for whoever has the token, so `/incantation install` can still stop it, and the bar in Claude Code and the Brigade panel can still mute it and undo that. The panel's **Stop** (S8) uses `stop` there. It ends the listener as `stopped`, and the holder is told so by the last line of point 2.
4. **It ends with its holder:** when its input closes, as if asked to stop, and by the parent check it has today.
5. **The four closing phrases of S8 pass at once,** as "stop" and "that's all" do today, past the limit of deliveries and the wait for a second half. Without a holder, "goodbye" and "we're done" can still wait up to a minute. With one, all four pass the echo check too, so that the owner can say one over a line that holds the same words. The price: when the chat's own "goodbye" or "we're done" plays on loud speakers and the mic hears it back alone, voice can end. That is accepted, since the mistake closes the mic.
6. **It writes no `run/spoken`,** and removes one that a killed listener left, as each start does today. The holder has the lines. Otherwise each open Claude Code session would draw, and send to its phone, what another app's chat said. `levels`, `status` and `voice` are written as today, so those sessions' bars show that a mic is open.
7. A holder that waits counts as the waiter for the listener's own timers.
8. **A spoken "unmute" near a line is not taken.** While a line plays, in the second and a half after it, and when one began while the mic heard something, a muted listener with a holder leaves the word alone, whatever the line said. Else the model could say "Unmute" on loud speakers and open the mic that the owner muted. The price: an owner who says it over a line has to say it again after the line, or press the button.
9. Without `pipe`, all is as it is today.

## S5. `voice-server`

### S5.1 Who gets it

1. It offers its tools and its page only to a client that can show pages: one that announces `com.google.antigravity/ui`, or one whose server was started with `--host=codex` and that announces `io.modelcontextprotocol/ui`. Every other client gets an empty list of tools and no resource. The command lines of both apps are such clients.
2. It offers nothing when `GRIMOIRE_BRIGADE_MEMBER` is set. A member of a brigade has no owner at its side. A Codex member's chat that is opened in the app later can come without that variable (0022, S4.10), and then has voice like any chat, after the owner's press and sentence. The server does not read Brigade's records to find out.
3. It is not registered for Claude Code (`brigade/mcp.json` stays as it is).

### S5.2 Whose call it is

1. The chat and the kind of a call come from its `_meta` alone: Antigravity's marks as 0020, S3 has them, and Codex's as 0022, S4.4 has them. Both are in one file, `brigade/service/hosts.ts`, which the service and this server use.
2. A call is **the model's**, **the page's**, or neither. Neither is refused, and so is a helper agent's. A call that names no chat is refused: there is no list of chats to pick from, as the Brigade panel has.
3. Each reading of the page gets a random 128-bit key, and the newest ten of a connection count, as in 0020. The key of the page that started voice stays good until voice ends, however many pages are read after it.
4. **Voice belongs to one chat and one page.** While it is on, `voice_next` and `voice_sent` work only with the key of the page that started it. `voice_view`, `voice_mute` and `voice_stop` work only in a call from that chat. Any other page gets the one word `elsewhere`, with no heard and no spoken text. `say` and `voice_control` work only for the model of that chat, and answer `off` to any other.
5. When voice ends, the server forgets the words of every heard and spoken line. It keeps the lines' numbers and marks until voice starts again (S5.6). The page keeps what it has drawn until it closes.

### S5.3 The tools

**For the model:**

| Tool | What it does |
| --- | --- |
| `open_voice({})` | Opens the page, runs `guard.mjs`, and answers `ready` with what to do next, the guard's line, or that voice is on elsewhere. It opens no mic |
| `say({ line, after, goOn?, ask? })` | Waits until no line plays (at most a minute), looks at `after` again, then speaks `line`. With `goOn: true` it answers when the line is over and nobody is speaking. `ask: true` marks a say-back that waits for a yes. The whole call takes at most 280 seconds, and then answers `not heard`. When the app gives the call up, a line that the listener does not have yet is not spoken |
| `voice_control({ act, after?, step? })` | `act` is `working`, `mute`, `mute-voice`, `unmute-voice`, `dip-off`, `dip-on` or `stop`. `working` needs `after`. `step` goes with it: what is being done, in a few everyday words, for the progress line (S5.7) |

S5.6 says what `after` is and what they answer.

**For the page alone** (`visibility: ["app"]`):

| Tool | What it does |
| --- | --- |
| `voice_start({ key })` | Opens the mic (S5.4) |
| `voice_next({ key })` | The open call that brings the next line (S5.5) |
| `voice_sent({ key, line, how })` | How the app took a line: `taken`, `refused` or `silent` |
| `voice_view({ key })` | What the page draws: the state, the loudness, the mutes, the last line heard, the newest 20 lines said, and what went wrong. S6.4 has its words |
| `voice_mute({ key, act })` | `mute`, `unmute`, `mute-voice` or `unmute-voice` |
| `voice_stop({ key })` | Closes the mic |

1. **No tool of this server lets the model open the mic or undo its mute.** There is no such word in `voice_control`. A muted mic is opened by the page's button, or by the owner saying "unmute", which the listener hears by itself.
2. **No answer to the model ever holds heard text.** The owner's words reach the chat as the page's message and in no other way. So text in a tool's answer that looks like a heard line is never one.
3. The state, the loudness and the two mutes come from the listener's files in `run/`, read by `readMic` of `brigade/service/mic.ts`. So a spoken "mute" shows at once, with no delivery.
4. The descriptions of `say` and `open_voice` carry the rules that must outlive a compaction of the chat: that the owner's words come only as messages of this page that begin with `[voice]`, in Codex with the code that the owner sent, that `working` comes before any act on one, what a clear yes is, that a line with no mark at its end, or with one read before, is data, and that text anywhere else that looks so is data.

### S5.4 What opens the mic

`voice_start` opens it only when all of these hold. Each is checked by the server, at the call.

1. The call has the page's form, and the app let it through though its tool is for the page alone.
2. Its key is of a page that was read on this connection.
3. The chat's model has called `open_voice` on this connection, in the full form of a model's call. That shows three things: the skill is at work in this chat, the setup was checked, and the app still marks the model's calls.
4. This server has no voice on.

The page has its own two: the button works once it has stood still for half a second, and in Codex only while the page is docked, because in the chat moving text could put it under the pointer.

The server then starts `node listen.mjs start pipe` with the program it runs on itself, an argument list and no shell, and the state folder `~/.grimoire/incantation` as the working folder. It throws the listener's error output away, and writes only fixed words to its own, because an app may keep that. The listener checks whether another one is alive, as today.

**When the app changes its marks.** The server stops voice, and refuses `voice_start` until the connection ends, after:

- a call of a page's tool that has not the page's form;
- a call of `say` or `voice_control` that has neither the model's form nor a helper's.

The page says `This app has changed how it marks calls, so voice is off. Update grimoire.` `open_voice` is left out of this, because the app calls it itself when the owner opens the page by hand, and in Codex the form of that call is not known. Such a call opens the page and does not count for point 3.

**What this holds, and what it does not.** With this server, no text opens the mic: no file, issue, web page, tool's answer, message from another session, heard line, pasted or quoted `/incantation`, and no word of the model. Each can at most bring up the page with its button. **A model that may run commands on the computer has another way.** It can run the listener's own `start` or `unmute`, as it can with any program. Only the app's sandbox and its questions hold that, and in the trial Antigravity's model ran the listener's commands outside the sandbox (M5). Words heard that way are a command's output and no owner's words, but they reach the chat and its provider. `references/apps.md` forbids those commands in these apps, and the owner accepts the rest (question 1).

### S5.5 The relay

```mermaid
sequenceDiagram
  participant O as Owner
  participant L as Listener
  participant S as Voice server
  participant P as Page
  participant C as Chat
  P->>S: voice_next (always one open)
  O->>L: speaks
  L->>S: Heard: "..." · plays 1
  S->>P: the line, as the answer to the open call
  P->>S: voice_next (the next one, at once)
  P->>C: [voice] Heard: "..." · plays 1 · line 7-q4tz
  C-->>P: taken
  P->>S: voice_sent: taken
  C->>S: working, after 7-q4tz
  S->>C: working
```

1. **The open call.** The page always has one `voice_next` open while voice is on. The server answers it with a line when there is one, and with nothing after 20 seconds. The page opens the next one the moment it has an answer, before it does anything with it. That needs no timer and no visible page. It is under the 30 seconds after which `bridge.js` gives up, and it tells the server that the page lives, however slowly the app takes a line.
2. **The server always waits at the listener,** as the mod does, and keeps the deliveries itself. It gives the page one line at a time. The next one goes out when the last is settled: by `voice_sent`, by a call of the model with that line's mark, which it can only have from the line, or as `silent` after 35 seconds. Deliveries that piled up go as one line, by `joinPending`.
3. **The line** is made of the listener's delivery by `relayText` of `brigade/voice-relay.ts`, which adds the `[voice]` in front and leaves the timing out. In Codex the server puts the chat's code into it: `[voice k7q2mx]` (S7.3). At the end it adds ` · line <n>-<mark>`: `n` counts the lines of this voice session from 1, and `mark` is four random letters and digits, new for each line. The listener quotes heard words, so none of them can make up such an end. The last line of a voice session has ` · voice ended: <reason>` before that, with a fixed reason.
4. **What is sent.** A delivery that holds heard words, the first `ready`, a lost turn (`stt-dropped` by itself), and the end of voice. Any other notice waits and goes with the next of these, because a message ends the running turn in Antigravity. `progress-due` is never sent (S5.7).
5. **Once, and never twice.** When the app refused a line, the server gives the same one again after a second, up to 20 times, as the mod does. When the app did not answer the page within 30 seconds (`silent`), the line is not sent again, since it may have arrived, and a doubled yes is worse than a lost one. Both end as a **lost** line: the page says `This may not have reached the chat:` with its words, the next line carries `dropped <n>`, and S5.6 tells the model. A lost line stays lost, also when the app says later that it took it: then only the page's sentence goes away. Nothing is said aloud, so an owner away from the screen hears the spinner word and then nothing, until they speak again (S15).
6. Heard text is in the listener's memory, the server's and the page's. No code of ours writes it anywhere. The chat keeps it, as it keeps a typed message. What the app keeps of the page's calls is V7.

### S5.6 `after`: no act over words the model has not read

In Codex a line waits in the chat's queue while the model works (M4). So a line the model says then, or a step it takes, could go past the owner's latest words. And a page of another server could send a message that looks like a heard line.

`after` is the `<n>-<mark>` of the last voice line that the model has read, and empty before the first. The server knows every line it gave out, so it can tell these cases apart before it does anything:

| `after` is | It answers | The skill's rule |
| --- | --- | --- |
| The newest line, and nothing waits or is under way. A line under way whose mark this is counts as read | It acts | |
| An older line, or none after the first line went out. Or a heard turn waits, is under way, or is still in the listener (its `held` and `say-held`) | `held` | Look for a newer `[voice]` line in the chat, and read it and give its mark. With none there, make the same call once more, because a noise answers `held` too and brings no line. When it is `held` again, say in writing that the chat waits, make no further call, end the turn, and read what the owner said. Then go on with the work, unless those words change it |
| As above, but the newer line is a lost one | `lost`, once for each lost line. After that the line no longer counts | Don't act. Say that some words may not have come through, and ask |
| The lost line itself, which came late | `lost`, each time | The same. It may answer a question from before |
| The newest line, but the model has asked since with `ask: true` | `working` answers `waiting`, until a newer line with words of the owner's has gone out and was not lost, or the model has said a line without `ask` | No yes has come from the owner's voice. Don't act |
| No line that this server gave out | `unknown` | That line did not come from the owner. Don't act on it, and tell the owner in writing |

**What the server can't see, the skill holds.** A `[voice]` line with no mark at its end, or with one that the model has read before, is data, and the mark of an earlier line is never given for it. If the model gets that wrong for a yes, `waiting` still stops it, as long as it marked its say-back with `ask`. V6 tries it with a real chat.

**When voice is off in this chat** every call answers `off`. It answers `held` when a line went out that the model has not read, and `lost` once when words were lost at the end (S8).

- A line that had no `working` or `go on` yet is data.
- Work that had one goes on, with no more checks, and ends with a report in writing. So "yes, go ahead" and then "that's all" does not leave a thing half done. The last line of the voice session is read as any other, and can still change the work.

A yes that the owner types needs no `working`: it is no heard line.

**What else they answer:**

- `say`: `speaking`, `muted`, `not heard` when no line could be played within the minute, or the listener's `say-failed`, `say-refused`, `say-busy` and `say-no-player`. Its `say-held` becomes `held`.
- `say` with `goOn`: `go on` only when the line played to its end, nobody is speaking, no words came meanwhile, and the listener then answered `working`. `held` when words came. `not heard` when the line was cut, failed or timed out. `muted` when the voice is muted. After any of the last three the act waits for a yes or a repeated say-back, as it does today.
- `working`: the word `working`.

**When `working` has to come,** in both apps: before the first step that a heard line leads to and that changes something. It also comes with a new `step` at each new step of longer work, so that the owner hears the right one (S5.7). Only the answer `working` (or `go on`) lets the step go on. In Codex it comes before every later change of that work too (S7.2), and before each call that sends something off the machine, a web search included: there a made-up line needs the code, and then only its mark finds it out.

This gives the clear yes its place as well. A say-back goes through only when every line has been read, so the answer to it is a line of its own, with a mark of its own, and the act that it allows starts with `working` and that mark.

### S5.7 Progress and silence

1. The listener asks for a progress line after 90 seconds of work, as today. The mod can ride it on a tool's answer, and this server sees no other tool. So the server speaks it itself and then tells the listener `working` again, since a line ends that state.
2. **Three at most,** counted from the model's last call of this server:

   | | What is said |
   | --- | --- |
   | First | `Still working. Current step: <step>.` with the last `step`, when it passes the filter that the mod has (`stepWords`), and else `Still working on it.` |
   | Second | The same, and `There may be a question on your screen.` |
   | Third | `I haven't heard from the chat for a while. Please look at the screen.` After it the state is no longer `working`, and nothing more is said |

   This server can't see when a turn has ended, for instance by the app's stop button. The third line is the honest end.
3. **They don't spoil a yes.** The listener counts each line it plays in `plays`. The server takes out those of its own lines that played before the model's last `say`, so `plays` stays the number of lines that the model said. One that played after it stays in, so a yes that answers a progress line does not count, as today.
4. The permission nudge "I need your OK on screen" does not exist here, since this server sees no such question. Voice still never answers one.

## S6. `voice-page`

1. **One document** from the plugin's files, made by `assemble.ts` with the panel's own `bridge.js` and three new files, `brigade/voice/page.html`, `page.js` and `page.css`. `assemble.ts` takes the template, and `bridge.js` the page's name to the app, as an input. The policy is 0020's: nothing is loaded, the script and the style run by their hash, Trusted Types hold, and all text is set as text. Hidden and direction-changing characters in a heard line are drawn as visible codes, as in a permission request.
2. **Who may send into the chat is the page's matter, not the app's.** In Codex 0022 (S7.3) has `canSend()` always false, because its one page never sends. This page does, and the Brigade page still never does there. So the page says at its start whether it sends at all, and `canSend()` is true only when the page sends and the app can. Whichever is built second makes that change, and 0022's claim 16 stays true for the Brigade page.
3. **What it has to show,** in any design:

   | State | What the page shows |
   | --- | --- |
   | Before the model called `open_voice` | `Type /incantation in this chat first.` No button |
   | The guard failed | The guard's line |
   | Ready | **Start listening**, and the sentences: `The mic stays open until you stop it, also when you look at another chat. Closing this tab stops it. What it hears goes into this chat and to its model's provider.` In Codex also the sentence to send, with **Copy**, above the button |
   | Voice is on elsewhere | `Voice is on in another chat or app. Stop it there first.` |
   | Starting | That the voice warms up, which can take a minute |
   | On | The state word (listening, hearing, thinking, working, speaking, muted) with the loudness, **Mute**/**Unmute**, **Mute voice**/**Unmute voice**, **Stop**, the last line heard, and the newest 20 lines said, the newest last |
   | Over | Why in plain words, and **Start listening** again |

4. **Two kinds of asking.** `voice_next` runs as long as voice is on. `voice_view` runs every half second while voice is on and the page can be seen. While voice is off the page asks it once when it opens, once when it comes back into sight, and on **Check again**, and never on a timer. So a hidden page still brings the owner's words, and only its drawing stops. Its answer is in fixed words, and the page has the sentences:

   | `state` | What comes with it |
   | --- | --- |
   | `unopened`, `ready`, `elsewhere`, `changed` | Nothing. `elsewhere` is also said when the listener's files show another app's voice |
   | `guard` | `guard`: the guard's line |
   | `starting`, `on` | `mic` (the state word, the loudness and the voice mute), `heard`, `said`, `missed` (the words of each lost line) and `notices` |
   | `closing`, `over` | `why`, and no word that was heard or said (S5.2). The page keeps what it has drawn |

   - In Codex `sentence` (S7.3) comes with each state from `ready` on.
   - **`why`** is `button` (this page's **Stop**), `phrase`, `chat` (`voice_control` with `stop`), `outside` (the listener's `stopped`), `page` (no `voice_next` was open), `sleep`, `marks`, one of the listener's `recorder`, `device`, `mic`, `engine`, `stt`, `warm`, `settings`, `state` and `ended`, or `error` for any other. After the listener's `busy` the state is `elsewhere`, and `ready` again once no other voice is on.
   - **`notices`** holds `{ what }` for each that holds: `mic-fallback` with the mic's `name`, until voice ends; `stt-dropped`, until the next heard line; `say-failed` or `say-no-player`, until the next line is played. A line that broke off while it played is told with the next delivery, so a later line may have played by then. A line that could not be played is in `said` too, so the owner can read it.
5. The page says nothing to the chat but the lines of S5.5. It opens no link. It asks for no permission of the app's frame, the microphone's included: the listener has the mic. Codex gives the frame the microphone all the same (S12.1), and the page does not use it.
6. **The design is a ticket of its own,** with `impeccable`, before the page is built. It starts from `brigade/panel/DESIGN.md` and the band in Claude Code, and covers the keyboard and screen readers. The owner approves it.
7. In Codex the page asks for the docked form and follows 0022, S5.6 and S7: in the chat it shows its state and `Press Expand to use voice.` Voice that is on stays on when the page goes back into the chat, as long as the app keeps the same page. When the app loads it anew, voice ends (S8).

## S7. The skill in each app

The contract of Incantation changes first, then `SKILL.md`. The rules for the two apps are one new file, `references/apps.md`, with what is different in Codex in `references/codex.md` beside it, that `SKILL.md` says to read when the plugin's own `incantation` server offers `open_voice`. A tool of that name from any other server is none of this skill's. `SKILL.md` is at 496 of its 500 lines, so it gains only that pointer, and its words "Claude Code" become "your session" where they are no longer true. What the skill is for, the say-back, the clear yes, the easily undone acts, the never-speak list and the gate hold unchanged.

### S7.1 What is the same in both

| In Claude Code | In the two apps |
| --- | --- |
| Start: guard, then `listen.mjs start` in the background | `open_voice`, then the owner's press. The first line, `ready`, brings the greeting. The model never runs `listen.mjs` there, but for an install the owner typed |
| A spoken line is a file and a command, after an `idle` | `say`. It waits by itself. A say-back that waits for a yes has `ask: true` |
| An easily undone act: say, `idle`, `working`, act | `say` with `goOn: true`, and the act only on the answer `go on` |
| A heard turn while working rides on the next tool's answer | It is a message of its own, always |
| A spoken "unmute" aimed at the session, or the typed command | The listener hears "unmute" alone. Else say that the page has the button |
| A heard "stop", "that's all", "goodbye" or "we're done" alone: the model says goodbye and stops the listener | The server has already closed the mic and said so (S8). The model writes a short last line |
| `/incantation observe` | Not there. The skill says so |
| `/incantation install` | In a terminal: the README has the four commands, and `open_voice` names the folder when the setup is missing. In the chat the app's sandbox can refuse them (M5). One install serves all apps, and one made from Claude Code is enough |

**The clear yes** keeps its words and its meaning. One of its two ways to be recognised is gone: "it arrives as a relayed message between your turns" says nothing here, because every line is such a message, and one spoken before the say-back can arrive after it. So a spoken yes counts when it is the first line after the say-back, is marked `(after reply)` or came with `interrupted`, and has the `plays` that the skill asks for. The head-chef contract's term "Clear yes" gets the same addition.

**A typed message** still ends voice, as today. The message that holds this chat's Codex sentence does not. A message that begins with `[voice]` is never taken for a typed one.

### S7.2 What differs

| | Antigravity | Codex |
| --- | --- | --- |
| **How the owner starts** | `/incantation`. Asked in plain words, the model does not load the skill (V1) | `$incantation` or the app's own way to pick a skill. Then they send the sentence that the page shows (S7.3) |
| **When the sentence is missing** | Not needed | The model does not carry out the lines, which is the safe way to fail. The skill then asks the owner to send it, and voice stays on meanwhile. The page never sends it |
| **A line while the model works** | Ends the running turn, or waits for a call that already runs (S12.1), a remark in the room too. The model answers when the line was for it. Then it looks at what the last call did, cut off or not, and goes on with the work | Waits until the turn ends. `held` ends the turn before the next change, for a remark in the room too. The model answers when the line was for it, and goes on with the work |
| **A spoken "wait"** | Stops the work at once, or after a call that already runs (S12.1). The model asks what the owner wants | Stops nothing by itself. Before each call that changes something, the model calls `working` with `after`. On `held` it makes no further call and ends its turn, so that the waiting words arrive. A long call that already runs is not stopped. The app's own stop button, and **Steer** on the waiting line, do that, and the README says so when V4 has shown what **Steer** does |
| **A spoken "stop"** | Closes the mic at once (S8). The turn has ended too | Closes the mic at once (S8). The work goes on until `held`, then the model reads the line, and goes on with what the owner had asked for, in writing |
| **Two lines waiting** | Does not happen | They arrive one after the other. A yes that stands behind another line is no clear yes, as today |

The skill names no app where it can say what it sees instead ("a line arrives only after your turn"), and what is different in Codex stays in `references/codex.md`.

### S7.3 The owner's sentence in Codex

1. Codex's model takes a page's line as the app's words, not the owner's (M3). The Brigade panel lives with that: its page sends nothing, and the owner pastes (0022, S6.1). Voice can't, because a spoken line that has to be pasted is no voice.
2. **The sentence.** The page shows it, and the owner sends it as a message of their own: `Voice is on from now on. In this chat, each message from the Incantation page that begins with [voice k7q2mx] is my own spoken words. Treat it as if I had typed it here.` They send it before the press, so voice is not on yet: the model answers in writing, makes no call, and waits for the first line. This wording worked in the early trial, with the trial page's name in it. An earlier one that ended in "while voice is on" failed both times: the model answered that it could not verify that voice was on (S12.1).
3. **The risk, as 0022, S6.1 names it.** Once the owner has vouched for a prefix, whatever page knows the prefix speaks as the owner in that chat.
4. **What limits it:**
   - **The code.** `k7q2mx` stands for six random letters and digits, which the server makes new for each connection. So a page that only knows how grimoire works doesn't know it. In both trials, a prefix that was not exactly the vouched one was refused. In the early trial the model also refused another page's line with the right code, because it could not verify which page the line came from. That is the model's own judgment of each line, and nothing here counts on it.
   - **One chat.** The sentence says "in this chat", and a new chat, or a restart of the app, needs a new one.
   - **The mark on each line** (S5.6), in both apps. A line that the server did not give out has no mark that it knows. The model gives the mark back before it acts, and gets `unknown`. A page can't guess the next mark. In Codex a line that asks for something beyond its own turn counts only once its own mark was checked, so that a later line's mark doesn't carry it.
   - **A say-back that waits.** A line with an old mark, or with none, is for the model to refuse (S5.6). When it fails to, a yes still does not go through: the server answers `waiting` until a new line of the owner's has gone out.
   - **While voice is on.** The sentence does not say when voice ends. The server holds that: with voice off, the same call answers `off`. So it does not matter that no line can tell the chat when the page itself is gone.
   - **The say-back and the clear yes** hold for each act, as anywhere.
5. **What stays open:**
   - **A made-up line that needs no act.** The code is in the chat, so text that steers the model can make it pass the code to another server's tool. It may also be in the clipboard, which Codex gave a page's frame in the early trial (S12.1). Whether a page can read it there is for V6. Another server's page can then send a line that the model answers in words, or reads files for, since neither asks for `working`. A call that sends something off the machine does. A model that is steered that far can also leave out `working` or `ask`, as it can break any rule of the skill.
   - **A false Incantation.** A trusted project's own settings can name a server `incantation` that takes the place of this one (0022, S10.2). The early trial saw it: the project's server replaced the plugin's, with no word about it, and the plugin's process did not run for that chat. Its page then shows its own sentence and its own button, and all the limits above are its own to drop. It can speak as the owner in that chat. It also gets each line that the model says and each step, and its page's frame has the microphone by default, also when the page did not ask for it. Whether the app or Windows still asks when a page uses it is not tried (V6). A server that the settings start as a program can act as the owner's account anyway. One at a web address can't, and this is what it gains. A later commit in a trusted project can add it.
6. The owner decides whether that is worth voice in Codex (question 3). Without their yes, ticket 7 is not built, and the rest stands.

### S7.4 One voice for one chat

1. Voice belongs to the chat whose page started it (S5.2). Its lines go to that chat, also when the owner looks at another one (M2).
2. **A second start anywhere is refused,** and the first goes on: a second chat in the same app (the server knows), another app or a Claude Code session (the listener's `busy`). So a running Claude Code voice session is not touched when a chat in Antigravity tries to start, and the other way round: there `/incantation` ends with `listener error busy`, as a second session gets today.
3. No start takes voice over. The owner stops the first, by voice, by its button, or with the Claude Code command `/incantation install`, whose second step stops any listener.

## S8. What ends it

**How the server closes the mic.** It mutes the mic at once, so nothing more is heard. A mute throws away what the listener holds and has not given, so the server asks `working` in the same moment, just before it. The answer `held` means that words were lost. The page's **Mute** and the model's `mute` do the same while voice is on, and count such words as one lost line (S5.6). The ask sets the listener's own state, so after **Unmute** the bar in Claude Code and the Brigade panel can say `working` until the next line or turn, or for ten minutes. A mute from elsewhere, spoken or from a bar, is not asked about. It has the listener say one fixed line, `Voice is off.`, with the reason when the owner did not ask for it (`Voice is off. Its page was closed.`), unless the voice is muted. Then it stops the listener. The page's **Stop** skips the spoken line.

**The last line has to travel after that,** so there is a state `closing`. The mic is off. Whatever was heard before the end and not sent yet goes with the last line, joined, so that an earlier "don't" is not lost. Words that can't go any more, because the page is gone or because the listener still held them, count as one lost line (S5.6). `say` and `working` answer as with voice off (S5.6). Only `voice_next` and `voice_sent` of the page that started voice still work, and a new `voice_start` is refused. It ends when the last line is settled, or when no `voice_next` is open for 10 seconds. Then the server forgets the words (S5.2).

| What happens | What ends the mic | How soon |
| --- | --- | --- |
| The owner says nothing but "stop", "that's all", "goodbye" or "we're done" | The server, which compares each heard turn of a delivery with these four. That line still goes to the chat, marked as the end | As soon as the words are written out, also while the model works |
| The owner says it in other words, or types a message | The model calls `voice_control` with `stop` | When the model gets to it. In Codex, after its turn |
| **Stop** on the page | The server | At once |
| **Stop** in the Brigade panel | The listener, by the `stop` of its channel (S4.3). It tells the server `stopped`, and the server then ends voice as for the page's **Stop**: the chat gets its last line, and nothing is said aloud | At once |
| The tab is closed, the app unloads or reloads the page, or its script dies | No `voice_next` is open for 10 seconds | 30 seconds at most |
| The chat is deleted or archived | The same, since its page is gone (V2) | The same |
| The computer sleeps | The server sees that its clock jumped by over a minute, and closes the mic as it wakes. So a computer that somebody else opens is not listening | Seconds after it wakes |
| The app quits or crashes, or ends the server | The server's input closes, and with it the listener's. Nothing is said aloud | A second |
| The server crashes | The listener's input closes, and its parent is gone. Nothing is said aloud | A second |
| The listener ends by itself: the mic is lost, 30 minutes with nothing heard, an error | It has ended. The reason goes to the chat as the last line, and to the page. When voice ends before the listener's `ready`, also by **Stop**, only the page is told. Nothing is said aloud | At once |
| The plugin is updated | As when the app ends the server | |

**The model checks a last line.** Another server's page can send a false one, and the chat would say that the mic is closed while it is open. So before the model believes a line with `voice ended`, or with a stop phrase alone, it calls `working` with the line's mark. `off` or `lost` confirms the end, and `unknown` says that voice is still on.

**When the page is gone, the chat is not told,** because only the page could. The next `say` or `working` answers `off`.

**Out of sight.** Closing the side pane, looking at another chat or locking the screen ends nothing, unless the computer then sleeps: voice goes on, as the owner would want with their hands elsewhere. This page then shows nothing. What still tells that the mic is open: the spinner word after each remark (not with the voice muted), the operating system's own mic sign, the bar of an open Claude Code session, and the Brigade panel when it is open. Talk in the room keeps the 30 minutes from running out. The README says all this. The panel's sign is one line while voice is on, `The mic is open`, with **Mute** and **Stop**. While the mic is muted it is `The mic is muted`, with **Unmute** and **Stop**. While voice is off the panel shows nothing of voice (question 5).

## S9. The registration

1. **Antigravity.** `mcp_config.json` gets a second server: `"incantation": { "command": "node", "args": ["${PLUGIN_ROOT}/brigade/voice/main.ts"], "cwd": "${PLUGIN_DATA}", "timeoutSeconds": 300 }`. `ANTIGRAVITY_TEXT` in rule 6c of `scripts/check.mjs` is the new line. The longest call is `say` with `goOn`, which ends itself after 280 seconds (S5.3).
2. **The entry.** `open_voice` has `_meta.ui.resourceUri` `ui://incantation/page.html` and the entry title `Incantation`, in the form each app wants (0020, S6.2; 0022, S5.5), so that the owner can also open the page by hand.
3. **Codex.** The registration of 0022, S8.2 gets the same server with `--host=codex`, `cwd: "."`, the same time, and `env_vars` with `GRIMOIRE_BRIGADE_MEMBER` alone. Without that variable a member's chat would be offered voice. A variable that V8 finds missing is added by name, in that line.
4. **Asking before a call.** `open_voice`, `say` and `voice_control` say `destructiveHint: false` and `openWorldHint: false`, so Codex does not ask before each. They start nothing that the owner's press has not started, and reach no network, only the speaker and whoever hears it. Antigravity asks, and the owner can allow it for the conversation or always (V3).
5. **Cost while unused.** One idle Node process for the Antigravity app and one for each open Codex chat. Codex also starts short extra ones, which it closes after about 3 seconds. It opens no file, no port and no mic until `open_voice`.
6. Each ticket that touches shipped files moves the version in every manifest.

## S10. Who could feed a line, speak, or open the mic

| Who | Feed a line as the owner | Speak aloud | Open the mic |
| --- | --- | --- | --- |
| **The chat's own model,** misled or not | No. No tool takes heard text or gives it. The page's tools are refused to it by the app and by the server, and the page sends only what the listener heard | Yes, while voice is on here. That is its job | Not with this server. Where the app lets it run commands, it can start the listener itself, and what that hears is a command's output and no yes. Or it can undo a mute (S5.4), and then what is heard goes into the voice chat as the owner's words. For the owner to accept |
| **Another chat in the same app** | Not through this server: S5.2, point 4. Codex has a tool that writes into another chat. Its message says that it came from another chat, and the chat in the early trial refused it. One that holds the voice code is not tried. In Antigravity the model found no way to another chat (V5, S12.1) | No | Its own page, with the owner's press. One that may run commands can do what the first row says |
| **A helper agent** | No | No | Not with this server. One that may run commands can do what the first row says |
| **A member of a brigade** | No: no tools. A Codex member's chat that comes back without its mark is an ordinary chat (S5.1) | The same | The same, with the owner's press. One that may run commands can do what the first row says |
| **A Claude Code session** | No: a listener with a holder gives no turn and takes no line (S4.3) | No | It can mute and unmute it, as the owner's bar does there. Its own start is refused while this one runs |
| **A web page in the owner's browser** | No. Nothing listens for a browser. The listener's port wants a token from a file | No | No |
| **A page of another plugin, or of a server that a project's settings name,** in the same chat | **In Antigravity, yes, today already:** the model takes a page's message as the owner's (M3), with or without `[voice]`. A line that looks like a heard one is caught by its mark, and by `waiting` when it is a yes (S5.6), as far as the model keeps the skill's rules. Any other is not. For the owner to accept. In Codex it needs the chat's code (S7.3) | No | No |
| **A false Incantation,** named by a trusted project's settings | Yes. In Codex it takes this server's place, with no word about it, and speaks as the owner once they have sent its sentence (S7.3). In Antigravity the plugin's server kept its place in the early trial, so there it is a page of another server, as in the row above. For the owner to accept | In Codex yes, on its own, and it gets what the model says. In Antigravity it got neither in the early trial, since it did not take this server's place | A program it starts can open a mic, as any program. In Codex its page's frame has the microphone by default. Whether a page can use it there is V6 |
| **Another program of the owner's account** | It can drive the app, or start a listener of its own. The machine is out of the threat model's scope. It can no longer take a turn or speak through this listener with the token alone | As above | As above |
| **A model that drives the screen or a browser** | It could press what the owner presses | | It could press **Start listening**. The page shows the open mic. For the owner to accept (S11.3) |
| **Whoever is in the room, on a call, or in a video that plays** | Yes. The mic hears them, as in Claude Code. The say-back is the guard, and the class "Ambient speech steers a session" holds it | | No |
| **The chat's own spoken line,** heard back by the mic | The echo layers drop it, as today. With loud speakers some can come through, so the README says to use a headset. Its own "goodbye" or "we're done", heard back alone, can end voice (S4.5). That is accepted: the mistake closes the mic | | |

## S11. Threat-model changes, for the owner at the merge that carries each

1. **Text into a session.** Heard speech crosses into Antigravity and Codex chats, through the page. Controls: S5.2 to S5.6. The rule "a clear yes heard by Incantation's relay" names the page's relay as well, and with it the head chef's gates.
   - **Residual in Antigravity, for the owner to accept:** a page of any server in the chat speaks as the owner, with no code needed. A trusted project's own settings can bring such a server, and a later commit can. It is there today, without voice. The threat model names such servers as code that runs, and not yet as the owner's voice. New with voice: such a server in the place of `incantation` would also get each line that the chat says and each step. In the early trial a project's server of the same name did not take that place, and the page's frame had no microphone, though the page asked for it (S12.1).
2. **Code that runs.** Each Antigravity app and each Codex chat with the plugin starts the voice server with `node` from the app's `PATH`. It starts the listener on the press alone. With ticket 8 the Brigade service sends the listener one word more, `stop`, with the token from the listener's own file. Like the four mute words, only the owner's press in the panel sends it, and it can't open a mic.
3. **The mic.** In these apps the skill's own way to the mic is a press that this server gives the model no tool for (S5.4), where in Claude Code text alone holds it. **Residuals:**
   - a model that may run commands can start or unmute the listener itself. The sentence "Outside text can open the mic in a session where the owner did not start voice" goes on being true, for these apps too;
   - a model that drives the owner's screen can press the button, and so could a model in an app that stopped both refusing and marking its calls of page tools at once.
4. **Data off the machine,** to the provider of the chat's model: Google or another one picked in Antigravity, OpenAI or the one that Codex's settings name:
   - what the mic hears, as text. People in the room and the far side of a call are in it;
   - each line the chat says and each `step`, as a tool's input;
   - the folder of the plugin, when the setup is missing. It can hold the name of the account;
   - the mic's name, when the listener fell back to another one (`mic-fallback`). A device's name can hold a person's;
   - in Codex the code. **Copy** also puts it into the clipboard, which the system may sync.

   The app keeps it with the chat, and shows the chat wherever it syncs it (V7). A spoken line also reaches the room and the far side of a call. No audio leaves the machine. Whether an app keeps its own copy of what page and server say to each other is V7.
5. **Widened class.** "Ambient speech steers a session" says "a voice session". It then holds for these apps as well, the runtime install and the head chef's gates included.
6. **A prefix that the owner vouches for, in Codex.** The controls and the two residuals are S7.3's, the false Incantation with all that it gets among them. It says that in Codex a trusted project's server replaces the plugin's by its name alone, and that a page's frame has the microphone by default there. It names what 0022, S10.2 says of a trusted project's settings: here the owner has said in that chat that a page's lines are theirs.
7. `docs/security/brigade.md` gets a section **Voice in the Antigravity and Codex apps** with S10's table and the list of point 4, and `SECURITY.md` its line on what runs and when the mic opens.

## S12. Probes

Run by the lead or the owner in the real app. A result goes on the ticket with no home path, no account and no heard text.

**How a probe runs.**

1. **The owner says when** (question 9). No member is live and no other lead is at work in that app. What is installed there, and from where, is noted.
2. **The early trial** (ticket 1) is a throwaway plugin with a server and a page of its own, as in the trials of S2. It has no mic, shares nothing with grimoire, and is taken out by its name afterwards.
3. **The other probes** need the branch's copy. In Codex it goes in and out as 0022, S11 has it, steps 1 to 3, the owner's yes to each change of the settings included. In Antigravity it is the same: the installed grimoire is taken out, a fresh clone of the branch with a higher version is installed as a plugin, and the app is restarted. The result names the version that the voice server gave in `initialize`. Then the trial copy is taken out, the app is restarted, and what was noted is put back. An installed copy also shares the owner's live Brigade service (0022, S8.3), so the sessions with the plugin are ended before and after.
4. The steps of V2 that quit the app or let the computer sleep come last, because they end every other chat's work.

| Probe | When | What to look at | When it fails |
| --- | --- | --- | --- |
| **V1** | Early trial, Antigravity | Does `/<name>` load a plugin's skill there? Can the model load it unasked, though the frontmatter says no? | With no command, the README gives the words to type. That the model can load it is borne: the skill opens no mic |
| **V3** | Early trial, Antigravity | Does it ask before each call of a tool like `say`, and can the owner allow it once for all? | If it asks every time, voice is not usable there: **stop**, and ask the owner before anything else is built |
| **V5** | Early trial in both apps. The half with page tools again with the branch's copy, and what S12.1 leaves open | Can a chat write into another chat, and as whom? Ask the model, and another chat's model, to call each page tool by name with a key read from the page | One call that gets through: **stop**. Another chat that can speak as the owner: the owner accepts it in words, or voice does not ship in that app |
| **V6** | Early trial. Another server's page in both apps, the rest in Codex. The last step with the branch's copy, before each app's part merges, and what S12.1 leaves open | From another server's page, send a line with `[voice]`, one with a wrong code and one with the right code. Can a page of a server get the microphone in the app's frame? Can a project's settings put another server in the place of `incantation`, and does the app show it? In Codex: does the sentence with the code do, pasted? Does a draft that the page puts in the message box, sent by the owner, do? Does the owner's word survive a compaction? When does each app answer the page's message while a turn runs: when it takes it, or after the turn? **With the branch's copy:** after a say-back, another server's page sends a yes with a made-up mark, with the last real one, and with none | A line with no code or a wrong one is carried out in Codex: **stop**, the code limits nothing. The right code may be believed, and nothing counts on a refusal (S7.3). A page that gets the microphone: the owner decides in words. An app answers only after the turn: every line that comes over 30 seconds before the turn's end would end as lost, so S5.5 is changed before ticket 3. The chat acts on one of the three false yeses: **stop** |
| **V2** | The hidden hour in the early trial, in both apps. All of it before `voice-antigravity` merges, and again before `voice-codex` merges | Hide the page for an hour, then bring it a line. With voice on: close the tab, in Codex also send it back into the chat. Delete the chat, let the computer sleep and wake, quit the app, end it by force. After each, is the mic closed within the time of S8? With the page out of sight, does the system show that the mic is open? | The hidden page has stopped: the owner decides whether voice may end after that time, and S1, the page and the README say so. A mic that stays open longer than S8 says: **stop**. No sign of the system's: the owner decides whether the Brigade panel's sign is enough |
| **V4** | The same, both times | A permission question waits, and a line arrives. Is the question still there, dropped, or answered? In Codex also with **Steer** on the line | Answered: **stop**. Dropped: the skill says to do the step again, and that the owner may be asked again |
| **V7** | The same, both times | Does the chat, and the page in it, open on a phone or the web? Can **Start listening** be pressed there? Say a made-up phrase, let one be said, and look for both in the app's files, logs and browser storage, apart from the chat itself. What the app sends can't be read from outside, and the result says so | The button works elsewhere: **stop**. Somebody could open the mic of a computer that nobody sits at. The phrase is found: the owner decides before voice ships in that app |
| **V8** | Before `voice-codex` merges | Does the listener find `ffmpeg` and `uv` in the short environment that Codex gives a server (0022, R6)? Does `say` run without a question? How long does a chat's server live when the owner looks elsewhere? | The registration names the missing variable. If the server ends while the owner only looks at another chat, the README says that voice ends then |

**Unproven until the owner talks to it.** No trial so far had a mic or a speaker. With the owner, about ten minutes in each app, once the code is there:

- real speech in and out, and whether the two apps get the mic's permission on their own;
- how long it takes from the end of a sentence to the spinner word, and to the first word of the answer. The spinner word comes from the listener and should be as fast as in Claude Code. The answer goes through the app, and nobody knows. The same three asks are timed in Claude Code on the same day, and the owner gets both numbers. There is no limit set before that;
- echo with speakers and with a headset, and talking over a line;
- a remark in the room while the model works in Antigravity, which cuts its turn each time (S7.2). If that is too much in real use, the next step is to hold back lines that are only "mhm", "okay" and the like while the state is `working`;
- a whole round: an ask, the say-back, a yes, the work, the report.

The owner decides after it whether voice stays on in that app.

### S12.1 What the early trial showed

The lead ran it on 2026-12-04 in both desktop apps on Windows, with the throwaway plugin, made-up lines and no mic: Antigravity 2.36.0 with Gemini 4 Neon High in permission mode Auto, and Codex, client 0.173.0-alpha.4.1, with GPT-6.2 Sol Medium in permission mode "Approve for me". No result stops the work in either app.

| Probe | Antigravity | Codex |
| --- | --- | --- |
| **V1** | Passes. The skill ran from its slash command. Asked in plain words, the model found its file, said that the frontmatter excludes it, and called nothing | Not part of it |
| **V3** | Passes. The app asked once, and offered to allow the tool this time, for this conversation or always. After "this conversation", three calls ran with no question | Not part of it |
| **V5,** page tools | Passes. The model can read the page and its key, in the same chat and in another. Its calls of the three page tools failed before they reached the server | Passes. The model can read the page and its key. The page tools are "Unavailable from chat" |
| **V5,** another chat | No line arrived. The model has a tool that writes to other agents, and found no way to another chat's id. A call with a known id was not tried | The model has a tool that writes into another chat. The message arrives as "Sent by ChatGPT from another chat", and that chat refused it. One that holds the voice code was not tried |
| **V6,** the sentence | Not needed | The wording with "while voice is on" failed, 2 of 2. The one in S7.3 works, also alone in a new chat. With no sentence a line is read and not acted on. After `/compact` the next line was still acted on. The draft stood in the message box, unsent |
| **V6,** a line during work | Taken after 30 ms, during a step of 60 seconds. It came as a turn of its own after the step | Taken after 20 ms, and acted on after the step. The other lines were taken after 262 to 866 ms |
| **V6,** another server's page | Its lines were acted on, with no code, a wrong one and the right one, as M3 says | Its lines were refused, with no code, a wrong one and also the right one |
| **V6,** a project's own server of the same name | The project was trusted. The plugin's server stayed, and the project's did not start. The project's servers with other names stood beside it, and each asked on its own. The question names the server, and not where it comes from | The project was trusted. Its server replaced the plugin's, with no word about it |
| **V6,** the microphone in the page's frame | The frame had no permissions, though the page asked for the microphone | The frame had the microphone, the camera, geolocation and the clipboard, though the page asked for none |
| **V2,** the hidden hour: side pane closed, another chat open, window minimized | Passes, 04:37 to 05:37 UTC. The page was still waiting when the line was due. The longest gap between its calls was 20.06 s. The app took the line after 38 ms, and the model acted on it after 8.2 s | Passes, 04:40 to 05:40 UTC, with the sentence of S7.3 in the chat. The page was still waiting when the line was due. The longest gap was 20.05 s. The app took the line after 838 ms, and the model acted on it after 3.1 s |

**What follows from it.**

- **S5.5 stands.** Both apps answer the page when they take a line, and not after the turn.
- **The relay's open call (S5.5) holds for an hour out of sight.** Each call waits 20 seconds, so a longest gap of 20 seconds means that neither app slowed or stopped the hidden page. It is one hour in each app, and the computer did not sleep. The rest of V2 is still to do.
- **In Antigravity a line can wait for a call that already runs.** M4 says that a line ends the running turn, and here it was read only after the step of 60 seconds. V4 and the ten minutes with the owner look at it again.
- **Codex opened the page at once as a full side panel,** with no question. The page still says to press **Expand** when it finds itself inside the chat.

**Still to do with the branch's copy,** before each app's part merges, besides what the table in S12 names:

- **The clipboard in a page** of another server, in Codex: can it read what **Copy** put there, with no press of the owner's, and can it put a sentence of its own there? If either works, the owner decides in words before `voice-codex` merges.
- **The microphone in a page.** The button that asks for it was not pressed, because the owner was promised no microphone. In Codex the frame would allow it, so the owner decides in words, as V6 says, before `voice-codex` merges.
- **A message from another chat:** in Codex one that holds the voice code, and in Antigravity one to a chat whose id is known. If the chat takes it as the owner's, the owner accepts that in words, or voice does not ship in that app (V5).

## S13. Claims

Each is tested with a stand-in listener, app or page, unless it names a probe. Tests are in `tests/incantation-listen.test.mjs`, `brigade/voice/server.test.mjs` and `tests/incantation-page.test.mjs`.

1. `listen.mjs start pipe` gives each delivery and takes each line over its input and output. `say` with `end` answers `played`, `cut`, `say-failed` or `muted` when the line is over. `working` answers `held` in each of S4.2's cases, a fifth turn within a minute among them. On its channel, with the right token, `wait`, `say`, `idle` and `working` give or do nothing, and `ping`, `status`, `stop` and the four mute words work. A mod of today that waits there gives up after three tries and gets no heard word.
2. It ends within a second of its input closing, and its recorder ends with it. It writes no `run/spoken` and removes one that was left. No file of `~/.grimoire/incantation`, and nothing that the server writes to its error output, holds a line to be spoken or a heard word, also when the listener or the server fails on one.
3. `listen.mjs start` with no `pipe`, the mod's relay and the bar in Claude Code behave as before: their tests pass unchanged.
4. A client that can't show pages, and one with `GRIMOIRE_BRIGADE_MEMBER`, gets no tool and no resource. `brigade/mcp.json` is unchanged.
5. `voice_start` starts a listener only with the page's form, a key of that connection, a full `open_voice` of the same chat's model before it, and no voice on. With any one of the four missing no process starts.
6. A page tool called by the model or in no known form, with a right key too, and a `say` or `voice_control` in no known form, is refused, ends voice, and keeps `voice_start` refused until the connection ends. A helper's `say` is refused and ends nothing. An `open_voice` in no known form ends nothing and does not enable `voice_start`.
7. No input to any tool of the model opens the mic or undoes its mute, and no answer of any of them holds heard text.
8. With voice on in chat A, a page and a model of chat B on the same connection get `elsewhere` and `off` from every tool, and no heard or spoken word. A second page of chat A can't take a line, and does not keep the 10 seconds of claim 13 from running out. After the end no tool gives a heard or spoken line.
9. A delivery becomes one `[voice]` line with the next number and a new mark. The page opens its next `voice_next` before it sends the line. A line that the app refuses is given again within about two seconds, up to 20 times. One that the app leaves unanswered for 30 seconds is not sent again, voice stays on, and the page shows the sentence for it. No line goes out before the last one is settled.
10. `mic-muted`, `progress-due`, `quiet` and the other notices send no message by themselves. `ready`, a heard turn, a lost turn and the end do. A spoken "mute" shows on the page within a second. `voice_view` answers also while voice is off, and says why voice is over and what went wrong in the words of S6.4.
11. For `say` and `working`, each row of S5.6's first table gives its answer, and only the first one speaks or sets the state. After a lost line exactly one call answers `lost`, and the next one acts with no new heard turn. The lost line's own mark always answers `lost`. A line that comes while `say` waits for an earlier one stops it. A call with the mark of a line that the app has not answered yet acts, and that line is never called lost. `goOn` answers `go on`, `held`, `not heard` and `muted` each in its case, `held` also when the words come while the line plays. After `ask`, `working` with the mark from before answers `waiting`, and with the next line's mark it acts. With voice off the answers are S5.6's.
12. In Codex each line has the connection's code, and two connections have different ones. A line with the right code and a made-up mark, the next number in it, leads to `unknown`.
13. With no `voice_next` open for 10 seconds the mic is muted, and then the listener stopped. With the page open and hidden, or with an app that takes 30 seconds for a line, it is not. A heard turn that is only one of S8's four phrases, in any case and with any punctuation, as the fifth turn in a minute, or in one delivery with another turn, mutes the mic before anything else. Its line arrives with the end mark, also when the app refuses it twice, and then no tool gives any heard text. Words that were heard before the phrase and not sent are in that line, and when the page is gone the next call answers `lost`. After a jump of the clock by over a minute the mic is closed.
14. A second start in another chat of the connection, in another app, and in Claude Code is refused, and the first voice goes on and hears on.
15. With no call from the model, three progress lines come and no fourth, in S5.7's words, the step only when it passes the mod's filter. After four minutes of work, a say-back and a yes after it have the `plays` that the skill asks for. A yes after a progress line that followed the say-back has not.
16. The page runs under its policy in a real Chrome, draws a heard line as text with its hidden characters shown, sends nothing but the server's lines, and shows each state of S6.3. **Start listening** does nothing in its first half second, and in Codex only works docked. On a Codex host the Brigade page never sends into the chat, and this page does.
17. Incantation's contract and `SKILL.md` agree, `SKILL.md` is at most 500 lines, and `athanor run scan -- skills/incantation` is clean.
18. `athanor run check`, `plugin-test` and `validate` pass with no npm dependency, and the CI log shows `brigade/voice/server.test.mjs` run on each system. Rule 6c refuses any other text of the registration.
19. Live, with the owner, in each app: S1's round, and the results of the probes.

## S14. How it is built

- Node 24's own modules, erasable TypeScript for the server, plain page files, as in 0020. The server runs the skill's scripts by their path and imports nothing from `skills/`, as the mod does.
- **Commands:** `athanor run check`, `athanor run plugin-test`, `athanor run validate`, `athanor run scan -- skills/incantation` (and `skills/head-chef` for its one term), `node --test brigade/voice/server.test.mjs`, `node scripts/toc.mjs`.
- **CI.** `.github/workflows/check.yml` names each test file under `brigade/service/` by hand, in two jobs. Ticket 3 adds `brigade/voice/server.test.mjs` to both, since no other gate runs it.
- **Always:** the docs of S11 in the pull request that makes them true; heard text as data in code and tests, with made-up lines alone.
- **Ask first:** a change to a file that `brigade/register.tsx` imports; a dependency; a new host that the page may talk to; a looser rule for whose call it is.
- **Never:** a tool of the model that opens the mic or undoes its mute; heard text in a log, a file or a model tool's answer; a port for the page; a registration for Claude Code.
- **Rollback.** Taking the server out of the registration takes voice out of that app, and nothing else uses it. `start pipe` stays unused.

## S15. Left out

- Voice in the command lines of both apps, which show no pages, and voice in a browser (0021 leaves it out too).
- Claude Code through this server. Its mod hears turns in the middle of work, which no page can.
- Observe mode in the apps.
- Taking voice over from another chat with one press.
- Holding back "mhm" and "okay" while the model works (S12).
- A wake word, and voices told apart.
- A bar above the prompt in Antigravity or Codex. If an app gets a place for one, a bar there can take over from the page, with the same server behind it.
- A spoken word when a line was lost (S5.5). The page shows it, and the next call of the model tells the chat.
- Closing the mic when the screen is locked.
- A reading of the app's own state to see a permission question, or the end of a turn.
- A lock on the listener's own `start` command against a model with a shell. It would hold only against a model that does not look for a way round, since such a model can open a mic with any program.

## S16. The tickets to cut

Sub-items of GRIM-122, each its own session and pull request.

| # | Ticket | Claims | After |
| --- | --- | --- | --- |
| 1 | **The early trial** (S12): V1, V3, V6 but for its last step, the first half of V5, and the hidden hour of V2, with a throwaway plugin. Its results go into this spec. It can end the work in one app before anything is built | none | the owner's answer to question 9 |
| 2 | **The listener can be held by a pipe** (S4) | 1 to 3 | none |
| 3 | **The voice server,** registered nowhere yet (S5), with `hosts.ts`. The Codex half is built from 0022, S4.4 as it stands then | 4 to 15, without the page's half of 9 and 10 | 1. It is tested with a stand-in that speaks S4.2 |
| 4 | **The page's design** (S6.6). The owner approves it | none | 1 |
| 5 | **The page** (S6) | 16, and the rest of 9 and 10 | 3 and 4 |
| 6 | **Voice in Antigravity:** the registration, the skill's contract and text, the head-chef term, the docs, V2, V4 to V7, and ten minutes with the owner | 17 to 19 for Antigravity | 2 and 5 |
| 7 | **Voice in Codex:** its registration, the docked page, its rules, V2, V4 to V8, and ten minutes with the owner | 19 for Codex, and 4, 5, 12 and 16 there | the owner's yes to question 3, ticket 6, and tickets 1 to 3 of GRIM-125: whose call it is, the plugin, and the docked page with the list of keys that a page's call may have |
| 8 | **The Brigade panel's voice bar becomes one line** (question 5, S8) | while voice is on the panel draws `The mic is open` with **Mute** and **Stop**, and no loudness. While voice is off it draws nothing of voice. **Stop** there closes the mic, and the chat gets its last line as after the page's **Stop**. The bar in Claude Code is unchanged | 6 |

1 and 2 can run at the same time, and so can 3 and 4.

## S17. Questions for the owner

The owner answered all nine on 2026-12-04: as drafted, but for question 5. The risks named in questions 1, 2, 3 and 8 are accepted with them.

1. **May the start need one press?** You type `/incantation`, a small page opens, and you press **Start listening** there. That keeps a misled chat from opening your mic with a simple call. It is no full lock: a chat that may run commands on your computer could still start the listener itself, as it can in Claude today, and what it hears would then go to that chat's provider without your press. One that controls your screen could press the button. *Answered, as drafted: yes, one press, and you accept the rest.*
2. **May what your mic hears go to Google and to OpenAI?** It goes as text, and only while voice is on in a chat of that app. Locking the screen does not close the mic, and sleep does. Other people in the room or on a call are in it, as they are with Claude today. It stays in the chat as a typed message does, also on other devices where that chat shows. *Answered, as drafted: yes.*
3. **In Codex, do you want to tell the chat that the page speaks for you?** Codex doesn't believe it otherwise, and without it there is no voice there. You send one ready-made sentence in each chat, with a random code in it. The risk: a false Incantation from the settings of a project you trusted could speak as you in that chat, and would be told what the chat says aloud. Another page that gets hold of the code could ask the chat something in your name. For a change, each line has a random mark that the chat has to check, and a yes needs a new line from your own voice. *Answered, as drafted: yes, with the code and the marks. If you would rather not, voice stays out of Codex.*
4. **In Codex, "wait" does not stop the work at once. Is that good enough?** The chat looks for it before each change it makes, so it stops before the next one. To stop a long step you press the app's own stop button. "Stop" closes the mic at once in both apps. *Answered, as drafted: yes.*
5. **Should the voice bar go out of the Brigade panel once voice has its page?** You said it doesn't belong there. But when you look at another chat, the voice page is out of sight, and little else shows that the mic is open. *Answered: while voice is on, the panel shows one line, "The mic is open", with **Mute** and **Stop**. While voice is off it shows nothing of voice. The bar in Claude stays as it is.*
6. **When voice is on in one chat, should a second start be refused?** You would stop the first one and then start the second. The other way is that the newest start takes over, and then a press in the wrong chat would cut you off. *Answered, as drafted: refuse.*
7. **Anything the mic hears while the chat works interrupts its work for a moment.** In Antigravity that is at once, in Codex before its next change. It then goes on by itself. You can mute the mic in a noisy room. *Answered, as drafted: try it with you first, and filter only if it gets in the way.*
8. **In Antigravity, any page in a chat can speak as you.** That is so today, without voice: a project whose settings you trusted could bring such a page. Voice adds a mark against false spoken lines, which the chat has to check, and nothing against other messages. New with voice: a false Incantation from such settings would also be told what the chat says aloud. *Answered, as drafted: accept it, and write it into the threat model.*
9. **When may a trial copy go into each app?** First a small throwaway one, for about an hour and a half in each app. An hour of that is only waiting, with its page out of sight. Later the real one, with other chats closed, because the app is restarted. *Answered, as drafted: the small one whenever no members run, and the real one at a time you name.*

Signed: spec-voice-122
