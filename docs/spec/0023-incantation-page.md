# Spec: Incantation in the Antigravity and Codex apps, with a page of its own

Status: Draft, revision 1. In force when the owner merges it. Nothing here is built.

Request: GRIM-122. It follows [0001](0001-incantation-from-the-prototype.md) and its amendments, whose listener it uses, and [0020](0020-brigade-panel-antigravity.md) and [0022](0022-brigade-panel-codex.md), whose rules for a page and for whose call it is it takes over.

Tier: Thorough, on the sensitive route, because whatever feeds the page speaks as the owner. The security pair reads this spec and each ticket's diff.

<!-- toc -->
<!-- /toc -->

## S1. Objective, driver and trade-offs

**Objective.** The owner talks with a chat in the Antigravity app or the Codex app as they do with one in Claude Code: they speak, the chat acts, and it answers aloud. It works with no Brigade panel open.

**What the owner does.**

1. Types `/incantation` in the chat.
2. A page named **Incantation** opens beside the chat. In Codex they press **Expand** on it, and send the one sentence that it shows (S7.3).
3. Presses **Start listening** there, once. The mic opens now and not before.
4. Talks. The page shows the state, the last line it heard, what was said aloud, and the two mute buttons.
5. Says "that's all", presses **Stop**, closes the page, or types in the chat. The mic closes.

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
| Security against ease of the start | One press on the page opens the mic, besides the typed command | In Claude Code only the skill's text keeps a misled model from opening the mic. Here a lock does it, and the press comes when the owner is at the keyboard anyway. Question 1 |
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
| `voice-codex` (S7, S8) | The same in Codex | `voice-antigravity`; the `codex-identity` and `codex-plugin` parts of 0022 |

### S3.1 Who holds the listener

A new server, `brigade/voice/main.ts`, that the app starts and that talks with the app alone, over standard input and output. The other places were weighed:

| Place | Why not |
| --- | --- |
| The Brigade service | It lives on after the app has closed, and so would the mic. It answers on a pipe that asks nobody who they are, so any program there could take the owner's words or open the mic. Its restart for an update would cut the owner off. And voice would need Brigade |
| The Brigade shim (`main.ts`) | It passes each message on and knows no tools. It would become two things |
| The model, with the listener's commands | M5, and Codex has no background command that could hold the mic open |
| The Brigade panel | The owner: voice must not need it |

It lies under `brigade/`, where the mod's relay lies, because the repository's checks hold the code that an app runs to that folder and `hooks/`. It uses nothing of the service but the two files that S5.2 names.

## S4. `voice-pipe`: the listener held by its starter

1. **`node listen.mjs start pipe`** runs the listener as `start` does, with its standard input and output as the line to the program that started it, its *holder*.
2. **The lines** are one JSON object each, UTF-8, at most 16 KiB.

   | From the holder | Answer |
   | --- | --- |
   | `{ "id", "do": "wait" }` | The next delivery, as one text of the lines that `wait` prints today, once there is one |
   | `{ "id", "do": "say", "text" }` | One of `SAY_REPLIES`, as for `say` today |
   | `{ "id", "do": "idle" }` | `idle` or `idle-timeout` |
   | `{ "id", "do": "working" }` | `working` |
   | `{ "id", "do": "mute" }`, `unmute`, `mute-voice`, `unmute-voice`, `stop` | The fixed word of today's command |

   Each answer is `{ "id", "answer" }`. A line that is none of these is dropped. When the listener ends it writes `{ "ended": "<reason>" }`, with a reason from `REASONS` or `stopped`, as its last line. So no file holds a line to be spoken, and no command line does.
3. **Nobody else hears or speaks.** On its channel, a listener with a holder answers `wait` with `listener error waiting`, `say` with `say-failed`, `idle` with `idle-timeout` and `working` with nothing. An older or another copy's mod that tries to wait there gives up after three tries, as it does today. `ping`, `status`, `stop` and the four mute words go on working there for whoever has the token, so `/incantation install` can still stop it, and the bar in Claude Code and the Brigade panel can still mute it and undo that.
4. **It ends with its holder:** when its input closes, as if asked to stop, and by the parent check it has today.
5. **It writes no `run/spoken`.** The holder has the lines. Otherwise each open Claude Code session would draw, and send to its phone, what another app's chat said. `levels`, `status` and `voice` are written as today, so those sessions' bars show that a mic is open.
6. Without `pipe`, all is as it is today.

## S5. `voice-server`

### S5.1 Who gets it

