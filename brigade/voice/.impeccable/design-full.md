# Design of the Incantation page

This is the visual design of the voice page, as S6 of docs/spec/incantation/03-modules.md and incantation C48 ask for it. The owner has approved the creature on a demo, and the list of what was said (I33 to I35) on a prototype, and not the rest yet. The specs own behaviour and safety. Where this file and a spec differ, the spec holds, except for the picks in [What the spec leaves open](#what-the-spec-leaves-open) once the owner has approved them.

[`states.html`](../states.html) draws each state of the page in light and dark, and examples of the notices and of the reasons why voice is over. Open it in a browser. It needs no server and no mic. It runs the page that ships, `page.js`, `creature.js` and `page.css`, with made-up answers in place of the server's. It shows one group at a time, because a browser draws only so many creatures at once.

The page looks like the [Brigade panel](../../panel/DESIGN.md). That file's colours, type, shapes, buttons, focus ring and notices hold here, and so do the rules K1 to K8, T1 to T4, F5 to F7, X1 to X7 and X9 of [its full design](../../panel/.impeccable/design-full.md). This file says only what is added or different. Its rules are named I1 and on.

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [Overview](#overview)
- [Typography](#typography)
- [The band](#the-band)
- [What was heard and said](#what-was-heard-and-said)
- [Before and after](#before-and-after)
- [Codex](#codex)
- [In a browser](#in-a-browser)
- [What goes wrong](#what-goes-wrong)
- [Keyboard and screen readers](#keyboard-and-screen-readers)
- [Sizes](#sizes)
- [Components](#components)
- [Do's and Don'ts](#dos-and-donts)
- [What the spec leaves open](#what-the-spec-leaves-open)

<!-- END doctoc -->

## Overview

The owner talks, and looks at this page only now and then. One look has to answer, in this order:

1. Is the mic open?
2. Did it hear me right?
3. What did the chat say?

So the page is one column in that order, and the first two answers never scroll away.

**What pulls against each other.** A creature that fills the page is alive, and text reads best on a still ground. The owner chose the creature under the whole page. So it is at full strength only where no text is, and faint under all the rest. The state is still a word, and the creature only repeats it.

## Typography

The panel's styles hold (its T1 to T4). This table says where each one goes. The sizes of `body` and `small` are in the panel's [DESIGN.md](../../panel/DESIGN.md), and the others in this page's [DESIGN.md](../DESIGN.md).

| Style | Where |
| --- | --- |
| `state`, the panel's `view` | the state word (I2) |
| `heading`, the panel's `question` | the heading before and after voice (I13), and a popover's title on the computer |
| `group` | the headings over what was heard and said |
| `body` | every line said, and all other text |
| `small` | the mic's state, who said a line and where, and a sign button's label |
| `mark` | a badge, a count and a note under a preset |
| `window-state` | the state word in the window over other apps (I44) |
| `phone-field` | the fields a phone's owner types in, so the phone's browser does not zoom in (I37) |

## The band

I1. The band is at the top and always in sight. It holds the state word, the state of the mic, an empty place for the creature and the buttons.

I2. **The state word** is in the panel's `view` style, 17 px: `Listening`, `Hearing`, `Thinking`, `Working` or `Speaking`, and on a phone `No sound` in place of `Listening` while its mic gives nothing (I44). It is in `text`, never in the state's colour.

I3. **The state of the mic** stands at the right of the word, in 12 px: `The mic is open` or `The mic is muted`, the words of the Brigade panel's line (S8 of the spec). It is always there, because the state word says what the room does and never whether this device's mic is open or muted (incantation C55). With the voice muted it goes on: `The mic is open. The voice is muted`.

I4. **The creature** is the one of the owner's website. It lives behind the whole page and swims under the text. Between the state word and the buttons is an empty place, 36% of the pane high and from 120 to 264 px. There it is at full strength. Everywhere else it is so faint that each text on it keeps a contrast of at least 4.5 to 1. For that, soft text is nearer to `text` here than in the panel (`strong-soft`), and a thin line is see-through. With an app's own colours that leave text less contrast, the creature is fainter under it. Nothing between the creature and the text has a ground of its own, except a notice, the buttons and the sentence in Codex.

I5. **Each state has its own shape, motion and colours**. The colours are in `creature.js`, and on the creature alone. This is an exception to K1: blue there does not mean "waits for you". The page keeps them also beside a full set of the app's colours, because no app sends them. The ground under it is the app's. The creature is also the one exception to X6: nothing else on the page moves. While it hears, its head stays at the top middle, where it speaks from, so it looks as if it listens; into thinking it goes more slowly than into any other state (incantation C48). On every page the muted look follows that page's speaker, **Mute the voice**. Its mic, muted alone, changes nothing in the creature, which goes on with the room (incantation C55, GRIM-878). On a joined page (a phone's, or a guest's browser) muting the speaker mutes its mic too (GRIM-327).

| State | What it does | Leading colour |
| --- | --- | --- |
| Listening | wanders about | blue |
| Hearing | draws out thin, and each loud moment of the mic runs along it | green |
| Thinking | coils | yellow |
| Working | stretches out and travels fast | orange |
| Speaking | gathers, swells with Claude's voice and sends out rings | violet |
| The speaker muted, Starting, Stopping, No answer, No sound, and while voice is off | lies at the foot of the page and all but stops | grey |

With reduced motion it is one still picture for each state. In a pane under 420 px high it has no empty place and is faint all over. Where the browser can't draw it, it and its place are not there. It is hidden from a screen reader.

I6. **The three buttons are signs:** a microphone, a speaker and a red square (and on this computer's page in a browser a fourth, I36), each 22 px in a button of 40 px. A muted one has a slash through the sign and is filled in with `solid`, so it differs by more than the slash. A button that is off has a dashed border, and its sign stays readable. The words are the button's name for a screen reader, and a small label above it for the pointer and the keyboard. The pointer can go onto the label, and Escape puts it away.

I7. **The buttons** stand under the creature's place: `Mute the mic` or `Unmute the mic`, `Mute the voice` or `Unmute the voice`, and at the right edge `Stop voice`. A button changes its name and its sign only when the server's answer says so. **Stop** works with one press. It is red, because it ends something, and it is never off while the mic may be open.

While voice starts and stops, the same band shows:

| | Word | The mic | Text | Buttons |
| --- | --- | --- | --- | --- |
| Starting | `Starting` | `The mic is opening` | `The voice warms up, which can take a minute. Wait for the greeting before you talk.` | **Stop voice** |
| Closing (S8) | `Stopping` | `The mic is off` | `The last words are on their way to the chat.` | none |

## What was heard and said

I8. **Last heard** stands under the buttons when the server supplies no unified `lines` list (I28, I33) and stays in sight with them, because a wrong word there is the owner's reason to speak up. It shows the newest heard line, or `Nothing yet.` Where the notices and this line would leave under 90 px of the pane for the lines said, they scroll with the lines, and only the band stays. A new notice then brings that box to its top.

I9. A heard line of more than four lines is cut there and has **Show all**. Opened, it is at most 38% of the pane high and scrolls on its own. **Show less** folds it. In a pane under 420 px high it is cut at two lines. It stays open or folded when the next line comes.

I10. **What the chat said** holds the newest 20 lines, the newest last. The newest is in `text` and the older ones in `soft`, with a thin line between two. They scroll in a box of their own, because the band is see-through and no text may pass under it. The box can have the focus, so the arrow keys scroll it. Lines that came while the voice was muted are there too, so the heading does not say "aloud". When the server supplies `lines`, the page shows one list of what was said instead (I33).

I11. **The box follows the newest line** as long as its end is in sight. When the owner has scrolled up, it stays where it is, and a button at the bottom says `1 newer line` or `2 newer lines`. It jumps to the end. In a window that was hidden, it opens at the end.

I12. All words are text. Hidden characters are drawn as red codes, by the panel's rule P8, in heard and in said lines. Unlike a permission request, a line runs in the direction of its own language (`dir="auto"`, `unicode-bidi: isolate`). A forced direction would make Arabic or Hebrew speech unreadable, and nobody allows a command by this text.

## Before and after

I13. While voice is off there is no band, and the creature sleeps at the foot of the page. The page is a heading of 15 px, what the owner needs to know, and at most one solid button after the text. On a joined phone the **Remote** button (I36) stands in its row, after **Wisp settings**, and under the text where there is no such row.

| State | Heading | Below |
| --- | --- | --- |
| The guard failed | `Voice can't start yet` | the guard's line in an amber box, then `Do the install in a terminal, not in this chat. Incantation's README has the commands. Then type /incantation here again.` |
| Ready | `Voice is ready` | the sentences of S6.3, then **Start listening** |
| On elsewhere | `Voice is on in another chat or app. Stop it there first.` | `Say "that's all" to it, or press Stop voice if it has a page like this one. If its mic is muted, unmute it there before you speak.`, then **Check again** |
| Over | `Voice is off` | the reason (I15), **Start listening**, and then what the page still holds: lost lines, and either **What was said** (I33) or the last heard line and the lines said |

Once voice is over the server gives no heard or said word any more (S5.2). So in the state "Over" the page keeps the lost lines and either the unified **What was said** list or the last heard line and the lines said that it has already drawn. A page that is loaded anew has none of them, and shows only the reason and **Start listening**. A new start drops them.

In Codex each `/incantation` that the owner is to type is `$incantation`. The guard's line stays as it is. When it doesn't name an install (the two about README step 1), the sentence under it is `See Incantation's README, step 1. Then type /incantation here again.`

I14. **Start listening** is off, with a dashed border, until it has stood still for half a second. The half second starts again by the panel's rule P3. Focus never goes to it by itself.

I15. **Why voice is over,** in plain words:

| What ended it | Words |
| --- | --- |
| **Stop voice** on this page or on a joined phone | `Stop voice was pressed, here or on a joined phone.` |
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

I19. **The small form,** when the page is inside the chat: a mic sign, the state, and `Press Expand to use voice.` The state is `Voice is off`, `Voice is starting`, `Voice is on. Listening` (or another state word, and with the mic muted `Voice is on. Listening. The mic is muted`), `Voice is stopping` or `The voice server does not answer`. The sign is crossed out when voice is off or the mic is muted. Its one button is **Expand**, only where the app says it can put the page beside the chat, as in the panel's rule R1. There is no heard or said word, and no sentence in it, and no creature.

## In a browser

For Claude Code the page is in a browser (incantation C27). It looks the same. Its rules are only what differs (I28 and I33–I35 also apply in Antigravity and Codex MCP Apps once the server supplies `lines`).

I28. There is no **Last heard** once `lines` is supplied (in browsers and MCP Apps). The list of I33 does its work: the owner's newest line stays in `text` there (I35).

I29. Closing the page ends nothing, so no sentence says that it does. Before the start: `Closing this page does not stop the mic.` After a **Stop voice** with no answer: `No answer came. Look in the chat to be sure that the mic closes.`

I30. **The steps of a start** (incantation C199, C200; GRIM-877). After **Start listening**, and until the mic is open, the page is the heading `Starting voice`, `The mic is not open yet.` in `soft`, and I45's bordered list with four rows, at most 440 px wide. Each row has a sign of 14 px and its name: a check in `good` when it is done, the setup's waiting sign and a name at 600 for the one it is at, and an empty ring and a `soft` name for what is to come. What holds a step up stands under its name, 13 px. A start that ended has the warning sign and the `bad-bg` ground on the row it reached, with what happened and what to do, under `Voice did not start`, or `Voice may still start` when the chat's connection ended, and the button is back under it. **Wisp settings** and a phone's **Remote** stay. **Cancel** stands under the steps until the mic is open, and takes the press back (incantation C202). In the app, while the chat is busy or asks for an OK, the list of chats stands under the steps. Once the mic is open the list stands under the row of buttons, with the ground of the page, until the voice has loaded, and with two rows where no press was seen. After a press that opens the mic itself (incantation C201) the rows are Reaching the chat, Opening the mic, Loading the voice and Getting the chat ready: the last two go side by side, each with its waiting sign, and the list stays until both are done. The line above the buttons then says `You can talk already. The chat gets your words as soon as it is ready.`, and a busy chat's row says that the mic closes after 5 minutes. Only the waiting sign moves. A chat with an older mod tells no steps: then the words under the button are `The chat was asked to start voice. It starts when the chat is free. If nothing happens, look in the chat.`, until voice is on. After voice the page is back at `Voice is ready`, with no reason, because the chat has it.

I30a. **The pop-out sign** (incantation C28, GRIM-326) shows only on the page in Claude Desktop's Browser pane. It is the box with an arrow pointing out of it, the size of the band's text, right after the mic's state in the band's `small` `soft` line, with no button frame or padding. Its name and tip are `Open in your browser`. With no band (voice ready or over), it sits on its own `small` `soft` line at the top of the page. A press opens this page in the default browser, and the pane's copy ends. The pane's settings refusal points to it: `Wisp settings can't be changed in the Browser pane.` with the next step `Use the pop-out sign beside the mic's state to move this page to your browser.`

I31. When the sign-in is over the heading is `This page has ended`, and below it `Press Open page in the chat’s mic band, or type /incantation browser default. If voice is on, it stays on.` There is no button.

I32. Where the page names what does not answer, it is the Brigade service: `The Brigade service does not answer. The mic may still be open. To be sure, look at the mic band in the chat. The page keeps trying.`

I33. **What was said** takes the place of **Last heard** and **What the chat said** on the page of the chat that holds voice (incantation C48 and incantation C56, across both browsers and Antigravity/Codex MCP Apps). It holds the newest 40 lines of this voice in the order they were said: the owner's heard lines and the chat's spoken lines. Before the first line, it shows `Nothing yet.` in `soft`. The rest of I10 and I11 holds, and every new line counts for following and for the newer-lines button, a heard one as much as a spoken one. A page that gets no list draws I8 and I10 as before.

I34. **Each line says who and where** on a small line of 12 px, with a drawn sign, over its words: `You · PC mic` with a microphone, `You · phone` or the person's name with `· phone` and a phone, and the familiar name (`Wisp` by default, or the configured name) with a speech bubble. A thin line stands between two lines. A screen reader reads the who and where first. With the owner's display name set, `<name> (host)` stands where `You` stands (docs/spec/incantation/03-modules.md). `You`, or the name, names the mic, not a voice: the PC's mic hears whoever is in the room and a call's far side, so the label says where a line came from and proves nothing of who spoke.

I35. **The newest line of each speaker** is in `text`, the older ones in `soft`. A speaker is one source, name and phone together, so two people on phones are two speakers. A heard line that is one of the lost lines (I20) also has `May not have reached the chat` under it, with the warning sign.

I36. **Remote** (docs/spec/incantation/03-modules.md) is a fourth button with a QR sign, before **Wisp settings** and **Stop voice**, on every page: in a browser, in an app and on a joined phone. It opens a popover: the title and the switch on one row, the warning in one sentence of two lines on the amber ground, in `small` `text`, which is left out while nobody can join, under it, on macOS and Linux while the switch is off, one line in `text` that says to turn it on only on a network you trust (incantation C73; the switch's description names it, so a screen reader hears it before the press), **Your name** with **Save** in a compact row directly above the QR code inside the body (S5.5), and when the switch is on the QR code, under it one line in `text` that says how to join and on which network to go past the browser's warning, the link that joins in a read-only box on one line, as wide as the card, with **Copy** beside it (a tap or the focus selects the whole link, and a longer one scrolls inside the box), the join code in `text`, and **Joined** with its count. Below that in the body (whether the switch is on or off) sit the **Group rooms (2+ people)** switches (**Name-gated cues in group rooms**, default ON, and **Proactive in group rooms**, default OFF). Joined is one bordered list, a row of at least 44 px for each phone: the phone sign in `soft`, the person in `text` at 500, the phone's name under it in `small` `soft`, and **Remove** as a text button at the row's end, red on hover, which reads **Removing** and is off until the answer comes. With nobody joined, a dashed box says so. Once Tailscale is chosen the QR code is that link's, or its next step stands there, and the home link opens under a line of its own, **Someone here without Tailscale?**, right below. While that link is open, **Stop using Tailscale** is the first thing under **About this room**. While Tailscale is chosen and every phone came that way, no row says so. **Close** is at the foot. With Remote on the button is marked `live`, and that is the page's only sign of it: there is no notice under the buttons (revision 16). The popover takes the keyboard's focus when it opens, and its button gets it back when it closes, unless a press took it elsewhere. Escape and a press outside close the popover, by X3. The app's page in Codex and Antigravity has the same button and popover while the voice server hosts the room (docs/spec/incantation/03-modules.md). On a phone the popover opens by its button too. There one line under the switch says that off ends this phone's own page too; on the Brigade page **Open Voice** follows, a button as wide as the card, as **Open Brigade** is in the voice page's settings (I38). Then come **Joined**, the warning, and **Share this room**, closed, with the QR code, the link and the code. This phone's row has one more line in `small` `text`, that whoever removes it has to join again with the new link, which also describes its **Remove**; **Remove** brings **Join** back. A joined phone keeps its row while the switch is off or the room is blocked. The popover ends with **About this room**, closed each time the popover opens, a line of 44 px with an arrow at its end (GRIM-789). It holds, in `small` `soft`, what nobody needs at each visit: when the phone's browser shows a certificate warning, on which network to go past it and, in Claude Code's room, to compare its SHA-256; how long phones stay paired, on macOS and Linux when the room stops, and with a name of the owner's own which phones stay paired there; who sees the name; and on a phone's Brigade page where one's words go. On a phone the name of the person at the computer is there too. In a browser and on a phone it ends with **Renew certificate** while the switch is on, and **Erase phones, names and certificate**, red on hover, whose first press puts one question with **Erase it** and **Keep it** in its place; an app's page has the way to the browser in their place. When the certificate is what stops the room, or needs renewing, **Renew certificate** stands in the line that says so. A line stays in sight only when it changes what someone does next.

I37. **What the owner approved in the prototype**, against the panel's rules: the switch slides its knob (against X6), is green when on (against K2) and is 26 px high (against F6); the phone's Join fields use 16 px text, so a phone's browser does not zoom in (against T2). These are kept as approved; a change to them goes back to the owner.

I38. **The phone's mic** (docs/spec/incantation/03-modules.md) has no popover of its own beside Stop, and nothing stands under the row of buttons: a joined phone opens its page on the page alone, whatever voice does (GRIM-881). While no mic is open, the mic's button is `Use this phone's mic` and opens the mic in that one press; the voice's button is drawn as muted while the phone plays nothing yet, and one press plays the room. The creature does not sleep for that. Both are off while a press is under way. A small popover, `This phone` with one sentence and **Close**, opens under the row at a press that failed, and at no other time: why the mic did not open and what to do, or why nothing plays. I3's line says the rest: `This phone's mic and sound are off`, `This phone's mic is opening`, `This phone is reconnecting`, and where the mic went off by itself the reason in one line at 320 px, such as `Mic off: the line was lost`, until it is open again. With voice off the text before **Start listening** says that this phone's mic opens with voice. No line names another device: every mic is open at once. While the phone holds the mic, the page's mute button mutes this phone alone. On a joined phone I3 speaks of that phone's own mic: `This phone's mic is off` while it only hears the room (GRIM-846). The rest is **This phone**, a part of Wisp settings (I40), after the button that floats the creature: `Hosted by <name>` in `small` `soft`; while I3's line gives a reason, that reason in a whole sentence; for someone who gave no name, while no mic is open, a **Your name** field, in 16 px text as I37 says, whose name goes with the next press of the mic; **Sound**, a switch as the popup's are, on by default, with `In the same room as another device? Turn Sound off on one of them.` under it; where the phone's words go; and **Open Brigade**, a button across the width. On a phone a door, `Leave the room`, red as Stop is, stands before Stop's red square, whose label there is `Stop voice for everyone`. The door is never off, and shows Join's form again with the name alone to choose. The Join form is one column: each hint under the field it is about, both names marked optional, and **Join** across the width. The code has a field only when the link held none or the computer refused it.

I39. **This page's own mic** (incantation C28) has no button and no bar. On this computer's page in a Claude Code chat, while voice is on, the page takes the mic from the PC by itself, and one `small` `soft` line under the buttons, a `status` for a screen reader, says why the page does not hold the mic, with its next step after it, when the browser refused the mic (`This browser can't use the mic, so the PC's mic is used.`; in Claude Desktop's Browser pane it says nothing, at the owner's ask on 2026-12-23), the line to the computer was lost, or the service refused the take; or `The browser may ask for the mic again: its usual port was busy.` While the page holds the mic there is no line, at the owner's ask on 2026-12-09; with voice off, or the PC's mic holding with nothing to say, there is none either. The browser's own sign that the mic is on is the sign the owner trusts; the page draws none of its own. A heard line from this page is `You · PC mic`, as from ffmpeg, because it is the same computer's mic (I34). The page asks the browser for the mic only while voice is on, and lets it go within 2 seconds when voice ends, a phone takes the mic or the page closes, so that sign goes off.

I40. **Wisp settings** (incantation C56) is a quiet icon button on every page (Antigravity, Codex, the Claude Code browser page and a joined phone) beside **Stop voice** while voice is on and beside **Start listening** when `ready` or `over`. Its popover edits the familiar name, personality preset (Wisp, Crisp, Playful, Quiet — resetting starter cues while keeping custom cues), starter and custom voice cues (up to 8, cleaned to 28 code points, sibling toggle and remove buttons), **Preview cue** (heard at the computer), **Reset to Wisp**, and **Close**. Above them stand, but for a phone, the kept hearing, voice and mic, each with **Change** (incantation C63), which is never off. Where it can't open its step, a line under that row says why, and while voice is on the line has one button, **Stop voice and change**, which reads `Stopping voice` until voice has closed and the step opens. Opening it closes **Remote** and vice-versa. Escape closes it and returns focus to its trigger.

I41. **Who is speaking** (incantation C55), on this computer's page and every phone's, while the word is `Hearing` and a phone is joined. Each source heard now is a chip in a column at the left edge of the creature's place, under the word, so its head keeps the top middle (I5): a circle of 34 px, a 1 px `edge` ring on `ground`, its letters in `text` at 600, the same for everyone. A name of one word gives its first letter, of more the first and the last word's; two chips with the same letters show their first words, cut at 8. This computer's mic with no display name is the mic sign. What the place does not hold is one `+n` chip in `soft` with no ring. With no place (a pane under 420 px high, or no creature), chips of 26 px stand in the row after the word, three at most. A chip stays about a second after its person stops, and all go when the word changes; nothing moves (X6). A screen reader reads the group as one sentence, `Hearing Sam, on a phone and you, on the PC mic.`, and not in the live region (I24).

I42. **The app's page holds no mic** (docs/spec/incantation/03-modules.md). In Codex and Antigravity, where the browser page has I39's line, the row of buttons holds, right after the mic and the voice, an icon button with I30a's pop-out sign and the tip `Open in your browser`, while voice is on (GRIM-342). No line explains it. A press asks the voice server, which opens this page in the default browser itself; the page gets no link, and says `Opening this page in your browser.` under the row, or the refusal and its next step. That browser page is I28 to I39's, with the QR code and the join code, and the mic of I39 where its gates allow. The app's popover (I36) has the QR code and the link too, and **Open in your browser** as a text button in place of renew and erase. The QR button is lit from the page's own view, and the popover asks for its state only while it is open.

I43. **Chats** (incantation C124) is a second list in I36's popover, on every page that has the popover but the Brigade page, only while voice is on, and whether the phone room is on or off. It is drawn as **Joined** is: a title with its count, then one bordered list. Each row holds the chat's title in `text` at 500, cut at two lines, under it in `small` `soft` the name people say to it, its app, what it does now and its folder, such as `Chef · Codex · busy · harbour`, and **Remove** as a text button at the row's end, which reads **Removing** until the answer comes. The chat that runs voice stands first, as `this chat`, with no button, and neither has one whose link dropped. Under the list one line in `small` `soft` says that what is said goes to each chat's AI provider. Then **Can join**, with the same rows and **Add**, which reads **Adding**. One press at a time: the other buttons are off meanwhile. With three chats in, every **Add** is off and a line says to remove one first. Where nobody can be added, one line in place of the rows says why and what to do. A press that changed nothing says so in an amber note at the foot of the list.

I44. **The creature over other apps** (incantation C146) is the first section of **Wisp settings** (I40) on a joined phone, there only while this phone holds the mic and its browser can float a video: a button in words, `Float Wisp` with the familiar's name or `Close the window`, 44 px high, and under it a line in `small` and `soft` that says what to expect. A press closes the settings. A window that did not open is told in the band, under the sign buttons, in `small`. The window is a picture of 4 to 3 on the page's ground, with the creature as I5 has it and the state word under it in `window-state`, so it reads when the window is small. It has one word that the page has not, `Reconnecting`, while the phone's line is down. A mic that gives only silence is `No sound`, with `The mic gives no sound` at the right of the page's word, there also while the chat works or speaks, and a line under it that says what to do. The word is the room's with the mic muted too, as on the page; the window's own mic button, where the browser draws one, tells that it is muted. Where no graphics card draws the creature, the window shows its parts as soft spots in the same colours.

I45. **The installed app** (incantation C173) is the page of I28 to I39, signed in by a kept key, in a window of its own or in a tab, and only what follows differs. With voice off the heading is `Start voice in a chat`, under it I14's words on the open mic and one sentence on where the heard words can go, then one row a chat, with a thin line above and below each, all as wide as the text column: its title at 600 in the page's own text size, cut at two lines, under it in `small` `soft` its folder and when it was last active, and **Start listening** at the row's end in the neutral button, since no row is more the main one than another. Under the rows one line in `soft` sends Codex and Antigravity chats to their own page. With no chat the heading is `No chat is open`. Until the voice is ready the state word is `Voice is starting`. The mic hears before that, so the page says `The mic is open` beside it, has both mutes, and the line under it says that what is said goes to the chat. With the mic muted it says `The mic is muted`, and the line leaves that out.

I46. **What the page has for the app** stands at its foot while voice is off, under a thin line as wide as the text column, on this computer's page in a browser: **Install Incantation** when the browser can install it, or **Keep the app signed in** when the app was installed and has no sign-in, each a neutral button with one line in `small` `soft` under it, and **Sign out** as a text button while this browser keeps a sign-in, on the app's list with **Wisp settings** before it. A sign-in that was not kept, and a sign-out the service did not confirm, are told there in `small`, each with its next step. The Browser pane has none of it, and a page on a free port, while another program holds the usual one, has no install.

I47. **When the app has nothing to show** it says why with no button: `This app is signed out` and `Brigade is not running`, which goes by itself. Each names the command and the button that sign the app in again, the second one only for when a chat is open and this stays. While voice may still be on, I32's line stands instead. An app that is opened while nothing answers shows the same words on a page of its own (incantation C174).

I48. **A page that knows no chat** (incantation C175), a joined phone's included, looks as I13 to I15 say until **Start listening** is pressed. The press starts nothing. I45's list, or its `No chat is open`, takes the place of the heading, the text and the button. Its sentence on the open mic is this page's own, not the app's. The buttons that stood beside **Start listening** stand under the list. The page goes back to `Voice is ready` by itself once its chat is known. After the pick it draws that chat's voice as I28 to I39 say. When that chat reconnects while voice is on, `This page lost the chat you picked, so what is said does not show here.` and **Show it again** stand under `What was said`, in the place of its lines (incantation C176).

## What goes wrong

I20. Notices are the panel's amber ones, with its warning sign. They stand between the buttons and **Last heard**, or the list of I33.

| What | Words | Until |
| --- | --- | --- |
| A lost line (S5.5) | `This may not have reached the chat:`, its words, and `Look in the chat before you say it again.` Several stand under one heading, the newest last | the app says that it took the line, or voice starts again |
| `mic-fallback` | `The mic from your setup was not found. It listens with "USB Audio".` | voice is over |
| `stt-dropped` | `Something you said could not be written out. Say it again.` | the next heard line |
| `say-failed`, `say-no-player` | `The chat's last line could not be played. You can read it below.` | the next line said |
| Two `voice_view` in a row failed | `The voice server does not answer. If it has ended, the mic is closed. To be sure, press Stop voice or close this tab. The page keeps trying.` | one works |

In the last case the word is `No answer` and the mic's state `The mic may be open`, because the last state may no longer be true. The mutes are off, and **Stop voice** is not.

I21. A refused press shows the server's words under the buttons, by the panel's rule E5. A press with no answer says `No answer came. It may have worked, so look before you press again.` After **Stop** it says `No answer came. Close this tab to be sure that the mic closes.`

## Keyboard and screen readers

I22. The order of Tab is the order on the page: the mic, the voice, **Stop voice**, **Show all**, the lines said, the newer lines, the sentence. In Codex **Copy** comes before **Start listening**. The page has no keys of its own but Escape, for the label of a button (I6).

I23. After **Start listening** the focus goes to the state word, and after **Stop voice** to the heading `Voice is off`. So a second Enter never undoes the first. After a mute it stays on the button.

I24. **The live region says little,** because a loudspeaker's words go into the mic. It speaks the result of a press, each step of a start once (I30), a notice of I20, and why voice is over. It does not speak the state words or a heard or said line. A screen reader's user can read those on the page. With loudspeakers the mic can hear the screen reader too, so the README's advice to use a headset is for them as well.

I25. The state word is a heading of level 2, and **Last heard**, **What the chat said** and **What was said** (I33) are of level 3. The page's own name is a hidden heading of level 1. The lines said are a list.

## Sizes

I26. It works from 300 px. From 640 px the page's side margins are 24 px, and the column is at most 640 px wide and in the middle. The creature has the whole width of the page at every size.

I27. There is no second column on a wide page. The three answers are read from top to bottom, and the page has little to fill a width with.

## Components

Buttons, notices, icons and the focus ring are the panel's. These are this page's own, in `page.css` unless another file is named. Their sizes are in [DESIGN.md](../DESIGN.md).

- **Sign button:** a drawn sign of 22 px in a square, 44 px on touch, with a thin `edge` and the control's corner. Muted, it is filled with `solid` and has a slash. **Stop voice** has a red edge and sign. An off one has a dashed edge (I6, I7).
- **Label of a sign button:** small text on `solid`, over the button, for the pointer and the keyboard (I6).
- **Popover:** a box with a thin `edge` and a soft shadow. Its title and its switch or close stand on one row (I36, I40).
- **Switch:** a track with a knob that slides. It is green when on (I37).
- **Speaker chip:** a circle on `ground` with one or two letters, or a pill when it holds more. With no place for the creature it is 26 px high and stands beside the word (I41).
- **Said line:** a small line with a sign, who and where, over the words, and a thin line between two (I34, I35).

## Do's and Don'ts

They are in [DESIGN.md](../DESIGN.md), and are changed there.

## What the spec leaves open

These are this design's picks. Each needs a yes with the design.

1. **Single looks while voice is off.** S6.4 runs `voice_view` only while voice is on. The page also needs one call when it opens, when it comes back into sight, and on **Check again**. Without them it can't know which state of S6.3 it is in. There is still no polling.
2. **Check again** in the state "On elsewhere". S6.3 names no button there. Without it the page would say so for ever, also when the other voice has ended.
3. **The sentence stays at hand in Codex** (I18). S6.3 shows it before the start only.
4. **The state "Stopping"** (I7) for S8's `closing`, and **No answer** (I20). S6.3 has neither.
5. **`$incantation` in Codex** (I13). S6.3 has `/incantation` for both, and S7.2 has `$incantation`.
6. **`voice_view` has to say** why voice is over and which notices of I20 hold, each as a fixed word, with the mic's name for `mic-fallback`, and the words of each lost line.
7. **The state's colours** are on the creature alone, and the words stay neutral (I5). In Claude Code the word has the colour too.
8. **One more single look** when the app says that the model's `open_voice` was answered. Without it a page that the app draws before that answer would not show what the setup check found until the owner leaves it and comes back.
9. **Before the first answer** the page is empty for half a second, and then says `Connecting to the voice server.` When no answer comes it says `The voice server does not answer` and has **Check again**.
10. **On, with no reading of the mic.** The word is `On` and the mic's state `The mic may be open`, and the creature is as when the speaker is muted.
11. **A start that meets the last voice,** which has not closed yet, says under the button `The last voice has not closed yet. Press again in a few seconds.` **Check again** that finds no change says `It is still on there.`
12. **An app that takes no messages from a page** gets no **Start listening**, and the sentence `This app takes no messages from a page, so voice can't work here.`

Signed: design-voice-144, build-page-145 for picks 8 to 12, and build-creature-177 for the creature and the signs
