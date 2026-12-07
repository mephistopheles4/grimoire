# Spec: the Incantation page in a browser, for Claude Code

Status: Draft, revision 2. Built in GRIM-176 after the owner's go-ahead, which the lead session passed on. In force when the owner merges it. Revision 2 has what the probes found (S8) and how the pane is shown (S5).

Request: GRIM-176. It changes [spec 0023](0023-incantation-page.md), S15, which left voice in a browser out, for Claude Code alone. It uses the web server of [spec 0021](0021-brigade-panel-browser.md), S3, with one difference: here the one-time link may pass through the mod (S5).

Tier: Standard, as the item says. No label of the sensitive list matches: the sign-in is used and not changed.

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. One listener, one mic](#s2-one-listener-one-mic)
- [S3. The page](#s3-the-page)
- [S4. Start listening](#s4-start-listening)
- [S5. How it opens](#s5-how-it-opens)
- [S6. Always on, or on demand](#s6-always-on-or-on-demand)
- [S7. Who could reach it](#s7-who-could-reach-it)
- [S8. How it is built](#s8-how-it-is-built)
- [S9. Claims](#s9-claims)
- [S10. Not in this version](#s10-not-in-this-version)
- [S11. Questions for the owner](#s11-questions-for-the-owner)

<!-- /toc -->

## S1. What it is for

**Objective.** The owner starts voice in a Claude Code chat, and the Incantation page opens beside it: the same page that Codex and Antigravity show.

The owner's words: "I definitely think that we should be building the browser enabler right away." Then: "we just need to flip some kind of switch to allow it to be served in a browser too, no?" And on opening it when voice starts: "Yes, please go ahead and add it."

It is nearly a switch. The page and the safe way to open it are there. What is missing is an answer for the page's calls, because the server that answers them in the other apps does not run in Claude Code. The listener already writes almost all that the page needs to files, so that answer is small.

**What the owner does.**

1. Types `/grimoire:incantation`. Voice starts as today, and the page opens by itself.
2. Sees the state, the loudness and what the chat said. Mutes, unmutes and stops there.
3. While voice is off, presses **Start listening** on the page that is still open.
4. Types `/incantation browser off` to have only the band from now on.

**Driver.** The lead's: the smallest build that uses what exists. **Trade-off:** interaction capability against maintainability. The page leaves out what would need a new road from the mod (S3), and the owner gets it sooner.

## S2. One listener, one mic

Voice in Claude Code stays as it is: the session starts `listen.mjs`, and the mod's relay brings the words into the chat, also in the middle of work. **The page opens no mic, starts no listener and carries no heard word.** (Changed by [spec 0035](0035-voice-page-shows-who-said-what.md): the page of the chat that holds voice shows its heard lines, which the service holds in memory only. Changed by [spec 0044](0044-incantation-hears-through-the-page.md): while voice is on in a Claude Code chat, the page can hold the PC's mic and play the chat's lines; the listener still does all the hearing.) It is a second face of the band, on the same files.

| The page | Uses | There today |
| --- | --- | --- |
| State, loudness, whether the voice is muted | `run/levels` and `run/voice`, by `readMic()` in `brigade/service/mic.ts` | Yes |
| What the chat said | `run/spoken`, by `parseSpoken()` in `brigade/mic-view.ts` | The band reads it. `mic.ts` gets a read of it |
| **Mute**, **Mute voice** and their undoing | One word in `run/command`, by `writeMicCommand()` | Two of the four words. The two for the voice are added |
| **Stop** | `stopMic()` | Yes |
| **Start listening** | S4 | No |

The Brigade service answers the page. It runs for each Claude Code chat with grimoire, and needs no open pane. It holds no listener, so spec 0023's reasons against the service as its holder (S3.1) do not apply. The voice server stays unregistered in Claude Code.

Like the band, the page shows the one listener of this computer, also when Codex or Antigravity holds it. It then shows no spoken lines, because that listener writes none.

## S3. The page

1. **One copy for three apps.** `page.js`, `page.css` and what draws the wave stay one file each, so the new visualizer is built once. `brigade/panel/browser.js` is the way out, as for the Brigade panel. New is a small `brigade/voice/browser.html`, because the app's template has a policy that forbids the page to call.
2. **A second `openWeb()`** in the service, with a port and a sign-in of its own. So the Brigade panel and this page can be open together, and neither's token works for the other. `web.ts` does not change: the opener that it is given either starts the browser or hands the link back (S5).
3. **New file `brigade/voice/browser.ts`** answers five of the page's calls and refuses every other name: `voice_view`, `voice_mute`, `voice_stop`, `voice_start` and `voice_next`. `voice_view` gives `on` with a fresh reading, and else `ready`. (Changed by [spec 0034](0034-incantation-from-a-phone.md), which adds `voice_multiplayer`, and [spec 0044](0044-incantation-hears-through-the-page.md), S6.2, which adds `voice_sound`.)
4. **`voice_next` brings no line here.** The page keeps one such call open for up to 10 seconds at a time, also when its tab is hidden. It is how the service knows that a page is there, and how the page hears at once that voice has started. These calls do not hold up a restart of the service.
5. **What the page says differently in a browser:**
   - There is no **Last heard**. Heard words are in the mod's memory and the chat alone, and the chat is beside the page. (Changed by [spec 0035](0035-voice-page-shows-who-said-what.md): the heard lines are in one list with the spoken ones, and there is still no **Last heard**.)
   - It brings no lines to the chat (`canSend()` is false), so closing it ends nothing. Each sentence that says that closing the tab stops the mic gets other words: `Closing this page does not stop the mic.`
   - When its sign-in has ended: `This page has ended. Press Open page in the chat's mic band, or type /incantation browser.`
6. After voice ends the page shows **Voice is ready** again, with no reason. The chat has the reason.

## S4. Start listening

1. The service writes the time and a chat's id to `run/start`. It is the chat that opened the page, or the one that has started voice since. The page can name no other.
2. The band's timer in that chat's mod, which looks every 2 seconds while voice is off, finds it and runs the skill's command with `$.command.run`, as if the owner had typed it. The skill then does its usual start. The mod takes each request once, and none older than 10 seconds, so one that was left behind opens no mic later.
3. The page says: `The chat was asked to start voice. It starts when the chat is free. If nothing happens, look in the chat.` That holds for a busy chat, a closed one and a missing setup alike. The words go when a reading comes.
4. The skill's contract and text say that a press on the page counts as the typed command.

A call held open by the mod, as for the Brigade panel's presses, would do the same with a seat, a key and a loop. The file does it with the timer that is there.

## S5. How it opens

**When**

| | What happens |
| --- | --- |
| Voice starts in a chat: the mic band's next beat after the relay has bound to it | The page opens by itself, unless it is switched off. With a page that is there (S3, point 4), that one goes on and none is opened. It is not brought to the front |
| **Open page** in the mic band, beside the two mutes | A new page opens. The one before it ends, as 0021 has it |
| `/incantation browser`, for when voice is off | The same. It counts when it was typed at this computer, also in an app that hosts the chat, and not from a phone |
| `/incantation browser off` and `on` | Switches the opening by itself, for all chats from then on. `$.store` keeps it. The button and the command go on working. It is on at first |
| `/incantation browser default` | Opens a new page in the default browser even where the Browser pane exists, since the pane keeps the page with its mic off. Typed at this computer only, as `browser` is |

The mod answers the three commands itself, and the model gets no turn. A page counts as there for up to 10 seconds after its tab has closed. A voice start in that time opens none, and **Open page** does. A tab that the browser has put to sleep counts as gone, so a new one opens.

**Where: in the Browser pane beside the chat, and else in the default browser.**

1. The plugin API has no call that opens the pane. But a mod may call any tool of its session, and a chat in Claude Desktop has the app's own browser tools. One of them, `preview_start`, opens an address in a new tab of the pane, and leaves a closed pane closed. A second one, `show_pane`, then shows the pane. Neither asks anybody (probe P2). Both are called only when a page is opened, never for one that is there.
2. The mod calls `status` with `engine: { config, voice: { open: { session, isInPane } } }`, with the checks on the caller that `engine.browser` has. For the pane the service answers with the one-time link, and the mod gives it to that tool.
3. In a terminal, or when one of the two tools is missing or refuses, the mod asks again without `isInPane`. The service then opens the default browser itself, as for the Brigade panel, and the link is in no answer.
4. **Windows only**, as for the Brigade panel (0021, S3.5). Elsewhere the two ways by hand say so, and a voice start says nothing. (Changed by [spec 0044](0044-incantation-hears-through-the-page.md), S8.2: the Incantation page opens on macOS and Linux too, each opener with a fixed environment; the Brigade panel stays on Windows.)

## S6. Always on, or on demand

(Changed by [spec 0044](0044-incantation-hears-through-the-page.md), S7.2: still on demand, but the Incantation page's port is kept per install, so the browser's mic grant holds, rather than a new one at each link.)

| | On demand (the pick) | Always on |
| --- | --- | --- |
| How you get there | Voice: it opens by itself. Brigade: one command or press. The page then stays, also when it is loaded again | A bookmark or a pinned tab, which is there before you ask |
| After an update or a restart of the service | Open it again | The tab comes back by itself |
| What has to be built | Nothing more | A fixed port, and a sign-in that lasts and is kept on disk. Today's link works once, and its token is in the tab and in the service's memory. For Brigade, also a way for each lead to join with no command |
| What listens | Nothing, until a page is opened | A port, all day, which any website can find |
| Really always there? | No | No. The service runs only while an app with grimoire is open |

**Pick: on demand, for both pages.** With the page opening by itself, always on would give voice almost nothing. For Brigade it saves one command, and needs a new kind of sign-in. It can be added later, and nothing here stands in its way.

## S7. Who could reach it

| From the In side | What stops them |
| --- | --- |
| A website in the owner's browser, which wants to read what the chat says, or open or unmute the mic | The checks of 0021, S3.3, used as they are |
| A steered model in the same chat | Nothing new. With the page in the Browser pane it can read and press there with its browser tools, **Unmute** and **Start listening** included. It can also ask `status` for a link, if Claude Code lets that call through. One with a shell can do all of this today, with the listener's own commands and files. For the owner to accept (question 1) |
| A model that the owner lets drive their own browser | The same, for a page that is open there |

**No new guard is built.** The only attacker here with no other road is the website, and what stops it exists.

`docs/security/threat-model.md`, its boundary for the local web server, and `docs/security/brigade.md` get this page: what it shows, its four acts, the link that passes through the mod, and the last two rows as residual. The sentences that a page cannot switch the microphone and that the link is in no answer then stand for the Brigade panel alone. ADR 0021 gets a line. These need the owner's yes, with question 1.

## S8. How it is built

**Probes first,** in a throwaway plugin, with no code kept. The last column is what would have been built instead.

| | Question | If not |
| --- | --- | --- |
| P1 | Does `$.command.run` from a timer start the skill, which the model may not start itself? Does the mod's `command.run` hook get `/incantation browser` before the skill does? | Without the first, the page says `Type /incantation in the chat` and has no **Start listening**. Without the second, the command is `/brigade voice` |
| P2 | Does the mod's `preview_start` with an `http://127.0.0.1` link open the pane where the owner sees it, with no question? Does the page sign in, call and load again there, and go on while the pane shows something else? Is the link in no transcript? | The default browser only. With a link that lands in the transcript the owner is asked first |

**Both passed on 2026-12-04, with Claude Code 2.1.337.** P1: run without an app, and in Claude Desktop, where the chat answered by itself. P2, in Claude Desktop, by the lead with the owner:

- `preview_start` opened and signed in the page, but the pane stayed hidden until `show_pane` was called too. There was no question, and no call was denied.
- The page signed in by the link, and again when it was loaded anew. WebGL 2 is there. While its tab was hidden, its calls went on at about half the speed.
- The one-time code was in none of the 67 files that were looked in. Two more could not be read.
- Each opening adds a tab. The old one stays, with its sign-in ended (S10).
- A command typed there has the origin `composer`. One from a phone was not tried.

**One ticket, one pull request:** `brigade/voice/browser.ts` and `browser.html`, `brigade/voice-page.ts` for the mod, small changes in `page.js`, `page.ts`, `assemble.ts`, `browser.js`, `browser-panel.ts`, `mic-view.ts`, `mic.ts`, `seats.ts`, `words.ts`, `service.ts`, `tools.ts`, `start-run.ts`, `mic-band.tsx` and `register.tsx`, the skill's contract with the files made from it, `brigade/voice/DESIGN.md`, the README, and the docs of S7. No dependency.

**Checks:** `athanor run check`, `athanor run plugin-test`, `athanor run validate`, `athanor run scan -- skills/incantation`, and `node --test brigade/voice/server.test.mjs brigade/service/web.test.mjs`.

**Never:** a second listener or a mic that the page opens, a heard word in a file or in the service, a change to `web.ts`. (Changed by [spec 0035](0035-voice-page-shows-who-said-what.md): a heard word may be in the service's memory, for the chat that holds voice, and still never in a file. Changed by [spec 0044](0044-incantation-hears-through-the-page.md): the page opens the PC's mic while voice is on in a Claude Code chat, and `web.ts` takes the page's sound socket.)

## S9. Claims

1. With voice on in a Claude Code chat, the page shows the band's state, loudness, voice switch and spoken lines within a second of the band. One listener runs, before and after.
2. Each of the four mute presses and **Stop** does what the band's button or the spoken word does. Closing the page or losing its sign-in changes nothing in voice.
3. With voice off, **Start listening** starts voice in the chat of S4, point 1, and in no other. A request older than 10 seconds starts nothing, and one request starts voice once.
4. A voice start opens one page. A voice start with a page that is there opens none, and that page shows the new voice within a second. With `/incantation browser off` a voice start opens none, also in a new chat, and the button still does.
5. In Claude Desktop the page opens in the Browser pane. Without its tool, or when that refuses, it opens in the default browser, once. A page that cannot be opened changes nothing in voice.
6. The Brigade panel and this page are open at the same time. A token of one is refused by the other, and so is every call that S3 does not name.
7. No heard word is in the service, in an answer to the page or in a file. (Replaced by [spec 0035](0035-voice-page-shows-who-said-what.md), S7, claims 4 to 6.)
8. In Codex and Antigravity the page does what it did: its tests pass unchanged.
9. Live, with the owner: they start voice, the page opens beside the chat, they talk, mute, unmute and stop, and start again from the page.

## S10. Not in this version

The new visualizer; **Last heard**; why voice ended; bringing an open page to the front; closing the old tab in the Browser pane; the Brigade panel in the Browser pane; always on; macOS and Linux; a phone.

## S11. Questions for the owner

The owner said yes to all three as drafted on 2026-12-04, as the lead session passed it on.

1. **Is it all right that the chat itself could press the page's buttons?** Beside the chat, the page is in a browser that Claude can also use. A misled Claude could unmute your mic there, or start voice. One that may run commands can do that today. Drafted: yes, because you want the page beside the chat. The other way is a page in your own browser only.
2. **Should it open by itself from the first day, for everyone who has grimoire?** Drafted: yes, with `/incantation browser off` to stop it.
3. **On demand, for this page and Brigade's?** Drafted: yes. Always on would save one command for Brigade, and the page would still be gone when no app with grimoire is open.

Signed: plan-voice-page-176