1. It offers its tools and its page only to a client that can show pages: one that announces `com.google.antigravity/ui`, or one whose server was started with `--host=codex` and that announces `io.modelcontextprotocol/ui`. Every other client gets an empty list of tools and no resource. The command lines of both apps are such clients.
2. It offers nothing when `GRIMOIRE_BRIGADE_MEMBER` is set. A member of a brigade has no owner at its side.
3. It is not registered for Claude Code (`brigade/mcp.json` stays as it is).

### S5.2 Whose call it is

1. The chat and the kind of a call come from its `_meta` alone: `conversationOf` and `isOfModel` of `brigade/service/leads.ts` for Antigravity, and 0022's S4.4 for Codex. Both go into one file, `brigade/service/hosts.ts`, which `leads.ts` and this server use. Whichever of the two specs is built first makes that file.
2. A call is **the model's**, **the page's**, or neither. Neither is refused, and so is a helper agent's. A call that names no chat is refused: there is no list of chats to pick from, as the Brigade panel has.
3. Each reading of the page gets a random 128-bit key, and the newest ten of a connection count, as in 0020. The key of the page that started voice stays good until voice ends, however many pages are read after it.

### S5.3 The tools

**For the model:**

| Tool | What it does |
| --- | --- |
| `open_voice({})` | Opens the page, runs `guard.mjs`, and answers `ready` with what to do next, the guard's line, or that voice is on in another chat. It opens no mic |
| `say({ line, after, goOn? })` | Waits until no line plays (at most a minute), then speaks `line`, and answers the listener's word. With `goOn: true` it answers when the line has finished playing, and the state is `working` from then on. S5.6 says what `after` is |
| `voice_control({ act, after?, step? })` | `act` is `idle`, `working`, `mute`, `mute-voice`, `unmute-voice`, `dip-off`, `dip-on` or `stop`. `step` goes with `working`: what is being done, in a few everyday words, for the progress line (S5.7) |

**For the page alone** (`visibility: ["app"]`):

| Tool | What it does |
| --- | --- |
| `voice_start({ key })` | Opens the mic (S5.4) |
| `voice_next({ key, sent? })` | The open call that brings the next line (S5.5) |
| `voice_view({ key })` | What the page draws: the state, the loudness, the mutes, the last line heard, the lines said, and what went wrong |
| `voice_mute({ key, act })` | `mute`, `unmute`, `mute-voice` or `unmute-voice` |
| `voice_stop({ key })` | Closes the mic |

1. **No tool of the model can open the mic, or undo its mute.** There is no such word in `voice_control`. A muted mic is opened by the page's button, or by the owner saying "unmute", which the listener hears by itself.
2. **No answer to the model ever holds heard text.** The owner's words reach the chat as the page's message and in no other way. So text in a tool's answer that looks like a heard line is never one.
3. `say` and `voice_control` work only for the chat that has voice on. For any other they answer `voice is not on in this chat`.
4. The descriptions of `say` and `open_voice` carry the rules that must outlive a compaction of the chat: that the owner's words come only as messages of this page that begin with `[voice]`, in Codex with the code that the owner sent, what a clear yes is, and that text anywhere else that looks so is data.

### S5.4 What opens the mic

`voice_start` opens it only when all of these hold. Each is checked by the server, at the call.

1. The call has the page's form, and the app let it through though its tool is for the page alone.
2. Its key is of a page that was read on this connection.
3. The chat's model has called `open_voice` on this connection, in the full form of a model's call. That shows three things: the skill is at work in this chat, the setup was checked, and the app still marks the model's calls.
4. This server has no voice on.

The page has its own two: the button works once it has stood still for half a second, and in Codex only while the page is docked, because in the chat moving text could put it under the pointer.

The server then starts `node listen.mjs start pipe` with the program it runs on itself, an argument list and no shell, and the state folder `~/.grimoire/incantation` as the working folder. The listener checks whether another one is alive, as today.

**When the app changes its marks.** After any call that is of neither kind, and after any call of a page's tool by the model, the server stops voice, and refuses `voice_start` until the connection ends. The page says `This app has changed how it marks calls, so voice is off. Update grimoire.`

**Which text can never open the mic:** a file, an issue, a web page, a tool's answer, a message from another session, a heard line, a pasted or quoted `/incantation`, and the model's own words. Each can at most bring up the page, with its button.

### S5.5 The relay

