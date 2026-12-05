---
name: Incantation page
description: The voice page in the Antigravity and Codex apps, and in a browser for Claude Code. It shows whether the mic is open, what it heard, and what the chat said, and it starts, mutes and stops voice.
extends: ../panel/DESIGN.md
colors:
  mic-listening: "light-dark(#3d71b0, #6f9bd1)"
  mic-hearing: "light-dark(#37803a, #7ec27e)"
  mic-thinking: "light-dark(#8f6b10, #d9b25b)"
  mic-working: "light-dark(#ab5c17, #e09a5b)"
  mic-speaking: "light-dark(#8155c2, #b490e0)"
  mic-muted: "light-dark(#6c7280, #8a8f9c)"
---

# Design of the Incantation page

This is the visual design of the voice page, as S6 of [spec 0023](../../docs/spec/0023-incantation-page.md) asks for it. The owner has not approved it yet. The spec owns behaviour and safety. Where this file and the spec differ, the spec holds, except for the picks in [What the spec leaves open](#what-the-spec-leaves-open) once the owner has approved them.

[`states.html`](states.html) draws each state of the page with made-up data, in light and dark, and examples of the notices and of the reasons why voice is over. Open it in a browser. It needs no server and no mic. It takes its style from the page's own `page.css`. The rest of the file is a mock-up, and no part of the page that ships, which is `page.html`, `page.css` and `page.js`.

The page looks like the [Brigade panel](../panel/DESIGN.md). That file's colours, type, shapes, buttons, focus ring and notices hold here, and so do its rules K1 to K8, T1 to T4, F5 to F7 and X1 to X7. This file says only what is added or different. Its rules are named I1 and on.

<!-- toc -->

- [Overview](#overview)
- [The band](#the-band)
- [What was heard and said](#what-was-heard-and-said)
- [Before and after](#before-and-after)
- [Codex](#codex)
- [In a browser](#in-a-browser)
- [What goes wrong](#what-goes-wrong)
- [Keyboard and screen readers](#keyboard-and-screen-readers)
- [Sizes](#sizes)
- [What the spec leaves open](#what-the-spec-leaves-open)

<!-- /toc -->

## Overview

The owner talks, and looks at this page only now and then. One look has to answer, in this order:

1. Is the mic open?
2. Did it hear me right?
3. What did the chat say?

So the page is one column in that order, and the first two answers never scroll away.

**What pulls against each other.** A bigger wave would look more alive, and a quiet page reads faster and needs less drawing. This design takes the quiet side: the state is a word, and the picture only repeats it.

## The band

I1. The band is at the top and stays in sight while the page scrolls. It holds the state word, the state of the mic, the picture and the buttons.

I2. **The state word** is in the panel's `view` style, 17 px: `Listening`, `Hearing`, `Thinking`, `Working`, `Speaking` or `Muted`. It is in `text`, never in the state's colour.

I3. **The state of the mic** stands at the right of the word, in 12 px: `The mic is open` or `The mic is muted`, the words of the Brigade panel's line (S8 of the spec). It is always there, because `Thinking`, `Working` and `Speaking` don't say that the mic is open. With the voice muted it goes on: `The mic is open. The voice is muted`.

I4. **The picture** is the one from the band in Claude Code, drawn flat: a disc in the middle, and the loudness running out of it to both sides. The listener gives 24 loudness digits, from 0 to 8. Each side has one bar for each digit, with the newest at the disc. The disc grows with the mean of the newest three.

| State | Disc | Sides |
| --- | --- | --- |
| Listening, hearing, thinking, working | full | bars |
| Speaking | full, with two rings round it | nothing |
| Muted, Starting, Stopping and No answer | an empty ring | a flat dotted line |

I5. **The colours of the states** are those of the band in Claude Code. In the light scheme they are darker, so that each has a contrast of at least 4.5 to 1 with `ground`. They are on the picture alone. This is an exception to K1: blue on the picture does not mean "waits for you". The page keeps these six also beside a full set of the app's colours, because no app sends them.

I6. The picture changes at once, with no movement between two readings. With reduced motion, and in a pane under 420 px high, it is left out. It is hidden from a screen reader.

I7. **The buttons** stand under the picture: **Mute** or **Unmute**, **Mute voice** or **Unmute voice**, and at the right edge **Stop**. Each mute button is as wide as its longer words need, so nothing moves when one changes. A button changes its words only when the server's answer says so. **Stop** works with one press. It is red, because it ends something, and it is never off while the mic may be open.

While voice starts and stops, the same band shows:

| | Word | The mic | Text | Buttons |
| --- | --- | --- | --- | --- |
| Starting | `Starting` | `The mic is opening` | `The voice warms up, which can take a minute. Wait for the greeting before you talk.` | **Stop** |
| Closing (S8) | `Stopping` | `The mic is off` | `The last words are on their way to the chat.` | none |

## What was heard and said

I8. **Last heard** stands under the buttons and stays in sight with them, because a wrong word there is the owner's reason to speak up. It shows the newest heard line, or `Nothing yet.` Where the notices and this line would leave under 90 px of the pane for the lines said, they scroll with the page, and only the band stays. A new notice then brings the page to its top.

I9. A heard line of more than four lines is cut there and has **Show all**. Opened, it is at most 38% of the pane high and scrolls on its own. **Show less** folds it. In a pane under 420 px high it is cut at two lines. It stays open or folded when the next line comes.

I10. **What the chat said** holds the newest 20 lines, the newest last. The newest is in `text` and the older ones in `soft`, with a thin line between two. They scroll under the band. Lines that came while the voice was muted are there too, so the heading does not say "aloud".

I11. **The page follows the newest line** as long as its end is in sight. When the owner has scrolled up, it stays where it is, and a button at the bottom says `1 newer line` or `2 newer lines`. It jumps to the end. In a window that was hidden, the page opens at the end.

I12. All words are text. Hidden characters are drawn as red codes, by the panel's rule P8, in heard and in said lines. Unlike a permission request, a line runs in the direction of its own language (`dir="auto"`, `unicode-bidi: isolate`). A forced direction would make Arabic or Hebrew speech unreadable, and nobody allows a command by this text.

## Before and after

I13. While voice is off there is no band. The page is a heading of 15 px, what the owner needs to know, and at most one solid button after the text.

| State | Heading | Below |
| --- | --- | --- |
| The guard failed | `Voice can't start yet` | the guard's line in an amber box, then `Do the install in a terminal, not in this chat. Incantation's README has the commands. Then type /incantation here again.` |
| Ready | `Voice is ready` | the sentences of S6.3, then **Start listening** |
| On elsewhere | `Voice is on in another chat or app. Stop it there first.` | `Say "that's all" to it, or press Stop if it has a page like this one. If its mic is muted, unmute it there before you speak.`, then **Check again** |
| Over | `Voice is off` | the reason (I15), **Start listening**, and then what the page still holds: lost lines, the last heard line and the lines said |

Once voice is over the server gives no heard or said word any more (S5.2). So in the state "Over" the page keeps the lost lines, the last heard line and the lines said that it has already drawn. A page that is loaded anew has none of them, and shows only the reason and **Start listening**. A new start drops them.

In Codex each `/incantation` that the owner is to type is `$incantation`. The guard's line stays as it is. When it doesn't name an install (the two about README step 1), the sentence under it is `See Incantation's README, step 1. Then type /incantation here again.`

I14. **Start listening** is off, with a dashed border, until it has stood still for half a second. The half second starts again by the panel's rule P3. Focus never goes to it by itself.

I15. **Why voice is over,** in plain words:

| What ended it | Words |
| --- | --- |
| **Stop** on this page | `You stopped it.` |
| One of the four phrases of S8 | `You ended it by voice.` |
| `voice_control` with `stop` | `The chat ended it.` |
| The listener's `stopped`, from outside | `It was stopped from outside this chat, for example in the Brigade panel.` |
| No `voice_next` was open | `This page stopped asking for your words, so the mic was closed.` |
| The clock jumped | `The computer slept, so the mic was closed.` |
| `ended` | `Voice ended by itself. It does that after 30 minutes with nothing heard.` |
| `mic` | `The mic gave no sound. Close other programs that use it, or allow it in the settings of the system.` |
| `device` | `No mic was found. Plug one in, then start again.` |
| `recorder` | `The recording broke off. Start again.` |
| `stt` | `Your words could not be written out, several times in a row. Start again.` |
| `warm` | `The voice did not warm up in time. Start again.` |
| `engine`, `settings`, `state` | `The setup has a problem. Type /incantation to check it.` |
| `busy` | the state "On elsewhere" |
| any other | `Voice ended with an error. Type /incantation to check the setup.` |

## Codex

I16. **The sentence** (S7.3) and the start are two numbered steps, because the order matters:

1. `Send this in the chat as your own message, once. Without it, the chat does not act on what you say.` Then the whole sentence in mono on `raised`, and **Copy**.
2. The sentences of S6.3 and **Start listening**.

I17. The sentence is never cut, and a click selects all of it. **Copy** follows the panel's rule Q5: it reads `Copied` for 2 seconds, and when copying is refused the page selects the sentence and says `Press Ctrl+C to copy.` **Start listening** does not wait for **Copy**: the page can't see what the chat got, and the owner may have sent the sentence before.

I18. **It stays at hand.** While voice is on, and when it is over, the page has **Show the sentence for this chat**. It opens to `If the chat does not act on what you say, send it this as your own message.`, the sentence and **Copy**, and **Hide the sentence** folds it. S7.2 needs this: the chat can ask for the sentence while voice is already on. While voice is on it stands after the lines said, and when it is over after the button.

I19. **The small form,** when the page is inside the chat: a mic sign, the state, and `Press Expand to use voice.` The state is `Voice is off`, `Voice is starting`, `Voice is on. Listening` (or another state word), `Voice is on. The mic is muted`, `Voice is stopping` or `The voice server does not answer`. The sign is crossed out when voice is off or the mic is muted. There is no button, no heard or said word, and no sentence in it.

## In a browser

For Claude Code the page is in a browser ([spec 0028](../../docs/spec/0028-voice-page-in-a-browser.md), S3). It looks the same. Its rules are only what differs.

I28. There is no **Last heard**. The heard words are in the chat beside the page.

I29. Closing the page ends nothing, so no sentence says that it does. Before the start: `Closing this page does not stop the mic.` After a **Stop** with no answer: `No answer came. Look in the chat to be sure that the mic closes.`

I30. After **Start listening** the words under the button are `The chat was asked to start voice. It starts when the chat is free. If nothing happens, look in the chat.` They go when voice is on. After voice the page is back at `Voice is ready`, with no reason, because the chat has it.

I31. When the sign-in is over the heading is `This page has ended`, and below it `Press Open page in the chat’s mic band, or type /incantation browser. If voice is on, it stays on.` There is no button.

I32. Where the page names what does not answer, it is the Brigade service: `The Brigade service does not answer. The mic may still be open. To be sure, look at the mic band in the chat. The page keeps trying.`

## What goes wrong

I20. Notices are the panel's amber ones, with its warning sign. They stand between the buttons and **Last heard**.

| What | Words | Until |
| --- | --- | --- |
| A lost line (S5.5) | `This may not have reached the chat:`, its words, and `Look in the chat before you say it again.` Several stand under one heading, the newest last | the app says that it took the line, or voice starts again |
| `mic-fallback` | `The mic from your setup was not found. It listens with "USB Audio".` | voice is over |
| `stt-dropped` | `Something you said could not be written out. Say it again.` | the next heard line |
| `say-failed`, `say-no-player` | `The chat's last line could not be played. You can read it below.` | the next line said |
| Two `voice_view` in a row failed | `The voice server does not answer. If it has ended, the mic is closed. To be sure, press Stop or close this tab. The page keeps trying.` | one works |

In the last case the word is `No answer` and the mic's state `The mic may be open`, because the last state may no longer be true. The mutes are off, and **Stop** is not.

I21. A refused press shows the server's words under the buttons, by the panel's rule E5. A press with no answer says `No answer came. It may have worked, so look before you press again.` After **Stop** it says `No answer came. Close this tab to be sure that the mic closes.`

## Keyboard and screen readers

I22. The order of Tab is the order on the page: **Mute**, **Mute voice**, **Stop**, **Show all**, the newer lines, the sentence. In Codex **Copy** comes before **Start listening**. There are no keys of the page's own.

I23. After **Start listening** the focus goes to the state word, and after **Stop** to the heading `Voice is off`. So a second Enter never undoes the first. After a mute it stays on the button.

I24. **The live region says little,** because a loudspeaker's words go into the mic. It speaks the result of a press, a notice of I20, and why voice is over. It does not speak the state words or a heard or said line. A screen reader's user can read those on the page. With loudspeakers the mic can hear the screen reader too, so the README's advice to use a headset is for them as well.

I25. The state word is a heading of level 2, and **Last heard** and **What the chat said** are of level 3. The page's own name is a hidden heading of level 1. The lines said are a list.

## Sizes

I26. It works from 300 px. From 640 px the page's side margins are 24 px, and the column is at most 640 px wide and in the middle. The picture is at most 420 px wide. Unlike the panel's wave in F7, it stays at under 340 px, because it has a row of its own.

I27. There is no second column on a wide page. The three answers are read from top to bottom, and the page has little to fill a width with.

## What the spec leaves open

These are this design's picks. Each needs a yes with the design.

1. **Single looks while voice is off.** S6.4 runs `voice_view` only while voice is on. The page also needs one call when it opens, when it comes back into sight, and on **Check again**. Without them it can't know which state of S6.3 it is in. There is still no polling.
2. **Check again** in the state "On elsewhere". S6.3 names no button there. Without it the page would say so for ever, also when the other voice has ended.
3. **The sentence stays at hand in Codex** (I18). S6.3 shows it before the start only.
4. **The state "Stopping"** (I7) for S8's `closing`, and **No answer** (I20). S6.3 has neither.
5. **`$incantation` in Codex** (I13). S6.3 has `/incantation` for both, and S7.2 has `$incantation`.
6. **`voice_view` has to say** why voice is over and which notices of I20 hold, each as a fixed word, with the mic's name for `mic-fallback`, and the words of each lost line.
7. **The state's colours** are on the picture alone, and the words stay neutral (I5). In Claude Code the word has the colour too.
8. **One more single look** when the app says that the model's `open_voice` was answered. Without it a page that the app draws before that answer would not show what the setup check found until the owner leaves it and comes back.
9. **Before the first answer** the page is empty for half a second, and then says `Connecting to the voice server.` When no answer comes it says `The voice server does not answer` and has **Check again**.
10. **On, with no reading of the mic.** The word is `On` and the mic's state `The mic may be open`, with the empty ring of I4.
11. **A start that meets the last voice,** which has not closed yet, says under the button `The last voice has not closed yet. Press again in a few seconds.` **Check again** that finds no change says `It is still on there.`
12. **An app that takes no messages from a page** gets no **Start listening**, and the sentence `This app takes no messages from a page, so voice can't work here.`

Signed: design-voice-144, and build-page-145 for picks 8 to 12
