# Spec: the voice page shows who said what, and the creature attends while it hears

Status: Revision 4 drafted, not yet approved: it gives the holder back after a service restart (S3.2, S3.3, S3.9, claim 11). Revision 3 was approved by the lead, and the owner was told of the lead's approval. The owner approved the design on the final prototype: "This looks perfect. I love it. Let's do it." That covers the list's look, its words, the creature and heard words on the page. Revision 2 takes in the data-lens's findings (D1 to D7) and GRIM-213's tag; revision 3 takes in the spec pair's. Each finding and what was done with it are on GRIM-214. In force when the owner merges it.

Request: GRIM-214. It changes [spec 0028](0028-voice-page-in-a-browser.md): S2's "carries no heard word", the first point of S3.5, S8's **Never** and claim 7 of S9. It changes the Hearing row of [spec 0029](0029-incantation-creature.md), S2, and how the creature goes into thinking. Phone lines come from spec 0034, `0034-incantation-from-a-phone.md` on its own branch and not yet merged; this spec reads their tag (S3.7) and builds nothing of the phone.

Tier: Standard. No label of the sensitive list matches: no sign-in, key or stored data changes. Heard words take a new road (S3), so the data-lens read revision 1, and the spec pair read revision 2.

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. What the page shows](#s2-what-the-page-shows)
- [S3. How a heard line reaches the page](#s3-how-a-heard-line-reaches-the-page)
- [S4. The creature while it hears](#s4-the-creature-while-it-hears)
- [S5. Who could reach the heard words](#s5-who-could-reach-the-heard-words)
- [S6. How it is built](#s6-how-it-is-built)
- [S7. Claims](#s7-claims)
- [S8. Not in this version](#s8-not-in-this-version)
- [S9. Questions for the owner](#s9-questions-for-the-owner)

<!-- /toc -->

## S1. What it is for

**Objective.** The voice page in a browser shows what the owner said as well as what the chat said, in one list, and each line says where it came from. While the owner talks, the creature keeps its head at the place it speaks from, so it looks as if it listens.

The owner's words, on the list: "Right now, it only shows messages coming from you. So now we need it to show messages coming from me too and where they came from." On the creature: "when it's in the hearing, it travels back to the middle top where it usually is when you are speaking, and it kind of sticks there while it's listening to me, kind of to demonstrate that the creature is paying attention." And: "when it moves from hearing to thinking, it moves a bit too fast back to the middle. I would like it to travel a little bit slower." The free wandering while idle stays: "that is very perfect. I really love it." On the final prototype: "This looks perfect. I love it. Let's do it."

**Trade-off.** Interaction capability against security: the page can show a heard line only if heard words reach the Brigade service, which spec 0028 kept them out of. The owner's ask decides for the list. S3 keeps the new road narrow: memory only, one chat's connection, a short list, gone when voice ends.

## S2. What the page shows

1. **One list, "What was said".** In a browser, while voice is on, the box that held **What the chat said** holds every line of this voice in the order it was said: the owner's heard lines and the chat's spoken lines. Its heading is `What was said`. It holds the newest 40 lines: the service keeps no more (S3.4), and the page draws what it is given. The rest of I10 and I11 of the page's DESIGN.md holds: it scrolls on its own, follows the newest line, and has the newer-lines button. **Every new line counts** for following and for the newer-lines button, a heard one as much as a spoken one.
2. **Each line says who and where,** on a small line of 12 px with a drawn sign, over the words:

   | Line | Sign | Words |
   | --- | --- | --- |
   | Heard by this computer's mic | microphone | `You · PC mic` |
   | Heard by a phone the owner marked as theirs (spec 0034) | phone | `You · phone` |
   | Heard by another phone (spec 0034) | phone | the person's name, then `· phone` |
   | Said by the chat | speech bubble | `Chat` |

   The words of a line are drawn as today (I12): as text, with hidden characters shown, in their own direction. A screen reader reads the who-and-where first, then the words.
3. **The look** is look A of the final prototype: the who-and-where on its own line over the words, a thin line between two lines. The owner picked it over a column of its own.
4. **The newest line of each speaker** is in `text`, and the older ones in `soft`. A speaker is one `from`, `who` and `phone` together, so two people on phones are two speakers, and so are `You · PC mic` and `You · phone`. So the owner's last line stays easy to check, as **Last heard** (I8) is for in the other apps, also when the chat has spoken since. The page in a browser has no **Last heard** (I28), and still has none: the list does its work there.
5. **A lost line** (S5.5 of spec 0023) keeps its amber notice. Where a line of the list is one of the lost lines, it also has `May not have reached the chat` under it, with the warning sign. A page in a browser brings no lines (0028, S3.5), so it has none in this version. The mark is drawn by the shared page for the day another app gives the list.
6. **Where no list is given,** the page draws what it draws today. So Codex and Antigravity, whose server gives no list in this version, change nothing, and neither does a phone's page (S3.6).
7. **Nothing else changes:** the band, the notices, the live region (I24 says no line is spoken), and the states before and after voice. After voice the page in a browser shows `Voice is ready` and no list, as today (I30).

## S3. How a heard line reaches the page

1. **From the relay.** The relay's loop (`relayLoop` in `brigade/voice-relay.ts`) gets each delivery as the listener's output, `out`. Before `relayText` joins it into one line, the relay takes from `out` the person's words: each line that matches the listener's `Heard: "…"` or `Heard (after reply): "…"`, unescaped, one entry each, in order, with its tag (S3.7). Notices, `timing:` lines, `dropped`, `progress-due`, the `[voice]` label and `(heard while you worked)` are not words and never go. The held delivery carries its heard entries with it.
2. **When it is sent.** A held delivery's heard entries are sent once, in order, at the moment the engine takes the delivery: when `$.prompt.submit` is not refused, or when it rides a tool result as context. That moment is the line's place in the order (S3.5). A delivery refused and tried again is sent when a try is taken. One dropped after its last try is never sent. Each entry goes in an `engine.voice` call of its own: `{ heard: { session, text } }`. The relay reads the answer only for S3.9's refusal, and drops an error unread: a failure or a missing service changes nothing in what the relay hands the chat, every turn as today. When the relay unbinds, at the end of voice, it says so in one more call: `{ heard: { session, ended: true } }`.
3. **The holder.** The service keeps the list for one chat, **the holder**: the connection and chat id of the mod's `started` call (0028, S5). The holder is not who opened the page last. A `heard` call is taken only on the holder's connection, with the holder's chat id; any other is refused, with the service's fixed refusal and no word of the list. While no chat holds voice, as after the service starts, the refusal is a second fixed one, **no holder** (`SEAT_REFUSALS.noHolder` in `brigade/service/words.ts`, `heard: no chat holds voice`), so the mod can tell the two apart (S3.9). A relay of an older build reads no answer, so the new refusal changes nothing for it. Each refusal of a `heard` call writes one fixed line to the service's log, which names neither the chat nor any word.
4. **In the service's memory, and nowhere else.** The list holds the newest 40 lines, each cut at 4,000 characters. It is emptied at each `started` (the same chat's included, so a new voice never shows an old one's lines), at the relay's `ended`, when the holder changes, whenever a call finds no listener (`readMic()` is empty), and when the service stops. No heard word goes to a file, a log, an error message, the mic band, a refusal, or any tool's answer. The answer to every `engine.voice` call is fixed and holds no heard word: `{}` for `heard`, and the answers of 0028, S5 for the rest.
5. **In order, with no clock.** Each time a heard line comes, and each time a page asks for the view, the service first reads `run/spoken` and adds to the list the spoken lines that are new since its last read, by the rule that the page uses today (`addedTo` in `page.js`). The service has its own copy of that rule in `brigade/voice/browser.ts`, tested on the same cases as the page's. Then it adds the heard line. So a spoken line read before the engine took a heard line stands before it.
6. **To the page.** `voice_view` gives `lines`: each `{ from, who, phone, text }`, `from` being `mic`, `phone` or `chat`, the newest last. The service serves one page at a time: each `open` makes a new sign-in and ends the one before (spec 0021, S3). With each `open` the service notes the connection and chat id that asked for it. `voice_view` gives `lines` only while that page's opener is the holder. When the holder changes, or another chat opens a page, the page that is there gets no more `lines`, and shows the chat's lines as today until the holder opens a page again. Any other page, a phone's page of spec 0034 included, gets no `lines`. `heard` stays empty, and `said` stays as it is, for a page of an older build.
7. **Who said it,** read from the tag the line came in with (spec 0034, S9.1):

   | Tag | `from` | `who` | `phone` |
   | --- | --- | --- | --- |
   | `[voice]` | `mic` | `You` | none |
   | `[voice from the owner on "<phone>"]` | `phone` | `You` | the phone's name |
   | `[voice from <person> on "<phone>"]` | `phone` | the person's name | the phone's name |

   The tag is taken off the words. A name holds only letters, digits, spaces and hyphens (spec 0034, S6.1); a tag that does not match one of the three is a `mic` line with its whole text. Until spec 0034 is built, every heard line is `[voice]`.
8. **`You` names the mic, not a voice.** The PC's mic hears whoever is in the room and a call's far side, as it always has (brigade.md, row "Heard turns"). `You · PC mic` says where a line came from; it proves nothing of who spoke. The page's DESIGN.md says so beside the label.
9. **After a service restart.** The holder is kept in memory only, so a service that starts again has none, and refuses each heard line with **no holder**. When the relay is bound (it is the chat that started the listener) and gets **no holder** for a heard line, it sends `{ started: { session } }` once, as voice start does (0028, S5), and then the same heard line once more. A second **no holder** for that line is not answered again: the line is dropped, and the next line tries once more. If the `started` fails or is refused, the line is dropped too. An `ended` refused with **no holder** is dropped and sends no `started`: that voice is over. The relay reads the answer as the mod reads any refusal (`browserAnswer`), and compares it with `NO_HOLDER` in `brigade/voice-relay.ts`, its copy of `SEAT_REFUSALS.noHolder`: the mod imports nothing of the service's, and a test holds the two equal. On the other refusal, **not the holder**, the relay sends nothing more: another chat has called `started` since, and the relay never takes voice back from it (S5). Lines heard before the restart are gone with the service's memory, and the list starts from the first line after it. **The page comes back by hand.** A page's token ends with the service (0021, S3.8), so the page that was open says that it has ended; the owner opens it again from the chat that holds voice (Open page in the mic band, or `/incantation browser`), and that open makes the chat its opener. The relay opens no page by itself here, as after a reload (`showVoicePage`'s `mayOpen`), so a page the owner closed stays closed. In either order, a page opened by the holding chat gets `lines` once the relay has sent `started`. Until the first heard line after the restart, it shows the chat's lines as today. The calls stay one at a time and in order (S3.2).

## S4. The creature while it hears

1. **Hearing keeps its head at the top middle.** While hearing, the creature's head goes to the top middle of its place, the point where it gathers when it speaks, and stays there for the whole state. It does not wander. The rest of it reacts as today: drawn out thin, and each loud moment of the mic runs along it from head to tail. This adds "its head stays at the top middle" to the Hearing row of 0029, S2.
2. **Into thinking it is slower.** Into `thinking` the creature changes at under half today's pace (a blend rate of 1.5 a second for 3.6), and its head follows on a spring half as stiff, which firms up as it gets there. Every other change keeps today's pace.
3. **Listening is unchanged.** The free wandering, its speed and its turns stay as they are. After hearing it starts again from where it is. Working, Speaking and Muted are unchanged.
4. With reduced motion it is one still picture for each state, as today, the Hearing picture included.

## S5. Who could reach the heard words

What is new is that heard words sit in the Brigade service's memory, and that the page shows them. Spec 0028's S7 holds for all else.

| From | What they could reach | What stops them |
| --- | --- | --- |
| A website in the owner's browser | The page's answers | The checks of 0021, S3.3, as they are: the origin, `sec-fetch-site` and the token |
| A session in another chat, steered by text it read, calling `status` as its mod | Read the holder's lines on a page it opens; put false `You` lines in the list | The holder is a connection, not a named id (S3.3). A call on another connection is refused. A `started` from another chat makes it the holder, and empties the list first (S3.4), so it gets none of the earlier lines and the first chat's next lines are refused |
| A steered model with browser tools, in the pane of the chat that holds voice | The heard lines on the page | Nothing new: the same words are in its own chat |
| **A model, an extension or the browser's own AI feature that reads the page in the owner's default browser** (0028, S5.3) | The heard and spoken lines, sent to that reader's own provider, which may be another company than the chat's. And the other way: heard words, the room's and later a phone person's, are outside text that this reader reads and may act on, in the owner's browser | **Nothing.** A new outward flow, and a new route for outside text to a reader: `not approved` until the owner names both (S9.1). Spec 0028's S7 accepted this reader for a page that held no heard word. The attack side has had no review of its own (S9.1) |
| A phone of spec 0034 | Heard lines of the owner or others | It gets no `lines` (S3.6). Whether it should is spec 0034's question |
| A program of the owner's account | The newest 40 lines of this voice, in the service's memory | Nothing here. It runs as the owner and can read the chat too. Residual, as for the spoken lines |
| A file, a log or an error | Nothing | No heard word is written by the service or the mod (S3.4), and the tests force an error in the heard path (S6). The system's crash dumps hold the service's memory as they hold any program's |

**What the security docs change.** This weakens a control that the threat model names, so it is a step-5 checkpoint for the owner (S9.2). Each sentence that changes, and what it becomes:

- `threat-model.md`, the boundary "A request to the local web server", **Crosses**: "the newest 20 lines Claude said" becomes "the newest 40 lines said in this voice, the owner's heard lines among them, for the page of the chat that holds voice".
- The same boundary's Incantation point: "It opens no microphone and no heard word reaches it." becomes "It opens no microphone. It shows the heard lines of the chat that holds voice, held only in the service's memory (spec 0035)."
- `brigade.md`, **What the page shows**: "It never shows a heard word: the service has none." becomes the holder's list of S3, and where it is held.
- `brigade.md`, the data row for the page: the newest 40 lines said, heard ones included; where they live: the service's memory until voice ends, and the page's memory.
- `brigade.md`, the row "Heard turns": where it lives gains "the Brigade service's memory, for the holder, until voice ends; the page"; who reads it gains the row of the default browser's reader, `not approved` until the owner names it.
- Spec 0028: S2's "carries no heard word", S3.5's first point, S8's **Never** and claim 7 each get a line that points here.

## S6. How it is built

**Files.** `brigade/voice-relay.ts` gives each heard turn and its `ended` to `voice-page.ts`, which sends them. `brigade/voice/browser.ts` keeps the holder and the list and answers `lines`. `brigade/voice/page.js` and `page.css` draw it. `brigade/voice/creature.js` gets S4. `brigade/voice/states.html` gets the list's states. `brigade/voice/DESIGN.md` changes I5, I10 and I28, and adds the list's rules and S3.8's sentence. Specs 0028 and 0029 get a line at each changed place that points here. Then the security docs of S5. No dependency.

**Tests.** Before each change, a test that fails without it:
- the order of S3.5;
- a `heard` call from a second connection that names the holder's chat id is refused, and its words reach no list;
- a `started` from another chat empties the list;
- the list is empty after `ended`, after a new `started` in the same chat, and when no listener is found, checked on the service's own state;
- `lines` go only to the holder's page;
- every `engine.voice` answer is fixed and holds no heard word;
- an error forced inside the heard path leaves no heard word in `service.log` or any other file the service writes;
- the tags of S3.7, a broken one included;
- the page draws the list, follows a new heard line, and keeps two phone people as two speakers;
- the relay takes one entry per `Heard` line from a delivery that also holds notices and a `(heard while you worked)` prefix, and no notice;
- a delivery refused twice and then taken sends its entries once, after the spoken lines read before it was taken; one dropped after its last try sends none;
- with `engine.voice` failing or the service gone, the relay still hands every heard turn to the chat;
- a page opened by chat A gets no `lines` once chat B has called `started`;
- the service's copy of `addedTo` passes the page's cases;
- with no holder, a `heard` call gets **no holder**, and with another holder, **not the holder**; each writes one log line that holds no heard word and no chat id;
- a bound relay that gets **no holder** sends `started` and then the same line, once, read through the mod's own `browserAnswer`; on **not the holder** it sends nothing more, nor for an `ended` refused with **no holder**;
- after a restart, a page that the holding chat opens before or after its `started` gets `lines`.

**The restart check, scripted, for revision 4.** A test in `brigade/voice/browser.test.mjs` runs a real service on its own address and folder, holds voice, signs a page in and relays a line. It closes the service, starts a new one on the same address, and connects the mod again. Then it checks that the old page has ended, that the relay's own `sendHeard` (exported from `brigade/voice-relay.ts`), reading each answer through the mod's `browserAnswer`, sends the line, `started` and the line again, that a page opened again shows that line and the next, and that `service.log` holds one `voice heard` line with no word and no chat id. It ends no member, so it runs in every check. What it does not cover is the engine's own path from the listener to the relay: a live check in a Claude Code chat (restart the service with voice on, open the page again, say a line) covers that, and as it ends every member, the owner runs it at a time they pick.

**By eye, with the owner.** The built page, list and creature, is set beside the final prototype: look A, the 12 px who-and-where line, its signs and the thin line between two lines, the head at the top middle while hearing, and the slower way into thinking. The owner's yes goes on GRIM-214.

**End to end, once, by hand:** start voice in Claude Code, say a sentence, and see `You · PC mic` with the words and then the chat's answer under `Chat`, in the default browser and in the Browser pane. Stop voice, and see `Voice is ready` and no list. The pull request says that it ran.

**Rollback:** revert the pull request. Nothing is stored, so there is no data to undo.

**Checks:** `athanor run check`, `athanor run plugin-test`, `athanor run validate`, and `node --test brigade/voice/browser.test.mjs brigade/voice/server.test.mjs`.

**Never:** a heard word in a file, a log, an error or a tool's answer; a heard word to any page but the holder's; a change to how the listener hears or what it writes.

## S7. Claims

1. With voice on in a Claude Code chat, that chat's page shows each heard line and each spoken line in the order they were said, the newest last, within a second of the chat getting it.
2. Each heard line from this computer's mic says `You · PC mic`, and each spoken line `Chat`, each with its sign. A tagged phone line says its person and `phone` (S3.7).
3. The newest line of each speaker is in `text`, the older ones in `soft`. A new heard line is followed like a spoken one.
4. A heard line is held only in the service's memory: no file the service or the mod writes holds it, an error in the heard path included.
5. The service takes heard lines only on the holder's connection with the holder's chat id, and gives `lines` to no page but the holder's.
6. The service's list is empty after voice ends, after any new start and when no listener is found.
7. In Codex and Antigravity the page does what it did: their tests pass unchanged.
8. While hearing, the creature's head stays at the top middle of its place for the whole state, and the rest of it reacts as today. Into thinking it is slower, as on the final prototype. Listening wanders as today. The list looks as look A of the final prototype. The owner says yes to both on the built page, on GRIM-214.
9. Whatever the service does, the relay hands every heard turn to the chat as today.
10. A heard line is sent to the service once, when the engine takes its delivery, and never for a delivery that was dropped. The one exception is S3.9's one resend of a line refused with **no holder**.
11. After the Brigade service restarts while voice is on, the next heard line makes the chat that holds voice the holder again, and that line and the ones after it show on a page that chat opens. A heard line the service refuses leaves one line in the service's log, with no heard word.

## S8. Not in this version

The phone and its names (spec 0034), and whether a phone's page gets the list; the list in Codex and Antigravity, whose server would have to give `lines`; a list that stays after voice ends; a heard line that is shown before the chat has it; a page that opens again by itself after a service restart, or that says on the page why heard lines are missing before the next one comes (the service log says it).

## S9. Questions for the owner

1. **The default browser's reader.** When the page opens in your normal browser, an assistant you let drive it, an extension, or the browser's own AI could read your heard words on it and send them to its own company. Those words, and later a phone person's, could also steer that assistant, as any text it reads can. Is that all right, both ways? Drafted: yes, as the price of the page, recorded as accepted; the other way is a list only in the Browser pane beside the chat. The adversarial-lens has not read this spec: one more review pair this round is past the limit of two, so it is yours to ask for.
2. **The security docs.** S5 rewrites the threat model's "no heard word reaches it" and three rows of brigade.md. Drafted: yes, as S5 words them.
3. **Answered:** the look (A), the labels (`Chat` included), the creature, and heard words on the page: "This looks perfect. I love it. Let's do it.", by voice, as the lead passed it on.