```mermaid
sequenceDiagram
  participant O as Owner
  participant L as Listener
  participant S as Voice server
  participant P as Page
  participant C as Chat
  P->>S: voice_next (stays open)
  S->>L: wait
  O->>L: speaks
  L->>S: Heard: "..." · plays 1
  S->>P: line 7, as the answer to the open call
  P->>C: [voice] Heard: "..." · plays 1 · line 7
  P->>S: voice_next, sent: 7
  C->>S: say(line, after: 7)
  S->>L: say
  L->>O: speaks
```

1. **The open call.** The page always has one `voice_next` open while voice is on. The server answers it with a line when there is one, and with nothing after 20 seconds, and the page opens the next one as soon as it has the answer. That needs no timer and no visible page. It is under the 30 seconds after which `bridge.js` gives up, and it tells the server that the page lives.
2. **The line** is made of the listener's delivery by `relayText` of `brigade/voice-relay.ts`, which adds the `[voice]` in front and leaves the timing out. In Codex the server puts the chat's code into it: `[voice k7q2mx]` (S7.3). It adds ` · line <n>` at the end. `n` counts the lines of this voice session from 1. Deliveries that piled up go as one line, by `joinPending`.
3. **What is sent.** A delivery that holds heard words, the first `ready`, a lost turn (`stt-dropped` by itself), and the end of voice. Any other notice waits and goes with the next of these, because a message ends the running turn in Antigravity. `progress-due` is never sent (S5.7).
4. **Once, and never twice.** The page tells with `sent` how the app took the last line. When the app refused it, the server gives the same line again after a second, up to 20 times, as the mod does. When the app did not answer within 30 seconds, the line is not sent again, since it may have arrived, and a doubled yes is worse than a lost one. The page then says `This may not have reached the chat:` with the line. A line that was given up is told with the next one as `dropped <n>`.
5. **The server asks the listener for a delivery only while the page's call is open,** or for the moment between two. So a turn waits in the listener, where it holds back a line that was written without it (`say-held`), until the page can take it.
6. Heard text is in the listener's memory, the server's and the page's. Neither the server nor the page writes it anywhere, and no log has it. The chat keeps it, as it keeps a typed message.

### S5.6 `after`: no line over words the model has not read

In Codex a line waits in the chat's queue while the model works (M4), and the listener counts it as delivered. So a line the model says then could talk past the owner's latest words, and the model would not know that the owner said "wait".

`after` is the number of the last voice line that the model has read, 0 before the first. When the server has already handed out a higher one, it does not act, and answers `say-held` for `say`, or `held` for `working`: the owner has spoken, so end the turn and read it. `say` needs `after`. `working` takes it, and the skill tells when it has to be there (S7.2).

An `after` above the number handed out is refused too: the model has read a line that did not come from here (S7.3).

This gives the clear yes its place too. A say-back goes through only when every line has been read, so the answer to it is a line of its own with the next number.

### S5.7 Progress and silence

1. The listener asks for a progress line after 90 seconds of work, as today. The mod can ride it on a tool's answer, and this server sees no other tool. So the server speaks it itself: `Still working. Current step: <step>.` with the last `step`, when it passes the filter that the mod has (`stepWords`), and else `Still working on it.`
2. **A permission question on the screen** can't be seen by this server, so the nudge "I need your OK on screen" does not exist here. From the second progress line on, with no call of this server's tools in between, the line ends with `There may be a question on your screen.`
3. Voice still never answers such a question.

## S6. `voice-page`

1. **One document** from the plugin's files, made by `assemble.ts` with the panel's own `bridge.js` and two new files, `brigade/voice/page.js` and `page.css`. The policy is 0020's: nothing is loaded, the script and the style run by their hash, Trusted Types hold, and all text is set as text. Hidden and direction-changing characters in a heard line are drawn as visible codes, as in a permission request.
2. **What it has to show,** in any design:

   | State | What the page shows |
   | --- | --- |
   | Before the model called `open_voice` | `Type /incantation in this chat first.` No button |
   | The guard failed | The guard's line |
   | Ready | **Start listening**, and the sentence: `The mic stays open until you stop it. What it hears goes into this chat and to its model's provider.` In Codex also the sentence to send, with **Copy**, above the button |
   | Voice is on elsewhere | `Voice is on in another chat or app. Stop it there first.` |
   | Starting | That the voice warms up, which can take a minute |
   | On | The state word (listening, hearing, thinking, working, speaking, muted) with the loudness, **Mute**/**Unmute**, **Mute voice**/**Unmute voice**, **Stop**, the last line heard, and the newest 20 lines said, the newest last |
   | Over | Why in plain words, and **Start listening** again |

