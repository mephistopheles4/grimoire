# Brigade service claims

What people rely on, each in at most 800 characters. To find the tests of a claim, search the test files for its citation, such as `brigade-service C5`.

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [The rules on messages and restarts](#the-rules-on-messages-and-restarts)
- [The service and its shim](#the-service-and-its-shim)
- [Callers](#callers)
- [Starting a member](#starting-a-member)
- [Steering and messages](#steering-and-messages)
- [Permission requests](#permission-requests)
- [Rejoin](#rejoin)
- [Records and logs](#records-and-logs)
- [Code tools](#code-tools)
- [Leads](#leads)
- [The registered oracle](#the-registered-oracle)
- [Quiet traffic](#quiet-traffic)
- [The view snapshot](#the-view-snapshot)
- [Runtime packages and skill pages](#runtime-packages-and-skill-pages)
- [The model and effort of a resumed member](#the-model-and-effort-of-a-resumed-member)
- [The stop of an Antigravity member](#the-stop-of-an-antigravity-member)
- [A member in the owner's terminal](#a-member-in-the-owners-terminal)
- [The voice room](#the-voice-room)

<!-- END doctoc -->

## The rules on messages and restarts

These five rules are what Brigade promises, in the words of [`CONTEXT.md`](../../../CONTEXT.md). The other claims on messages and restarts say only what these do not, and a test of a single case names its rule. One test file holds them (GRIM-762): it runs random orders of events, and on every system a list of known ones, against the service's real code, and compares what comes of it with a small model of the rules. An event ends before the next begins there, so two that overlap, such as a stop still under way as a restart begins, are held by other tests that name the rule. So are a member in the owner's terminal, a restart toward an older copy, what no lead has read of a member and how the page shows an owner's message after a crash.

**C191.** A member is given each message at most once, and the messages of one sender in the order they were sent, also when a restart comes in between. Only its lead can go ahead, with an interrupt or with the message that ends a pause. What a message waits for, and how many may wait: C19, C21 and C22.

**C192.** A message held for a member or a lead is delivered, or its sender's side hears that it was lost: the member that sent it or that member's lead, the lead that sent it, or the owner on the page. When a turn breaks off, by an error or as the program ends, each sender's side hears that what it put into it may not have been read; nothing is sent again by itself. After a crash, every lead is told once which members were live then or held messages, and not which messages; one that waited in a lead's inbox is told of with no name. That news comes beside the lead's next answer and ends no `wait`. Three gaps are known: a restart toward an older copy, another lead's message to a member in the owner's terminal over a restart, and one that agy refuses over 5 seconds late.

**C193.** After a restart, each member that was live goes on as the same member: with its lead, its session, what was held for it, what no lead has read of it, and its pause. A lead keeps its id, its inbox and the count of what it refused. Until a member is back it lists as `resuming`, and a send to it waits. Its lead is told once that it is back, or why not: then it stays listed with the reason, each sender's lead hears how many messages it holds back, `resume` starts it again where its agent can, and no other member is held back. In a restart toward or from an older copy (`resume.json`), members are resumed with nothing held for them and marked as having no lead.

**C194.** A live member has one lead, or is marked as having none once its lead is gone. After a restart it stays its lead's for 10 minutes while the lead comes back, and the lead has it again with no take-over, except from `resume.json` (C193). No other lead gets it but by a take-over, which needs that mark or those 10 minutes, and outlasts a restart. A lead whose own connection restarted is told once which members it can take back.

**C195.** A member that was stopped stays stopped, also over a restart or a crash, until a lead resumes it or the owner opens it in a terminal. Until then it takes no message.

## The service and its shim

**C1.** A shim with no service running starts one, and two shims started at once reach one service. A service that starts while another holds the pipe exits within 5 seconds and changes no file.

**C2.** Every installed copy of the plugin shares one service, and each test copy starts its own; a copy with a `.git` at its root, outside the apps' plugin folders, is a test copy.

**C3.** The service outlives the shim that started it, on Windows also the job that its app put the shim in, and exits when it has no connection and no live member for its idle time. A service that has ended writes no more to a record.

**C110.** Windows hands a service the launcher's environment, name for name and value for value, before the service takes out what C181 names, and its data folder as its working folder. Its test runs on Windows only.

**C111.** When the start through Windows is refused, cannot be run, exits with its input unread, hangs, or says 0 and starts nothing, the service starts as a plain child, and that launcher writes one line to `service.log`: `started inside its app`, with the exit code, `error`, `timeout` or `no answer`. A shim whose start hangs is answered before it starts a second launcher, which could be an older copy's. The test of that last sentence runs on every system, with a stand-in clock and stand-in programs; the other runs on Windows only.

**C114.** No value of the environment reaches a file of the data folder or a Windows event log through the start, whether it works, is refused, runs out of time or has its input cut off. Its test runs on Windows only.

**C4.** A newer shim gets a service of its version once no member is live, and an older shim is still served; while a member lives, the restart waits. A service whose own copy changed on disk at the same version waits and ends the same way.

**C186.** A service that replaces a chat's own knows of its client what the first one knew: the app, its name, its version, whether it shows pages and whether it can name its folders (GRIM-761). The shim says them again at each connection.

**C5.** A lead learns what a restart now would end, and restarts only with `confirm`; a member may not restart. It hears how many requests to rejoin are open, and which members have a rejoined session or report text no lead has read, with no such text and no fact of an asker. A lead whose copy is another build of the running version restarts the service from that copy.

**C125.** The hand-over file is deleted once read. One over 10 minutes old, of an unknown shape, failing its shape or not parsing is deleted unused, resumes nobody, logs a fixed word and its shape number and none of its text, and the next lead that calls is told in a fixed sentence. A taken copy an earlier run left is deleted at start. No file is written when the service ends by itself or crashes, toward an older copy only `resume.json` is, and when the hand-over file cannot be written the service logs a fixed word and writes `resume.json` (GRIM-559 C5). No test makes the write fail.

**C127.** A planted or edited hand-over file gives no member a message under the owner's or the service's first line, quotes the owner's line in any carried text, gives an owner's message only when the member's record holds that entry undelivered with the same digest, numbers no message out of range, puts nothing in the inbox of a lead with no record or from a member the service does not know, registers no oracle that `join_as_lead` would refuse, and resumes no member under a lead key other than its record's (GRIM-559 C15).

**C128.** The hand-over file holds only the fields GRIM-559's D4 names, so no pane key, renewal secret, seat key, key tag or nonce (GRIM-559 C16).

**C142.** At a confirmed restart every held call answers at once, and a call under way gets its own answer when it ends within 10 seconds, else the shim's fixed sentence that the service ended, with its `NEXT:` line (GRIM-559 C9).

**C183.** A confirmed restart with no newer copy, from a lead whose copy is no other build (C5), starts the service's own copy again, and tells no chat's shim to start one. It does so too when the chat whose copy would start the next service has closed by then. With `wait`, the turns and starts under way end first, and each message sent meanwhile is held and goes out once under the next service; a `confirm` without `wait` overtakes one that waits. When a turn is still under way 15 minutes after the wait began, nothing restarts, what was held goes out at once, and each lead that asked is told who is mid-turn.

**C6.** A signal, an uncaught error or an unhandled rejection writes a log line as the service ends.

**C71.** When no service answers, an installed copy's shim starts the one of the newest installed copy it finds in the apps' own plugin folders, and its own copy's when that one does not answer within 5 seconds of its launcher's end, or when that launcher still runs after 10; a test copy starts its own alone. It gives up 20 seconds after its first try, or after a service that said it was preparing has gone. A copy that Claude Code's cache still holds but its list does not name is not installed, and a copy its app has removed counts as older than any; no test runs a shim whose own copy is removed, or a launcher that cannot be started.

## Callers

**C7.** A connection from inside a live member's worktree, or with its id, is that member, and a member whose program the service runs cannot pass for the mod.

**C8.** Only the starter of a member reads and stops it, and only the lead at the top of its chain waits on it and answers its requests; once a helper's starter has ended, the lead of the chain steers it.

**C10.** `status` shows a lead its own members in full and other live members with `name`, `harness`, `repository`, `issue`, `state` and `leadGone`.

**C11.** In Codex, two chats on one connection each see and steer their own members alone, and a call without the chat's model marks is refused every tool but the code tools.

**C196.** `brigade/allow.mts` shows a person the allow rules for Brigade's tools in Claude Code, Codex and Antigravity, with what each ends: every tool that a lead's model or a member is offered, but `open_brigade` in Claude Code, and in Codex only those it would ask about. No tool marked for the app alone is in a list. `add` writes each that is not there to the app's settings, by its full name, and `remove` takes out every rule that `add` can write. All else in the settings stays, a tool that the person set another way in Codex included. A tool that is offered with no line on what its rule ends fails the check.

**C197.** The command writes only on a typed `yes` in a terminal. Looking starts no app. It leaves a settings file that it can't read, that has another shape or that changed since it was shown as it is, and prints nothing from a settings file but Brigade's own rules.

**C198.** From Claude Code, the service takes a `status` call with the mod's own input only with the mark that Claude puts on a mod's call. When Claude puts none, `/brigade` and `/brigade browser` say so with the next step and show no page.

**C199.** An idle Claude Code or Codex member whose own background work still runs has `waitsOn` `its run` in `status`. It goes when that work ends, a turn starts, the member stops or its program is a new one. Its state stays `idle`, so messages and the note after 20 minutes are as for any idle member. What runs is never told. A server or a watch that the member leaves running counts as a run. Antigravity tells the service of no such work, so its members never have it.

## Starting a member

**C12.** A start on an unknown harness or from a folder that fails its check is refused; a start at depth 3 or under a live name is refused, and neither a start nor a resume is refused for how many members are live. On Windows a start's folder may be written with forward slashes, which are turned round before the check; no other folder is let in by it. A checkout may lie below another repository, such as a home folder that is one, and off Windows its path may hold a `~`.

**C13.** A member starts only in a folder its harness already trusts: Claude Code's `.claude.json`, Codex's settings, or Antigravity's trusted workspaces or projects, by an exact match.

**C14.** A start goes from the fetched commit to a locked worktree, the install, the fixed first turn and idle; one that cannot make its worktree or open its agent fails in fixed words and leaves no lock. A name and a note may be in any language and reach the member unchanged; the folder and the branch made from the name are in ASCII.

**C15.** The model is set, then an effort of that model, then the mode, before the first prompt, and an Antigravity member runs in its auto mode.

**C16.** With no adapter named for Claude Code or Codex, the first start on that harness installs the plugin's lockfile for it, which pins every package by its sha512 with no install script. When a swap fails and the rename that puts the old copy back fails too, no adapter is in place and the next start installs again; no test covers that.

**C163.** A Codex older than `minimumCodexVersion` in its adapter's own `package.json` is refused before its worktree is made, with both versions and the one to install. That holds for the plugin's adapter, which is installed first, and for one the owner named. An adapter that gives no minimum, and a Codex whose version can't be read or is a source build's `0.0.0`, start. A pre-release counts as its release, so `0.166.0-alpha.3` passes for `0.166.0`. A resume does not check.

**C17.** An agent the settings file names starts by its name, and its command appears in no answer.

**C72.** A start that fails after its worktree was made and before the service sent any prompt, such as on a model its harness does not offer, leaves no worktree and no branch once its agent has ended, unless C73 keeps them. Its answer says the name is free, and a start under the same name passes. The failed member cannot be resumed, then or after the name is used again.

**C73.** Such a start keeps its worktree and its branch, with the service's lock off, and its answer asks for another name, when the branch has moved, the folder holds a link or a changed or untracked file, even where git is set to hide untracked files, another lock holds it, or, on Windows, a program has its working folder or an open file there. On Windows git can stop partway, at a program that only runs from a file there or at a path of over 260 characters: what is left stays, the answer asks for another name, and no test covers it.

**C74.** A start that a stop, a restart or a crash cut short, whose agent could not be ended, or that failed once any prompt was sent, the one for Remote Control included, removes nothing, and neither does any later end of a member. An agent that could not be ended has no test.

**C123.** Each git run of the service on a member's worktree names the worktree's git folder and its work tree, and turns hooks and the file-system monitor off. The git folder is the one under `<main checkout>/.git/worktrees` whose `gitdir` file names the worktree's place, `<main checkout>/.claude/worktrees/<name>`, whatever the worktree's own `.git` says; the service runs no git to find it and reads nothing in the worktree. With no such folder, or more than one, the install does not run and a take-back keeps the worktree, saying why. A folder of members' clones (`<repo>.brigade`), or a repository inside a member's worktree, has no origin for the service.

**C96.** A program that ends while the service asks the system about it counts as ended, also when the system has given its id to another program by then (GRIM-751), so after a crash its member is failed as `crash`, not as one that could not be stopped.

**C80.** A snapshot lists the worktrees that the lead's own ended members left on this computer, a refused start's included, on every harness: the member, its repository, the branch its start made, its state and when it ended, the last to end first, at most 50. It lists those that ended in the last 30 days, as long as the service keeps their records, and to a Claude Code lead those of its present connection, or of its id once it has rejoined. It lists none whose folder is gone, that a live member or one that could not be stopped works in, or that a later member of the name has had since, whoever leads that one, and it holds no path. A reader that does not know the section ignores it, and a snapshot without it passes the check.

**C93.** A Claude Code member's own turn, one that no prompt of the service began, ends at its costed usage or at Claude Code's own word that its session is idle, so a compaction that the adapter runs in an idle member leaves it idle and what was held goes out. Within a prompt that word changes nothing, and the end of a call that comes after the turn begins no turn. A compaction does not end a pause.

**C201.** In the message of a sender who is not a person here, a line that starts as one of the service's own lines for the owner's words does, whatever white space, hidden characters or letter case it holds, is marked as quoted by that sender. A line break ends the line.

**C202.** A page calls a chat by the title its app shows: Claude Code's from its session files, and Codex's from its thread index. A changed title is read again within about 5 seconds while a page asks, with no restart. Beside it stand the folder's name, never a path and only "home" for the home folder, and when the chat was last active or started. The start of its id stands there only when another row of the list reads the same: the same folder, and a title that starts the same. A chat with no title, or with a file that is missing or broken, goes by the name Brigade has for it, or reads **Untitled chat**. A model that looks at the leads there are gets no title, no name and no time.

**C203.** The service keeps in memory alone, for each Antigravity chat that the hook told it of, the id, the folder, the first line heard and the time, for 24 hours after the last word of it and for at most 50 chats, the one told of longest ago leaving first (GRIM-863). A line of a wrong shape is dropped.

**C204.** In an Antigravity chat that is no member's, the hook sends the service the chat's id, its folder, at most 300 characters of the first line of its last message and the path of its record (GRIM-869), and nothing else of its input. A member whose worktree is that folder is not touched by it. For a helper agent it sends nothing. In a member's chat it sends the transcript's path as before.

**C205.** The hook never starts a service. With none there, an older one, or one that hangs, it ends within its deadline with `{}` and code 0, so no chat's start or turn fails for it.

**C206.** Of a Claude Code lead's record a page gets only what a list in `lead-talk.ts` lets in (GRIM-869): the lead's text, what a person typed, a slash command that went to the model as it was typed, and `[image]` or `[file]` for a picture or a file. A script's prompt looks the same as typed. A provider's error is one line without its text. Thinking, tool calls and their output, system text, what an editor puts beside typed words in its own tags (`[left out]` stands there where it shared their text), compaction summaries, other sessions' messages, task notices, subagents' rows, shell lines and broken rows never leave the service, and none of it is in the log. A message of an origin that the list does not know is the line `Something else came into the chat.`, without its text.

**C207.** A voice turn gives the words of each `Heard` line under their speaker, the computer's own as the owner's, also when it came mid-step. Background talk is left out. A voice notice with nothing heard, a wake and a member's message to the lead are each one line that says what or who it was, never the text. A line that someone pressed by phone stands under their name without Brigade's sentence.

**C208.** A branch that the owner rewound is not in it. What was said before a compaction is. Where a row's parent is missing, older rows come in the order of the file.

**C209.** One ask gives at most 30 messages and reads at most 32 MB, from the end backwards in pieces of 1 MB. The next ask goes on from there. A text over 20,000 characters is cut and marked as cut. Pages that read the same lead share what was read, in memory alone, and it goes 5 minutes after the last ask.

**C210.** A record that can't be read, and new rows of which not one is of a known kind, are told to the page as such. The log gets one fixed word for the first, with no path and no error text.

**C211.** With its answer to a message for the lead the service gives the text as the conversation will show it, so that the page knows the message there.

**C212.** Of a Codex lead's chat a page gets the lead's answers, what a person typed, and `[image]` or `[file]` for a picture or a sound (GRIM-869). Of a message with an editor's context before it, only what stands under its request heading is given, with `[left out]` after it. Thinking, plans, tool calls and their output, and kinds of items that the code does not name never leave the service. An answer that the app hides is one line that says so.

**C213.** In a Codex chat Brigade's and Incantation's own lines stand as the person's messages, so each is told by how it begins, before anything is cut. The owner's and a joined person's lines show under who wrote them, without what Brigade put before them. A voice turn shows as C207 says. The sentence that vouches for a code shows as `Brigade was connected to this chat.`, and a wake or a member's message as one line without its text. Any other line that begins with a `[brigade]`, `[voice]` or `[room]` tag, and one whose tag has no code, is `Something else came into the chat.`

**C214.** The codes that let a line count as the owner's in a Codex chat are taken out of every text and name that a page gets, whoever wrote it, before a long text is cut. That holds for a code in its tag, and for one that stands bare when the service gave it or has read the person's message that begins with its sentence, or with it. A bare one of Incantation's, or one from before a restart of the service, can show until that message was read. So can one that the lead writes with spaces in it. Of what a page put in, only a line in the form of a voice turn can pick a word that goes.

**C215.** The service asks Codex's own program for a chat's items, the newest first, 30 messages to a page as in C209. It asks again from the newest until it meets one it knows, so what was taken back in the chat goes from the page too. An item that is over the limit of C216 by itself ends what can be read: one line says so, and it is asked for again at most every 30 seconds. A chat that the program does not list, as one from before Codex kept its items so, is told to the page as one that can't be read, and the log gets one fixed word.

**C216.** One program of Codex's serves every ask. It ends, with what it started, 30 seconds after the last ask, at the service's end, when one answer is over 8 MB, and when one takes over 15 seconds. The next ask starts it again.

**C217.** The Codex app gives a message that a page put into the chat as a fixed sentence, with the words beside it. Those words are read there, and only a line that begins with a tag and a code is sorted as C213 says; another page's words, and ones that can't be read, show as `Something else came into the chat.` An answer to the lead's question shows as the owner's, without the app's markup.

**C218.** Of an Antigravity lead's record a page gets the lead's answers and what stands in each request of a person's (GRIM-869), marked as cut where that may hold an end tag of the app's. What the app puts beside the request, thinking, tool calls and their output, the lead's questions and the answers to them, system rows, and an answer that is still being written never leave the service, and none of it is logged. Brigade's and Incantation's lines have no code there, so each is told by its form and shows as C207 says. A tagged line with no such form, and an unknown row in a person's place, is the line `Something else came into the chat.` New rows of which none is known, and a whole record with no message in it, are told to the page as a record that can't be read.

**C219.** Antigravity cuts a long text in the record that its hook names, and keeps a whole copy beside it. The service reads the whole copy, and the named one only where there is no copy. A text that the named one cut shows up to the cut and is marked as cut.

**C220.** Antigravity can change rows that stand in the record. So before only what was added is read, a print of the last 1 MB that was read is compared, and where it differs the record is read anew. A change further up than that is seen once the text has left memory (C209). A step that is written again shows once, as it was written last. A person's new message at an older step takes back what stood from that step on. Until that message is sent, what was taken back in the app still shows, since the app writes nothing for it. When something changed among the messages that a page can have, their words included, or the chat has left memory since, its next ask gets the newest anew.

**C221.** The service keeps the path of a chat's record in memory alone, for at most 500 chats, the one first told of longest ago leaving first and a live lead's never, however long it was idle. It takes one only from a connection that is no member's, and only a path on this computer that ends in `<the chat's id>/.system_generated/logs/transcript.jsonl`, judged by its spelling before anything looks at the disk. The first such path of a chat stays. At each read the real path has to pass the same test, to lie in no worktree of a member's and to be a file, or nothing is read. No path reaches a page or the log.

**C94.** When a member's turn has held a message for 15 minutes, the monitor's next look tells its lead, once in that turn, how many wait and when the turn began. One that waited before the turn counts from the turn's start, and one that a pause or the cap on wakes alone holds is not told. Where the lead was gone, the one that takes the member over is told.

**C105.** The monitor looks at each live member once a minute. A working member whose harness is surely idle goes idle and takes what was held, and an idle one whose harness works is working, with a pause kept. A member that waits on a request stays so. Where Claude Code has said for two minutes that its session is idle inside an open prompt, with no sign of work since, the state stays and the lead is told once in that turn. One look ends before the next begins. The monitor never stops, interrupts, pauses or resumes a member.

**C106.** A working member with no output, thought, plan, tool call or Brigade call for 20 minutes is told of to its lead, once in that silence, and nothing else is done. A paused one is not. Usage is no sign of work, and neither the time the computer sleeps nor what an earlier run of the service saw counts as silence.

**C107.** A member whose program is gone at two looks in a row, with no word of its end, is failed as `ended`, its worktree is unlocked, and its lead gets one note in place of the wake for a failed member. With the lead gone, that wake goes as before. Each look asks only whether the id is in use. Every fifth, and the one after a find, asks whose program it is. An answer the system does not give fails nobody, and one that an earlier run of the service left needs one look; no test covers those two.

**C75.** A start takes a repository as `owner/name` on github.com or `host/path` on any git host, and holds the folder's origin to it. It takes the issue as any tracker's key, number or link, or none, and refuses a `lead` input; no refusal repeats a bad issue or a token in the origin.

**C76.** The lockfile install runs only with exactly one kind of lockfile, in that manager's locked mode. A worktree that already holds `node_modules`, or whose settings files or lockfile spell a plain `http://` address, gets no install, and the answer says why. Neither does a start abandoned meanwhile, or a worktree that is not ready within 30 seconds. The package manager gets only a fixed list of environment variables, and a failed install never stops the start.

## Steering and messages

**C18.** Any session sends to any live member, and the message's first line names the sender; a send to oneself, an empty or long message, or an ended member is refused.

**C19.** A working member holds at most 20 messages, and the 21st is refused. Past the hourly cap on wakes another member's message waits and its sender is told, while a lead's goes at once, except while a restart waits (C183). A member whose last turn ended over an hour ago (C200) takes a send only from a lead with the cold-wake line (a peer member's `COLD WAKE:` is refused) or the owner's own message from the Brigade panel.

**C200.** A member's cache counts as warm for an hour from the end of its last turn, on the page and in the cold check of C19. A restart, a resume and a way back from a terminal keep that time or forget it, and never renew it. It is in `turns/<id>.json`, beside the record, because an older copy drops a record with a key it does not know. A turn that a crash cut short ended at the record's last heartbeat. The time is not known for a member that had no turn, one saved by a version before this, and one that the owner had in a terminal since its last turn here: the page then says nothing of its cache, and the cold check reads the last change of state in its place.

**C21.** A working member whose harness steers takes a message mid-work, except while a restart waits (C183), in order, and it cancels none of the member's tool calls; on a harness that cannot, or an adapter whose steer would cancel them, the message is held, the sender is told why, and it goes at the next idle.

**C22.** A pause ends the turn and holds every message until the lead's next send, and an interrupt is the steering lead's alone and hands its message as the next prompt, or after the restart while one waits (C183); both keep the session.

**C23.** `read` answers at most the last 20,000 characters a member wrote since the last read, and `wait` returns at once on a change, and with none within 10 seconds for a lead and 50 for a member. It answers at once for a member that has ended or is idle, unless a message is on its way to it, it is stopping, resuming or going into or out of a terminal, or a session asks to rejoin or has rejoined as it.

**C24.** Stop cancels a member, ends its program and those under it, and unlocks its worktree; after a crash only the program its record names is ended.

**C25.** A stopped member is resumed from its own session and goes on where it was, also when its own lock is still on its worktree. One whose program could not be ended is resumed only once that program is known to have ended.

**C151.** A resumed Claude Code member has Remote Control started again, once, before any message reaches it, after a lead's `resume` as after a confirmed restart. The `resume` answer says whether it started, and `status` names what the resume found. One that errors, or is not answered within 30 seconds, leaves the member resumed and idle. A pause leaves it on (GRIM-333).

**C190.** What only a crash would lose of C192 and C193 is kept in `holding.json`, by ids, counts and fixed words alone; of a message in a lead's inbox only that there was one (GRIM-771). A damaged file is ignored. One from before an older copy ran, which does not know the file, can name a member that has had its messages since (GRIM-768).

**C173.** A Claude Code member whose Remote Control is on has it turned off when its lead stops it, once its turn has ended and before its program is ended, so it leaves the owner's Remote Control list. An error, another answer or none within 5 seconds stops nothing: the member is stopped all the same, and the service log says so. A resume turns it on again under a new entry (C151's test). A restart, a service that closes and the owner's terminal leave it on, so a member that comes back keeps its entry and address. One that crashed, or was stopped while its Remote Control was still starting, can keep an offline entry. The tests run a stand-in for the adapter (GRIM-669).

## Permission requests

**C26.** A request is held whole, denied once with the reason as the member's next message, and never allowed by a lead or any tool call.

**C27.** A request passed to the owner is denied at once and goes on the owner's list; one nobody answers is denied at its deadline and goes there too. One that the member's agent cancels ends as answered elsewhere.

**C28.** The owner's Allow passes the same member, tool and input once, until the pass's time runs out (a day by default; the default's length has no test), and no pass outlives a restart; a cut input passes nothing.

**C29.** A connection gets one pane key, on its first ask. The key signs the mod's reports, its asks for the snapshot, its renewal and a phone act, and no press: a press of a member's request comes from the page. A chat on an older copy still lists what waits, and each press there is refused with where to answer it.

**C30.** After a restart a lead's own connection gets no key, and the shim's secret is taken on its first connection only; a second key ask contests the key.

**C31.** A member code tool call is allowed by the service itself, once, for an Antigravity member and for a Claude Code member under the plugin's own adapter; under an adapter the owner names, and for any other request or a look-alike tool, the request is held, but for one that names `voice_room` (C169). The allowed tools are one fixed list, held equal to the service's code tools by a test, so a new one is not allowed until the list takes it.

**C32.** The record keeps no reason text, and the logs no input, title, reason or note.

## Rejoin

**C33.** `rejoin` opens a request only for an ended member a lead started, and only an allow ties the session to it.

**C34.** Only the steering lead, and the owner in the panel, sees a request, unverified. `admit` is that lead's, never the asker's; it allows only for a member that the lead started, or was the last to take over, or whose lead's id it took back, a member that ended under another lead or before a restart of the service included, and with one request open.

**C35.** A tie ends with its connection, the lead's stop or refuse, a take-over or a restart.

**C152.** The owner's own press admits or refuses a request to rejoin as a member the lead steers, also with several requests open. A take-over keeps a request open, and shows it. An admission refuses the member's other requests, and the tie, the report's heading and the start log name the owner. A tool call of the lead's gets none of this.

## Records and logs

**C36.** A member's messages are kept apart from `read`, cut from the oldest past 100,000 characters, and removed with the record 30 days after the end. They are a file, because the service starts again for each plugin version once no member is live, and memory alone would lose an ended member's messages then. A member that a lead resumes after a restart goes on from that file, and overwrites none of it (GRIM-770).

**C37.** An agent's or a harness's error text is in the service log and in nothing the service answers or keeps elsewhere.

**C38.** The start log holds ids and fixed words, and no typed input, client name, report or message reaches a log.

## Code tools

**C39.** A Codex or Antigravity chat gets a file's errors and uses by its full path, in a checkout no list names. A chat whose client names its folders (MCP roots) may give a short path from the one folder that holds it, a move's new path from that folder too, and none that leads out of them.

**C40.** The service opens only local paths: the caller's, a `.git` file's, and one a language server's answer names.

**C41.** A member and a Claude Code lead change their own worktree, and a member no other. Any other change needs the caller's own app to trust that checkout, and Codex's no wins over its yes; a client that is none of the three apps has no such list, so it too changes its own worktree alone.

**C42.** A rename, fix or move changes nothing when one file is outside, linked or changed meanwhile, or when a rename cannot reach the symbol in another project; one that can says where it did not look. A failed step leaves every file as it was.

**C43.** No code or interpreter of the worktree's runs; a project's own TypeScript runs only for Claude Code, in a checkout Claude Code's list trusts, and on macOS and Linux only with Claude Code's sandbox off.

**C44.** A code tool with no server installed names the missing language and downloads nothing; `install_language_server` takes a listed language alone, and a failed install says so in fixed words.

**C45.** With no marker file, or with the setting off, the code tools are off, and a language server stops after its idle limit.

**C46.** After an edit, an app's hook tells the agent the errors that edit brought and no other, and an edit that brings none says nothing.

**C77.** With the service's own TypeScript, a file that imports one of Node's modules in a project with no `@types/node` gets the service's types, with no change to the project; a project with its own types keeps them.

**C78.** The code tools' descriptions take at most 6,500 characters together, since every session's context carries them, and each tool that only reads says so to its client.

**C79.** The check after an edit answers within 2.5 seconds or says nothing; an error found too late comes once, with the chat's next edit of that file or another.

## Leads

**C47.** A lead's first call of any tool mints one Brigade id of 32 hex digits, which `status` and `join_as_lead` answer, and `status` names the other live leads with their live members.

**C48.** `join_as_lead` with a known id makes the caller that lead, with its members and no `take_over`, and the older connection no longer; an unknown id, a member, and a name that a live member or lead holds are refused. An id the caller held before becomes another name of that lead (GRIM-539): its members and waiting messages move over, and `send` still reaches it, also after a restart.

**C50.** A lead-id file that cannot be read is set aside for 30 days, logged with a fixed word and never its problem's text, and the service starts with no lead records. One of more than 500 records is not, up to 20 MB: it loads the leads that a live member is filed under or a hand-over file names, then the newest, 500 in all (GRIM-559 C6). Only such leads and the registered oracle take the running file past 500.

**C51.** A send to a lead's id or name lands in its inbox with the sender's first line, marked as data, also when that lead has no live connection; another lead is named by its Brigade id. It is handed out once, beside any tool's answer but not one that carries `engine`, and leaves only once that answer is written. A lead's `read` with no member returns all that waits, oldest first, but what another answer carries or the mod's queue holds out; a member's is refused.

**C52.** A lead's inbox holds 20 messages, and the 21st is refused: its sender hears that the lead was told. From three quarters on, one note in the inbox names the count, the refused senders and `read`, takes no room, and wakes the lead at most once in 5 minutes; `status` gives both counts, with no message text. A member's message past the hourly cap rides beside the lead's next answer, or wakes it once a wake leaves the hour; another lead's are not counted, and a lead needs no cold-wake line (GRIM-558).

**C53.** `wait` with no member answers a message that comes, or nothing within 10 seconds; `wait` on a member returns early when one comes and says so; a member has no inbox to wait on. While a deliverer waits on the queue for the chat that asks, or did within the last 5 seconds, both answer at once and say that a note will wake the lead.

**C54.** The mod's queue call answers the entries numbered, `took` takes each out once, and an entry never acknowledged is offered again after 30 seconds and goes to the pull after three tries; a member's queue call is refused.

**C122.** A `send` to a lead with no live connection waits in its inbox, and tells the sender that the lead is gone and who leads the member now. A `take_over` moves each taken member's waiting messages to the new lead at once, and the rest once no member that is live or waits to resume stays under the gone lead. The service's news of lost messages stays with the gone lead, which may come back, and the new one gets a copy, once, also when a restart comes in between; none of a crash's, which every lead was told of (GRIM-770). What a member holds back is told to the sender's lead alone, so that note stays too (GRIM-773). Each live member it takes over is told its new lead, mid-work where its harness takes that. A member's `status` names its lead's Brigade id and whether it is gone.

## The registered oracle

**C115.** `join_as_lead` with `oracle: on` registers the caller as the one oracle, and `off` ends that. A newer one replaces it, and the earlier one is told once. A member, a lead with live members, by the oracle's id too, and any other value are refused. `status` marks the oracle to itself and to every other lead, and `restart` says, before and after `confirm`, that it is lost, or, toward a copy of this version or newer, that it stays. The registration is in memory, and a confirmed restart toward such a copy hands it to the next service in the hand-over file (C193).

**C116.** With a member that the service runs working, the oracle is woken 30 minutes after its registration or its last wake of either kind. With none working it is not, and the next 30 minutes start then. With its connection closed it gets none, and under the same id the wakes go on.

**C117.** A problem the monitor told a lead of (C94 and C105 to C107) that is still there 30 minutes later wakes the oracle once for the member's turn, however many kinds that turn raises, and once for a lost member. One that cleared, whose member its lead paused, or that no lead was told of wakes nobody, nor does a lost member once its lead has called `read`, `resume` or `stop` on it; no test covers `resume`. With no oracle registered, only the lead that is told of a problem is woken.

**C118.** A wake names each lead that has live members, with its Brigade id, its name and whether it is live, and under it each member's name, issue, state, open problem and the minutes since its last sign of work, and the first line of its last message to its own lead, cut to 200 characters, quoted, with its age and marked as data. After a take-over it shows none until the member tells its new lead something. It holds no goal, roster, decision, permission request or failure text, and nothing else of a member's messages. At most one waits: the next one due writes it anew, and while it is on its way into the chat none joins it. One the chat failed to take three times gives way to the next. A wake says when it was written, and one that waits goes when the registration ends.

**C119.** The registered oracle is refused `start` (the mod's own too), `stop`, `interrupt`, `pause`, `resume`, `answer`, `take_over`, `admit`, `restart`, a `send` to a member and `join_as_lead` with another lead's id. It can still send to a lead. So is a start under way when the caller registers. The owner's own presses in the panel are not refused; no test covers either.

## Quiet traffic

**C56.** A member's message to its lead is routine when it says only moving, begins `PROGRESS:`, or is the same as one of its own that went out to that lead in the last hour. It ends no wait of the mod's, and goes with the lead's next turn, or wakes the lead 15 minutes after it came, also when it moved to another lead meanwhile. Every other message, and every lead's, wakes the lead, and the routine ones go with it.

**C69.** A message to a lead from a session the service runs no member for carries that session's launch folder on its queue entry; a member's carries none.

**C70.** An app lead's routine pull request note alone waits its time, then goes; one that comes with a member's wake note goes with it, and one held when a waking inbox line goes to the page goes next.

## The view snapshot

**C60.** Every snapshot the service builds, for each audience, passes `checkView` and carries the header; its keys are the same for a lead on every harness, and none names a harness or an operating system.

**C61.** A held call with the current version answers within a second of a change to the built snapshot, answers "unchanged" after 20 seconds with none, and answers at once for another epoch; it holds up no restart.

**C62.** One query a minute reads the pull requests of every lead, however many leads and adapters look, and one that nobody has read yet is read within 10 seconds. At most 6 passes start in a minute, with at most 30 runs of `gh` in all, and one more for a run whose token GitHub refuses (C182), and a slow repository doesn't keep the others from their turn. The Claude Code mod's pull request watch runs one query of its own, for other fields.

**C95.** A repository that can't be read keeps its last rows and marks only itself, for the leads that carry it, and checks or reviews past what a pass reads never read as green.

**C63.** A snapshot's members come from the one query, and a lead id in another case finds the same members.

**C64.** A report of a lead's kept state from anything but that lead's host with its pane key is refused in fixed words with a `NEXT:` line and changes no snapshot.

**C65.** For a full lead (50 cards with three pull requests each, 50 to-dos, a full decision log, every usage source, 20 waiting entries), the page snapshot is at most 256 KiB and the lead's at most 24 KiB, and each cut has one `omitted` entry whose total matches what was gathered. With 200 entries on the owner's list besides, the page's keeps each entry, with the first 200 characters of its input, or 60 when that is not enough. However many decisions are flagged, the plan usage and the worktrees left behind stay whole while cutting the oldest flagged ones is enough.

**C66.** `view` answers the caller's own lead alone, whole or by section, with each pull request's title left out and listed as omitted for that audience. Its whole answer is at most 24 KiB, whatever the lead's lists hold, and each list that lost rows is named. A member, a stranger, a helper agent, a caller that leads nothing and an unknown input are refused in fixed words with a `NEXT:` line, and a lead whose roster, log and level the service does not hold is told so. A Claude Code lead's come from its own mod's report.

**C81.** A Claude Code lead's mod gets the snapshot of the lead its connection reported, by an ask that its key signs, and each such ask is held until the snapshot is another; one that the key did not sign gets none, a report's signature included. It has only what the mod reads: the cards, their pull requests, the watch's reading and the level. However many cards, pull requests and decisions its lead has, the answer is at most 48 KiB, under the 50,000 characters at which Claude Code saves an answer to a file, and a change of something else, such as the decision log, sends no snapshot. A watched pull request that is cut counts as one that could not be read. A card that names no repository takes its member's, and one with no member has none until the repository of the lead's folder is known.

**C83.** With the pact installed (`~/.pact`) and a harness's models in it, `start` and `start_member` take a `stage` (`plan`, `build` or `light`) and a `tier`, and get the model and effort from the pact's rendered tier table, within the harness's `efforts`. A cell may name an app's own effort after the shared one, as in `executor model, medium (claude: low)`. A missing stage or tier, an unknown tier, a stage whose cell is `none`, and another model or effort than the table's are refused before a worktree is made, with what to give instead. With no table, no pact or none of the harness's models in it, both `model` and `effort` are needed, and with models only a listed one passes. With no `Light` column, `light` is the light model at low, or else the executor's (GRIM-594).

**C88.** When `~/.pact/config.json` exists with `known.json` missing, or any read pact file is malformed, missing when the tier table needs it (a `tiers` edit's block, or the default configuration that `base` names), over 256 KiB, names an unknown `base` or `tiers` operation, uses path-traversal filenames, contains an unparseable stage cell (an unknown effort, an app named twice or an unclosed bracket among them), or resolves a model failing `MODEL`, `start` fails closed with `pactUnreadable` and a `NEXT:` line, leaking no file contents or paths. A malformed or missing `Light` cell, `none` included, refuses only a `light` start at its own tier, and the refusal names the cell's tier: `plan` and `build` starts are the same with and without the column (GRIM-594).

**C90.** Every refusal of the service, those of a start and of the skill pages included, has a `NEXT:` step.

**C97.** A page's snapshot of a Claude Code lead has, on each card that has them, the session's live word and own name, its model, its cache, its context and burn, and its last report. A Claude Code member that no session file names has them from its dispatch record. They are read at most every 10 s while somebody looks, stay when a read fails, and stop when the service closes. A transcript that is a link is not read, and the reads put no text, path, session id or link into the snapshot. The lead's own `view` has none of them, and lists each that was known as left out.

## Runtime packages and skill pages

**C101.** `brigade/deps/` and `tests/container/` carry byte-for-byte identical `deps-package.json` and `deps-package-lock.json` pinning `@modelcontextprotocol/sdk`, `@modelcontextprotocol/ext-apps`, `@agentclientprotocol/sdk`, `vscode-jsonrpc`, `ws`, `smol-toml`, `parse5`, `qrcode-generator`, `marked`, `@peculiar/x509`, and `reflect-metadata` by `sha512` with no install scripts or optional dependencies; `deps.ts` resolves `GRIMOIRE_DEPS_DIR`, installs atomically once on concurrent calls, and refuses missing/invalid directories with a `NEXT:` line.

**C102.** `BrigadeTransport` and `openMcpConnection` delegate MCP dispatch through `@modelcontextprotocol/sdk` while preserving socket write-flush commit (`C51`), pre-`initialize` calls, repeated `initialize`, raw `params._meta`, `-32601`/`-32602`/`-32002` error codes, and tool/resource extension hooks.

**C103.** Skill pages (`skill_page_*` and `ui://brigade/pages/skill-page.html`) require no Brigade roster or member, isolate members/strangers and model/page `skill_page_sync` callers, enqueue submissions via `members.enqueueLeadNotice` (`[brigade]` non-routine notice) for immediate `lead-relay` delivery without body leakage, and release held `skill_page_sync(poll)` calls immediately on restart.

**C121.** An ACP member speaks to the service through the pinned `@agentclientprotocol/sdk`. An agent that writes a line over 64 MiB, a message nested deeper than 10,000 levels, or one a handler of the service throws on, is ended, and the service runs on.

**C129.** After a restart of the service and the mod's renewal, a plugin reload keeps the key, whether the reload keeps the lead's shim or starts a new one, and the service takes the mod's reports; a reload asks for no second key. No key, renewal secret, key tag or renewal nonce is in any file of the service's folder, its logs included.

**C130.** Where the mod holds no key, contested or after its one renewal failed, `/brigade` and `/brigade browser` name one step from one source: restart Claude for a new key, and, for a chat whose copy the service says is not its own, update the plugin too if the key stays off. No step names `restart` with `confirm`. In a chat whose copy is not the service's, any other answer to the two at the computer or over Remote Control ends on the service's words for that chat, once, but for a failure of the command itself.

**C131.** While a newer copy waits on an older running service with a live member, a mod of either copy gets a key on its connection's first ask, so an app restart is a step that brings the key back then.

**C134.** A message from the registered oracle is never refused by a lead's inbox, wakes the lead at most once a minute, and past 20 in its room the oldest goes and the next one the lead gets says how many (GRIM-558). One still to wake the lead when a merge or a take-over moves it wakes the new lead at that time, and one the old lead had not taken wakes the new one at the hand-over; either waits while the oracle's messages woke that lead within the minute (GRIM-683).

## The model and effort of a resumed member

**C171.** A resumed member is put back on the model and the effort its harness confirmed at its start, on every harness and by every way back: a `resume`, a confirmed restart, a `resume` after a take over, and the way back from a terminal. They are in `choices/<id>.json`, beside the record, because an older copy drops a record with a key it does not know. A harness that does not take one is resumed all the same: the answer or the note to its lead names what was not taken, and the member's card says what it runs on and what it started on, as `sonnet, medium (started on low)`. A member whose file is missing or unreadable, such as one started by an older version, says that it was not kept. A change made while the member runs in Brigade is not kept; the owner's pick in its terminal is (C172).

## The stop of an Antigravity member

**C149.** A stop of an Antigravity member in a turn sends `session/cancel`, waits up to 10 seconds for the prompt's answer, sends `session/close`, waits up to 5, and only then closes the input; it kills the program only when that has not ended it 3 seconds later, and the log says so. An idle member gets `session/close` too, and other harnesses stop as before.

## A member in the owner's terminal

**C154.** The owner's press opens a terminal window with a member's session. The member's own program ends only once the window's holder has claimed its ticket, and is known to have ended before the harness starts there. The harness in the window is known to have ended before the member is resumed (GRIM-427).

**C155.** If no holder claims the ticket, the member's program, turn and messages are untouched, and the owner who pressed gets a command to paste. No snapshot, `status`, `view` or file holds the ticket, but for macOS' own window file, which goes once the ticket is claimed or dropped. A ticket that was replaced or used is refused.

**C156.** While the owner has a member in a terminal, sends to it are held in order, the lead's `stop`, `resume`, `interrupt`, `pause` and `take_over` are refused, and `status` and `view` say `inTerminal`. It keeps its worktree's lock, its temp folder and its pause, and its lead gets no stop note.

**C157.** The way back resumes the same session, sends the member one line before what waited for it, and tells its lead once. A member that was stopped before the press is stopped after it, also where its harness must open and close the session once more. A harness that does not start gives the member back too. It sets the model and effort the member started on, as every resume does (C171), unless the owner picked others in the window (C172). The note to its lead says when they were not taken.

**C158.** Only a press on the page, by the owner or whoever joined the phone room, opens a terminal or takes a member back, an Antigravity member's too. What the lead and the member hear of it names who joined, also after a restart of the service. The owner can also take back a member whose lead has gone.

**C159.** A restart of the service leaves an open terminal and its program alone, and the next service holds the member with its messages, whatever lead it has by then. A service that ends while a member is on its way back loses no message, and a confirmed restart then resumes it. A harness whose process was never named leads to no resume until the owner presses Take back, and to none then while its window's holder is still connected. A restart toward an older copy is refused while a terminal is open.

**C160.** Each harness runs its own command in the terminal, in its member's environment: `claude --resume` with `CLAUDE_CODE_DISABLE_AGENT_VIEW=1` and with each `.mcp.json` server that the owner has not approved kept off, `codex resume` with the member's `brigade` server, `agy --conversation … --no-server`. Each opens on the model and effort kept for the member (C171), or on the owner's own where none were kept. A harness the owner named has none.

**C161.** The opener starts each system's terminal by full path, with its fixed environment, apart from the service and with no time limit. On Windows, macOS and Linux a real window opens, and closing it in the middle of a turn ends all in it and brings the member back. CI opens the real ones, in a step of its `linux`, `macos` and `windows-service` jobs.

**C162.** A member's card offers the terminal only while the service would open one: on a system whose terminals it knows, for a harness with a terminal command, and while no window is opening and nobody asks to rejoin as it. While the owner has it there, the snapshot says `in terminal` in place of `stopped`, and offers Take back alone.

**C172.** A model or an effort that the owner picks in a member's terminal is what the member comes back on, and what each later resume sets (GRIM-628). Its card shows it beside what the member started on, and the note to its lead names it, as what the terminal left it on. A member that was stopped before its terminal gets it at its next resume, or, in Antigravity, as the terminal closes. The pick is the session's last answer since the window opened, on a model that the adapter offers; in Codex, what its adapter says the session is on. What a skill or the word `ultrathink` sets for one turn is no pick. Where no pick can be read, the member is on what was kept for it before: [which pick counts](02-design-patterns.md#the-owner-takes-a-member-into-a-terminal).

## The voice room

Joining is open. A listener of an older version lets nobody in: it closes the link, which the service answers as `version`, or answers `closed`. The service's own tests run against a stand-in listener.

**C170.** A turn goes to an idle member at once and by no timer, and past the hourly cap on wakes. A working chat gets it at its next tool call, or when it is idle where its harness takes nothing mid-work. A lead gets it from its queue, or from its page in the Antigravity and Codex apps, ahead of the messages that wait.

**C164.** A delivery has one shape, is at most 40,000 characters, and never cuts the turn itself: the oldest background goes first and is counted. Heard words that hold the heading, a new part or a notice stay inside their quotes. A line of another sender that starts like the heading is marked.

**C165.** `say` and `working` with an old number, or one the chat was not given, allow nothing and reach no listener.

**C166.** An invite is refused, with its next step, from a member, for the caller itself, for a chat that is not there or can't be reached, for a harness that can't join, for a chat that is in or on its way in, and with each word the listener refuses with. Where the room's voices are not on the computer the refusal names them.

**C167.** A turn that is not taken is told to the listener as lost, once: at once for a paused member, and after three tries for a lead. Once the chat is out, nothing that waited reaches it, and its next message or `voice_room` call says that it is out.

**C185.** Each chat in the room has a link of its own: its turns, its numbers and its end are nothing to another chat that is in, and each delivery carries the name the listener gave its chat, also when the first turn comes right behind the answer that it is in.

**C168.** Heard words are in no file of the service, its log included when the program that got them fails, no held request, no inbox answer and no hand-over file.

**C169.** A member in the room speaks with no permission request, on Antigravity and on Claude Code under the plugin's own adapter. One outside it, and a look-alike call, are denied at once and never held.

**C174.** A press carries who made it: the owner, or someone who joined the phone room by the name they gave, their phone's and the phone's mark, made by the service from the joined phone's record. It counts as the owner's all the same. A joined person's message reaches the member under a line that names them, and says that whoever joined counts as the owner here: the member takes it as the owner's own words, a yes that its rules keep for the owner included. The lead's copy, their denial and their pass name them too. No member and no lead can write such a line in their own text. The record names them, and the service's logs say only that it was someone who joined. A message held over a restart keeps their name. An older version of the service or the mod shows it as the owner's.

**C175.** The phone room's door serves the Brigade page at `/brigade`, with no data in it, and answers its calls only for a phone that joined: with half a key, no key, or a phone that was sent away, it answers 401.

**C176.** A phone calls only what is on its list. A call of the local page that is on neither the list nor the left-out names fails the test, and each left-out call is refused with its next step and reaches nobody.

**C177.** A phone's press is by the person who joined with it, with the name, the phone's name and the phone's mark from the joined phone's record, whatever the phone sends. Their level and line name them to the lead, as do the page and the band above the prompt for a level. The service's log notes a mark, a tick, a dismissed card, an opened session and presses at a member by the act, and names nobody.

**C178.** The room's switch, its join link and who joined are answered to the Brigade page wherever a person has it: in the computer's browser and Browser pane, in an app as the tool `panel_room`, and on a joined phone. One change goes at a press. A model's call of it is refused and gets neither the link nor the code. No snapshot has any of it.

**C179.** An update from any older version leaves the room's switch as it was and the joined phones joined (incantation C94 says under which names), as far as the system keeps them over a restart.

**C180.** A Claude Code lead that `/brigade` over Remote Control seats is in the page with none opened on the computer, for as long as the phone room is on.

**C181.** However a service is started, it takes out of its own environment what belongs to the program that started it: the variables that name a session or a member, each `GH_APP_` variable and single git settings. The rest stays, `GH_TOKEN` and `GH_CONFIG_DIR` included, and what one program must not have is left out where that one is run.

**C182.** Pull requests are read with the token in the service's environment. Only where GitHub refuses it with a 401 are they read with the sign-in that `gh` keeps, and once that has answered, later runs use it. A slow repository doesn't keep the others from that sign-in. Any other failure keeps the token and its answer.
