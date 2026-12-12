# Brigade panel claims

Each test link points to its case. Titles leave out older reference labels and use an ellipsis where shortened.

<!-- toc -->

- [The autonomy level](#the-autonomy-level)
- [The decision log](#the-decision-log)
- [Notes to the lead](#notes-to-the-lead)
- [Lead tools in Claude Code](#lead-tools-in-claude-code)
- [Owner's presses](#owners-presses)
- [The page](#the-page)
- [Cards and reads](#cards-and-reads)
- [The shared view](#the-shared-view)
- [The lead's queue](#the-leads-queue)
- [Dismissing and movement](#dismissing-and-movement)
- [Quiet traffic](#quiet-traffic)
- [Several pull requests on a card](#several-pull-requests-on-a-card)
- [The view snapshot](#the-view-snapshot)

<!-- /toc -->

## The autonomy level

**C1.** A slider press moves the level and logs an Owner entry, and `read_autonomy` answers the level; a raise that cannot be logged does not happen, while a lowering happens logged or not. Test: [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L8308), "a press moves the slider, logs an Owner entry drawn as Owner, and read_autonomy…" · [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L8346), "a raise that cannot be logged does not happen and says so; a lowering happens…".

**C2.** `/brigade auto` with a goal sets Auto and its goal, which `read_autonomy` names, and any `/brigade level` form is refused and sets nothing. Test: [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L10281), "/brigade auto with a goal sets Auto and its goal, which read_autonomy names…" · [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L10240), "/brigade level is no alias in any form: every one is refused with the NEXT line…".

**C3.** A stored level other than 1, 2 or 3 reads as 1, and the level in force is 1 while a Pane entry waits or for a 3 with no press time. Test: [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L433), "a stored level other than the number 1, 2 or 3 reads as 1, and only this…" · [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L442), "the level in force is the last level set, 1 while a Pane entry waits or for a 3…".

**C4.** A reload of the mod keeps a pressed or commanded level with its time and goal, and a clear or a resume ends it; a record that fails its check resets to 1 with a Pane entry. Test: [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L8621), "with the pane open, a reload keeps a command 3 and a command 2 with their time…" · [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L8645), "a record that passes its check is put back; one an older version wrote, or…".

**C5.** In an app's panel and in a browser the owner sets the level and its goal, a lower level is told to the lead in one fixed line, and opening or closing a page changes none. Test: [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L683), "the owner sets the level with a goal, and is told the one before" · [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L640), "a lower level is told to the lead in one fixed line, and a higher one is not" · [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L1352), "a browser sets the level and the goal as the panel in the app does, and a page…".

## The decision log

**C6.** `log_decision` stamps each entry's id, time and level itself, refuses an input carrying them or a source other than lead or relayed, and refuses a subagent's call. Test: [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L66), "an input carrying id, at or level, or a source other than lead or relayed, is…" · [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L7216), "log_decision refuses a subagent's call, a deny verdict and an ask naming a rule…".

**C7.** A missing pick is logged as "not given", never as the first option, and a call claiming the owner as source is logged as the lead's. Test: [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L1332), 'a missing pick on an entry that does not wait is "not given", never the first…' · [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L1407), "a call sending decision, id, source owner and no pick logs lead and…".

**C68.** An answer that names no open wait is logged unpaired, as a card of its own, with the id it named at the end of its question while there is room; it closes no wait, and the tool's answer says so. Test: [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L144), "claim 10: answers pairs with a waiting entry in the same log that no entry…" · [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L8957), "GRIM-25 claim 6: an answer to a missing id, an entry that does not wait or an…".

**C69.** The tool's answer says in fixed words what the mod changed in the call, each thing once, and repeats none of the call's text; a call the mod did not change gets no note. Test: [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L1326), "GRIM-25 claim 4: each note is appended for its own case alone, once" · [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L1287), "GRIM-25 claim 1: a clean call gets no note, the engine's fields beside it…" · [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L8937), "GRIM-25 claim 5: no answer holds any text from the call, in a field, in an…".

**C8.** The Decisions tab draws this session's log alone: nothing from another session's log or marks file is drawn, counted, marked or read. Test: [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L641), "the tab draws this session's log alone: no entry of another log, of any kind…" · [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L7547), "nothing from another session's log or marks file is drawn, counted, taken by…".

**C9.** A full log drops read, unflagged entries oldest first and never reuses an id; unread, flagged and unanswered waiting entries never drop, and Owner, Pane and alarm entries never drop. Test: [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L161), "a full log drops read, unflagged entries oldest first, and ids are never reused" · [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L199), "an unread, flagged or unanswered waiting entry never drops; a flagged one moves…" · [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L228), "Owner, Pane and alarm entries never drop, even as the oldest and read".

**C10.** The archive keeps ids and marks, and the tab draws the log and its archive as one session's, each entry once. Test: [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L1561), "archiveMove adds to the newest part, keeps ids and marks, prunes it, leaves out…" · [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L1597), "withArchive draws the log and its parts as one session's, each entry once".

**C11.** The review queue puts the oldest unread entry first, a lead's flagged entry stays under Flagged until the owner marks it, and History shows at most 50 a page. Test: [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L393), "reviewQueue puts the oldest unread entry of the logs it is given first, with n…" · [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L967), "this lead's flagged entry sits in Flagged and never in To review until the owner…" · [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L570), "History holds every entry newest first, at most 50 a page until Show more".

**C12.** Mark all as read takes everything under To review in this session's log, and a press whose set has moved marks nothing. Test: [`tests/brigade-decisions.test.mjs`](../../../tests/brigade-decisions.test.mjs#L861), "Mark all as read takes everything under To review, of every kind of this…" · [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L7590), "a press whose set has moved marks nothing: the same key pressed twice marks once".

## Notes to the lead

**C13.** A working member that goes idle, done or failed with no report is noted to the lead once, after the grace period, in fixed text; a report or a new send re-arms or stops the note. Test: [`tests/brigade-quiet.test.mjs`](../../../tests/brigade-quiet.test.mjs#L25), "a working member idle with no report is noted once, and only after the grace…" · [`tests/brigade-quiet.test.mjs`](../../../tests/brigade-quiet.test.mjs#L78), "a report by session id, or by name from a wrapper with no id, at or after the…" · [`tests/brigade-quiet.test.mjs`](../../../tests/brigade-quiet.test.mjs#L127), "a new send re-arms the member; busy then idle again inside one window is not…" · [`tests/brigade-quiet.test.mjs`](../../../tests/brigade-quiet.test.mjs#L295), "a working card whose Codex, Antigravity or Claude Code member went idle, done or…".

**C14.** One pull request move gives one note, nothing is told while the lead works, and after it only what still stands. Test: [`tests/brigade-prs.test.mjs`](../../../tests/brigade-prs.test.mjs#L247), "one move gives one reminder, with what each pull request is now, and its…" · [`tests/brigade-prs.test.mjs`](../../../tests/brigade-prs.test.mjs#L355), "while the lead works nothing is told, and after it only what still stands".

**C15.** The `gh` run for pull requests is fixed and reads only, and three failed reads in a row are told once. Test: [`tests/brigade-prs.test.mjs`](../../../tests/brigade-prs.test.mjs#L216), "the run is fixed, reads only, and asks for no title or text; a repository that…" · [`tests/brigade-prs.test.mjs`](../../../tests/brigade-prs.test.mjs#L194), "three failed reads in a row are told once, and again only after a good read…".

**C16.** A send or a background start after the last `set_roster` gets the roster reminder, and a turn end gives the roster note alone. Test: [`tests/brigade-reminder.test.mjs`](../../../tests/brigade-reminder.test.mjs#L11), "a send after the last set_roster gets the reminder, so the order counts" · [`tests/brigade-reminder.test.mjs`](../../../tests/brigade-reminder.test.mjs#L18), "a background start after the last set_roster gets the reminder too, and…" · [`tests/brigade-reminder.test.mjs`](../../../tests/brigade-reminder.test.mjs#L39), "a turn end gives the roster note alone, and clears the tally".

**C17.** In Antigravity an armed lead gets a wake note in fixed words, with a mark `status` verifies, when its member or helper goes idle, finishes or fails; the lead's own read, send or stop drops a pending note, and one lead's note never reaches another. Test: [`brigade/service/wakes.test.mjs`](../../../brigade/service/wakes.test.mjs#L100), "armed Antigravity member and helper transitions emit safe wakes (idle, done…".

## Lead tools in Claude Code

**C18.** A send to a member whose last turn ended over 60 minutes ago is refused in fixed words unless its first line is the cold-wake line with a reason; 60 minutes or less, or a busy member, passes. Test: [`tests/brigade-send.test.mjs`](../../../tests/brigade-send.test.mjs#L151), "a message to an idle member whose last turn ended 61 minutes ago is refused…" · [`tests/brigade-send.test.mjs`](../../../tests/brigade-send.test.mjs#L161), "a message whose first line is the wake line with a reason passes to a cold member" · [`tests/brigade-send.test.mjs`](../../../tests/brigade-send.test.mjs#L193), "59 minutes, exactly 60, or a busy row at any time passes on".

**C19.** A send to a twin name is refused, naming the local row by its ref. Test: [`tests/brigade-send.test.mjs`](../../../tests/brigade-send.test.mjs#L13), "a twin is refused, naming the local row by its ref, in either order and for…".

**C20.** Until the mod has offered them, `log_decision` refuses and writes nothing and `read_autonomy` answers 1; the tools are offered again on a reload and a head-chef load. Test: [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L7240), "until the mod has offered it, log_decision refuses and writes nothing, and…" · [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L7909), "log_decision, read_autonomy, stop_background_session and read_context are…".

**C21.** The permission warning hides for good only on an acknowledgement of its current wording, and the owner's deny or ask rule naming the tool refuses the call and shows nothing. Test: [`tests/brigade-warning.test.mjs`](../../../tests/brigade-warning.test.mjs#L42), "only an acknowledgement of the current wording hides the warning for good" · [`brigade/warning.test.tsx`](../../../brigade/warning.test.tsx#L156), "the owner's deny rule, or an ask rule naming the tool, refuses the call and…".

## Owner's presses

**C22.** A tool of the panel is hidden from the model's tool list. The model's call is the lead's and is taken, except an Allow of a request, an answer to an entry on the owner's list and the level, which stay the owner's presses; a helper agent's call is refused. Test: [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L243), "a tool of the panel is hidden from the model; the model's call is refused only for…" · [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L669), "the model's press in the panel is the lead's: its Deny is recorded as the lead's…" · [`brigade/service/codex.test.mjs`](../../../brigade/service/codex.test.mjs#L298), "a page's tool takes the chat's model and the page, refuses the model an allow…".

**C23.** The owner answers a request once, and may allow a long one before the page has loaded all of it; a connection that took a member over allows with no load. Test: [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L504), "the owner answers a request once, and allows a long one with no load first" · [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L656), "a connection that took a member over allows its request without loading it" · [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L442), "a long request can be allowed before this page drew all of it, and Show all…".

**C24.** A page in a browser shows a held request and a list entry with Allow, Deny and Leave, as the pane does, and allows with no load first. Test: [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L1374), "a page in a browser allows a request or a list entry, and allows a long input it…" · [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L1512), "in a browser a held request and an entry show with Allow, Deny and Leave, as in the pane".

**C25.** A new request's buttons take no press for half a second, buttons that moved take none, and a quick action goes out only on a second press, word for word. Test: [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L394), "a new request's buttons are off for half a second, and again when they move or…" · [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L426), "buttons that moved since the last drawing take no press" · [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L499), "a quick action goes out on the second press, word for word".

**C26.** A quick press does nothing when the card's place, slug, action or digest no longer matches. Test: [`tests/brigade-quick.test.mjs`](../../../tests/brigade-quick.test.mjs#L113), "quickPress returns undefined when the place, slug, action or digest no longer…".

## The page

**C27.** The page is one document whose policy names its own script and style, and in Chrome it makes no markup from a string and runs no other script. Test: [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L124), "the page is one document whose policy names its own script and style" · [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L1452), "in Chrome the page makes no markup from a string and runs no other script, and…".

**C28.** The page takes no message but its app's, keeps hostile text as text, and draws each hidden character. Test: [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L135), "the page takes no message but the app's, and answers a ping" · [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L154), "hostile text stays text" · [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L473), "each hidden character is drawn, and plain text that looks the same is not".

**C29.** A link opens only on a press, through the app, and only to an `https` address with no userinfo, port or IP host. Test: [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L181), "a link opens only on a press, through the app, and only to an https address…".

**C30.** A client that cannot show the panel, a member and a stranger get no panel, and a lead sees and steers its own members alone. Test: [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L95), "a client that cannot show the panel gets what it got before, and so do a member…" · [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L319), "a lead sees and steers its own members alone, and takes back those of a…".

**C31.** A browser page lists the live leads and refuses a call for any other, and a press there is done as the owner for the chosen lead's members alone. Test: [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L1164), "a page in a browser lists the live leads, and a call for any other is refused" · [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L1203), "what is pressed in a browser is done as the owner, for the chosen lead's…".

**C32.** The panel opens a Codex member's chat without ever being told the chat's id. Test: [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L1262), "the panel can open the chat of a Codex member, live or ended, and is never told…".

**C33.** A damaged file is told of in its own tab, and the rest still draws. Test: [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L863), "a damaged file is told of in its own tab, and the rest is still there".

## Cards and reads

**C34.** A member with no roster card has a card while it lives and for a day after it ended by itself. Test: [`tests/brigade-dispatch.test.mjs`](../../../tests/brigade-dispatch.test.mjs#L144), "a member with no roster card has a card while it lives and for a day after it…".

**C35.** A member's newest five messages show, newest first, and no control sequence or hidden character reaches the pane. Test: [`tests/brigade-messages.test.mjs`](../../../tests/brigade-messages.test.mjs#L34), "the newest five show, the newest first, with their line breaks" · [`tests/brigade-messages.test.mjs`](../../../tests/brigade-messages.test.mjs#L50), "a control sequence and a hidden character do not reach the pane".

**C36.** The roster file is capped at 256 KiB of written UTF-8, and its strict check holds every rule the pane's read does. Test: [`tests/brigade-roster-rules.test.mjs`](../../../tests/brigade-roster-rules.test.mjs#L92), "the cap is 256 KiB" · [`tests/brigade-roster-rules.test.mjs`](../../../tests/brigade-roster-rules.test.mjs#L60), "the strict check holds every rule the normal one does".

**C37.** No folder path, transcript text, model text or message id reaches any value the pane sets. Test: [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L3075), "no folder path, transcript text, model text or message id reaches any value the…".

**C38.** A transcript over 4 MiB is not read, and a name on two rows is reported as shared with neither transcript read. Test: [`tests/brigade-view.test.mjs`](../../../tests/brigade-view.test.mjs#L1484), "a transcript over 4 MiB is not read: a passing summary file feeds the card…" · [`tests/brigade-view.test.mjs`](../../../tests/brigade-view.test.mjs#L1502), "a name on two rows is reported as shared, and neither transcript is read".

**C39.** The mod's modules never ask for the costly usage breakdown, and the writer names no cost or limits of its own. Test: [`tests/brigade-view.test.mjs`](../../../tests/brigade-view.test.mjs#L489), "the mod's modules never ask for the costly breakdown" · [`tests/brigade-view.test.mjs`](../../../tests/brigade-view.test.mjs#L502), "the writer names no breakdown, no cost and no limits of its own".

## The shared view

**C40.** The shared view file imports nothing, the page gets the same rules as Node, and no copy of them is left in the pane or the panel. Test: [`tests/brigade-view-model.test.mjs`](../../../tests/brigade-view-model.test.mjs#L18), "the shared file imports nothing, and the page gets the same rules as Node" · [`tests/brigade-view-model.test.mjs`](../../../tests/brigade-view-model.test.mjs#L136), "no copy of the shared rules is left in the pane or the panel".

**C41.** The Sessions groups and the levels' names read the same on both surfaces. Test: [`tests/brigade-view-model.test.mjs`](../../../tests/brigade-view-model.test.mjs#L83), "the Sessions groups are titled the same on both surfaces" · [`tests/brigade-view-model.test.mjs`](../../../tests/brigade-view-model.test.mjs#L109), "the levels' names, and one line each in the panel's words".

## The lead's queue

**C42.** In Antigravity the page sends each queue entry with `ui/message`; the entry leaves only on the page's taken, a refused or silent one goes again, and after three failed tries it goes to the pull. Test: [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L1549), "in Antigravity an inbox entry goes in with ui/message, and a refusal is reported for the…" · [`brigade/service/wakes.test.mjs`](../../../brigade/service/wakes.test.mjs#L855), "the Antigravity page takes each inbox entry out, it leaves only on the page's taken…".

**C43.** In Codex the page shows the owner its sentence and delivers nothing until the owner says it was sent; each entry then carries the sentence's code, and a newer chat of the same lead takes the queue. Test: [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L1524), "in Codex the page shows the sentence and delivers nothing until the owner says it was…" · [`brigade/service/wakes.test.mjs`](../../../brigade/service/wakes.test.mjs#L919), "the Codex page delivers with the code its sentence names, and a newer chat of the same…".

**C44.** With no page for over a minute the pull takes over, and wake notes come through the same queue, never refused and not counted toward the 20. Test: [`brigade/service/wakes.test.mjs`](../../../brigade/service/wakes.test.mjs#L891), "with no page for over a minute the pull takes over, and wake notes come through the same…".

**C45.** In Claude Code the mod puts entries in as one prompt between turns, not in the owner's role, and on the next tool result while the lead works, never on a call that carries `engine`, and acknowledges each. Test: [`brigade/lead-relay.test.ts`](../../../brigade/lead-relay.test.ts#L98), "between turns an entry goes in as one prompt, not in the owner's role, and the service…" · [`brigade/lead-relay.test.ts`](../../../brigade/lead-relay.test.ts#L118), "while the lead works an entry rides the next tool result as context, never a call that…".

**C46.** The mod's own notes go through the same relay, and with voice on a heard line and a Brigade entry both reach the chat, one after the other. Test: [`brigade/lead-relay.test.ts`](../../../brigade/lead-relay.test.ts#L149), "the mod's own note goes the same way, and a dropped one is told so" · [`brigade/lead-relay.test.ts`](../../../brigade/lead-relay.test.ts#L168), "with voice on too, a heard line and a Brigade entry both reach the chat, one prompt…".

**C47.** The start prompt names the lead by its Brigade id, with the record's name as a JSON string, and no session title; the mod asks the service for the id at each start, and with none the start is refused. Test: [`tests/brigade-start.test.mjs`](../../../tests/brigade-start.test.mjs#L81), "the prompt names the lead by its Brigade id, with the record's name as a JSON string…" · [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L11448), "the mod asks the service for its lead's id at each start, sends it as leadId, and reads…" · [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L11460), "with no lead id from the service, the start is refused before the service's start is…".

## Dismissing and movement

**C48.** A failed row's sign dismisses it on one press, in this panel alone and telling nobody, and **Undo** brings it back for 8 seconds. Test: [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L1719), "a failed row's sign dismisses it on one press, in this panel alone, and Undo…".

**C49.** In Working and idle, **Select** boxes the idle and failed rows alone, `Choose the failed` ticks every failed row, and **Dismiss N** hides those chosen. Test: [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L1736), "in Working, Select boxes the idle and failed rows alone, picks the failed in one…".

**C50.** A working sign's trace moves, and only where the system does not ask for less movement; no other sign moves. Test: [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L1755), "a working sign has a trace that runs along it, an idle or failed one has none…".

## Quiet traffic

**C51.** A wake of the relay's opens with its fixed first line, and its row draws as one dim Brigade line on every surface, in the expanded view too; the owner's prompt, another plugin's and a heard line keep theirs. Test: [`brigade/lead-relay.test.ts`](../../../brigade/lead-relay.test.ts#L232), "a wake's row draws as one dim Brigade line on every surface; expanded too (GRIM-425); the owner's prompt and another plugin's keep theirs".

**C52.** The lead's turn start and end tell the service whether routine messages may ride. Test: [`brigade/lead-relay.test.ts`](../../../brigade/lead-relay.test.ts#L206), "the lead's turn start and end tell the service whether routine messages may ride".

**C53.** A pull request note that names only target branches that moved, none in conflict, is routine: it wakes no idle lead until 15 minutes pass, and goes with the next prompt that wakes it. Test: [`tests/brigade-prs.test.mjs`](../../../tests/brigade-prs.test.mjs#L307), "GRIM-403: a reminder of moves alone, none in conflict, is routine; one with a conflict, a ready line or a failed read wakes" · [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L13535), "GRIM-403: a reminder that a target branch moved wakes no idle lead, and wakes it after 15 minutes" · [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L13545), "GRIM-403: a reminder that a target branch moved goes with the next prompt that wakes the lead".

**C65.** A wake's line names what woke the lead in a few words, who wrote, who went quiet or a note's first line, and none of a member's own text. Test: [`brigade/lead-relay.test.ts`](../../../brigade/lead-relay.test.ts#L253), "GRIM-425: a wake line names what woke the lead in a few words, and shows no member text".

**C66.** A quiet note that names only members whose turn ended on a routine word is routine; one that names any other is not, and the routine one is still made. Test: [`tests/brigade-quiet.test.mjs`](../../../tests/brigade-quiet.test.mjs#L404), "GRIM-425: a note that names only turns that ended on routine text is routine; one naming any other turn is not".

**C67.** A message through the service from a session's launch folder is a report from the card whose one row ran there, and the relay tells the watch each entry's folder once. Test: [`tests/brigade-quiet.test.mjs`](../../../tests/brigade-quiet.test.mjs#L420), "GRIM-425: a send through the service from a session's launch folder is a report from the card whose one row has that folder" · [`brigade/lead-relay.test.ts`](../../../brigade/lead-relay.test.ts#L264), "GRIM-425: an entry's sender folder is told to the watch once per entry, an entry with none tells nothing, and a throw stops none".

## Several pull requests on a card

**C54.** A card carries up to three pull requests, each one shows in Pull requests, and the lead gets a note for each of them. Test: [`tests/brigade-roster-rules.test.mjs`](../../../tests/brigade-roster-rules.test.mjs#L624), "GRIM-415 C1: a card takes prs, up to three pull requests, each a pr with its…" · [`tests/brigade-view.test.mjs`](../../../tests/brigade-view.test.mjs#L4550), "GRIM-415: the PR rows hold one row for each pull request a card carries, each…" · [`brigade/service/wakes.test.mjs`](../../../brigade/service/wakes.test.mjs#L247), "GRIM-415 C2: a card with several pull requests gets a note for each of them…".

**C55.** With several pull requests on a card, Merge shows only when exactly one is not ended, and Clean up only when every one is known merged or closed. Test: [`tests/brigade-quick.test.mjs`](../../../tests/brigade-quick.test.mjs#L77), "GRIM-415 C55: a done card with several pull requests gets Merge only when…" · [`tests/brigade-quick.test.mjs`](../../../tests/brigade-quick.test.mjs#L92), "GRIM-415 C55: Clean up only when every pull request on the card is known…".

**C56.** A card with two or more pull requests draws one chip with their count and a count of each review mark; its press lists each with its state and mark (a pill on Desktop), and each row opens its own pull request. The terminal says the chip in words. Test: [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L13507), "GRIM-415 C56: on Desktop a card with several pull requests draws one chip…" · [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L13527), "GRIM-415 C56: in the terminal a card with several pull requests says them in words, each mark counted" · [`tests/brigade-view.test.mjs`](../../../tests/brigade-view.test.mjs#L4590), "GRIM-415 C4/C6: the chip counts a card's pull requests and each review mark…" · [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L972), "GRIM-415 C56, C57 and C58: several pull requests draw one chip…" · [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L820), "GRIM-415 C56 and C58: a card with several pull requests has each in pulls…".

**C57.** A card with one pull request keeps its pill, with its review mark beside the number. Test: [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L13538), "GRIM-415 C57: a card with one pull request keeps its pill…" · [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L972), "GRIM-415 C56, C57 and C58: several pull requests draw one chip…".

**C58.** Each row in Pull requests carries its review mark: changes asked, then approved by the owner, then approved, then commented, from reviews by anyone but the author; the run keeps no review text, login or branch name. Test: [`tests/brigade-roster-rules.test.mjs`](../../../tests/brigade-roster-rules.test.mjs#L746), "GRIM-415 C6: each pull request takes one review mark…" · [`tests/brigade-roster-rules.test.mjs`](../../../tests/brigade-roster-rules.test.mjs#L780), "GRIM-415 C9: the run asks for the latest reviews…" · [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L13546), "GRIM-415 C58: the Pull requests tab marks each row with its review" · [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L972), "GRIM-415 C56, C57 and C58: several pull requests draw one chip…" · [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L820), "GRIM-415 C56 and C58: a card with several pull requests has each in pulls…".

**C59.** Open and draft pull requests that stack on one another show in Pull requests as one entry, `Stack of N`, with each layer listed from the top down with its mark, each opening its own; the gh run's base and head names link the layers and are not kept. Test: [`tests/brigade-roster-rules.test.mjs`](../../../tests/brigade-roster-rules.test.mjs#L762), "GRIM-415 C59: a pull request stacks on the listed one…" · [`tests/brigade-view.test.mjs`](../../../tests/brigade-view.test.mjs#L4559), "GRIM-415 C59: open and draft pull requests that stack…" · [`brigade/set-roster.test.ts`](../../../brigade/set-roster.test.ts#L13558), "GRIM-415 C59: on the Pull requests tab a stack is one entry…" · [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L1002), "GRIM-415 C59: in Pull requests a stack is one entry…" · [`brigade/service/panel.test.mjs`](../../../brigade/service/panel.test.mjs#L835), "GRIM-415 C59: a stack reaches the panel…".

## The view snapshot

**C60.** No surface keeps a timer for lead data: the page, its app and browser adapters and the mod's pane each hold one call for the snapshot at a time. Test, for the page: [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L244), "C60: in … the page holds one question at a time, draws what comes of it, and keeps no timer of its own" · [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L293), "C60: the times on the page go on while nothing changes, and when two questions in a row fail…". No test yet for the pane: GRIM-444 adds the source check once no surface has its own reads.

**C61.** A card's word and group come from `cardLook` alone: a failed member with no roster card is "failed", under Working, in the snapshot, the pane and the page, and no surface works out a look from a raw state. Test, for the snapshot and the page: [`brigade/service/snapshot.test.mjs`](../../../brigade/service/snapshot.test.mjs#L112), "brigade-panel C61: a failed member with no roster card is failed, under Working, also once its settings are known" · [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L91), "C61: the page draws the word and group a card comes with, and works none out from its member". No test yet for the pane: GRIM-442 adds it.

**C62.** A surface keeps the snapshot fields it knows and ignores the rest; a snapshot of a shape version it does not read draws one fixed line with its next step and no lead data. Test, for the page: [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L98), "C62: a field the page does not know is ignored, and a snapshot of another major draws one line and no lead data" · [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L110), "C62: a section of another form is told of in its tab, and the rest still draws". No test yet for the pane: GRIM-439 adds it.

**C63.** The mod's snapshot read and its report of the lead's state go through one client, which meets a missing service, a refusal and an answer that does not parse with one fixed outcome each. No test yet: GRIM-439 adds it.

**C64.** The pane and a browser page given the same snapshot show the same Sessions groups, titles and status words. No test yet: GRIM-442 adds it, and checks it by hand with a working, a waiting, a failed and a done member.

**C70.** Until a tab of the pane draws from the snapshot, the snapshot says of a lead what the pane works out from its own reads, tab by tab, but for the changes a ticket names; a tab switches only while this holds, and its part of the test goes with the switch. The test's header names what it does not compare. The case of one card with pull requests in two repositories keeps a test when the Pull requests part goes (GRIM-443). Test: [`tests/brigade-view-parity.test.mjs`](../../../tests/brigade-view-parity.test.mjs#L220), "C70: … has the same from the snapshot as from the pane's own reads: …" · [`tests/brigade-view-parity.test.mjs`](../../../tests/brigade-view-parity.test.mjs#L231), "C70: what the pane draws of a failed member or one not answering changes with its switch (GRIM-442), and nothing else of it does".

**C71.** The page reads an opened member's messages again when the snapshot says there is more to read, and not before; that holds for a member that failed and goes on. Test: [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L868), "0026 S4: the messages are asked for again once there is more to read, and not while another view is open" · [`tests/brigade-panel.test.mjs`](../../../tests/brigade-panel.test.mjs#L884), "GRIM-333: a member that failed and goes on shows what it writes then, on a page that had read its messages".
