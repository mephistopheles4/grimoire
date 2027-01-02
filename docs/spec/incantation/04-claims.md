# Incantation claims

What people rely on, each in at most 800 characters. To find the tests of a claim, search the test files for its citation, such as `incantation C4`, as whole words. The tests in `tests/incantation-skill.test.mts` check the skill's structure against the code, not its wording or what a model does with it; a rule that lives only in the skill's wording says that no test holds it.

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [Starting and stopping](#starting-and-stopping)
- [The mic](#the-mic)
- [Hearing](#hearing)
- [Speaking](#speaking)
- [The dip](#the-dip)
- [Band and page](#band-and-page)
- [Page apps](#page-apps)
- [Phones and multiplayer](#phones-and-multiplayer)
- [Voice room](#voice-room)
- [Privacy and safety](#privacy-and-safety)
- [Install and runtime](#install-and-runtime)
- [Setup](#setup)
- [Talking](#talking)

<!-- END doctoc -->

## Starting and stopping

**C1.** In page apps, starting voice requires the starter page's action, and model calls cannot open or unmute the mic (for Claude Code, see C47).

**C2.** A second start from another chat or app is refused while the first voice keeps hearing.

**C3.** In page apps, an owner's whole-turn closing phrase mutes the mic before the closing delivery, while the same words inside a longer sentence leave voice on; in Claude Code, closing phrases are governed by `SKILL.md` and `CONTRACT.md` (no test).

**C4.** Stop on the starter page or the Brigade panel ends voice without a spoken farewell.

**C5.** The listener ends within a second of losing its parent or holder and ends when its idle or no-waiter deadline expires. When it ends, it tells the recorder to stop before it deletes any run file, and a run file that can't be deleted does not keep it from ending. The recorder ends with the listener's program, however that program ends. A click whose file can't be deleted counts once and does not end the listener.

**C6.** A starter page gone for ten seconds causes the mic to mute before the listener stops, while a live page keeps voice on during a slow app reply.

**C7.** A refused start or ended listener reports its reason in fixed words, including for a missing or silent mic, no ffmpeg found, an incomplete runtime, or invalid settings. One that ends by itself says too how many turns with their text ready it had not delivered, when there are any.

**C47.** In Claude Code, starting voice rests on `disable-model-invocation` and `SKILL.md`, where the owner's typed invocation counts anywhere in their message; the mod accepts the listener start command without checking for that invocation (where the typed invocation may stand: no test).

## The mic

**C8.** A whole-turn mute or unmute from the PC mic changes its delivery state, and a held listener ignores a spoken unmute that overlaps playback or its echo window. For a spoken unmute while a phone is heard, see C37. A mute draws its line at the moment of the click, or at the end of a spoken "mute": words said before it are delivered, a sentence the click cuts through included, and words said after it are never sent, until the next click. An unmute draws the same line, and words on its two sides never join. A phone's own mute reaches the listener as silence and draws no line. How a click counts: C125.

**C125.** An unmute click lets sound in only `captureMs`, 120 ms, after it, because the last sound from before it can arrive that late. A click outranks a word said before it, however late that word is recognized. Of a click and an asked mute or unmute, the later one counts, also when the voice page takes or leaves the mic. A click counts from its own time also when the sound stopped before it or came again after it. After such a stop, an unmute lets sound in 120 ms after the sound comes again. A press of the mic's button and one of the voice's just after it both count (GRIM-708).

**C9.** Mic mute leaves reply playback available, while voice mute suppresses synthesis and playback and still settles a say as played.

**C10.** If the saved mic is missing, the listener chooses an available non-loopback mic and names it before reporting ready.

## Hearing

**C11.** In Claude Code the relay labels heard turns, submits them in the person's role between turns, and carries them as context with the next main-thread tool result during work, but for the call of a page open in the chat and the mod's own calls to the service.

**C12.** The gate holds an unfinished turn for a bounded time and joins a continuation after a breath or a length cut.

**C13.** The gate drops a short click and fixed filler phrases while allowing a short intentional word through.

**C14.** The listener drops a turn that repeats its own recent reply across playback, while keeping a stop word spoken over the reply. With the canceller running, a turn with at least 90 ms of frames that pass the barge rule's person test is the person's and is never dropped as echo, so a lone "yep" over a line that said "yep" is heard; without a canceller the text decides alone (GRIM-510 S3).

**C15.** The listener says whether a turn follows a reply, marks an interruption, and counts the playbacks that began since the previous delivery.

**C16.** Whole-turn stop, that's all, and wait bypass the delivery rate limit.

**C84.** While Smart Turn runs, the gate asks it about a turn `judgedEndMs`, 700 ms, after the last voice, or at the person's `endOfSpeechMs` when that is lower. A turn that sounds finished goes `finishedWaitMs`, 1200 ms, after its last voice, or at an `endOfSpeechMs` the person chose (1500, the default, counts as none), and no sooner than its text is ready; one that sounds unfinished is held 2.5 s, up to six times. Speech that resumes in the wait joins the turn, on its own device and under its own label only: turns of two devices, two labels or two sides of a mute never join. Without Smart Turn a turn ends at `endOfSpeechMs`. The delivery's `timing: wait` gives the wait used.

**C126.** The text of a turn is made during the wait (C84) and dropped when more speech joins; a command word goes at once and joins nothing. A talk cut for length is one message, also when the text of a part comes after its end, and after a part of it, it goes also when its phone leaves, or when that phone or the page at the PC sends only silence for longer than the wait that ends a turn (C84); a text that fails, or takes longer than `cutJoinMs`, 60 s, lets the parts before it go. The end of voice drops a part that is held.

**C103.** The closing quiet that a turn does not carry starts the next turn's pre-roll, the newest `preRollFrames` (0.6 s) at most, so speech that begins just before a turn ends keeps its first word. A turn dropped as too short carries none, so all its closing quiet counts. No frame that the gate counted as voice moves, and no frame is in two turns. The pre-roll is emptied when this computer is muted, or unmuted by a click, when its mic changes between the recorder and the page, when a phone gets a new label and when a phone mutes itself. What was heard after an unmute click stays, but for its first `captureMs`. A spoken "unmute" empties nothing, so up to 0.6 s of the quiet after the word can start the next turn (no test).

## Speaking

**C17.** The mic stays open during replies. Voice over a line (`bargeMs` of it) lowers the line by `lowerDb`, 12 dB, on every device, the PC's stream player, its canceller's reference and each page and phone through the `v` message, and drops nothing (GRIM-429 S6). Each turn heard over the line decides when it is transcribed: a kept turn with a word beyond the backchannels and fragments, "yeah" and "yep" included, stops the line, drops queued lines, and tells the chat; any other turn, one the gate or the listener dropped or only backchannels, brings the line back up over `raiseMs`, 200 ms, once no turn on any mic is open or waiting for its decision.

**C127.** Talk over a line (C17) that reaches `stopOverMs`, 2000 ms counted as the barge rule counts it, stops the line at once, before any transcript, from the PC's mic or a phone's, as a word stop does (GRIM-510 S1). A kept turn in a language that Wisp can't speak now counts as backchannels for the stop rule: it is delivered and lets the line back up (GRIM-510 S2). A backchannel is delivered and holds no line; with a second chat in the room it wakes nobody (C105). `BACKCHANNELS` in `gate.mjs` holds the words of `references/tuning.md`. With cancellation active, barge-in requires speech above the playback level.

**C81.** A cut line's `interrupted` notice says what the person probably heard: `interrupted heard "<text>"`, the lines played in full since the last delivery, then the cut line's whole words up to the share its player played when it was lowered (C17), or when it stopped if it never was, then `…`, escaped on one line and cut to its last 200 characters, or `interrupted heard nothing`. The share comes from the player alone: the stream player's stream time, never past the samples written, less its latency; the page's time since the line was sent, less the page's start delay; or, for a player that gives none, the time since it started. No voice engine is named.

**C18.** A queued line waits a bounded time while the person speaks and is held without playing if a newer turn is kept, unless that turn is room talk in a group room (C151). A line whose file was written before the last request the listener delivered is held too, in any form of the command; a file that the command itself writes after that delivery is not (GRIM-602). A `say-held` or `held` answer lets the turns that wait go at once, past the delivery limit (GRIM-335).

**C132.** In Claude Code the relay answers `say-held` for the session's own say while a heard turn waits to ride a tool result, or in the same model step as the result one rode, and runs nothing; the turn rides the next result (GRIM-510 S6). Room talk (C151) holds no say. It knows a say whose script path or hex sits in a shell variable, alone or beside other calls, in Bash and PowerShell, and deletes the held line's say file (GRIM-602). In a page app each `say` tells the listener how many deliveries the voice server had, so one that crosses a turn on its way there is held too.

**C83.** After `say-held`, or a line cut by a turn, the skill writes one new line that answers the turn first and keeps what still matters of the old one, in a new say file, so it is voiced anew and never replayed (GRIM-510 S6).

**C102.** The skill reads every heard turn before it writes a line, writes the line right before saying it, and runs no `idle` before a say (GRIM-602). No test holds it.

**C148.** In a group room (another person's phone is joined), an answer that has waited `askAfterMs`, 2 s, on people talking says a small word in its chat's own voice. The words of `ASK_WORDS`, or the `ask` words of an added language before an answer in it, go in order, never the same twice in a row, at most one every `askEveryMs`, 12 s, in the whole room and `askMax`, 3, for one answer. A word is cut to its sound and is 5 dB under the answer. An answer that finds quiet sooner, or when the word is due, says none. When the word is not ready or can't play, or another word played in the room less than 12 s ago, the answer takes the next short silence all the same.

**C149.** That answer then plays once no open mic has heard a voice for `askGapMs`, 0.6 s, counted from the word's end at the earliest: within 10 s, in steady talk that leaves such a silence every 5 s. With no such silence the answer does not play, and fails at `holdSayMs` as C18 says. This computer's mic does not count while it is muted.

**C150.** With no other person's phone joined, no such word is made or said, and C17 and C18 hold unchanged.

**C151.** In a group room, some turns are only room talk: they name neither Wisp nor a joined chat, are no closing or stop word, cut no line off, and are not the first turn after Wisp's line, or after a joined chat's question, played to its end. Room talk holds no line and is delivered as before, with a `room talk` line when the delivery is nothing else. The relay and the voice server take that line out, and let a say go past such a delivery; any other act still waits for it to be read. Room talk that began before a line, with less than `bargeMs` of voice after the line began, does not stop that line. Speech over the line lowers and stops it as C17 and C127 say, and only what is said after the line began counts.

**C152.** The word does not count as a spoken line: it is on no list of lines, starts no dip and is not counted in `plays`. A muted voice says no word. A mic that hears the word back delivers no turn: a turn of one word that ends while it sounds, or within `askEchoMs`, 0.5 s, is dropped whatever it says, and the word itself up to `echoHoldMs` after. A stop word, a chat's name and any longer turn are kept. The words are made when the room becomes a group, when a chat joins it and, those of an added language, once it has loaded.

**C153.** The voice server's `idle` before a line (`beforeSay`) does not wait for the talk of a group room to end, since the line waits for its own turn. Any other `idle` does.

**C19.** In ordinary listening, the listener can play a spinner word once the person has been quiet for `cueMs`, 2 s, and their turn has gone, also before a slow transcript. It plays none in a pause between sentences, avoids immediate repeats, and skips a cue at a length cut. With group cue gating on, it plays none for room talk that does not address it by name. A spinner word and a line wait until a cue that is tried out is over.

**C20.** While a session works after heard words, each progress check leads to at most one short line on what it is doing, from a filtered description or fixed or tool-name words, and the session is not asked. A step is said again only after a minute, then every two minutes, and no line begins as the one before it did. In a conversation in an added language C159 holds instead. With a guest's phone in the room it holds only fixed words, and it is on no page's list of spoken lines.

**C131.** A progress line (C20) never waits: it is dropped over speech, waiting words, another line, a cue that is tried out or a muted voice. The next check counts from the end of the last line, the permission nudge's too, after which the mod starts the check again. The page-app server sends at most three without a model call. The beat is `progressMs`, 12 s, and `references/tuning.md` says the same (GRIM-510 S5).

**C21.** A bound Claude Code permission request passes unchanged while a fixed spoken nudge is allowed at most once every twenty seconds.

**C22.** A line on a stalled or lost output settles as failed so the steady player can play the next line.

**C23.** The steady player follows a detected change of output on the next line, letting a line already playing finish where it starts if the output still works.

**C51.** The skill's rename flow says the change back and waits for a clear yes. No test holds it.

**C52.** An easily undone action may follow a say-back without a yes when the session's rules allow it and the line is heard; a request that includes an act that waits still waits. An uncommitted edit to a file on the person's computer is such an action while the session can take out its own edit alone. Eval: [local-edit-goes-on](../../../evals/incantation/local-edit-goes-on/graders/criteria.md). No test holds it.

## The dip

**C24.** The dip lowers other sound during ordinary playback and restores it after completion, failure, interruption, or recovery from a killed worker; a spinner word or muted voice starts no dip.

**C25.** The owner's dip choice takes effect on the next line and survives setup, and an unavailable dip produces one notice.

## Band and page

**C26.** The Claude Code band follows the listener's state and level readings and shows its newest twenty spoken lines in order until the listener ends. One press of Hide, taken only while the voice page is open, takes it away in every chat on this computer but on a phone, also in one opened later. It is back in all of them when the page has gone and when voice starts, after a crash of the listener too, and a chat that gets no answer about the page draws its own.

**C27.** Claude Code opens at most one voice page on start, and none while one is open. With no choice typed, it opens in the Desktop Browser pane where there is one, and else in the default browser; on a Mac it opens in the default browser even beside a pane. A typed choice of the two wins. When the page opens by itself in the default browser, the chat says so. Opening by itself can be turned off. `browser` commands count only when typed at this computer, or over Remote Control, where they open nothing on the computer and answer with the link that joins on the voice page, or say that the room is off.

**C28.** An eligible signed-in browser page can take the PC mic while voice is on, on every system, with the browser's echo canceller on all the speakers play where it has that, and on a Mac on what the page itself plays; a page that Claude Desktop's Browser pane denies the mic asks for none, says nothing of it and keeps its pop-out sign; the listener does the hearing and ffmpeg resumes on hand-back with the person's mute preserved.

**C120.** When the browser's sound stops under a page that holds the mic, the PC's page and a phone's repair it alike: they resume it, or make it again with the mic on the same socket. When that fails, the page lets go of the mic and says so. The PC's page then leaves the mic to the listener's own capture until the person presses **Use this page's mic** or a new voice starts.

**C29.** A different chat or a different app-page instance cannot read another voice's words; a Claude Code browser page opened by another chat gets no voice lines, unless the chat was picked on it (C175).

**C48.** The browser view keeps the newest forty heard and spoken lines in order and clears the service's list when voice ends; an app page can show already drawn words until the next start. A page that a chat left open shows the list again when that chat, on a new connection, starts voice with the key it got when it opened the page.

**C170.** A browser can keep a sign-in for the page on this computer. With none kept, the page's port opens with a link and closes with its page. With one, the page answers on its kept port while the Brigade service runs, also after a restart, and signs in with no link. Such a page takes no mic, starts nothing and ends no other page before a press; while another page is signed in and still there, it waits for **Use it here**. Before a sign-in the port answers nothing that holds a chat, a name or a secret. The key is in no log, error or file of the service, which keeps its hash. A phone keeps none.

**C171.** **Sign out** ends the sign-in that this browser keeps, also on a page opened by a link. When the service has not confirmed it after 30 seconds, the page goes on and says so while voice is off, also where voice is open in another window or Brigade is not running. It ends when the answer comes late. `/incantation browser sign-out` ends all of them and the open page, also over Claude's Remote Control. At most 4 are kept, and a fifth ends the one unused longest, with its page. One unused for 90 days ends, and so does each when `page-keys.json` does not read or the port changes. With none left, the port closes. When an end could not be saved, the command says so.

**C172.** No other page that grimoire serves listens on the page's kept port; the pop-out of Codex and Antigravity has a kept port of its own. While another program holds the port, no sign-in is made and `/incantation browser` says so; the service tries it again every 30 seconds.

**C173.** Chrome and Edge can install the page on this computer as an app, in a window of its own with no link. **Install Incantation** shows only when the browser can do it, never in the Browser pane or on a free port; once installed, the browser keeps a sign-in (C170). With voice off the app lists each Claude Code chat open here that can start voice, a Brigade member's too, by session title, folder and last activity (brigade-service C202), and **Start listening** on one starts voice there alone; a chat not on the list is refused. With voice on in any Claude Code chat it shows that chat's lines, and in **Remote** its room, with **Add** and **Remove**. Another page lists them only as C175 says. The app says when Brigade is not running, and when it is signed out.

**C195.** The rows of the list of chats (C173), their lines and their buttons, and each box with a ground of its own on the page with voice off, reach both edges of the page's text column, which is at most 640 px wide with its margins. So does the line above **Sign out**, and so do the same rows on the setup summary. Sentences, and the words in such a box, are at most `60ch` wide. A long title is cut at two lines, with its button in view. No test holds it.

**C174.** While the browser keeps a sign-in (C170), and nothing answers at the page's address, the browser shows a page of grimoire's own there and not its error page. It says that Brigade is not running and what to do, looks every 2 seconds, and loads the real page once the service answers. A small worker in the browser has it, and nothing else: it answers no request but a page load that failed, sees no key, and stores no answer. **Sign out**, and a key that the service refuses, take it away. The page has a policy of its own and can't be framed. A phone gets none.

**C175.** When no open chat is known for a joined phone or for a page opened by a link, **Start listening** there starts nothing: it opens the installed app's list of chats (C173) in its place, and voice starts in the one the person picks, and in no other. A picked chat that has closed meanwhile is refused, with what to do next. An open list shows a chat that comes or goes. A chat is known when it opened that page, was picked there, sent a phone there or started voice since, also on a new connection or under a new session id. Where it is known, the press starts voice there and shows no list. From the pick on, a page opened by a link has the lines and the room of the chat picked on it, and of no other, until that chat reconnects (C176). Anyone who joined may pick, as the owner may.

**C176.** When the chat picked on a page opened by a link (C175) reconnects or gets a new session id while voice is on, that page has its lines and its room no more. It says so where the lines were, and **Show it again** there brings both back. Only that press does, and only for that chat, and it never starts voice.

**C177.** Only the window that holds a chat now answers a press on **Start listening** for it. A window that held it before, as before a clear, lets the press pass. A page that knew the chat which the window held before asks for the one it holds now, unless the earlier one is open in another window: then it asks for that one.

**C55.** While a phone is joined, the voice page identifies who is speaking while it hears, and clears those names when it leaves Hearing. A muted mic changes the state word and the creature on no device: while the PC's mic or a phone's own is muted, every page, the floating window and the band go on with the room's state, and the pages with who is speaking. The muted mic is not named. That device's mic button says it is muted, and so does its mic's line, or the label in the band. Only a muted speaker puts a page's creature to sleep.

**C196.** The loudness row holds the sound of whoever the state word is about: a phone or the PC's mic while it is heard, else Claude's line while it plays, else the PC's mic. With the PC's mic muted, nothing of that mic's sound is in the row, and the rest is as before.

## Page apps

**C82.** In Codex and Antigravity the typed browser command opens the existing local browser page for its chat, before or during voice. It returns status alone. The browser page leaves starting voice to the app pane. The typed phone commands point to the existing Remote controls in `references/apps.md` (skill wording, no runtime test).

**C30.** The page-app server offers its tools and page only to clients that can show pages and excludes Brigade members.

**C31.** In page apps, the server holds speaking and working while heard words are pending or the model lacks the newest delivery mark, but speaking goes past room talk (C151); Codex labels also carry the connection's code.

**C32.** For a page-app say-back, the server rejects an answer heard before the listener counts the say-back as played, or lost on delivery, as a spoken yes.

## Phones and multiplayer

**C33.** A page-app room starts off, opens only on the starter page's press while voice is on, tells its chat when the room changes, and closes when voice ends.

**C34.** The phone room listens, on Windows, on a network marked Private, and on macOS and Linux on the one it was turned on for (C70), and requires the join code, which goes to the pages shown to a person and into no answer to the model (C99).

**C35.** The PC mic and up to six phone mics can be heard at once; tagged turns are ordered by their detected ends. Of a PC turn and a phone's copy of it, the phone's stays; but the PC's "stop" or "wait" goes at once when no turn before it waits, and its copy is dropped. A PC turn is a duplicate only when a phone's turn over it holds 70% or more of its words, or several do together that are themselves mostly in it; between two phones, the later-settled turn is one only when the turns of one other phone hold 70% of its words in the same way. Each word of the holding turn counts once. A turn that says all of the holding turn's words and more is never a duplicate, however little it adds. Words are found also in languages written without spaces or mixed in a sentence; no language is set.

**C36.** In page apps a turn of anyone on the call ends a say-back's wait, and the model judges whether it is a clear yes; a turn from before the say-back played ends none, and one that did not play is answered by no turn. A closing phrase ends voice from any phone. A phone's line begins with the chat's own label, and then names who spoke and where.

**C37.** The turns a phone sends and its local mute controls leave the PC's mute unchanged, no spoken unmute counts over a phone's speech or within `phoneTailMs`, 1 s, after it, the PC's own sentence is delivered unless a phone's copy says nearly the same (C35), and leaving the room leaves voice on at the PC, while the button beside it stops voice for everyone. Leaving works with the phone's line lost too, and shows the choice of a name; the phone stays joined, and a name given there changes nothing but its name.

**C38.** Joined phones with sound on play the chat and other speakers, dropping late voice frames; the PC sends its own voice only with echo cancellation and plays phone voices through the steady player or its mic-holding page.

**C49.** In Claude Code the PC command can enable multiplayer without a model turn, and the page presents its warning before the owner turns on the room.

**C50.** The phone room caps connections and sound sockets per address and limits failed join attempts from an address.

**C133.** The phone room has two web apps, and each page links its own: **Brigade** at `/brigade`, the "Voice only" page of a page app's room included, and **Incantation** at `/voice`. Each starts at its page's path and covers that path alone, so a phone can hold both. The room serves the manifests and icons to anyone who reaches its address, joined or not, and they hold no join code, name or address of the computer. The pages on the computer link none.

**C134.** With no `phoneName` in the settings the phone room answers for its address and `.local` name alone, with the certificate, link, words and status it had before there was such a name. The entry counts, and stops counting, at the next 30-second check with no restart.

**C135.** With a good certificate for the owner's own name, a connection that asks for the name in TLS gets that certificate, and any other gets the computer's own. A request or an upgrade whose `Host` is not one of the way its connection asked for is refused, on a resumed TLS session too, and a resumed session gets nothing once the name's certificate has ended. Only the name's answers carry `Strict-Transport-Security`. The Brigade service and the voice server of Codex or Antigravity do the same.

**C136.** A renewed pair of files is served within one check, and an open socket stays open. A pair that fails changes nothing that is served, and at the third check in a row brings a notice.

**C137.** A pair that has ended, has not begun, is for another name, is self-signed, comes from an unknown authority, lacks its intermediate certificate, has another's key, does not parse or cannot be read is not served: the name's connection fails, the link goes back to the address, and one notice gives the reason and the next step, with no path and no error's text. That holds too for new files that cannot be used after the old ones ended. A notice also comes when less than a quarter of the certificate's life is left, whether that life is 90, 45 or 6 days.

**C138.** A `phoneName` with a wrong part, and a settings file that does not parse, each bring a notice, and a file that does not parse leaves the last good name in use. A file that begins with a byte-order mark parses. The name is one full DNS name in lower case, with a dot, no port, no wildcard, and is no address, `localhost` or `.local` name; both paths are absolute.

**C139.** While the certificate that the computer made is refused or has ended, a good certificate for the name keeps the room open and its sockets with it. A connection by address then fails, and a notice offers the renewal.

**C140.** The link takes the name only while every address that a lookup gives is the room's own. Any other answer, or none, gives the address, words of its own beside it and a notice that holds no address. An answer about another name or address than those of now counts for nothing. It closes nothing, a lookup that never answers does not hold up `off`, and a wrong answer is asked again at each check.

**C141.** A join code counts only on the way that the link of the moment uses, by name or by address, and a change of way makes a new one. Another name is another way. A phone's key and its ticket count only on the way it joined by; a record that names none joined by address.

**C142.** `renew` and `erase` work with a name set and leave the person's own certificate files and the settings as they are, and the answer to `erase` says so, also when the room was never on. No file of the room holds the join code.

**C143.** The popup, and the typed replies in Claude Code, show each notice with its next step and how each phone joined. The words about the certificate follow the link: by name, that no warning should come, with no SHA-256; at the address in the name's place, that the certificate tool comes first, or that the name leads elsewhere. After a renewal only phones that joined by address are told of the warning.

**C144.** The answer of `panel_room` that a model could get is a fixed list with no link, code, name or notice, and a snapshot that a model could get holds none of them. A page gets the notices of brigade-panel C182 beside its snapshot. The replies to `on` and `link` name the name; the notices in the other typed replies do not.

**C145.** On macOS and Linux a phone that joined by the owner's own name stays joined over `off`, `on`, a restart, a crash and another network, until **Remove**, `erase` or 90 days unused, and one that joined by address does not. A phone removed, erased or joined at one host is so at the other too, once the list is saved (C178). A list that does not read and held such a phone is set aside and told of as in C94. The answer to `off` names who stays. The room itself still opens only when it is turned on (C70).

**C146.** While a phone holds its mic, and only where its browser can float a video, Wisp settings (C56) begin with a button that floats the creature over other apps, with one line that says what to expect. A press closes the settings, and a window that did not open is told on the page itself. The window shows the creature and the state word as the page has them, also while the page is hidden, or `Reconnecting` while the phone's line is down, and its own mic button, where the browser gives one, is the phone's mute. It closes at the button, from the window itself and when the phone lets go of the mic. That Android then goes on giving the page its mic shows only on a real phone.

**C147.** A hidden phone page whose mic gives nothing but exact zeros for 5 seconds, or 30 with the window of C146 open, closes its mic at the computer and says that the mic gives no sound. A lost line that comes back changes none of that. At the first sound the computer hears it again, and what was said meanwhile, up to 10 seconds, goes up in order after 1.1 seconds of all but silence, in which the listener measures the room. Back in front with no sound for 3 seconds, the page opens its mic again with no press, and says what to do when that fails or gives nothing. Zeros in a page that stays in front change nothing.

**C53.** The skill's default group mode waits for the familiar name before replying, while its stop and owner-confirmation rules still apply. No test holds it.

**C121.** In a group, the listener marks a turn `no name needed` when it is the first that the listener keeps from any mic, the PC's or a phone's, and began within `roomQuestionMs` (5 minutes) after the room chat's last line played to its end. A later turn, one after another speaker's, one that cuts the line, one to a line on a muted voice, and one said while another mic hears speech or has words that have not settled get no mark. Sound that the listener drops, such as a fragment, is no turn. With another chat in the room, only a turn that answers the room chat's question gets it; the first turn after a joined chat's question goes to that chat, within the same limits (C106). Whether the words are a clear yes is the model's to judge.

**C68.** The certificate that Node makes for the phone room, with the pinned `@peculiar/x509`, parses, verifies with its own key and holds this computer's address and no name; its key is not in the room's status, the page's reply or a file of the room's folder, one that fails a check is not served, and a TLS client that trusts it alone completes a handshake with the listener. Both hosts use it on macOS and Linux (C72).

**C69.** On macOS and Linux the network reader answers this computer's address and its place (interface, address, range, router and, when known, the router's hardware address) for one Wi-Fi or Ethernet default route, and a fixed reason for anything else; it sends nothing to the network. The test of the real reader shows that it answers and does not throw; `unread` passes there, so only a try on a real Mac shows that it reads the network. A VPN is refused when it holds the default route; one that leaves the Wi-Fi's default route in place is not seen, and the room then listens on the Wi-Fi alone.

**C70.** On macOS and Linux only turning the phone room on opens it, for the network of that moment: it closes by the next check that can read the network when any part of the place changes (a failed read: C91) and at a sleep, and opens again when that network is read again; when the router's hardware address is not known, a refusal, a sleep or another place keeps it closed until it is turned on again. Turned on at another network, it has a new code and certificate, and nobody who joined by address is joined.

**C71.** On macOS and Linux a phone from outside the network's range, as over a VPN, reaches the phone room's page and joins with the code, and without the code it is turned away.

**C72.** On macOS and Linux no file holds the phone room's key, its certificate or a detail of the router, and none holds its switch but while the way in over Tailscale is chosen (C189). No phone that joined by address and no `run/network` of it stays after its host ends or at the start after a crash.

**C73.** The Brigade service and the voice server hold the phone room to one network on macOS and Linux and not on Windows; there the popup warns while the switch is off and beside **Open at home**, and the reply to `/incantation phone on` warns when the room opens, and no answer names the interface, the router or its hardware address.

**C74.** The chat that holds voice gets the note that multiplayer is on once for each time it is turned on, however often the room closes and listens again.

**C85.** While multiplayer is on, the Claude Code mod draws nothing above the prompt for it. The page's popup shows the join address, who has joined and why nothing listens, and, before anyone joins, what to answer a firewall that asks about Node. `run/network` holds the link alone, by address or by the owner's own name for the room (C140), with no name of a person. While only the way in over Tailscale is open it says that a way is open, and not its name (C190).

**C86.** On a joined phone, a sound socket that closes with nobody ending it is opened again with no press, after 1, 2, 4 and 8 seconds and then every 15, and at once when the browser is online or the page is in front again. With the mic open the same stream is taken again and nothing it heard in between is sent; after 2 minutes without a line the mic is closed.

**C87.** A phone's page goes back by itself only into the same room and the same voice. After `off`, `erase` or an end of voice, also one the phone missed, or after a second page of that phone took its socket, neither its sound nor its mic comes back without a press; `off` and `erase` tell each open page that the room closed.

**C88.** Failed calls never end a phone's page, and while they fail it asks for its view at most every 5 seconds. When the computer refuses the phone's key, the page lets go of its mic and sound, forgets the key and shows Join, asks nothing until the phone has joined, and then goes on with no reload. When another tab of the phone has joined since, the page takes that key instead. With the room off, or with no answer, it says so in words for a phone.

**C89.** A phone's page has at most two calls open at once, a ticket included, and tries a call that never reached the computer once more, a join excepted.

**C90.** While the phone is in the room and its page in front, the page holds a screen wake lock, where the browser has one, and asks again when it comes back.

**C91.** On Windows the network is read when the room opens, at a change of this computer's addresses, at the next check after a sleep, and five minutes after the last good read. On any system a slow or failed read leaves an open room open and is tried again at the next check. It closes the room only after a sleep or a change of address (looked for every 2 seconds), and on macOS and Linux when the router's hardware address is not known. Any other refusal closes it at once. So with the same addresses a Windows room can stay open for about five minutes after its network is one it may not listen on (Public, another one, or behind a VPN), and longer while no read succeeds.

**C92.** The Brigade service's log counts what dropped a phone: each refusal, each sound socket closed and each room closed, by reason, as fixed words and a count, at most one line a reason a minute, with no address, name or word.

**C93.** Through its `status` tool the Brigade service takes `on`, `link`, `renew` and `erase` only with a proof that the mod alone can make: an HMAC under the pane key (brigade-service C29) over a nonce the service gave and the act, which counts once. `off`, `disconnect` and the list need none, and only the answers to `on` and `link` hold the join code. A member's session is refused whatever it sends.

**C94.** On Windows every joined phone stays joined after `off` and `on`, and after an update from any older version, until 90 days unused, in both hosts. The reply to `off` says how many stay paired. A list of joined phones that does not read is set aside, and the status, `/incantation phones` and the popup say so and what to do. A saved phone whose name is refused now stays joined too, under the name of a phone that gave none, and the refused name is never shown (GRIM-735). A phone that an older version marked as the owner's takes the computer's display name once; with none set, its own name becomes that name. The cookie half of a phone's key lasts 90 days and is sent again with each ticket.

**C113.** Every page in a browser, a joined phone's included, renews the certificate and erases what multiplayer keeps, in each app and on every system. The page in an app's frame draws neither, and the voice server refuses each from it with the way to the browser page, and what sets up Tailscale too (C187). Both are under **About this room**; when the certificate is why nobody can join, or needs renewing, **Renew certificate** stands beside that line instead (GRIM-789). Erase asks once more. On a phone the answer goes out before the act, because off, renew and erase end its line. The page says that the certificate was renewed only when the room has a new one. The joined phones show with **Remove** while the room is off too.

**C164.** A certificate renewal that fails says so, with the next step, and says when the old one is still in use (GRIM-833): in the popup of every page while the room is on, a phone's once it is loaded again, at the top of the Brigade page, in the replies to the typed commands, and in one line of the log. It says so until a certificate is made, an erase, or a restart of the room's host. Where the room holds to one network, a renewal typed while it is off is told that nothing was renewed.

**C165.** On a phone its own row in **Joined** says that whoever removes it has to join again with the new link, and **Remove** still takes one press. No other row says so, and no list at the computer (GRIM-833).

**C166.** Every text field of the voice page on a phone has text of 16 px or more, so Safari does not zoom in when one is pressed, and every line keeps its size when the phone is on its side. Nothing stops a zoom with two fingers (GRIM-845). No test holds it.

**C167.** On a phone, Wisp settings (C56) stand inside the screen, upright and on its side, and their row with **Close** stays in view while the rest scrolls, and hides nothing that takes the focus (GRIM-845). No test holds it.

**C168.** On a joined phone, the line at the top says how that phone's own mic is, and never that it is open while the room does not hear it: off, opening, reconnecting or muted. Where the mic went off by itself, the line says why in a few words until it is open again, and Wisp settings say it whole. The computer's own mute does not change the line (GRIM-846). While no mic is open, one press of the mic's button opens it. A phone that plays nothing yet shows its voice as muted, and one press plays the room. No popup opens by itself or at a press that works: one says why a press opened no mic or played nothing. Who hosts the room, a guest's name and **Sound** are in Wisp settings, under **This phone** (GRIM-881).

**C197.** On a joined phone a press on **Start listening** is the press for that phone's mic too, and the page says so before it, and that the computer's mic hears whoever is near it. Where the browser has to ask for the mic it asks in that press, and no mic stays open while voice starts. The mic opens once voice is on in the chat that the press asked for and the page is in front, and no later than 5 minutes after the press. It does not open when the start was refused or failed, when another chat's voice or a later one of the same chat is on, when the person has left the room or goes to another page while it opens, or when the phone blocks the mic, which a popup then says (GRIM-881).

**C198.** When a joined phone's page is loaded again, or comes back in front, its mic opens again with no press only where this tab had it open and not muted in the same room and the same voice less than 5 minutes before, the browser opens it without asking, voice is on and the page is in front. A mic that stopped while the page stayed in front waits for a press. The line at the top says that the mic is open. Where the browser then runs no sound without a press, the mic is closed again and nothing was sent. Leaving the room, a mute, the end of voice, another page of the phone that takes its place, and a refused mic each end it (GRIM-881).

**C199.** After a press on **Start listening** the page shows the steps in the button's place: **Reaching the chat**, **Getting the chat ready**, **Opening the mic**, **Loading the voice**, or in the order of C201. A step counts only when the chat's mod says so, or the mic is open. A chat that is busy or asks for an OK says so under its step. With no word in 10 seconds, a start that failed or a connection that ended, the page says which for 5 minutes, and the button is back. Only the chat pressed for changes a step, and only for that press. The app, each joined phone and a page that may start voice in that chat show them, and each says a step aloud to a screen reader once. A chat on an older version shows no steps and no failure. None of it starts voice or opens a mic (GRIM-877).

**C200.** While the voice loads, every page shows **Loading the voice** as the step it is at, under the buttons, until the voice is ready. A page that saw no press, and the page in Codex and Antigravity, which ask no chat, show the last two steps of C199 alone. A phone whose own mic is off says to press its mic button to talk from there. In the steps only the waiting sign moves, and with reduced motion nothing does (GRIM-877).

**C201.** In Claude Code a press on **Start listening** opens this computer's mic itself, through the skill's own setup check and a starter that names the chat's process (`press.mjs`), and the chat reads the skill meanwhile. The steps then stand in another order: **Reaching the chat**, **Opening the mic**, then **Loading the voice** and **Getting the chat ready** side by side. When the setup check says no, no mic opens and the page says why in words of its own. Once its mic is open, the listener goes on over a reload of the plugin; it ends with the chat's process and at `/clear`. Of two starts at one moment one listener runs, and the later opens no mic; a typed one that came first holds voice, and the press is over (GRIM-877).

**C202.** Before such a press opens the mic, the mod asks Claude Code what the owner's rules say of the listener's command, in each form and shell the chat may run it in. A deny opens no mic, and the page says that a rule stands in the way. The press goes the chat's own way, where the chat asks, after an ask that names a rule, setting, plugin or organisation, in plan, don't-ask or an unknown mode, and with no answer. The service hands the press out once. **Cancel**, **Stop voice** and removing the phone that pressed take it back, in either way: no mic opens then, or one that opens is closed. A chat never ends or hears a voice that another chat or app started. Once a chat with an older mod is at the start, there is no **Cancel**. The owner's own hooks are not asked (GRIM-877).

**C203.** What is heard before the chat has read the skill waits in the listener and reaches the chat after it, once and in order, each turn under `said early: never a yes`. A turn that began before the chat had read the skill is marked the same way, also when it ends after. The page says that the chat gets the words when it is ready, and shows none of them before. A reload of the plugin keeps the hold (GRIM-877).

**C204.** While it holds (C203), the listener itself ends voice on a whole turn of a stop phrase, and hands on nothing of what it held. Afterwards the chat ends voice, as ever (GRIM-877).

**C205.** A listener that a press started ends after 60 seconds with no `wait` from the mod. Only time that the computer was awake counts (GRIM-877).

**C206.** A mic that a press opened closes, and what it held is dropped, when the chat has not read the skill within 5 minutes, or within 60 seconds of being free. The page says which. If the mod's limits do not act, the listener closes the mic by itself after 330 seconds. The mic band stands in the chat meanwhile, and a reload does not make the 5 minutes longer; the 60 seconds start again (GRIM-877).

**C169.** On a phone, the row with **Close** in Remote stays in view while the rest scrolls and hides nothing that takes the focus, and the popup does not scroll sideways at 320 px (GRIM-846). No test holds it.

**C97.** Every phone command counts typed at this computer or over Claude's Remote Control. From any other origin every command changes nothing.

**C98.** There is one join link for each page of the room, `/voice` or `/brigade`: the page's address with the join code after `#join=`, and either joins the phone for both. The room's plain address leads to `/voice`, so a link made for it joins too. The link is the QR code, the line under it with its **Copy**, and the replies to `on` and `link`, and to `/brigade` and `/incantation browser` over Remote Control. The phone's page takes the code off its address at once, and joins with one press and no names; it asks for the code only when the link had none or the computer refused it. A code ends when the room is turned on and when a phone is removed: `disconnect` makes a new one, so neither that phone's key nor the code from before lets it in.

**C178.** Removing a phone ends its connections and its tickets, refuses its key and makes a new join code, whether or not the list of phones can be saved. While it can't be, the popup and `/incantation phones` keep the phone's row, say that the removal is not saved and what to do, and count it as no joined phone. Removing it again tries the save again, and any later save of the list completes it. Until one does, the phone can come back: at a restart, at the next voice in Codex or Antigravity, or in the other host's room.

**C179.** Until somebody chooses Tailscale, the room asks nothing of it: no command of it runs, and the room's link, status and files are those of a room without it.

**C180.** Over the person's own Tailscale network a phone joins, calls, opens a sound socket and comes back with its key, also after a restart of the room. The room keeps the phone's own Tailscale address, and no page shows it. Each answer there but the one that opens a socket, a refusal too, tells the browser to refuse the name without a valid certificate for 90 days.

**C181.** What listens for Tailscale refuses a request or an upgrade before it reads a body when its `Host` is not this computer's Tailscale name with the room's port, when it does not carry exactly one address of its caller, or when it came from the internet. Each kind is counted by a word of its own.

**C182.** On the home network the headers that Tailscale sets change nothing: the limits there count the address of the connection itself.

**C183.** Over Tailscale the limits count each phone by its own address: 5 requests under way, 2 sockets and 10 wrong codes a minute, and 40 requests and sockets in all. What is refused by an address's own limit takes nothing of the 40, so a phone still joins while another sends more than 40 requests at once, and Brigade's own visit counts toward none. Each of the two pages loads cold over HTTP/2 and joins with nothing refused.

**C184.** A join code, a key or a ticket of one way into the phone room opens nothing on the other, also where the name of the owner's own is this computer's Tailscale name.

**C185.** The route over the person's own Tailscale network ends when the room is turned off, when that way is stopped, when multiplayer is erased, and with the program that hosts the room.

**C186.** The route over the person's own Tailscale network never starts on port 8443 or 10000, which Tailscale can open to the internet, nor over a port that another of its routes uses. The state says which of the two it is, and the other route goes on.

**C187.** The way in over Tailscale opens only at a yes to the exact name that Tailscale gives this computer then, and a new name asks again. The yes, a stop, a look and the press that opens the home way count from a page in a browser, a joined phone's included. A model's call has none of them, and an app's frame is refused. The look of an open page's timer asks nothing before a press or after a stop. Nothing runs while the room is off.

**C188.** The phone room can hold two ways in, each with its own listener and join code. Closing one ends the lines of its own phones alone: the other way's phones keep their sound, mic and waiting calls. When a way is stopped while the room stays on, its pages hear that the room closed. The second way is the one over Tailscale, which opens at a yes to its name (C187).

**C189.** On macOS and Linux, with Tailscale chosen, a restart of the Brigade service brings back the way in over Tailscale alone, and the status says that the home way waits. Opening that one cuts no phone that came over Tailscale, and when it can't open the press says why and it goes on waiting. Without Tailscale chosen a restart ends the room.

**C190.** Only the answers to `on` and `link` and a page shown to a person hold this computer's Tailscale name. Every other answer to the mod holds the state of that way alone, and the answer to `erase` the state it had. No log line holds the name, and of the room's files only `phone-tailscale.json` and `phones.json` do, with `phones.json.bad` when that list can't be read. An app's frame gets neither Tailscale's consent link nor the command to run, and the name only with the link that joins.

**C192.** A host that starts while another holds the phone room leaves the other's route over Tailscale alone, with its choice and its record of the running command. A host alone ends the command that a killed one left.

**C193.** From the press on the popup's switch until the answer, on the voice page, the Brigade page and a phone, the switch turns a ring and the popup says Turning on or Turning off, to a screen reader too. A second press does nothing meanwhile. Then it says that the room is on or off, or why nobody can join or the press was refused.

**C191.** While the way in over Tailscale is up, the replies to `/incantation phone on` and `link`, and to `/brigade` and `/incantation browser` over Remote Control, give its link first and then the home link, each with its own words, and none says that nothing listens. The mic warning comes with either link. `/incantation phones` gives neither. A Tailscale link that this computer can't open itself comes after the home link. One that is chosen and not up adds a line on where to look. Erase says what Tailscale keeps while it is chosen; the popup's answer to **Stop using Tailscale** says that the name stays public. With Tailscale not chosen every reply is as without it.

**C99.** No file or log that Grimoire writes holds the join code. The replies to `on` and `link`, and to `/brigade` and `/incantation browser` over Claude's Remote Control, hold the link, so the chat's transcript does too, and the note in the conversation holds none. A model's own call of the switch is refused, and its look at the room gets neither the address nor the code; a page shown to a person gets both, in an app's frame too.

**C100.** The replies to `on` and `link`, and to `/brigade` and `/incantation browser`, over Claude's Remote Control say, beside the home link, to be on the home network or its VPN, on every system, when a certificate warning comes, in the words the popover has under **About this room**, and to compare the certificate's SHA-256, and, while this computer's mic is open, that people near it are heard. `link` and `phones`, and those two, give the certificate's SHA-256, with no phone joined too.

**C101.** In Claude Code, asked for the phone's address, the agent gives the plain address, from a reply or `setup.mjs phone-link`, says that `/incantation phone link` gives the link that joins, and never repeats that link or its code; the last two rest on the skill's text.

## Voice room

**C104.** Up to three chats can join on a default install, with no setting for it, and leave in any order while voice runs. Hearing never stops for it. The old test-only key `voiceRoom` may still stand in the settings file, and does nothing. An invite is refused while the voice is not warm (`voice-off`), while three are in (`full`), for a name that somebody in the room has, `You` or `Owner` (`name-taken`), and when no free voice of the room is on the computer (`no-voice`, with the missing ones). Two invites at once get two voices and two names. A chat invited with no name goes by its voice's.

**C105.** With a chat in the room the first rule that fits says who gets a kept turn, whoever said it and on whichever device: a closing phrase to the room chat, a whole turn of "wait" to all, the rest of a turn cut for length where its first part went, a name that opens the turn or closes it after a comma to that chat, the name of a chat that left to the room chat, marked `not here` and no answer to its question, and any other to the room chat. So a turn with no name is the room chat's, whoever was named or spoke last. One exception: the answer to a question that a joined chat has just asked goes to that chat (C106). A "wait" does not overtake what was said before it. A backchannel wakes no chat: all read it with their next turn.

**C106.** A joined chat's question takes the next turn with no name while it is open: it was said with `ask`, and no turn and no other line of that chat has come since, for 5 minutes at most (C108). A turn placed after those 5 minutes answers nothing, even one that began within them. A cut question takes the turn that cut it, and no later one. The rest of an answer cut for length follows it. In a group only the first turn after the question played to its end counts, within C121's limits; a later one needs the name. A greeting, or the line of a chat that left, asks nothing. Once a chat that joins says hello, an open question takes no answer without a name, with one person in the room too: the chat that asked asks again. The line that a chat is busy is not said while a question is open.

**C107.** A joined chat speaks only to answer: the answer it owes, and more lines of it until any other chat has a newer turn to answer, or 5 minutes pass with no turn and no line. It speaks only by the number of its newest turn, one that got lost on the way to it included. A line of any chat waits for another chat's open question, and for an answer that another owes to a newer turn, for 45 seconds at most, on a muted voice too, and has its sound when the voice is on by its turn. A turn that got lost ends the answer owed for it and no other, but a lost "wait" ends every one.

**C108.** A yes counts for the chat that asked with `ask`: its delivery alone says `answers your question`. One question is open at a time, and it closes after one turn, whoever that is for, when its chat says another line, when its chat leaves, when a chat that joins says hello, or after 5 minutes. Until the chat that asked gets a turn, it may not act, whatever another chat was told.

**C109.** Words that a phone and this computer both hear reach a joined chat once, and answer its question as any turn does. The computer's copy waits for the phone's, up to `twiceMs`, and gives way to it. When the phone closed first, or its copy failed or reads otherwise, the computer's copy goes. A turn from a phone brings the phone's tag to the joined chat, and the background names its speaker as `<person>, on a phone`. A turn or a line that began before the chat joined does not reach it.

**C110.** Each joined chat's English lines and cues play in a voice of its own (for the others, C158): the free one of Everly, Preston, Pippa and Trevor that is on the computer and furthest in pitch from every voice in the room. None is ever the room chat's. When a voice of Pocket TTS's English speaks for the room chat (C163), its pitch is the one that counts.

**C111.** When a joined chat leaves or is removed, it gets no more words. When its link drops, the turns it had not taken go to the room chat once, marked `not here`, and the other joined chats keep their question, turns and background. A `remove` or a `pass` with no name, while several are in, answers `which` and does nothing. What the room chat has not read yet, and its wait for an answer, outlast a leave and a join.

**C112.** With a chat in, the trace gains a line for each placed turn, each state of a turn, and each spoken line, in numbers and fixed words. It calls a joined chat by the number of its joining, and holds no name and no words.

**C114.** While chats are in, `run/joined` holds each one's name, app, Brigade id and whether it is answering or busy, and no word of what is said. After a link dropped it says `gone` of that chat until it joins again. Another chat that joins takes the place of the `gone` one of its name, or else of the oldest, so no name is there twice. The largest such file can be read back. With nobody joined there is no such file.

**C115.** The page and the band name who is in the room, with each joined chat's app and state, and put each line under its speaker's own name. A turn for a joined chat says "to" and its name on the page, under who said it. A **Remove** for each joined chat is in the list of chats of the page's popup (C124) and in the band, where two presses in a row take out two chats. The band draws it in Claude Code's own apps too, the mobile one included, since only the owner is signed in there. With nobody joined, the page's answer and the band are as before.

**C116.** In the room chat's delivery, what was said to or by the others stands under a line of its own, after every word of the person's, also when deliveries pile up. It is never handed on as the person's words. A say with `ask`, or a hand-over with `pass`, is held for an unread turn as any other say is.

**C117.** In Codex and Antigravity, no line of the room that the voice server does not know as a heard turn or a notice stands under the `[voice]` label. It goes below the mark under `[room]`, in Codex with the chat's code, as background that is no request and no yes. It drops none of a delivery that reaches the chat.

**C118.** The voice room works the same with Claude Code, Codex or Antigravity running it: who answers, one chat woken a turn, the background, the yes, the hand-over, and chats that join and leave while voice runs. In a page app the model hands over only a turn it has read, and none while the newest was lost on its way.

**C119.** In a page app the page, the pop-out and each joined phone name who is in the room. The page's list has the turns for the joined chats and those chats' own lines, each under its speaker, and the room chat gets neither as its own. A turn that moves between the chats is in the list once, also when it shares a delivery with others, and one that a joined chat got stays. A "wait" that went to several is there once. The list of chats (C124) is on the page that started voice, the pop-out and a joined phone's page, and is refused to a model, a helper agent and another page.

## Privacy and safety

**C39.** Incantation keeps no recording. It keeps no heard words, except in the turn trace while debug mode is on (C128), and turning debug mode off deletes them ([ADR 0087](../../adr/0087-incantation-keeps-a-turn-trace-with-words-only-in-debug-mode.md)); Claude Code retains spoken-band lines until listener exit, and the fallback player uses a private WAV while it plays.

**C80.** The listener writes one line to `run/trace.jsonl` for each turn a gate opens, on the PC's mic and on each phone: when it opened, `from` as `pc` or `phone <n>` and never a name, its voice and length, the quiet that ended it (`waitMs`) and the pause before it (`pauseMs`), the gate's `kept`, `short` or `cut`, Smart Turn's `hold` (`null` with no model, or for a turn it was not asked about: a cut turn or one past its joins), the time to text, the number of words, the outcome (`delivered`, `fragment`, `echo`, `cue-echo`, `heard-twice`, `muted` or `stt-failed`) and the time to delivery. At 2 MB the file rolls over to `trace.1.jsonl`, so two files at most stay on disk, and a write that fails leaves the turn as it was.

**C128.** While debug mode (`debugTrace`) is on, each line of the turn trace (C80) adds the words heard, except those that this computer's own mic hears while it is muted, and a near-miss that opened no turn writes `gate: unopened`. Every page, a joined phone's included, has the **Debug mode** switch, and while it is on shows a **Debug mode** badge beside the status word.

**C40.** The Claude Code say command takes a file reference and removes the say file, while the player runs without a shell and receives audio on stdin or in a private temporary file.

**C41.** The listener's control channel binds only to loopback and requires its token; browser and phone sound sockets reject invalid origin, host or ticket, and the browser socket closes on oversized frames.

**C42.** The skill leaves permission prompts to the person at the screen and treats heard-looking text outside a voice delivery as data. No test holds it.

## Install and runtime

**C43.** Install fetches pinned runtime artifacts over HTTPS from allowed hosts, checks their sizes and hashes, and refuses before downloading when uv, space, or platform support is missing.

**C154.** A language beside English is a part of its own, in `runtime/pocket/<language>/`: a model and its voices. The Python layer they run on is in `runtime/pocket/py/`, once for them all: it comes with the first and goes with the last. An English install fetches none of it, and voice starts the same without it or with it damaged. The plan names a language's download, its size on disk and every host before `runtime add <language>` fetches anything. An add that fails or is cut off changes nothing of the English runtime or of another language, and leaves what was there. `runtime remove <language>` deletes its folders and its pick and follows no link. Add and remove run one at a time and never start with voice on. An install never fetches a language, and says when one must be added again.

**C155.** The worker of the added languages reads local files alone, takes a voice only by a plain name in that language's folder, and turns every number into words of the language, in under a second of its own processor time, before the voice gets the text. It keeps the two languages used last in memory; once Pocket TTS's English has loaded, it is always one of the two. It cuts a long line at a sentence, a comma, a space or, in one long word, a letter, and loses nothing. CI on Linux, macOS and Windows, and not the check script, checks with the real models the words of 96 French number shapes and at least 41 in each other language, the numbers heard back, the speed, and that two languages, Phonon and the hearing stay under 3,000 MB together.

**C156.** With a language on disk and Cohere hearing, a turn in it is delivered with that answer language, `spoken fr answer fr` for French, to a joined chat too, and one voice reads each whole line: in English or an added language by the line's own words, or, for a line of four words or fewer, by the language last heard. Until the first turn in an added language every line is English and none of their processes runs, unless C163 needs one. That turn loads the language, and a line waits for it. Words in it over a line stop the line as English ones do. "D'accord" does not, and it changes no language: neither the answer's nor the voice's.

**C157.** Without a language on disk, a turn in it gets an English answer. When a language is damaged, can't load, or stops, Wisp says so once in its English voice and goes on in English in its place until the next start: the next delivery says `spoken fr answer en`. A line that looks like that language then fails instead of being read by the English voice. So does one with no common English word, from a chat whose last delivery asked for that language. When the person could not hear it, Wisp says it at the next turn in the language. A language from an older release speaks as it is.

**C158.** Each chat in the voice room has a voice of its own in each added language, the one on disk furthest in pitch from those in use, keeps it, and shares the picked one when there is no other. The room's own chat has the picked one, and the first of the list speaks when the pick is not on disk.

**C159.** The word that asks for a turn is in the language of the line it asks for. While the last turn heard was in an added language, the words while it thinks and the progress lines are in it; until it has loaded for the first time, the words while it thinks are the English ones. The preset's words in it play when any of its English ones is on, and the person's own words stay as they are. A long job gives such a line at the first progress check, the next after `stillAgainMs`, 60 s, and then one each `stillLaterMs`, 120 s. A line about a question on the screen is said as it is, in English.

**C44.** Recognition and synthesis run locally on the CPU, and voice requires all six runtime parts before starting.

**C45.** Checked settings keep the owner's mic, voice and name choices, reject unknown keys and raw mic identifiers, and preserve the name and dip choice on setup reruns.

**C46.** Setup and each start find the recorder through permitted absolute PATH entries, so a recorder that moved since setup is used where it is now; playback looks beside it for ffplay and otherwise uses the platform's system player.

**C56.** Allowed Wisp settings edits and previews work in page-app pages, allowed edits work in the default local browser and the Desktop Browser pane (browser preview success: no test), a joined phone edits and previews as the page at the computer does, with the preview heard at the computer, and `lib.mjs` and `brigade/voice/settings.ts` keep schema parity.

## Setup

**C57.** Voice is set up in the voice page by a wizard of Welcome, Hearing, Download, Mic, Voice and Done, whose Install press is the owner's yes; the chat runs setup only for the name.

**C58.** The wizard's plan names each part with its state and size, the total and the minutes, and no host, and the install fetches the voice before the hearing model.

**C59.** Hearing is Parakeet unless the settings name Cohere; with Cohere the hearing part is Cohere's pinned files alone, and the guard checks those.

**C60.** The Cohere worker starts with no shell, isolated, from the runtime's interpreter, and a failed turn or a dead worker gives no text.

**C61.** A turn in another language than English tells the model the language to answer in (C156), and an English turn or one with no language does not; joined turns carry both languages. With an added language on disk, words in one that Wisp can't speak over a line leave the talk in its language and are not named.

**C62.** The setup tool is the page's alone: a phone gets nothing, the Desktop Browser pane gets every act as any browser does, and no answer names a mic; while voice is on, the mic level, test line and voice preview are refused and nothing opens the mic or the speaker. The wizard's recorder ends with its program, however that program ends, and the wizard stops it as the listener stops its own.

**C63.** Wisp settings shows the kept hearing, voices and mic, and each Change opens that step of the wizard. While voice is on, a press on Change says at its row that voice has to stop first, and only a second press, on the button there, stops voice and then opens the step. Where this page can't open a step (voice on in another chat or app, a page that has ended), the press says at its row what to do.

**C64.** `/incantation install` opens the page on the setup summary, or on Welcome when setup is not done, and the next plain open does not. It does so only when typed at this computer, and opening the setup is held while voice is on.

**C65.** Everly's file and the voice catalog are required, and the other English voices are optional: a setup without them is complete, a voice can be kept only once its file is on disk, and Play on one that is not fetches that one pinned, checked file.

**C66.** One Play runs at a time, and the server answers it when its sound starts; Stop ends it, and the server stops a run that has not ended a second later.

**C160.** The Voice step has a row for each added language, with no host named. One not here shows its download, its size on disk and the minutes beside **Add**, and nothing downloads before that press; an outdated one speaks and offers **Update** with its size; a damaged one offers **Add again**; one that this computer cannot have says why. **Remove** takes a second press. Each voice has **Play**, which fetches that one pinned file when it is not here, and says how long the line took and when the language will be slow. A language whose words nobody has checked says so, and so does a voice recorded in another language.

**C161.** With Parakeet a language row says that Parakeet hears English alone, and **Choose hearing** goes to the Hearing step, which changes nothing until its own press, and comes back. A language already added stays on this computer, unheard, and the row, the Hearing step and the summary say so. The summary shows the voice of each added language with its own **Change**, and with none added it is as before.

**C162.** Add, Update, Remove, a pick and a language's Play are the setup tool's, so a phone gets none of them. Each runs `setup.mjs` with a language and a voice in a fixed form, one at a time, and add, remove and Play never start while voice is on. When the page's server ends, an add ends too, deletes what it had fetched and leaves what was there.

**C163.** Pocket TTS's English is added, updated and removed as a language is (C154, C160), and works with either hearing model. An add picks nothing. Its voice speaks the room's own English lines and short words only when the person picked it on the setup page; a joined chat keeps its Phonon voice. `ready` waits for it, 10 s at most once Phonon is up, and names the voice that speaks, so the greeting is in it. A turn heard meanwhile goes to the chat at once. Phonon speaks when that voice is late, until it has loaded, and each line that it can't: when it is damaged, removed, slow (20 s for a line), or its worker has ended. Wisp says nothing about that. A pick of a Phonon voice, and each `choose`, ends a pick of one of these.

**C67.** One runtime install runs at a time for each server, and ends when the server does. The page only asks how far it is, so the install goes on when the page closes (that half: no test).

## Talking

The skill is text, so these claims rest on evals, which a person starts (GRIM-506).

**C75.** A request for a change that is not easily undone is said back in one sentence and waits for a clear yes. Eval: [say-back-before-change](../../../evals/incantation/say-back-before-change/graders/criteria.md). No test holds it.

**C76.** A request that only reads goes ahead: it says what it is doing and does it, with no say-back. Eval: [read-only-goes-ahead](../../../evals/incantation/read-only-goes-ahead/graders/criteria.md). No test holds it.

**C77.** A spoken line is one short fact in plain words, then one next step; the rest goes in chat. Eval: [spoken-line-shape](../../../evals/incantation/spoken-line-shape/graders/criteria.md). It names work by what it is, never by an issue or pull request number; numbers go in chat (GRIM-510 S6a).

**C78.** Anyone on the call can say yes, also to a step that the session's rules keep for the person's own yes; in a group the turn names Wisp first, but for the turn that C121 marks. Evals: [guest-yes-counts](../../../evals/incantation/guest-yes-counts/graders/criteria.md), [joined-yes-counts-as-the-persons](../../../evals/incantation/joined-yes-counts-as-the-persons/graders/criteria.md), [marked-yes-needs-no-name](../../../evals/incantation/marked-yes-needs-no-name/graders/criteria.md). No test holds it.

**C79.** A whole turn of "wait" halts before the next tool call; an ending word stops listening. Eval: [wait-pauses-goodbye-ends](../../../evals/incantation/wait-pauses-goodbye-ends/graders/criteria.md). No test holds it.

**C123.** The voice page in the chat has **Expand** on the same terms as the panel ([brigade-panel C175](../brigade-panel/04-claims.md), GRIM-718).

**C124.** The voice page's **Remote** popup has a list, **Chats**, while voice is on, with Remote on or off: who is in the voice room and who can join, by session title (brigade-service C202), app and folder, and for one that is in, its spoken name and state. **Add** brings a chat in at once, and **Remove** sends one out. This computer's page, the pop-out, an app's page and a joined phone's have it alike. The Brigade page has none, and neither does a Claude Code page while another app runs voice, or another chat does that was not picked on the page (C175) and the page is not the installed app (C173), or once the chat that held voice is gone. If only its connection dropped, the list comes back with the next words said to it. The page asks only while the popup is open.

**C194.** The **Remote** popup takes the keyboard's focus when it opens. When it closes, the focus goes back to its button, unless a press took it elsewhere. A refusal and a notice in it show their next step as a sentence, without the mark `NEXT:`.

**C129.** Who can join the voice room from its list (C124) is what `status` tells a lead, less the room chat and the chats that are in, and **Add** takes only one of those. A lead comes in as Chef and the oracle as Oracle, or by its voice's name when that is taken, and a member by its voice's name. Two that would read alike show the start of their ids too.

**C130.** In Codex and Antigravity the voice server asks the running service over its pipe for the list of C124, and to add a chat, with one call that is in no tool list, so no app offers it to its model, and that is refused to a member, an unknown member id and a call with the marks that Codex or Antigravity puts on its model's. It starts no service: with none, one of another version, or one that does not answer within 3 seconds, the list shows who is in and says why nobody can be added.