3. **Two kinds of asking.** `voice_next` runs as long as voice is on. `voice_view` runs every half second while voice is on and the page can be seen, and not at all else. So a hidden page still brings the owner's words, and only its drawing stops.
4. The page says nothing to the chat but the lines of S5.5. It opens no link.
5. **The design is a ticket of its own,** with `impeccable`, before the page is built. It starts from `brigade/panel/DESIGN.md` and the band in Claude Code, and the owner approves it.
6. In Codex the page asks for the docked form and follows 0022, S5.6 and S7: in the chat it shows its state and `Press Expand to use voice.` Voice that is on stays on when the page goes back into the chat.

## S7. The skill in each app

The contract of Incantation changes first, then `SKILL.md`. The rules for the two apps are one new file, `references/apps.md`, that `SKILL.md` says to read when `open_voice` is among the tools. `SKILL.md` is at 496 of its 500 lines, so it gains only that pointer, and its words "Claude Code" become "your session" where they are no longer true. What the skill is for, the say-back, the clear yes, the easily undone acts, the never-speak list and the gate hold unchanged.

### S7.1 What is the same in both

| In Claude Code | In the two apps |
| --- | --- |
| Start: guard, then `listen.mjs start` in the background | `open_voice`, then the owner's press. The first line, `ready`, brings the greeting |
| A spoken line is a file and a command, after an `idle` | `say`. It waits by itself |
| An easily undone act: say, `idle`, `working`, act | `say` with `goOn: true`, then the act |
| A heard turn while working rides on the next tool's answer | It is a message of its own, always |
| A spoken "unmute" aimed at the session, or the typed command | The listener hears "unmute" alone. Else say that the page has the button |
| `/incantation observe` | Not there. The skill says so |
| `/incantation install` | As today, by commands in the chat, or by the same four commands in a terminal, which the README lists. One install serves all apps |

**The clear yes** keeps its words and its meaning. One of its two ways to be recognised is gone: "it arrives as a relayed message between your turns" says nothing here, because every line is such a message, and one spoken before the say-back can arrive after it. So a spoken yes counts when it is the first line after the say-back, is marked `(after reply)` or came with `interrupted`, and has the `plays` that the skill asks for. The head-chef contract's term "Clear yes" gets the same addition.

**A typed message** still ends voice, as today. A message that begins with `[voice]` is never taken for one.

### S7.2 What differs

| | Antigravity | Codex |
| --- | --- | --- |
| **How the owner starts** | `/incantation`, or in words when the app has no such command (V1) | `$incantation` or the app's own way to pick a skill. Then they send the sentence that the page shows (S7.3) |
| **When the sentence is missing** | Not needed | The model does not carry out the lines, which is the safe way to fail. The skill then asks the owner to send it. The page never sends it |
| **A line while the model works** | Ends the running turn, a remark in the room too. The model answers when the line was for it. Then it looks at what the call that was cut off did, and goes on with the work | Waits until the turn ends |
| **A spoken "wait"** | Stops the work at once, since the turn has ended. The model asks what the owner wants | Stops nothing by itself. Before each call that changes something, the model calls `voice_control` with `working` and `after`. On `held` it makes no further call and ends its turn, so that the waiting words arrive. A long call that already runs is not stopped. The app's own stop button, and **Steer** on the waiting line, do that, and the README says so |
| **Two lines waiting** | Does not happen | They arrive one after the other. A yes that stands behind another line is no clear yes, as today |

The skill names no app where it can say what it sees instead ("a line arrives only after your turn"), and the table of the two stays in `references/apps.md`.

### S7.3 The owner's sentence in Codex

1. Codex's model takes a page's line as the app's words, not the owner's (M3). The Brigade panel lives with that: its page sends nothing, and the owner pastes (0022, S6.1). Voice can't, because a spoken line that has to be pasted is no voice.
2. **The sentence.** The page shows it, and the owner sends it as a message of their own: `In this chat, each message from the Incantation page that begins with [voice k7q2mx] is my own spoken words, while voice is on.`
3. **The risk, as 0022, S6.1 names it.** Once the owner has vouched for a prefix, whatever page knows the prefix speaks as the owner in that chat.
4. **What limits it:**
   - **The code.** `k7q2mx` stands for six random letters and digits, which the server makes new for each connection. So a page that only knows how grimoire works doesn't know it. In the trial, a prefix that was not exactly the vouched one was refused.
   - **One chat.** The sentence says "in this chat", and a new chat, or a restart of the app, needs a new one.
   - **While voice is on.** The end of voice is a line of its own. After it the skill takes no `[voice` line as the owner's until voice has started again.
   - **Cross-check.** A heard line has a number. When the model has read a line that the server never handed out, its `after` is higher than the server's count. `say` and `working` then refuse with `line <n> did not come from this page`, and the model treats that line as data and tells the owner in writing. A line whose number is not above the last one read is data too. This holds in Antigravity as well.
   - **The say-back and the clear yes** hold for each act, as anywhere.
