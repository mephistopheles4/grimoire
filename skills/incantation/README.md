<p align="center">
  <img src="../../docs/brand/incantation-card.svg" width="100%" alt="incantation — a familiar at your shoulder; think out loud together">
</p>

# incantation

**A familiar at your shoulder. Think out loud together.**

A voice pair-programming partner for Claude Code,
[the Antigravity app](#in-the-antigravity-app) and
[the Codex app](#in-the-codex-app). `/incantation` turns a session
into one you talk with: it greets you, speaks short plain turns (one fact at a
time), listens at all times, says any request that changes anything back before it
acts, and speaks unasked only when something needs you. Talk over it at any
time and it stops.

Hearing and speaking run locally on your CPU inside the listener's own
processes (`Parakeet` or `Cohere Transcribe` hears, `Phonon` speaks). No audio leaves your machine and
nothing opens a port to the network, unless you turn on
[Remote](#remote), which lets phones join. What is heard reaches your model's
provider as text. Incantation is a skill of the `grimoire` plugin (`grimoire@mephistopheles4`), whose mod carries each heard turn into
chat, nudges you at permission prompts, and draws the mic band. The
skill is told to start the mic only when you ask with `/incantation`, anywhere
in your message. The mod does not enforce that.

https://github.com/user-attachments/assets/9febe41a-2016-447b-ba3d-5f03ae58da06

## How a turn works

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../docs/brand/incantation-turn-dark.svg">
    <img src="../../docs/brand/incantation-turn-light.svg" width="100%" alt="Talk to the model doing the work. No voice agent in between. Slower to answer, never second-hand. With a voice agent in between: you talk with the voice agent, which answers fast and may guess, and a dashed line joins it to the main model, which does the work. With Incantation: one solid line joins you and the main model, which works and answers. Your voice becomes text on your own computer.">
  </picture>
</p>

<details>
<summary><b>The spec sheets: the parts, and what happens when</b></summary>
<br>
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../docs/brand/incantation-sheet-1-dark.svg">
    <img src="../../docs/brand/incantation-sheet-1-light.svg" width="100%" alt="Sheet 1 of 2, one spoken turn, part by part: a room with you at a desk with a microphone, a computer and a speaker, and someone else on a phone. A line with only words on it leaves the room for the model. The parts list says what each does: Parakeet or Cohere Transcribe turns sound into words, the model says a change back first and waits for your yes if it is hard to undo, Phonon says the reply, phones join over your own network, and up to 3 more chats can join.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../docs/brand/incantation-sheet-2-dark.svg">
    <img src="../../docs/brand/incantation-sheet-2-light.svg" width="100%" alt="Sheet 2 of 2, what happens when. After 1.2 seconds of quiet your turn goes out, or after 3.2 seconds when you sound unfinished. After 2 seconds a short word plays, after 12 seconds of silent work it says what it is doing, and after 30 minutes with nothing heard voice ends. When you talk over a reply, 0.36 seconds of your voice turns it down; then words stop it, and after a cough it goes on.">
  </picture>
</p>
</details>

| When | Duration | Model / stage | Runs on | What it does |
|---|---|---|---|---|
| Startup | `1 s` floor, `<= 60 s` warm-up | Room calibration + model warm-up (`ffmpeg` + local models) | Local CPU | Measures room noise floor, loads models, pre-caches the spinner words that the settings name |
| Before you speak | `0.6 s` (`20 frames`) | Pre-roll buffer | Local CPU | Keeps audio right before speech triggers so your first word is not clipped, also when you go on just as a turn ends |
| While you speak | Every `30 ms` (`120 ms` min, `25–30 s` split) | Echo canceller (`WebRTC AEC3`, `uv`) + Speech detector (`Silero VAD`, `0.6 MB`) + Loudness gate | Local CPU | Strips speaker echo, filters clicks/typing, splits marathon turns cleanly |
| When you pause | `1.2 s` quiet (`0.3–3.0 s`), cue at `2 s` | Wait for silence + spinner word | Local CPU | Speech that resumes in time joins the same turn; the short cue (`"Sparkling."`) plays only once you are done |
| If you sound unfinished | `2.5 s` per hold, from a check at `0.7 s` of quiet (`6x` max) | Finish check (`Smart Turn v3.2`, `9 MB`, `uv`) | Local CPU | Checks the last `8 s` of audio; waits longer if mid-thought, never cuts sooner |
| While the turn waits | Again when more speech joins (`+2.0 s` joiner if no `. ? !` and no finish check) | Speech to text (`Parakeet TDT 0.6b v2`, `660 MB`, or `Cohere Transcribe`, `546 MB`) | Local CPU | Turns audio into words and drops filler/echo fragments |
| Thinking & acting | `12 s` progress check; in Claude Code, an OK nudge at most every `20 s` | Your chat's model, in Claude Code, Codex or Antigravity | The model's provider (text only) | Answers questions aloud, or gives a one-sentence say-back and waits for a clear yes (an easily undone act goes on) |
| Replying aloud | Per line (`3` max queued) | Speak reply (`Phonon`, `113 MB`, `uv`) + `ffplay` | Local CPU | Speaks one short fact and loops speaker audio back to the echo canceller |
| If you talk over the reply | `360 ms` voice (after `1.5 s` grace) | Barge-in detector | Local CPU | Lowers playback `12 dB` at once on every device; when you pause, your words stop it and drop queued replies, while a cough or a lone "mhm" brings it back up over `200 ms` |
| Long silence | `30 min` quiet | Idle auto-stop | Local CPU | Closes the mic automatically (paused while the mic is muted) |

## What a session feels like

```text
You:    What's failing on this branch?
[Sparkling.]
Claude: Two unit tests in the gate module failed on the timeout check. Want the details?
You:    No, fix the timeout check and run the suite again.
[Chasing a spark.]
Claude: So you want me to fix the timeout check in the gate tests and run the suite again. Shall I?
You:    Go ahead.
Claude runs it, then says: Fixed the check and all twelve tests passed.
You:    File an issue to tidy the gate's timeouts later.
Claude: I'll file that as a new issue now.
Claude files it, then says: Filed. Say if you want it closed.
```

The mic band above the prompt shows each line Claude speaks, word for word, and
keeps the newest 20 until voice stops, so you can come back and read what you missed. Claude's
closing message says in plain words what you need. Your own relayed turns already
show as your messages and are not repeated.

- **One fact per turn.** Spoken replies stay short and plain, with no markdown,
  file paths, or IDs read aloud; full details go into chat.
- **Say-back and clear yes.** Any request that runs side-effecting commands,
  commits, pushes, merges, deletes, installs, or changes settings is said back
  in one sentence (naming any cost) and acts only on a clear yes (`"yes"`, `"go
  ahead"`, `"do it"`, `"yeah"`, `"yep"`, with no pull-back words).
- **Easily undone acts go on.** Filing an issue in your own private tracker,
  messaging another of your sessions, or editing or adding a file on your own
  computer (not committed, and not a settings file) or a roster card is said
  back ("I'll file that now") and done in the same turn, with no wait for a yes.
  Say "no" or "wait" while it is being said back to stop it; a quick act like
  filing an issue is usually done by then, so ask for it put back. It waits for
  a yes anyway, for example when the record is public, when it costs anything,
  when Claude could not undo its own edit without touching other work, while the
  voice is muted, or when a rule of yours keeps it for you.
- **Talk over it any time.** The mic stays open while Claude speaks. Talking over
  a reply stops playback immediately and drops any lines queued behind it.
- **It asks for its turn in a lively room.** With someone else's phone in the room, an
  answer that has waited `2 s` on talk says a small word (`"Hey!"`, `"Oh!"`), then
  plays once every mic has been quiet for `0.6 s`. Talk that does not name Wisp does
  not hold it back, and Claude still gets to read it. To hold it, start with "Wisp",
  or say just "wait".
- **Feedback & nudges.** A heard turn gets a short spinner word once you have been
  quiet for `2 s`, so none plays while you only pause; after `12 s` of quiet work the mod says in one short line what Claude is doing
  or just did (`"I'm running the tests."`). A new step is said at the next check; the
  same one again after a minute, then every two minutes, with how long it has run. The
  words come from the short description Claude writes for each command or helper. When
  that holds a path, a number, code or a name the filter catches, or there is none, the
  mod says plain words for the tool instead (`"I'm changing a file."`). For a connected
  service's tool they come from the tool's name (`"I'm updating the comment."`). A name
  can still be spoken when it is in small letters, comes first or is in up to five
  capitals, and so can a secret made only of letters. With the phone of anyone else in the room
  the line never holds a description or a connected service's words. No page lists the
  progress lines, and muting the voice stops them. In a conversation in an added
  language it is a short fixed line in that language, which names no step: at the first check, a minute later, then every
  two minutes. A waiting permission prompt nudges
  `"I need your OK on screen."` at most once every `20 s`. Voice never answers
  permission prompts on screen.

## Commands

| Command or phrase | What it does |
|---|---|
| `/incantation` | Checks setup, warms the local models, greets you, and listens continuously |
| `/incantation install` | Checks Node and `uv`, and opens the voice page on the setup: hearing model, download, mic and voice |
| `/incantation mute` / `unmute` | Mutes or unmutes the mic (or say `"mute"` / `"unmute"` alone aloud); what you said before a mute is still sent, and nothing after it is |
| `/incantation mute-voice` / `unmute-voice` | Silences spoken audio while keeping transcript turns and chat replies active |
| `/incantation dip off` / `dip on` | Stops or starts turning other programs' sound down while Claude speaks (or ask aloud: `"stop turning my music down"`); on at first |
| `/incantation browser` | Opens the Incantation page beside the chat where Claude Desktop has the Browser pane, and else in your browser, also while voice is off ([more](#the-page-in-a-browser)) |
| `/incantation browser` over Claude's Remote Control | Answers with the link that opens the page on your phone, while Remote is on |
| `/incantation browser default` | Opens it in your default browser, and keeps it there |
| `/incantation browser off` / `browser on` | Stops or lets the page open by itself when voice starts, in every chat; on at first |
| `/incantation browser sign-out` | Ends every sign-in that a browser keeps for the page, and closes the open page; also over Claude's Remote Control |
| `"stop"`, `"that's all"`, `"goodbye"`, `"we're done"` | Ends the listener and prints `Stopped listening.` |

## Quick start

1. **Prerequisites.** Install **Node 24 or later**, **ffmpeg** (with
   `ffplay` in the same folder, on your PATH), and [`uv`](https://docs.astral.sh/uv/)
   (required for echo cancellation `WebRTC AEC3`, end-of-turn hold `Smart Turn`,
   and the `Phonon` voice). Grant your terminal or desktop app OS microphone
   permission.
2. **Install.** Install the `grimoire@mephistopheles4` plugin (required for the
   mod that relays `[voice]` messages into chat and draws the mic band), then
   type `/incantation install` in a session. The voice page opens on the setup: pick
   the hearing model, press Install (your yes to the download), then pick your mic and voice. The Voice step also adds
   other languages, each with its size beside its own **Add**.
3. **Start.** Type `/incantation` in any Claude Code session (including a
   brigade lead).

> **Tell people within the mic's reach that it is always listening.** While
> Incantation runs, the mic stays open continuously. Audio stays on your machine,
> but everything transcribed reaches your model provider as chat (and `claude.ai`
> / signed-in devices if Claude's Remote Control is on). A muted mic sends nothing.

## The page in a browser

In Claude Code a page named **Incantation** opens when voice starts and none is open yet. On
Windows and Linux it opens beside the chat where Claude Desktop has the Browser pane. Everywhere
else it opens in your default browser, and the chat tells you so. It shows what the mic band shows: whether the mic is open and what Claude said. A
creature lives under the page and moves with your voice and with Claude's. You can mute and
stop there, and start voice again with **Start listening**.

- **In your browser the page takes over the mic** once your browser lets it, so the browser can remove what your
  speakers play, music included where it can do that. The browser may ask you for the mic the
  first time. If you say no, or close the page, the listener's own mic goes on hearing you. So
  closing the page does not stop the mic. Press **Stop voice**, or say `"that's all"`.
- **To keep the page off the mic,** say no when your browser asks for it, or take the permission
  back in the browser's settings for the page.
- **Start listening** asks the chat that opened the page, or the one that started voice since. On a phone, it asks
  the chat where you typed `/incantation browser` over Claude's Remote Control, if that was later.
  When there is no such chat, or it has closed, it lists the Claude Code chats that are open
  here, and you pick one.
  It starts when that chat is free. If nothing happens, look in the chat.
- **To have voice in one place,** press **Hide** in the mic band while the page is open. The band
  disappears from every chat on this computer, new ones included; a phone still shows it. It comes
  back everywhere when the page closes or voice starts.
- **Open it yourself** with **Open page** in the mic band, or with `/incantation browser`. One
  page works at a time: a new one ends the one before it. In the Browser pane the old tab
  stays until you close it.
- **Beside the chat,** in Claude Desktop's Browser pane, the listener's own mic hears you, as
  Claude Desktop gives the pane no mic. On Windows that mic's sound is cleaned of all that your
  speakers play. On Linux only Claude's own lines are taken out, not your music. On a Mac that
  does not work well enough yet: the mic kept picking up Claude's own lines. So there the page opens
  in your browser unless you choose the pane.
- **To choose,** type `/incantation browser` for the pane or `/incantation browser default` for your
  browser. The choice stays, also for **Open page** and for the page that opens when voice starts.
  The pop-out sign beside the mic's state moves an open page to your browser.
- **As an app,** in Chrome and Edge: press **Install Incantation** on the page in your browser. The
  icon then opens it in a window of its own, with no link. With voice off it lists the Claude Code chats that
  are open here, each with **Start listening**. With voice on it shows what is said in whichever
  chat has voice, and **Remote** can add and remove chats there. Opening it starts nothing and takes no mic.
  When nothing answers, because no chat is open, it says so and goes on by itself once one is.
  - **Sign out** in the app ends its sign-in, and `/incantation browser sign-out` ends every one. To
    sign the app in again, type `/incantation browser default` and press **Keep the app signed in** there.
  - Removing the app from the browser does not end its sign-in. Sign out first.
  - With your browser's sync on, the app's name and address on this computer are saved to that browser account.
    It is offered on your other computers too, where it does nothing.
- **If you don't want it,** type `/incantation browser off`. The button and
  `/incantation browser` go on working.
- **Claude can use it too.** Claude has tools for the Browser pane, so a misled Claude could
  press the buttons there, **Unmute** and **Start listening** included. One that may run
  commands can do the same without the page.

## In the Antigravity app

There a page named **Incantation** opens beside the chat, and it brings your words
into that chat. It needs grimoire installed as a plugin in Antigravity and Node 24 or
later on your PATH. The speech runtime is the same one for every app: one that you
installed from Claude Code is enough, else see [Install in a terminal](#install-in-a-terminal).

1. Type `/incantation` in the chat. Asked in plain words, the model does not start it.
2. Press **Start listening** on the page. The mic opens now and not before. The voice
   can take a minute to warm up.
3. Talk. The app asks before it runs a tool such as `say`: allow it for the conversation
   or always, or each line waits for you. The page shows the state, the last line it
   heard and the newest 20 lines said, with a button each to mute the mic, to mute the
   voice and to stop.
4. To stop, say "that's all", press **Stop voice** or close the page's tab. Each closes the
   mic by itself. You can type while voice is on, and voice stays on.

**Use a headset.** With loud speakers the mic can hear the chat's own lines.

**The mic stays open out of sight.** Closing the side pane, looking at another chat and
locking the screen end nothing. Closing the tab ends voice within half a minute, and
after a sleep the mic closes as the computer wakes. After 30 minutes with nothing heard
voice ends by itself, but talk in the room counts as heard. While the page is out of
sight, these still show that the mic is open: the short word after each remark, the
system's own mic sign, the band in an open Claude Code session, and the line `The mic is open` in an open
Brigade panel, where **Stop** ends voice too.

What else is different there:

- **Anything the mic hears interrupts the work,** a remark in the room too. The model
  then goes on by itself. A call that is already running may finish first. Mute the mic
  in a noisy room.
- **Unmute the mic yourself:** press **Unmute**, or say "unmute" alone while no line
  plays and no phone is heard. The model has no tool for that.
- **Nothing says "I need your OK on screen".** A question of the app's waits silently.
  When nothing comes back from the chat for a while, the progress lines tell you to look
  at the screen.
- **Voice belongs to one chat.** A second start, in any app, is refused until you stop
  the first.
- **What the mic hears goes to the provider of the chat's model,** Google or another one
  that you picked there, as text. So does each line the chat says. The app keeps both with
  the chat, and can show it on your other devices. People in the room and on a call are in
  it. The folder of this skill can go there when the setup is missing, and so can the
  names of your microphones.
- **A page of any other server in the chat can send messages that the model takes as
  yours,** with or without voice. Each heard line has a random mark that the model has to
  check before it changes or says something, which is there to stop a made-up one. Other messages have no
  such check. So be careful which servers and which projects' settings you trust.

The code is the same on Windows, macOS and Linux. Nobody has tried voice in this app on
macOS or Linux.

## In the Codex app

It works as in the Antigravity app, with the same page, the same speech runtime and the same
ways to end it. Only the Brigade panel's **Mute** and **Stop** wait there until that chat has
used Brigade. Those on the Incantation page always work. It needs grimoire installed as a plugin in Codex. The `codex` command line
shows no page, so it has no voice. What is different:

1. **Start.** Type `$incantation` in the chat. When the page stands inside the chat, press
   **Expand** on it.
2. **Send one sentence, once in each chat.** The page shows it, with **Copy**. Codex does not
   take what a page writes as yours, so until you have sent it yourself the chat reads your
   spoken words and does not act on them. It holds a random code. A new chat, or a restart of
   the app, needs a new one.
3. **Press Start listening.** The mic opens now and not before.

- **A spoken "wait" does not stop the work at once.** Your words reach the chat when its turn
  ends. It looks for them before each change it makes, and then stops before the next one. To
  stop a long step, press the app's own stop button. "Stop" closes the mic at once, as
  anywhere. The work you had asked for goes on and is reported in writing.
- **A remark in the room stops the work before its next change,** and the chat then goes on.
  Mute the mic in a noisy room.
- **Whoever has the code can write as you in that chat.** A made-up heard line has no mark that
  the voice server gave out, and the chat has to check that mark before it changes something or
  sends something off your machine, such as a web search. For an answer in words or a look into
  files it has not. So don't give the code to anyone. **Copy** puts it into your clipboard, which
  your system may sync, and which another page in the app may be able to read or replace.
  Before you send the sentence, check that its code is the one on the page. Copying something
  else afterwards clears the clipboard, but not its history or a synced copy.
- **A project can put a false Incantation in the place of this one.** In a folder that you
  trusted in Codex, a server named `incantation` in the project's own `.codex/config.toml`
  takes its place, and Codex doesn't tell you. It shows its own page. Once you have sent its
  sentence it can speak as you in that chat, and it gets what the chat says aloud. Codex gives
  a page's frame the microphone, so it may be able to listen there too. A later commit can add
  one. So look at that file before you use voice in a project that others write to.
- **What the mic hears goes to OpenAI,** or to the provider that your Codex settings name, as
  text, with each line the chat says and the rest that the section above names.

The code is the same on Windows, macOS and Linux. Nobody has tried voice in this app on
macOS or Linux.

## Other chats in the room

You can bring up to three more of your chats into the talk: say "bring the chef in". It needs
[Brigade](../head-chef). The chat that runs voice asks "Bring Chef in?" and waits for
your yes. When the two chats are known to use different providers, it also names the app and who will hear. The new chat then says hello in a voice of its own. All of them follow what is said,
and one answers. With no name, that is the chat that runs voice. Another one answers when you name it at
the start or the end, "Chef, how is the build?", so say its name again for each follow-up. When it
has just asked you something, your next words go to it with no name, and a yes counts for the chat
that asked. With other people in the room, only the first words right after the question go to it with no name. Later than that, say
"Chef, yes". "Wait" stops them all. To send a chat away, say so or press its **Remove**, in the list below or in the mic band.

Or use the list on the page: press the QR button, and under **Chats** you see who is in and
who can join, also while Remote is off. **Add** brings a chat in at once: the press is your yes,
so nothing asks again. A lead you add this way is called Chef and the oracle Oracle. Any other chat, or one
whose name is taken, goes by its voice's name, such as Pippa. Everyone who joined by phone has the same list and the same buttons. In Codex
and Antigravity, adding a chat needs a running Brigade.

A chat that you don't speak to costs nothing until you name it. Then it reads what it missed.

| Chat | Can run the room | Can join | When it gets a turn | How its speaking is allowed |
|---|---|---|---|---|
| Claude Code lead | yes | yes | at once when idle, at its next tool call when working | by its own permission mode |
| Codex app lead | yes | with the Brigade page open and its sentence sent | when its turn ends | Codex asks nothing |
| Antigravity app lead | yes | with the Brigade page open | at once; it can end a running turn | by the app's own setting |
| Claude Code member | yes, from **Start listening** on the page's list of open chats | yes | at once when idle, at its next tool call when working | by the Brigade service |
| Codex member | no | yes | at once when idle, at its next tool call when working | Codex asks nothing |
| Antigravity member | no | yes | at once when idle, at its next tool call when working; before `agy` 1.6.3, only when idle | by the Brigade service |
| A member on an adapter that you named yourself, a cloud session, or a chat that Brigade can't reach | no | no | | |

- **A lead's app may ask before the first spoken line.** A Claude Code lead asks in its own
  chat unless its permission mode lets the `voice_room` tool run. An Antigravity lead asks in
  the app: allow it for the conversation or always, or each line waits for you. Codex asks nothing,
  also when a Codex chat brings another one in.
- **Whoever is in the room hears it.** What is said goes to each joined chat's model provider as
  text, the words of people who joined too. For a Claude Code chat with Claude's Remote Control on, it also goes to
  claude.ai and your signed-in devices. With Antigravity's own Remote Control on, a browser signed
  in to your Google account can read an Antigravity chat. Nobody has checked what the Codex and
  Antigravity apps themselves keep or send of it.
- **What a joined chat says goes further than the room.** It goes to the providers of the chat that runs voice
  and of the other joined chats, and to claude.ai and your signed-in devices when one is a Claude Code chat with Claude's Remote Control
  on. Every joined phone, people near your speakers and the far side of a call hear it. With
  a Claude Code chat running voice, it shows in the band of every open Claude Code session, on a phone
  too. A member's written replies can quote the room, and its lead can read them.
- **Handing over sends your words.** When you ask the chat that runs voice to pass your question on,
  the chat you name gets it, and so does its provider.
- **Whatever this computer's mic hears counts as you** in every chat in the room, the far side
  of a call included, and so do the words of whoever joined by phone.
- **Each chat has a voice of its own:** Everly, Preston, Pippa or Trevor, the one that sounds least like
  those in the room. When no free one is on your computer, the join is refused, and the refusal names the missing voices. Fetch
  one in **Wisp settings** on the computer; a new install has Everly alone. In an added language each chat has the
  voice of that language on the computer that sounds least like the others, and shares yours when there is no other.
- Three joined chats at most. When a chat's link drops, it is out, and you bring it in again.

The code is the same on Windows, macOS and Linux. Nobody has tried a voice room with other chats on macOS
or Linux by hand.

## Remote

**Remote** lets phones join your voice chat from a browser. Press the
QR button on the Incantation page and turn the switch on, or in Claude Code type
`/incantation phone on`. Then scan the QR code of the link at home with a phone on the same Wi-Fi or its VPN, go
past the certificate warning and press **Join**; the names are optional. The same link stands
under the QR code, with **Copy** beside it on a page in a browser. On a Tailscale link, never go past a warning.

**Anyone who joins can do everything you can.** Whoever has the link and can reach
your computer can join while the room is on. They talk to Claude, which can run commands on your
computer, their yes counts as yours, and in Claude Code they steer every lead and member on the Brigade
page. In every app they can bring any chat that can join into the talk, and speak to it as you. The names say who is who, and limit nobody. A joined phone has the same popup as your
own page: it lets others in, removes a phone, renews and erases, and turns the room off.
In a Claude Code chat it starts voice too, and in every app it stops voice for everyone and
changes **Wisp settings**. **Leave the room** takes only that phone out. Setting voice up, or
changing the hearing model, the voice or the mic, stays at the computer.
**Remove** disconnects a phone and changes the link; so does turning the room on.
Everyone who
joins hears the others live and sees what was said, and what they say goes to your
model's provider as text.

**Away from home** there are two ways. With Tailscale on the computer and the phone, press **Use away from home** in
the popup: there is no router to set up and no certificate warning, and one link works at home and away. The home link stays, behind **Someone here without Tailscale?**
[Brigade on your phone, away from home](../../docs/phone-away-from-home.md) has the steps, what it makes public and how to stop. It has been tried once, from Windows with an Android phone. The other way
is a VPN into your home network, if you have one.

In Claude Code, `/incantation phone on` also works over Claude's Remote Control, so you can
open the room from your phone when you are away from the computer. Be on your home
network or its VPN to reach it, or have Tailscale on for the Tailscale link. Its reply and `/incantation phone link` give the link
that joins. The link is then in the chat, so claude.ai and your model's provider get it.
`/incantation browser` gives the same link once Remote is on, and **Start listening** on
the phone then starts voice in that chat.

This table is for the link at home. The Tailscale link is built to work the same on all three systems: in Claude Code it comes back after a
restart, its phones stay joined, and it opens nothing on the network you are on.

| | Windows | macOS and Linux |
|---|---|---|
| Where the room opens | on a network that Windows marks as Private | on the network you turned it on for, and no other |
| When you change networks | it stops on one that is not marked Private | it stops, and goes on when you are back on the first one |
| After a restart or an update of Grimoire | in Claude Code the switch stays as you left it | it is off until you turn it on |
| After the room was off | each phone that joined comes back, for up to 90 days unused | each phone joins again, unless it joined by [a name of your own](#a-name-of-your-own) |
| The certificate warning on a phone, without [a name of your own](#a-name-of-your-own) | about once a week | after each time you turn it on |

macOS and Linux don't mark a network as private, so Grimoire can't refuse a
café's Wi-Fi there. Turn it on only on a network you trust. On one that gives out
public addresses, or through a router that forwards the port, people on the internet
can reach the join page too. They still need the join code.

**Remote is experimental on macOS and Linux.** It has been tried with a real
phone on Windows only; on macOS and Linux only automated tests have run. If you try
it there, a report is welcome as a
[GitHub issue](https://github.com/mephistopheles4/grimoire/issues). Leave out the
address and the link.

**Keep talking while you use another app.** On the phone's page open **Wisp settings** and press **Float Wisp**. Wisp then stands in a small
window over your other apps, shows whether it listens, thinks or speaks, and goes on hearing you. Close the window, mute, or
press **Leave the room** to end that. It stops when the phone is locked. When the phone cuts the mic off, the computer
stops counting that phone as listening. It hears you again at the next sound, or once you are back on the page, which says
what to do if the mic does not open.

The button shows only while the phone holds the mic, in a browser that can float a window, such as Chrome on
Android. On an iPhone it has not been tried.

**Keep it on your home screen.** There are two icons, **Incantation** for the voice page and **Brigade** for
the Brigade page, and a phone can have both. Open the page on the phone (**Open Brigade** and
**Open Voice** lead from one to the other) and choose **Add to Home screen** in the browser's menu. The icon opens that page. It holds no join code, so
nobody joins with it alone.

- **Android** has not been tried with this certificate. The icon should open in a browser tab, with the certificate
  warning as often as in the table above.
- **iPhone** has not been tried either. Safari may open the icon as an app that keeps its own sign-in: **Join
  on this phone** then comes up there once, and takes the code that the computer shows. If the app shows an empty page, add
  the icon again with **Open as Web App** turned off.
- **If the browser says that it can't reach the page,** the room is off, the computer is off or asleep, or
  your phone is not on the home network or its VPN. For an icon added over Tailscale, turn Tailscale on on the phone.
- **When the computer gets a new address,** the icons added at home lead nowhere. An icon added over Tailscale does when the computer's Tailscale
  name changes. Join again and add new ones.
- **If you installed Brigade before Incantation had an icon,** Chrome on Android says on the voice page that
  the app is already installed. Remove Brigade from the phone, but keep the site's data if the phone asks, so that the phone
  stays joined. Then install both. On an iPhone, add Incantation beside Brigade.
- **In Codex and Antigravity,** when their voice holds the room, the Brigade icon opens a page that says so, with a
  link to Voice.

To have them as apps with no certificate warning, use [Tailscale](../../docs/phone-away-from-home.md) or give the room [a name of your own](#a-name-of-your-own).

### A name of your own

This is optional. With a domain you own, the phone opens Brigade and Incantation at a name such as
`brigade.example.com`, with no certificate warning, and the browser can install each as an app. You bring the domain,
the certificate and, for use away from home, a VPN into your home network. Brigade reads two files and
knows nothing of your VPN. Set it up once:

1. **Fix the computer's address.** In your router, give this computer a fixed address.
2. **Point the name at it.** At your DNS provider, add an `A` record from the name to that address, such as `192.168.1.23`.
   At Cloudflare set it to **DNS only**, not proxied. Use a name that serves nothing else.
3. **Get the certificate** with a tool of your choice that proves the name through DNS and
   renews by itself. [lego](https://go-acme.github.io/lego/) runs on Windows, macOS and Linux and knows many DNS
   providers. On Windows [simple-acme](https://simple-acme.com/) is another choice: it makes its own
   scheduled task and writes PEM files; take `<name>-chain.pem` and `<name>-key.pem`.
4. **Tell Brigade.** Add `phoneName` to `settings.json` in `~/.grimoire/brigade-service`, with the full paths of the two files. Write Windows
   paths with `/`, since a single `\` makes the whole file unreadable:

   ```json
   {
     "phoneName": {
       "name": "brigade.example.com",
       "certificate": "C:/Program Files/lego/data/certificates/brigade.example.com.crt",
       "key": "C:/Program Files/lego/data/certificates/brigade.example.com.key"
     }
   }
   ```

Within a minute, with nothing restarted, the QR code and the link take the name. No certificate warning should come; if one
does, don't go past it. Join with the link, add each icon again from
its page, and remove the phone's old row, which says **by address**, and any row you don't know. A phone joins once for each way, since the name is a
new place to its browser. From then on it stays joined on every system, also when the room was off or Grimoire restarted, until you press
**Remove** or it goes unused for 90 days. On macOS and Linux you still turn the room on again after a restart, unless you use
[Tailscale](../../docs/phone-away-from-home.md): then a room that was on in Claude Code comes back by itself, over Tailscale alone.

**What it costs you.**

- Whoever controls your domain can pose as Brigade, with no warning on the phone, and then do what you can. That is
  anyone in your DNS provider's or registrar's account, with your DNS token, or who buys the domain after it lapses. **A private address and a VPN do not protect
  you against somebody who takes over your domain: your own phone would open their page and carry their commands to
  your computer.** Turn on two-step sign-in at both, and let the domain renew by itself.
- **If you lose the domain or the token,** first delete the token at your DNS provider, change that account's password and
  take out records you don't know. Then turn the room off, remove every phone and set a **new** name. Take it in another
  domain if you lost the domain, or if the token could change all of it. The old name stays unsafe, also after you get it back.
- The name is public for good. Every certificate goes into public logs, and the DNS record shows the
  computer's private address. Neither lets anybody in. A wildcard certificate (`*.example.com`) keeps the name out of the logs, but every machine that
  holds its key can pose as Brigade.
- Brigade asks this computer's DNS server for the name. The join link carries the name to your model's provider and
  claude.ai when it stands in the chat, and Chrome probably sends it to Google to build the app.
- For 90 days after a visit, the phone's browser refuses the name when its certificate is not valid.

**Keep the DNS token small.** At Cloudflare, make a token for the one zone, with **Zone / Zone / Read** and **Zone / DNS / Edit**. It
can still change every record of that domain. To narrow it, add a `CNAME` from `_acme-challenge.brigade.example.com` to a
name in a small zone that serves nothing else, and give the token that zone alone; lego follows it. Let only the
daily job read the token, and only your own account the certificate's key beside it.

If you use Cloudflare's `cf` tool, [lego can prove the name through it](../../docs/phone-room-name.md#with-cloudflares-cf-without-a-token), with no token.

[A daily job for lego](../../docs/phone-room-name.md) has the commands for each system.

**If you lose a phone,** press **Remove** in its row and in any row you don't know, since whoever holds it can let other
devices in, or **Erase** to remove them all. Turning the room off ends none of them.

**When something is wrong,** the popup says so, and in Claude Code so do the replies to the `/incantation phone` commands, each with the next step:
a certificate that ends soon and was not renewed, one that has ended or cannot be used, a renewal that failed, a wrong entry, a
name that does not lead to this computer. Some routers drop public names that lead to a private address;
let the name through your router's rebind protection. A certificate that ends soon, has ended or cannot be used, or was not renewed, also
stands at the top of the Brigade page while Brigade holds the room. When the voice of Codex or Antigravity holds it, look in the popup there.

- **If the certificate ends,** the app on the phone does not open, and the link goes back to the address. Run your tool. The app opens again within a
  minute, still joined.
- **To stop using the name,** take `phoneName` out of the settings. **Erase** leaves your files and that entry alone.

### If no phone can connect

Look at the computer's firewall. Grimoire changes no
firewall.

- **Windows** asks about Node the first time. Allow it on Private networks only.
- **macOS** asks whether `node` may accept incoming connections, when its
  firewall is on. Allowing it covers every Node program, on every network, also
  while Remote is off. To take that back, open System Settings, Network,
  Firewall, Options, select `node` and press the minus button.
- **Linux** asks nothing. If your firewall blocks the phone, open TCP port 47613
  in it, only for the addresses of your home network, such as `192.168.1.0/24`, and
  of its VPN if you use one. Close it again when you no longer use this. The port
  is `phonePort` in the Brigade service's settings.

## Install in a terminal

When the setup is missing, the chat names the folder that this README is in. Install the
programs of [Quick start](#quick-start), step 1, and run these four commands in that
folder, in order. The first one downloads about 1 GB. To see the parts, the sizes and the
hosts before that, run `node scripts/setup.mjs runtime plan`.

```bash
node scripts/setup.mjs runtime install
node scripts/setup.mjs devices
node scripts/setup.mjs profiles
node scripts/setup.mjs choose <number> <stamp> <voice id>
```

The second one prints a stamp and your microphones by number, and the third one the
voices. Put your picks into the fourth. Then type `/incantation` in the chat. To change
the microphone later, run the second and the fourth again.

To hear with Cohere Transcribe 2.0 nano in place of Parakeet, add `cohere` to the first
command and to the fourth: `runtime install cohere` and `choose <number> <stamp> <voice id> cohere`.
It understands 14 languages and finds which one each turn was spoken in. Wisp answers in
English, or in the language you speak when you have added it: French, German, Spanish,
Portuguese, Italian or Dutch (`setup.mjs runtime add french`). `choose … parakeet`
goes back to Parakeet; run it before you install an older grimoire, which does not read
the choice.

## Reference & privacy

<details>
<summary><strong>Platforms &amp; OS differences</strong></summary>

| Platform | What you get | Status |
|---|---|---|
| Windows 11 | the whole runtime, with `uv` for the Python layer | Tested with a real mic and a headset: the owner's trial. |
| Linux x64 and Linux on ARM (64-bit) | the whole runtime, with `uv` for the Python layer, which needs glibc 2.28 or later (the onnxruntime and livekit wheels are `manylinux_2_28`) | On Linux x64, installed, verified and each part started once by CI, on a pull request that changes the runtime; no real-mic run. Linux on ARM is not tested in CI. |
| macOS 14 or later, Apple Silicon | the whole runtime, with `uv` for the Python layer | The same CI run, and a Phonon run on an Apple Silicon Mac; no real-mic run. |
| macOS 13 or later, Intel | the whole runtime, with `uv` for the Python layer. Intel Macs run an older onnxruntime, 1.23.2, because later releases publish no Intel Mac wheel; elsewhere it is 1.32.0. 1.23.2 gets no upstream security fixes, and is safe here only because every model it loads is pinned by hash | Not tested in CI; no real-mic run. |
| macOS 13 on Apple Silicon, macOS 12 on Intel | unsupported: onnxruntime's wheel needs macOS 14 on Apple Silicon and macOS 13 on Intel, and `setup.mjs runtime plan` says so | |
| Windows on ARM | unsupported: `sherpa-onnx-node` 1.13.8 publishes no Windows on ARM build, and the plan says so | |
| Any other platform | unsupported: the plan names the platform and stops | |

The runtime is CPU only, on every machine. The code is the same everywhere;
these places differ by platform:

| Place | Windows | macOS and Linux |
|---|---|---|
| Capture input and device list | `dshow` | `avfoundation`, `pulse` or `alsa` |
| Finding ffmpeg | fully qualified drive folders on PATH | absolute PATH entries |
| Who can read `~/.grimoire/incantation` | your profile folder's default access | your account's default file modes; the installer still sets its own folders to 700 |
| The OS mic permission | Settings, Privacy, Microphone, "Let desktop apps access your microphone" | macOS: give the terminal or app that runs Claude Code Microphone access; Linux: none beyond the sound server |

- **Other sound goes down while a line plays.** On Windows and Linux each
  program's own level goes down. A Mac has no level per program, so the volume of
  the outputs goes down and the spoken line is made louder by the same amount.
  Tried for real on Windows with a silent test program, and on GitHub's runners on
  Linux (PulseAudio) and macOS. Nobody has tried it on a real Mac or a real Linux
  desktop.
- **What stays loud.** In these cases other sound is not turned down:
  - Windows, with a mixer program (such as Wave Link) as the default output: a
    program that plays straight to the hardware and also has a microphone open,
    as a call does, or that plays on a software output too. It can't be told from
    the mixer.
  - Windows: a program that takes the output for itself (exclusive mode).
  - Linux: a program that records what the speakers play, such as a screen
    recorder. With plain ALSA, or PulseAudio's tools older than version 15,
    nothing is turned down, and Claude says so once.
  - macOS: a screen, an HDMI output or a sound card with no volume of its own. When
    one is the default output, nothing is turned down, and Claude says so once. With a
    software output as the default, the sound on any other output stays as it is.

  If the voice goes down too, your mixer was not recognised: type
  `/incantation dip off`.
- **Finding `ffmpeg` and `uv`.** Neither is ever resolved from a relative PATH
  entry or the working folder. Who owns the file is not checked. Each start
  finds `ffmpeg` again, so an update that moves it needs no new setup.
- **OS mic permission off.** With permission off, the mic gives only silence and
  the listener stops after `3 s` with `listener error mic`.
- **A Bluetooth headset on macOS.** The headset's own mic works as the input,
  and replies play in the headset. While its mic is open, macOS puts the headset
  in call-quality audio, so replies sound thinner than music does. If you want
  full-quality playback in the headset, pick the Mac's own mic as the input
  instead.

</details>

<details>
<summary><strong>Runtime downloads, licences &amp; verification</strong></summary>

Incantation declares no dependency in the repository. `/incantation install`
runs `setup.mjs runtime plan` (which requires `uv` on PATH) to list all six
parts, whether each is already installed, its download size, whether `uv` was
found, total size, peak disk use (download plus unpacked), time at 10 MB/s, and
every host it will contact, and downloads only on your clear yes.

`setup.mjs runtime install` runs as a background command printing one line per
file and one result per part (`ok`, `skipped <why>`, `failed <file>`), and
refuses to start without `uv`, on an unsupported platform, or when free space on
your home drive is short. `setup.mjs runtime verify` re-hashes every installed
file; at each start the guard checks that all six parts are present at their
pinned sizes. The runtime lives under `~/.grimoire/incantation/runtime/` and
nowhere else.

| Part | About | Licence |
|---|---|---|
| The addon: `sherpa-onnx-node` 1.13.8 and its platform package, CPU build | 30 MB order | Apache-2.0 |
| Hearing: Parakeet TDT 0.6b v2, int8 | 660 MB | CC-BY-4.0, see below |
| Hearing, when chosen in place of Parakeet: Cohere Transcribe 2.0 nano, q4 ONNX | 546 MB | Apache-2.0 |
| The speech detector: Silero VAD | 0.6 MB | MIT |
| The Python layer, one venv from `uv` (CPython 3.12): `livekit`, `onnxruntime`, `numpy`, `ptts` and their dependencies | 190 MB | Apache-2.0, MIT, BSD |
| End of turn: Smart Turn v3.2 (CPU) | 9 MB | BSD-2-Clause |
| Phonon's English model, `phonon-31m-en`, loaded by `ptts`, with its 37 English voices: Everly, the default, and 36 more, 256 KB each, which an install or a voice's own Play fetches | 113 MB | Apache-2.0 |

**Other languages, only if you add them.** Wisp can speak `french`, `german`, `spanish`,
`portuguese`, `italian` and `dutch`. `setup.mjs runtime plan french` shows what one
costs, `setup.mjs runtime add french` fetches it, and `setup.mjs runtime remove
french` deletes it. A language needs the six parts above, and voice off. It sits in
`runtime/pocket/`, apart from them. The first one takes about 1.1 GB on macOS, 1.2 GB on
Windows and 1.5 GB on Linux: most of that is a Python layer that every added
language shares: it comes with the first and goes with the last. With Cohere
hearing, Wisp then answers a turn in that language
in it. A language loads at your first turn in it, which takes a few seconds and
about 1.2 GB of memory, until voice stops.
`english` adds Pocket TTS's own English in the same way, with four voices: Alba, Fantine, Caro
Davy and Michael. It needs no Cohere. Pick one under **English by Pocket TTS** in the setup
page's Voice step, and it speaks in place of your Phonon voice, from the greeting on, which
comes about 3 seconds later for it. Phonon speaks when that voice is not there within 10 seconds, until it
is, and whenever it can't speak. Other chats in the voice room keep their Phonon voices.
No speaker of German, Spanish, Portuguese, Italian or Dutch has checked its words yet;
a computer checked that its numbers are heard right.
`runtime install` never fetches a language; it says when one must be added again.
`runtime verify` checks its model and voices by hash, and the Python layer by size.

| Part | About | Licence |
|---|---|---|
| The Python layer they share: `torch` (the build for processors), `pocket-tts`, `unicode-rbnf`, `py3langid` and their dependencies | 180 MB on macOS, 208 MB on Windows, 303 MB on Linux, 255 MB on Linux for ARM | BSD, MIT, Apache-2.0 and similar |
| Pocket TTS, one small model for each language | 219 MB each | CC-BY-4.0, see below |
| The voice each language comes with: Estelle (French), Juergen (German), Lola (Spanish and Portuguese), Giovanni (Italian), Daan (Dutch), Alba (English) | 4 to 8 MB each | CC0 or CC-BY-4.0, see below |
| More voices, in any of them: Estelle, Fantine, Caro Davy, Marius and Michael (English has Fantine, Caro Davy and Michael), each fetched when you press its **Play** in the setup page's Voice step | 5 to 8 MB each | CC0 or CC-BY-4.0, see below |

The Portuguese is Brazilian. It comes with Lola, a Spanish voice: we found no Portuguese one we may use yet.

An Intel Mac cannot have an added language: PyTorch no longer publishes a build for it.

**Attribution.** The hearing model is NVIDIA's Parakeet TDT 0.6b v2, licensed
[CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/), here as the int8 ONNX
conversion the sherpa-onnx project publishes. It is not changed beyond that.
Cohere Transcribe 2.0 nano is Cohere's, licensed Apache-2.0, here as the q4 ONNX
conversion that onnx-community publishes, unchanged.
[Pocket TTS](https://huggingface.co/kyutai/pocket-tts-without-voice-cloning) by
Kyutai, [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/), unchanged.
The voice Alba: recorded by Alba MacKenna and turned into a voice file by Kyutai,
[CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/).
The voices Fantine and Michael: made by Kyutai from the
[CSTR VCTK Corpus](https://datashare.ed.ac.uk/handle/10283/3443) (version 0.92)
by Junichi Yamagishi, Christophe Veaux and Kirsten MacDonald, University of
Edinburgh, 2019, [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/); the
recordings were cleaned and turned into voice files. The Dutch voice Daan: made by
Kyutai from [CML-TTS](https://www.openslr.org/146/) by Frederico S. Oliveira, Edresson
Casanova, Arnaldo Cândido Júnior, Anderson S. Soares and Arlindo R. Galvão Filho, 2023,
[CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/); the recording was cut and
turned into a voice file. Estelle (Kyutai), Caro Davy (Voice-Zero, from LibriVox),
Marius (Unmute Voice Donation Project), and Juergen, Lola and Giovanni (Mozilla Common
Voice) are
[CC0](https://creativecommons.org/publicdomain/zero/1.0/).

**Where it comes from.** Downloads come from `huggingface.co` and its CDN,
`registry.npmjs.org`, `github.com` and its release hosts
(`release-assets.githubusercontent.com`, `objects.githubusercontent.com`), and,
for the Python layers, `pypi.org` and `files.pythonhosted.org`; an added language on Linux
also takes one file, PyTorch, from `download-r2.pytorch.org`; `uv` also fetches
its own CPython from Astral's mirror (`releases.astral.sh`) or GitHub and checks
it. Sources and redirect hosts are fixed in code and no proxy variable is read.
Every file has a size and sha256 in `scripts/runtime/pins.mjs` or in its
language's file in `scripts/languages/`, and is checked
before it is kept, loaded, or run; archives are checked whole before opening
and unpacked with no links or escapes; Python packages install by hash only with
no build step. Two pins are trust on first use, taken from the files the owner
ran rather than a published hash: Silero VAD and the Hugging Face files not in
LFS. The downloader sends no cookie, token, or Authorization header. A program on
your account that changes a file after install is the machine's own business, as
with ffmpeg. The ONNX runtime inside the addon sends Microsoft usage telemetry on
Windows (TraceLogging); nothing here turns it off.

</details>

<details>
<summary><strong>Player, echo layers, long turns &amp; say-back rules</strong></summary>

- **Player for replies (`ffplay` and fallbacks).** Nothing is registered in
  Claude Code. The listener synthesizes each reply locally with Phonon (through
  the runtime's Python worker) and plays it itself so it knows when playback starts
  and ends and can kill it on barge-in. The primary player is one `ffplay` started
  once the mic is open and kept while the output stays the same, fed silence
  between lines so speaker delay stays constant for AEC3. When you pick another
  output, a line already playing finishes where it is, and the next one plays on
  the new output. When the output is lost during a line, that line is reported as
  failed and the next one plays where the sound now goes. On macOS the switch is
  noticed by a small worker in the runtime's Python, and without it a switch is
  not followed while the old output goes on working. `ffplay` is resolved
  only beside the `ffmpeg` in use, never by searching PATH. Without `ffplay`,
  the listener falls back to `afplay` (macOS), `paplay`/`aplay` (Linux), or
  Windows PowerShell's sound player, writing one private temporary file for the
  duration of the reply and deleting it when done. With none available, the
  first line fails with `say-no-player`: install an ffmpeg build that includes
  `ffplay` and run `/incantation install` again. Players run with no shell and
  receive audio only. The session hands each line to the listener in a small
  file under `~/.grimoire/incantation/observe/`, read once and deleted, never via
  a command line.
- **The dip.** While a line plays, all other sound goes down by 6 dB, heard as
  about a third quieter (the exceptions are under "What stays loud", in Platforms), and comes back `0.6 s` after. Lines said back to back
  keep it down. The short spinner word changes nothing. A volume you move during a
  line stays where you put it. A small worker in the runtime's Python writes each
  level to `~/.grimoire/incantation/run/dip.json` before it changes it, and puts
  it back when the line ends or is cut, when voice stops, when the listener dies,
  or at the next start. `dipDb` in `skills/incantation/scripts/gate.mjs` is how
  much.
- **If your mic is gone.** The listener finds your saved mic by keyed id digest,
  then keyed name digest. If neither is present, it opens the first input that
  is not a loopback device (skipping names looking like a loopback or
  `"monitor of"`, tested on Windows only) and names it in the greeting. With only
  loopback devices, it stops with `listener error device`.
- **Hearing through the mod.** The listener holds one `wait`, and grimoire's mod
  holds it for the session: each heard turn arrives as a `[voice]` message,
  between your turns as a user-role prompt, or while working on the next tool
  result ending `(heard while you worked)`. The session never runs `listen.mjs
  wait` itself. Without the mod, no waiter connects within `60 s` of `ready` and
  the listener stops with `listener error relay`. The mod refuses one
  start: that of a press on **Start listening** which was taken back meanwhile. Any other command in the session's main conversation that begins with
  `node <skill base>/scripts/listen.mjs start` binds that session, unless another listener is alive or starting, no home folder is found, or the call
  comes back refused or failed. A subagent's start binds nothing, and in a session
  that is not bound the mod spawns nothing. A start with other shell text
  in front of it does not bind, so it ends with `listener error relay` too. A
  second session gets `listener error busy`.
- **After `/reload-plugins`.** Voice goes on in the same chat, with nothing to
  type. After an update the listener that runs is still the older version, and the
  new mod goes on with it; stop and start voice to get the new one. If the
  listener ended meanwhile, the chat says so in one line.
- **Held by another program.** `listen.mjs start pipe` runs the same listener for
  the program that starts it. The voice server, which the Antigravity and the Codex app run, does
  that. The program that starts it alone hears and
  speaks, over the listener's own input and output, so no file and no command line
  holds the text of what is heard or said, but the turn trace while Debug mode is on
  (without `ffplay`, a line's audio is in a file while it plays, as above). When it closes the input or ends, the mic
  closes. A spoken "unmute" is not taken while a line plays or in the second and a half after it,
  so that program's own lines can't open a muted mic, nor while a phone is heard or in the second after it. Others on this machine can still mute, unmute and stop the listener, and an
  open Claude Code session's band shows that a mic is open, but not what is said.
- **Use a headset & echo layers.** A mic near speakers picks up the session's
  voice, and sound from other programs (browsers, calls, media) can still be
  heard as speech. While the page in a browser holds the mic, the browser removes the echo. With no
  page, or one the browser gives no mic, the listener's own echo stack runs together:
  WebRTC AEC3 (from `uv`) subtracting speaker playback from the mic; a Windows
  loopback reference of everything the default speaker plays, which follows a
  change of output; the steady `ffplay` stream (each change of output costs the
  canceller one new search for the delay, so the first line after it may be
  heard by the mic and cut itself off); Silero VAD (`0.6 MB`) so typing or coughs
  make no turn;
  Smart Turn (`9 MB`) holding unfinished-sounding turns up to `2.5 s` more at
  most `6` times (never ending one sooner); and a text guard dropping turns made
  of words the session just spoke (unless it is a stop word).
- **Barge-in & held lines.** Talking over a reply kills the player, drops
  queued replies behind it, and marks the next delivery `interrupted` (how fast
  audio stops on your hardware is not measured). If a new turn arrives before a
  pending `say` plays, or the line was written before your latest turn was
  delivered, the listener answers `say-held` and drops the stale line so the
  session reads your new words first. In a group room, talk that does not name Wisp
  holds no line.
- **Noise gate.** Left intentionally loose so your OS/headset/NVIDIA Broadcast
  canceller handles background noise: a frame counts as voice at `6 dB` over the
  calibrated room floor and at least `-55 dBFS`, and a turn requires `120 ms` of
  voice so a clipped `"yes"` still registers. Filler-only turns (`"you"`, `"um"`,
  etc.) are dropped. Raise `voiceDb`, `minVoiceDbfs`, and `minVoiceMs` in
  `skills/incantation/scripts/gate.mjs` if your room needs it.
- **Long turns.** While Smart Turn runs, it checks a turn after `0.7 s` of quiet.
  One that sounds finished goes `1.2 s` after your last word, and one that sounds
  unfinished waits `2.5 s` more. Speech that resumes in that time joins the same
  turn. Without Smart Turn a turn closes after `1.5 s`. To choose the wait
  yourself, set `endOfSpeechMs` (`300` to `3000` ms) in settings; `1500` is the
  default and counts as no choice, so for a wait of about that long use `1490` or
  `1510`.
  Talking over a reply for `2 s` stops it. Without Smart Turn, a turn with no closing
  punctuation waits up to `2.0 s` in the joiner to merge with the next one; turns past `25 s` (`30 s` hard cap)
  split at a lull and stitch together; heard text over `500` characters splits
  into multiple `Heard:` lines before reaching the session.
- **Clear yes & pull-back rules.** A spoken clear yes is the first turn after
  the say-back, or over it (marked `(after reply)`, matching `plays`),
  opening with `"yes"`, `"go ahead"`, `"do it"`, `"yeah"`, `"yep"`, or the like,
  and containing none of `"no"`, `"not"`, `"don't"`, `"wait"`, `"stop"`,
  `"instead"`, or `"actually"` (`"but"` is allowed). A narrowing reply (`"yes,
  only on this branch"`) or bare `"okay"` / `"sure"` / `"right"` / `"mhm"` is not
  a clear yes: the session re-confirms. In a group room the yes names the
  assistant first (`"Wisp, yes"`), but for one said, at the PC or on a phone, as the
  first turn within five minutes after the say-back played to its end, while no
  other mic hears speech. A second mic near enough to hear that yes too makes the
  name needed. A clear yes stands in for typing at
  checkpoints (including head-chef gates and runtime installs), never for
  on-screen permission prompts.

</details>

<details>
<summary><strong>Mic band</strong></summary>

**The mic band (Claude Desktop, VS Code, mobile app, terminal).** With the
grimoire plugin installed, a row above the prompt shows the listener's state
(`mic: listening`, `hearing`, `thinking`, `working`, `speaking`, or `muted`), a
live waveform of mic input, and four buttons: **Mute / Unmute** (mic),
**Mute voice / Unmute voice** (spoken replies), **Open page**
([the page in a browser](#the-page-in-a-browser)) and **Hide**, which takes the band away
in every chat while such a page is open. The last two are not on a phone. In the terminal, the wave is
two rows of blocks up to 2000 columns wide; in Desktop, VS Code, and mobile, it
is an orb with ripples drawn 4 times a second (100 ms lookahead). The band reads
`~/.grimoire/incantation/run/levels` (stamp, state word, and 24 digits `0–8`
representing the loudest frame per quarter second — no audio, no text; of whoever is heard, on
this computer's mic or a phone, else of Claude's own line while it plays one; never of a muted mic),
`run/speakers` while the mic is muted (only the word for what the room does, so the band shows it beside `muted`) and
`run/voice` (`muted` or `on`), and writes `mute`, `unmute`, `mute-voice`,
`unmute-voice`, or `remove` and a joined chat's name to `run/command` on click, which the listener reads once and
deletes. With other chats in the voice room it also reads `run/joined` (each one's name, app, state and Brigade id, and no words). A press of one button before the listener has read another's goes beside it, to
`run/command-mic`, `run/command-voice` or `run/command-room`. A press of **Hide** writes
`hidden` to `run/hidden`, which the band of every chat reads. It becomes `shown` when the page is gone, and the next voice start removes the file. While no listener runs, each band also reads
`run/start`: a press on **Start listening** writes the time and the chat's id there, and
the window that holds that chat now starts voice. A request counts once, and for 10 seconds.
The press opens the mic itself, and the chat reads the skill meanwhile. What you say until then
is kept for the chat, for 5 minutes at most. A deny or ask rule of yours for `listen.mjs start`
still counts: a deny opens no mic, and an ask lets the chat ask first. While a listener starts,
`run/claim` holds its process id, so that two starts at once open one mic.
Anyone with access to the run folder can click for you (as they could
via the channel token in the same folder).

**What Claude said.** The band also lists the lines Claude has spoken, in order,
newest at the bottom. Six rows show; a button says how many earlier lines there are
and moves up to them. When you speak or send a typed message, nothing changes until
Claude's next spoken line. That line starts a new group, and the lines before it wait
behind the button. Talk in the room that the mic hears as a turn does the same, so it
never removes a line. A message from a plugin, another session or a background task
starts no group. The listener keeps the newest 20 lines, a joined chat's too, in
`~/.grimoire/incantation/run/spoken` and deletes the file when voice stops. If
the listener is killed, the file stays until voice next starts, and the band shows
none of it. Every open session's band shows the list, not only the one with voice on.

**Remove an old status line entry.** Earlier versions offered a status line
command that ran `statusline.mjs`, which is gone. If your Claude Code user
settings file has a `statusLine` entry that runs it, remove the entry, or only
the `statusline.mjs` part if you added it to a status line of your own.

</details>

<details>
<summary><strong>Optional allow rules</strong></summary>

You may add allow rules so turns do not stop on a tool prompt. Add them
yourself; Incantation adds none:

- Exactly `node <skill base>/scripts/listen.mjs working`,
  `node <skill base>/scripts/listen.mjs idle`, and
  `node <skill base>/scripts/listen.mjs say` followed by 8 hex digits, plus
  `Write(~/.grimoire/incantation/observe/say-*.txt)`.

Never allow a wider path in that folder: a session could otherwise change your
settings or eval set without prompting you. Never add an allow rule for
`listen.mjs start` or `stop`, for `press.mjs`, or for `setup.mjs`.

</details>

<details>
<summary><strong>Who hears, privacy &amp; data kept</strong></summary>

- **Always-open mic & transcript storage.** Everything spoken near the open mic
  reaches the model provider as a user-role prompt (or tool-result context while
  working), so every prompt hook, Desktop transcript store, phone sync, and
  client of Claude's Remote Control sees it as if typed, and a clear yes after a say-back
  confirms acts as yours. `listen.mjs` writes no heard audio, and no heard text
  unless Debug mode is on: then the turn trace on this computer keeps the words
  heard, but for those its own mic hears while it is muted. The mod writes no heard text anywhere; Claude Code keeps heard lines
  in the session transcript. A fallback mic is named in chat when opened.
- **Run files & command line.** `listen.mjs` writes the state word to
  `~/.grimoire/incantation/run/status`, `muted`/`on` to `run/voice`, the newest
  20 lines spoken, a joined chat's too, to `run/spoken` (never your own words;
  see "Mic band"), each joined chat's name, app, state and Brigade id to
  `run/joined` (no words), and
  `run/nudge.stamp` (kept after stop for the 20 s permission nudge cooldown). It
  passes the mic device ID to `ffmpeg` on its command line, so anything reading
  local process command lines sees it.
- **Settings file (`~/.grimoire/incantation/settings.json`).** Written by
  `setup.mjs`; `dip-off` and `dip-on` change its `dip` key. `setup.mjs name <8 hex>` sets its `name` key, the voice's name, from a file the session writes. With no `name`, the voice is Wisp; a session learns the name through `setup.mjs name`, which prints it alone. A session may read it to troubleshoot: it holds no secret, but
  holds the full path to `ffmpeg` (which can include your account name), a plain
  hash of the device list (which could confirm a guessed list), and keyed
  HMAC-SHA-256 digests of your chosen mic's ID and name using a random key in
  `~/.grimoire/incantation/key` — so do not have a session read `key` or
  `settings.json` without need. Microphone and voice names stay on the voice page
  during `/incantation install`; an install in a terminal shows them there alone. Settings written
  before this retirement (`sherpa` without `profile`, or a retired engine or
  profile) are refused: re-run `/incantation install` to update them.
- **Loopback & Python worker isolation.** On Windows, while the listener runs
  (even muted), speaker output — including calls — is read into RAM for AEC3:
  at most `100 ms` is kept, and none is written or sent. Python workers read
  audio from pipes only (the macOS output watcher reads none: it asks only which
  output is the default and whether the last one is still there), run from the runtime's own interpreter with no shell,
  start in the state folder rather than your repo, and open no network
  connections.
- **The dip worker.** It reads which programs have sound open and how loud each
  is. It also reads which programs are recording the speakers or have a microphone
  open. It keeps all of that in memory only.
  On macOS it reads the outputs and their volumes. `run/dip.json` holds levels and
  keyed digests, no program or device name, and is gone once every level is back.
  Nothing it reads reaches the session.

</details>

<details>
<summary><strong>Stopping, removing &amp; tuning</strong></summary>

- **Stopping & uninstalling.** Run `node <skill base>/scripts/listen.mjs stop`
  first, then delete `~/.grimoire/incantation/` (holds the runtime, models, and
  HMAC key, and the turn trace, which holds the words heard while Debug mode
  was on). Deleting it, or turning Debug mode off, does not reach a copy that a
  backup or sync of your home folder already took. If upgrading from an earlier release, you can also delete any
  leftover `~/.grimoire/incantation/runtime/kokoro/` directory. To also clear
  `uv`'s own cache and CPython, run `uv cache clean` and `uv python uninstall`.
- **If other sound stays low.** When the listener and its worker are both killed
  in the middle of a line, the sound that was down stays down until voice next
  starts. Type `/incantation`, or turn the programs up in your system's volume
  mixer. On a Mac, turn the output's volume up instead. The lower level is remembered, so do this before you delete the
  folder.
- **Tuning.** Speak-gate thresholds, urgency weights, pause threshold, and
  backchannel lists live in `skills/incantation/references/tuning.md` (edit and
  start a new session). Listener timing constants live at the top of
  `skills/incantation/scripts/gate.mjs`.

</details>