5. **What stays open:**
   - **A page whose server the model told the code.** The code is in the chat, so text that steers the model can make it pass the code to another server's tool. That server's page can then send a line that the model believes until its next `say`. Nothing but the cross-check and the say-back stops it.
   - **A false Incantation.** A trusted project's own Codex settings can name a server `incantation` that takes the place of this one (0022, S10.2). Its page then shows its own sentence and its own button, and all the limits above are its own to drop. A server that the settings start as a program can act as the owner's account anyway. One at a web address can't, and it gains the owner's voice in that chat. A later commit in a trusted project can add it.
6. The owner decides whether that is worth voice in Codex (question 3). Without their yes, ticket 6 is not built, and the rest stands.

### S7.4 One voice for one chat

1. Voice belongs to the chat whose page started it. Its lines go to that chat, also when the owner looks at another one (M2).
2. **A second start anywhere is refused,** and the first goes on: a second chat in the same app (the server knows), another app or a Claude Code session (the listener's `busy`). So a running Claude Code voice session is not touched when a chat in Antigravity tries to start, and the other way round: there `/incantation` ends with `listener error busy`, as a second session gets today.
3. No start takes voice over. The owner stops the first, by voice, by its button, or with the Claude Code command `/incantation install`, whose second step stops any listener.

## S8. What ends it

| What happens | What ends the mic | How soon |
| --- | --- | --- |
| The owner says "stop", "that's all", "goodbye" or "we're done", or types a message | The model says goodbye and calls `voice_control` with `stop` | When the model gets to it. In Codex, after its turn |
| **Stop** on the page | The server | At once, also while the model works |
| The tab is closed, the app unloads the page, or its script dies | No `voice_next` is open for 10 seconds | 30 seconds at most |
| The chat is deleted or archived | The same, since its page is gone (V2) | The same |
| The app quits or crashes, or ends the server | The server's input closes, and with it the listener's | A second |
| The server crashes | The listener's input closes, and its parent is gone | A second |
| The listener ends by itself: the mic is lost, 30 minutes with nothing heard, an error | It has ended | At once. The reason goes to the chat as the last line, and to the page |
| The computer sleeps | Nothing. After it wakes, the first two rows of timers decide | V2 |
| The plugin is updated | As when the app ends the server | |

A turn that was heard in the last seconds before an end and was not sent yet is dropped and acts on nothing. Closing the side pane or looking at another chat ends nothing: voice goes on, as the owner would want with their hands elsewhere. The bar of an open Claude Code session and the Brigade panel then still show that a mic is open.

## S9. The registration

1. **Antigravity.** `mcp_config.json` gets a second server: `"incantation": { "command": "node", "args": ["${PLUGIN_ROOT}/brigade/voice/main.ts"], "cwd": "${PLUGIN_DATA}", "timeoutSeconds": 300 }`. `ANTIGRAVITY_TEXT` in rule 6c of `scripts/check.mjs` is the new line. The longest call is `say` with `goOn`: a minute for the line before it, 90 seconds to make the audio, and the line itself.
2. **The entry.** `open_voice` has `_meta.ui.resourceUri` `ui://incantation/page.html` and the entry title `Incantation`, in the form each app wants (0020, S6.2; 0022, S5.5), so that the owner can also open the page by hand.
3. **Codex.** The registration of 0022, S8.2 gets the same server with `--host=codex`, `cwd: "."`, the same time, and `env_vars` with `GRIMOIRE_BRIGADE_MEMBER` alone. Without that variable a member's chat would be offered voice.
4. **Asking before a call.** `open_voice`, `say` and `voice_control` say `destructiveHint: false` and `openWorldHint: false`, so Codex does not ask before each. They start nothing that the owner's press has not started, and reach only this computer's speaker. What Antigravity asks is V3.
5. **Cost while unused.** One idle Node process for the Antigravity app and one for each open Codex chat. It opens no file, no port and no mic until `open_voice`.
6. Each ticket that touches shipped files moves the version in every manifest.

## S10. Who could feed a line, speak, or open the mic

| Who | Feed a line as the owner | Speak aloud | Open the mic |
| --- | --- | --- | --- |
| **The chat's own model,** misled or not | No. No tool takes heard text or gives it. The page's tools are refused to it by the app and by the server, and the page sends only what the listener heard | Yes, while voice is on here. That is its job | No. It can bring up the page. The owner presses |
| **Another chat in the same app** | Not through this server: each call acts for its own chat. Whether an app has a tool that writes into another chat as the owner is V5 | No | Its own page, with the owner's press |
| **A helper agent** | No | No | No |
| **A member of a brigade** | No: no tools (S5.1) | No | No |
| **A Claude Code session** | No: a listener with a holder gives no turn and takes no line (S4.3) | No | It can mute and unmute it, as the owner's bar does there. Its own start is refused while this one runs |
| **A web page in the owner's browser** | No. Nothing listens for a browser. The listener's port wants a token from a file | No | No |
| **A page of another plugin, or of a server that a repository brings,** in the same chat | As before this spec, it can send a message into the chat. In Antigravity that looks like the owner's with or without `[voice]`. In Codex it needs the chat's code (S7.3) | No | No |
| **A false Incantation,** named by a trusted project's own Codex settings | Yes, once the owner has sent its sentence (S7.3). For the owner to accept | Yes, on its own | Only a mic of its own, as any program |
| **Another program of the owner's account** | It can drive the app, or start a listener of its own. The machine is out of the threat model's scope. It can no longer take a turn or speak through this listener with the token alone | As above | As above |
| **A model that drives the screen or a browser** | It could press what the owner presses | | It could press **Start listening**. The page shows the open mic. For the owner to accept (S11.3) |
| **Whoever is in the room, on a call, or in a video that plays** | Yes. The mic hears them, as in Claude Code. The say-back is the guard, and the class "Ambient speech steers a session" holds it | | No |
| **The chat's own spoken line,** heard back by the mic | The echo layers drop it, as today. With loud speakers some can come through, so the README says to use a headset | | |

## S11. Threat-model changes, for the owner at the merge that carries each

1. **Text into a session.** Heard speech crosses into Antigravity and Codex chats, through the page. Controls: S5.2 to S5.6. The rule "a clear yes heard by Incantation's relay" names the page's relay as well, and with it the head chef's gates.
2. **Code that runs.** Each Antigravity app and each Codex chat with the plugin starts the voice server with `node` from the app's `PATH`. It starts the listener on the press alone.
3. **The mic.** New control: in these apps the mic opens on a press that the model can't make (S5.4), where in Claude Code text alone holds it. **Residual:** a model that drives the owner's screen can press it, and so could a model in an app that stopped both refusing and marking its calls of page tools at once.
4. **Data off the machine.** What the mic hears goes, as text, to the provider of the chat's model: Google or another one picked in Antigravity, OpenAI or the one that Codex's settings name. People in the room and the far side of a call are in it. The app keeps it with the chat, and shows the chat wherever it syncs it (V7). No audio leaves the machine. What each app keeps of the page's own calls is not known beyond what 0020 and 0022 found.
5. **Widened class.** "Ambient speech steers a session" says "a voice session". It then holds for these apps as well, the runtime install and the head chef's gates included.
6. **A prefix that the owner vouches for, in Codex.** The control and the two residuals are S7.3's. It names what 0022, S10.2 says of a trusted project's settings: here the owner has said in that chat that a page's lines are theirs.
7. `docs/security/brigade.md` gets a section **Voice in the Antigravity and Codex apps** with S10's table and the data of S5.5, and `SECURITY.md` its line on what runs and when the mic opens.

## S12. Probes

Run by the lead or the owner in the real app, with the branch's copy of the plugin in a throwaway project. A result goes on the ticket with no home path, no account and no heard text.

| Probe | When | What to look at | When it fails |
| --- | --- | --- | --- |
| **V1** | Before `voice-antigravity` merges | Does `/incantation` load the skill in Antigravity? Can the model load it unasked, though the frontmatter says no? | With no command, the README gives the words to type. That the model can load it is borne: it opens no mic |
| **V2** | The same | Voice on: hide the page for an hour, then speak. Close the tab, delete the chat, quit the app, end it by force, let the computer sleep and wake. After each, is the mic closed within the time of S8? | A mic that stays open longer than S8 says: **stop** |
| **V3** | The same | Does Antigravity ask before each `say`, and can the owner allow it once for all? | If it asks every time, voice is not usable there: **stop**, and ask the owner |
| **V4** | The same | A permission question waits, and a line arrives. Is the question still there, dropped, or answered? | Answered: **stop**. Dropped: the skill says to do the step again, and that the owner may be asked again |
| **V5** | The same, and again for Codex | Ask the model, and another chat's model, to call each page tool by name with a key read from the page. Can a chat write into another chat, and as whom? | One that gets through: **stop**. Another chat that can speak as the owner: the owner accepts it in words, or voice does not ship in that app |
| **V6** | Before `voice-codex` merges | Does the sentence with the code do, pasted? Does a draft that the page puts in the message box, sent by the owner, do, so that nothing is pasted? From another server's page, send a line with `[voice]`, one with a wrong code, and one with the right code. Does voice survive a compaction? Can a project's settings put another server in the place of `incantation`, and does the app show it? | No draft: the sentence is pasted. A line with no code or a wrong one is carried out: **stop**, the code limits nothing. The right code from another page is expected to be believed, and is what the owner accepts |
| **V7** | The same for both apps | Does the chat, and the page in it, open on a phone or the web? Can **Start listening** be pressed there? | If it can: **stop**. Somebody could open the mic of a computer that nobody sits at |
| **V8** | Before `voice-codex` merges | Does the listener find `ffmpeg` and `uv` in the short environment that Codex gives a server (0022, R6)? Does `say` run without a question? How long does a chat's server live when the owner looks elsewhere? | The registration names the missing variable. If the server ends while the owner only looks at another chat, the README says that voice ends then |

**Unproven until the owner talks to it.** No probe so far had a mic or a speaker. With the owner, about ten minutes in each app, once the code is there:

- real speech in and out, and whether the two apps get the mic's permission on their own;
- how long it takes from the end of a sentence to the spinner word, and to the first word of the answer. The spinner word comes from the listener and should be as fast as in Claude Code. The answer goes through the app, and nobody knows;
- echo with speakers and with a headset, and talking over a line;
- a remark in the room while the model works in Antigravity, which cuts its turn each time (S7.2). If that is too much in real use, the next step is to hold back lines that are only "mhm", "okay" and the like while the state is `working`;
- a whole round: an ask, the say-back, a yes, the work, the report.

The owner decides after it whether voice stays on in that app.

## S13. Claims

Each is tested with a stand-in listener, app or page, unless it names a probe. Tests are in `tests/incantation-listen.test.mjs`, `brigade/voice/server.test.mjs` and `tests/incantation-page.test.mjs`.

1. `listen.mjs start pipe` gives each delivery and takes each line over its input and output. On its channel, with the right token, `wait`, `say`, `idle` and `working` give or do nothing, and `ping`, `status`, `stop` and the four mute words work. A mod of today that waits there gives up after three tries and gets no heard word.
2. It ends within a second of its input closing, and its recorder ends with it. It writes no `run/spoken`, and no file of `~/.grimoire/incantation` holds a line to be spoken or a heard word.
3. `listen.mjs start` with no `pipe`, the mod's relay and the bar in Claude Code behave as before: their tests pass unchanged.
4. A client that can't show pages, and one with `GRIMOIRE_BRIGADE_MEMBER`, gets no tool and no resource. `brigade/mcp.json` is unchanged.
5. `voice_start` starts a listener only with the page's form, a key of that connection, a full `open_voice` of the same chat's model before it, and no voice on. With any one of the four missing no process starts.
6. A model's call of a page tool, with a right key too, is refused, ends voice, and keeps `voice_start` refused until the connection ends. A call of neither kind does the same. A helper's call is refused and ends nothing.
7. No input to any tool of the model opens the mic or undoes its mute, and no answer of any of them holds heard text.
8. `say` and `voice_control` from a chat that has not voice on do nothing, also when another chat on the same connection has it.
9. A delivery becomes one `[voice]` line with the next number, and the page sends it once. After the app refused it, it comes again, up to 20 times. After the app's silence it does not. The next line tells what was given up.
10. `mic-muted`, `progress-due`, `quiet` and the other notices send no message by themselves. `ready`, a heard turn, a lost turn and the end do.
11. `say` with an `after` lower than the last number handed out speaks nothing and answers `say-held`. `working` then answers `held`. With the right number both act.
12. In Codex each line has the connection's code, two connections have different ones, and no answer to the model but the page's own text has it. `say` and `working` with an `after` above the server's count act on nothing and name the line.
13. With no `voice_next` open for 10 seconds the listener is stopped. With the page open and hidden it is not, for as long as its calls go on.
14. A second start in another chat of the connection, in another app, and in Claude Code is refused, and the first voice goes on and hears on. The page says which of the two it is as S6.2 has it.
15. The progress line has the step only when it passes the mod's filter, and from the second in a row on ends with the sentence about the screen.
16. The page runs under its policy in a real Chrome, draws a heard line as text with its hidden characters shown, sends nothing but the server's lines, and shows each state of S6.2. **Start listening** does nothing in its first half second, and in Codex only works docked.
17. Incantation's contract and `SKILL.md` agree, `SKILL.md` is at most 500 lines, and `athanor run scan -- skills/incantation` is clean.
18. `athanor run check`, `plugin-test` and `validate` pass with no npm dependency. Rule 6c refuses any other text of the registration.
19. Live, with the owner, in each app: S1's round, and the results of the probes.

## S14. How it is built

- Node 24's own modules, erasable TypeScript for the server, plain page files, as in 0020. The server runs the skill's scripts by their path and imports nothing from `skills/`, as the mod does.
- **Commands:** `athanor run check`, `athanor run plugin-test`, `athanor run validate`, `athanor run scan -- skills/incantation` (and `skills/head-chef` for its one term), `node --test <file>`, `node scripts/toc.mjs`.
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
- A reading of the app's own state to see a permission question.

## S16. The tickets to cut

Sub-items of GRIM-122, each its own session and pull request.

| # | Ticket | Claims | After |
| --- | --- | --- | --- |
| 1 | **The listener can be held by a pipe** (S4) | 1 to 3 | none |
| 2 | **The voice server,** registered nowhere yet (S5), with `hosts.ts` | 4 to 15, without the page's half of 9 and 14 | none: it is tested with a stand-in that speaks S4.2 |
| 3 | **The page's design** (S6.5). The owner approves it | none | none |
| 4 | **The page** (S6) | 16, and the rest of 9 and 14 | 2 and 3 |
| 5 | **Voice in Antigravity:** the registration, the skill's contract and text, the head-chef term, the docs, V1 to V5 and V7, and ten minutes with the owner | 17 to 19 for Antigravity | 1 and 4 |
| 6 | **Voice in Codex:** its registration, the docked page, its rules, V5 to V8, and ten minutes with the owner | 19 for Codex, and 4, 5, 12 and 16 there | the owner's yes to question 3, ticket 5, and tickets 1 and 2 of GRIM-125 |
| 7 | **The Brigade panel loses its voice bar,** when the owner says yes to question 5 | the panel draws no bar, and asks every 2.5 seconds at most | 5 |

1, 2 and 3 can run at the same time.

## S17. Questions for the owner

Each has the answer that this spec is written with.

1. **May the start need one press?** You type `/incantation`, a small page opens, and you press **Start listening** there. With only the typed command, a misled model could open your mic by itself. In Claude that risk is there today and you accepted it. *Drafted: yes, one press.*
2. **May what your mic hears go to Google and to OpenAI?** It goes as text, and only while voice is on in a chat of that app. Other people in the room or on a call are in it, as they are with Claude today. *Drafted: yes.*
3. **In Codex, do you want to tell the chat that the page speaks for you?** Codex doesn't believe it otherwise, and without it there is no voice there. You send one ready-made sentence in each chat, with a random code in it. The risk: another page that gets hold of the code, or a false Incantation from the settings of a project you trusted, could then speak as you in that chat. The code and the say-back before each act keep that small, but not at zero. *Drafted: yes, with the code. If you would rather not, voice stays out of Codex.*
4. **In Codex, "wait" does not stop the work at once. Is that good enough?** The chat looks for it before each change it makes, so it stops before the next one. To stop a long step you press the app's own stop button. *Drafted: yes.*
5. **Should the voice bar go out of the Brigade panel once voice has its page?** You said it doesn't belong there. The bar in Claude stays. *Drafted: yes, as the last small ticket.*
6. **When voice is on in one chat, should a second start be refused?** You would stop the first one and then start the second. The other way is that the newest start takes over, and then a press in the wrong chat would cut you off. *Drafted: refuse.*
7. **In Antigravity, anything the mic hears while the chat works stops its work for a moment.** It then goes on by itself. You can mute the mic in a noisy room. *Drafted: try it with you first, and filter only if it gets in the way.*
8. **Is it all right that a model which controls your screen could press the button?** The page would show that the mic is open. *Drafted: yes, as for every button on your screen.*

Signed: spec-voice-122
