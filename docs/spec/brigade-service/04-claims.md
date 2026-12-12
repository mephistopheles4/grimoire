# Brigade service claims

Each test link points to its case. Titles leave out older reference labels and use an ellipsis where shortened.

<!-- toc -->

- [The service and its shim](#the-service-and-its-shim)
- [Callers](#callers)
- [Starting a member](#starting-a-member)
- [Steering and messages](#steering-and-messages)
- [Permission requests](#permission-requests)
- [Rejoin](#rejoin)
- [Records and logs](#records-and-logs)
- [Code tools](#code-tools)
- [Leads](#leads)
- [Quiet traffic](#quiet-traffic)
- [The view snapshot](#the-view-snapshot)

<!-- /toc -->

## The service and its shim

**C1.** A shim with no service running starts one, and two shims started at once reach one service. Test: [`brigade/service/service.test.mjs`](../../../brigade/service/service.test.mjs#L134), "a shim with no service running starts one, and a lead lists twenty-one tools" · [`brigade/service/service.test.mjs`](../../../brigade/service/service.test.mjs#L153), "two shims at once both reach a service, and of services started at once one…".

**C2.** Every installed copy of the plugin shares one service, and each test copy starts its own; a copy with a `.git` at its root, outside the apps' plugin folders, is a test copy. Test: [`brigade/service/service.test.mjs`](../../../brigade/service/service.test.mjs#L186), "every installed copy starts and shares one service, and each test copy starts its own" · [`brigade/service/service.test.mjs`](../../../brigade/service/service.test.mjs#L242), "a copy with a .git at its root, outside the folders where Antigravity and…".

**C3.** The service outlives the shim that started it, and exits when it has no connection and no live member for its idle time. Test: [`brigade/service/service.test.mjs`](../../../brigade/service/service.test.mjs#L297), "the service outlives the shim that started it, when the whole process tree is killed" · [`brigade/service/service.test.mjs`](../../../brigade/service/service.test.mjs#L309), "the service exits when idle, and a connection or a live member keeps it".

**C4.** A newer shim gets a service of its version once no member is live, and an older shim is still served; while a member lives, the restart waits. Test: [`brigade/service/service.test.mjs`](../../../brigade/service/service.test.mjs#L346), "a newer shim gets a restarted service of its version when no member lives…" · [`brigade/service/service.test.mjs`](../../../brigade/service/service.test.mjs#L467), "with a live member the older service stays and says a restart waits, then…".

**C5.** A lead learns what a restart now would end, and restarts only with `confirm`; a member may not restart. Test: [`brigade/service/service.test.mjs`](../../../brigade/service/service.test.mjs#L488), "a lead learns what a restart now would end, and restarts the waiting service on…".

**C6.** A signal, an uncaught error or an unhandled rejection writes a log line as the service ends. Test: [`brigade/service/service.test.mjs`](../../../brigade/service/service.test.mjs#L627), "a signal, an uncaught error and an unhandled rejection each write a line…".

**C71.** When no service answers, an installed copy's shim starts the one of the newest installed copy it finds in the apps' own plugin folders, and its own copy's when that one does not answer within 5 seconds; a test copy starts its own alone. A copy that Claude Code's cache still holds but its list does not name is not installed, and a copy its app has removed counts as older than any; no test runs a shim whose own copy is removed. Test: [`brigade/service/service.test.mjs`](../../../brigade/service/service.test.mjs#L844), "an older copy starts the newest installed copy's service, its own when that one…" · [`brigade/service/service.test.mjs`](../../../brigade/service/service.test.mjs#L872), "the newest installed copy is found in each app's own place, and a folder that…".

## Callers

**C7.** A connection from inside a live member's worktree, or with its id, is that member, and a member whose program the service runs cannot pass for the mod. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L109), "a connection from inside a live member's worktree, or with its id, is that member" · [`brigade/service/service.test.mjs`](../../../brigade/service/service.test.mjs#L660), "a member whose program the service runs cannot pass for the mod".

**C8.** Only the starter of a member reads and stops it, and only the lead at the top of its chain waits on it and answers its requests; once a helper's starter has ended, the lead of the chain steers it. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L160), "…reads and stops, and only the lead of its chain answers" · [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L186), "once the member that started a helper has ended, the lead of the chain steers…".

**C9.** A member is taken over only once its lead has gone, and a lead whose connection restarted is told once which members it can take back. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L347), "a member is taken over only once its lead has gone, by a logged call, and then…" · [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L388), "a lead whose connection restarted is told once, by name, which members it can…".

**C10.** `status` shows a lead its own members in full and other live members barely. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L854), "status shows a lead its own members in full, others barely, and a member…".

**C11.** In Codex, two chats on one connection each see and steer their own members alone, and a call without the chat's model marks is refused every tool but the code tools. Test: [`brigade/service/codex.test.mjs`](../../../brigade/service/codex.test.mjs#L193), "two chats on one connection, and two on two, see and steer their own members alone" · [`brigade/service/codex.test.mjs`](../../../brigade/service/codex.test.mjs#L176), "a call that lacks one mark of the chat's model, or has one of something else…".

## Starting a member

**C12.** A start on an unknown harness or from a folder that fails its check is refused; a start at depth 3, past the live limit or under a live name is refused. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L70), "a start on an unknown harness or from a folder that fails its check is refused…" · [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L1196), "a start at depth 3, past the live limit or under a live name is refused".

**C13.** A member starts only in a folder its harness already trusts: Claude Code's `.claude.json`, Codex's settings, or Antigravity's trusted workspaces or projects, by an exact match. Test: [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L1668), "a Claude Code start passes only in a folder that .claude.json names exactly…" · [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L800), "a Codex start passes only in a folder that Codex's settings name exactly and trust" · [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L124), "an Antigravity start passes only in a folder that Antigravity's list of trusted…".

**C14.** A start goes from the fetched commit to a locked worktree, the install, the fixed first turn and idle; one that cannot make its worktree or open its agent fails in fixed words and leaves no lock. Test: [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L178), "a start goes from the fetched commit to a locked worktree, the install, the…" · [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L264), "a start that cannot make its worktree, or whose agent does not open, fails in…".

**C15.** The model is set, then an effort of that model, then the mode, before the first prompt, and an Antigravity member runs in its auto mode. Test: [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L335), "the model is set, then an effort of that model, then the mode, before the first…" · [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L307), "an Antigravity member is put in auto mode before its first prompt".

**C16.** With no Claude Code adapter named, the first start installs the plugin's lockfile, which pins every package by its sha512 with no install script. Test: [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L2341), 'with no agents["claude-code"], the first start installs the plugin's lockfile…' · [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L2523), "the plugin's lockfile pins every package to the registry by its sha512…".

**C17.** An agent the settings file names starts by its name, and its command appears in no answer. Test: [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L689), "an agent the settings file names starts by its name, and its command is nowhere".

**C72.** A start that fails after its worktree was made and before the service sent any prompt, such as on a model its harness does not offer, leaves no worktree and no branch once its agent has ended, unless C73 keeps them. Its answer says the name is free, and a start under the same name passes. The failed member cannot be resumed, then or after the name is used again. Test: [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L392), "C72: a start refused for its model leaves no worktree and no branch, its name is free…" · [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L416), "C72: a start whose agent nobody is signed in to keeps its own next step, and leaves nothing" · [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L1702), "0043 claim 3: the adapter gets the found claude, the member id and the…".

**C73.** Such a start keeps its worktree and its branch, with the service's lock off, and its answer asks for another name, when the branch has moved, the folder holds a link or a changed or untracked file, even where git is set to hide untracked files, another lock holds it, or, on Windows, a program has its working folder or an open file there. On Windows git can stop partway, at a program that only runs from a file there or at a path of over 260 characters: what is left stays, the answer asks for another name, and no test covers it. Test: [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L432), "C73: a refused start whose worktree holds … keeps it and its branch, and asks for another name" · [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L444), "C73: a refused start keeps its worktree whole while a program still works in it".

**C74.** A start that a stop, a restart or a crash cut short, whose agent could not be ended, or that failed once any prompt was sent, the one for Remote Control included, removes nothing, and neither does any later end of a member. An agent that could not be ended has no test. Test: [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L454), "C74: a start that fails once the Remote Control prompt was sent removes nothing" · [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L462), "C74: a start that a stop or the end of the service cut short removes nothing" · [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L1067), "claim 31: after a crash a stale member is failed and unlocked…".

**C75.** A start takes a repository as `owner/name` on github.com or `host/path` on any git host, and holds the folder's origin to it. It takes the issue as any tracker's key, number or link, or none, and refuses a `lead` input; no refusal repeats a bad issue or a token in the origin. Test: [`tests/brigade-start.test.mjs`](../../../tests/brigade-start.test.mjs#L73), "repository is owner/name on GitHub, or host/path on any other git host" · [`tests/brigade-start.test.mjs`](../../../tests/brigade-start.test.mjs#L480), "a key, a number or a link from any tracker passes, whole and unchanged" · [`tests/brigade-start.test.mjs`](../../../tests/brigade-start.test.mjs#L488), "a malformed issue is refused in fixed words that never echo it; an empty one is…" · [`tests/brigade-start.test.mjs`](../../../tests/brigade-start.test.mjs#L40), "the inputs are name, repository, model, effort and folder, then issue and note…" · [`tests/brigade-start.test.mjs`](../../../tests/brigade-start.test.mjs#L218), "any https userinfo is accepted and dropped before the compare, and the token is…".

**C76.** The lockfile install runs only with exactly one kind of lockfile, in that manager's locked mode. A worktree that already holds `node_modules`, or whose settings files or lockfile spell a plain `http://` address, gets no install, and the answer says why. Test: [`tests/brigade-start.test.mjs`](../../../tests/brigade-start.test.mjs#L610), "each lockfile row maps to exactly its argv, and no argv holds a script flag" · [`tests/brigade-start.test.mjs`](../../../tests/brigade-start.test.mjs#L632), "no lockfile spawns nothing and answers that there is no lockfile" · [`tests/brigade-start.test.mjs`](../../../tests/brigade-start.test.mjs#L667), "a plain http address in a settings file or the chosen lockfile installs nothing…" · [`tests/brigade-start.test.mjs`](../../../tests/brigade-start.test.mjs#L706), "a worktree that is a link, resolves elsewhere or is not clean in 30 s, a git run…".

## Steering and messages

**C18.** Any session sends to any live member, and the message's first line names the sender; a send to oneself, an empty or long message, or an ended member is refused. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L906), "any session sends to any live member, whose first line names the sender…".

**C19.** Messages to a working member are held in order, the 21st is refused, and a member idle for an hour takes a send only with the cold-wake line. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L878), "messages to a working member are held in order, the 21st is refused, and an idle…".

**C20.** Past the hourly wake cap another member's message waits and its sender is told, while a lead's goes at once. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L931), "past the cap another member's message waits and its sender is told, a lead's…".

**C21.** A working member whose harness steers takes a message mid-work, in order; on a harness that cannot, the message is held, the sender is told why, and it goes at the next idle. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L956), "a working member whose harness steers takes a lead's and a member's message…" · [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L974), "a harness that takes no message mid-work, or a turn that just ended, holds it…".

**C22.** A pause ends the turn and holds every message until the lead's next send, and an interrupt is the steering lead's alone and hands its message as the next prompt; both keep the session. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L996), "a pause ends the turn and holds every message until the lead's next send…" · [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L1032), "an interrupt is its steering lead's, ends the turn and hands the message as…" · [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L1173), "an agent that offers steering takes a message mid-work; a pause and an…".

**C23.** `read` answers at most the last 20,000 characters a member wrote since the last read, and `wait` returns at once on a change or within 60 seconds. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L1087), "read answers the last 20,000 characters of the member's messages since the last…" · [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L1169), "wait returns at once on a change" · [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L1184), "wait returns within 60 seconds with no change".

**C24.** Stop cancels a member, ends its program and those under it, and unlocks its worktree; after a crash only the program its record names is ended. Test: [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L2014), "stop cancels a Claude Code member, ends its program and those under it, and…" · [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L1067), "after a crash a stale member is failed and unlocked, and only the very program…".

**C25.** A stopped member is resumed from its own session and goes on where it was. Test: [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L1259), "a stopped member is resumed from its session, idle, and goes on where it was".

## Permission requests

**C26.** A request is held whole, denied once with the reason as the member's next message, and never allowed by a lead or any tool call. Test: [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L528), "a request is held whole, denied once with the reason as the next message, and…" · [`brigade/service/policy.test.mjs`](../../../brigade/service/policy.test.mjs#L88), "no tool call allows; the request stays held; the in-app panel's press still does".

**C27.** A request passed to the owner is denied at once and goes on the owner's list; one nobody answers is denied at its deadline and goes there too. Test: [`brigade/service/policy.test.mjs`](../../../brigade/service/policy.test.mjs#L130), "a request passed to the owner is denied at once with the reason of S4.4…" · [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L631), "a request nobody answers, a Codex file change among them, is denied at its…".

**C28.** The owner's Allow passes the same member, tool and input once, until the pass's time runs out (a day by default; the default's length has no test), and no pass outlives a restart; a cut input passes nothing. Test: [`brigade/service/policy.test.mjs`](../../../brigade/service/policy.test.mjs#L215), "the owner's Allow on an entry sends the message of S5.3, and passes the same…" · [`brigade/service/policy.test.mjs`](../../../brigade/service/policy.test.mjs#L247), "a pass covers only the input the owner saw; a cut input, one with no raw…" · [`brigade/service/policy.test.mjs`](../../../brigade/service/policy.test.mjs#L295), "a pass lasts its 24 hours and no longer" · [`brigade/service/policy.test.mjs`](../../../brigade/service/policy.test.mjs#L309), "no pass outlives a restart of the service".

**C29.** A connection gets one pane key, on its first ask; only a press with a valid HMAC over the service's nonce and the input's SHA-256 allows, once. Test: [`brigade/service/pane-keys.test.mjs`](../../../brigade/service/pane-keys.test.mjs#L90), "a connection gets one key, on its first ask, never again; another connection…" · [`brigade/service/pane-keys.test.mjs`](../../../brigade/service/pane-keys.test.mjs#L115), "a press with a valid HMAC over the service's nonce and the SHA-256 of the input…" · [`brigade/service/pane-keys.test.mjs`](../../../brigade/service/pane-keys.test.mjs#L138), "no key, a wrong key, a used nonce, another input's SHA-256, or a key or nonce…".

**C30.** After a restart a lead's own connection gets no key, and the shim's secret is taken on its first connection only; a second key ask contests the key. Test: [`brigade/service/pane-keys.test.mjs`](../../../brigade/service/pane-keys.test.mjs#L226), "after the service started again, a lead's own connection gets no key, and a…" · [`brigade/service/service.test.mjs`](../../../brigade/service/service.test.mjs#L701), "the shim takes a secret on its first connection only…" · [`brigade/service/pane-keys.test.mjs`](../../../brigade/service/pane-keys.test.mjs#L362), "a second key ask on a connection that gave a key contests it, and the shim is…".

**C31.** A member code tool call is allowed by the service itself, once, for an Antigravity member and for a Claude Code member under the plugin's own adapter; under an adapter the owner names, and for any other request or a look-alike tool, the request is held. The allowed tools are one fixed list, held equal to the service's code tools by a test, so a new one is not allowed until the list takes it. Test: [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L576), "an Antigravity member's request named for a member code tool is allowed once at…" · [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L2472), "under the plugin's own install of the adapter, a Claude Code member's request…" · [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L1990), 'under an adapter the owner names in agents["claude-code"], a request for a…'.

**C32.** The record keeps no reason text, and the logs no input, title, reason or note. Test: [`brigade/service/policy.test.mjs`](../../../brigade/service/policy.test.mjs#L332), "the record keeps no reason text, and the logs no input, title, reason or note…".

## Rejoin

**C33.** `rejoin` opens a request only for an ended member a lead started, and only an allow ties the session to it. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L1689), "rejoin opens a request only for an ended member a lead started, and nothing but…".

**C34.** Only the steering lead sees a request, unverified, and `admit` is that lead's, never the asker's; it allows only a member it steered when it ended. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L1772), "only the steering lead sees a request, unverified, with three facts and no text…" · [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L1826), "admit is the steering lead's, never the asker's, and allow only by the lead…".

**C35.** A tie ends with its connection, the lead's stop or refuse, a take-over or a restart. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L1920), "a tie ends with its connection, the lead's stop or refuse, a take_over and a…".

## Records and logs

**C36.** A member's messages are kept apart from `read`, cut from the oldest past 100,000 characters, and removed with the record 30 days after the end. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L1112), "a member's messages are kept by themselves, and read neither sees nor empties…" · [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L1136), "of over 100,000 characters the oldest go, and the file says so" · [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L1154), "the messages go with the record, 30 days after the end".

**C37.** An agent's or a harness's error text is in the service log and in nothing the service answers or keeps elsewhere. Test: [`brigade/service/acp.test.mjs`](../../../brigade/service/acp.test.mjs#L709), "an agent's error text is in the service log, and in no answer, record or start log" · [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L1271), "error text of a harness is in the service log, and in nothing the service…".

**C38.** The start log holds ids and fixed words, and no typed input, client name, report or message reaches a log. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L1970), "the start log holds ids and fixed words, and no typed input, client name…".

## Code tools

**C39.** A Codex or Antigravity chat gets a file's errors and uses by its full path, in a checkout no list names. Test: [`brigade/service/code-scope.test.mjs`](../../../brigade/service/code-scope.test.mjs#L124), "a Codex and an Antigravity chat get the errors and uses of a file by its full…". A chat whose client names its folders (MCP roots) may give a short path from the one folder that holds it, a move's new path from that folder too, and none that leads out of them. Test: [`brigade/service/code-scope.test.mjs`](../../../brigade/service/code-scope.test.mjs#L140), "a chat whose client names its folders gets a short path from the one of them…" · [`brigade/service/code-scope.test.mjs`](../../../brigade/service/code-scope.test.mjs#L166), "two folders of a chat that each hold a different file by one short path get a…" · [`brigade/service/code-change.test.mjs`](../../../brigade/service/code-change.test.mjs#L424), "a chat whose client names its folders moves a file by short paths, the new one…".

**C40.** The service opens only local paths: the caller's, a `.git` file's, and one a language server's answer names. Test: [`brigade/service/code-scope.test.mjs`](../../../brigade/service/code-scope.test.mjs#L314), "the service opens only local paths: the caller's, a .git file's, and one that…" · [`brigade/service/local-files.test.mjs`](../../../brigade/service/local-files.test.mjs#L88), "with the module, the file calls of a process, of one it starts and of a thread…".

**C41.** A member and a Claude Code lead change their own worktree, and a member no other. Any other change needs the caller's own app to trust that checkout, and Codex's no wins over its yes; a client that is none of the three apps has no such list, so it changes nothing. Test: [`brigade/service/code-scope.test.mjs`](../../../brigade/service/code-scope.test.mjs#L380), "a member and a Claude Code lead change their own worktree though no list names…" · [`brigade/service/code-change.test.mjs`](../../../brigade/service/code-change.test.mjs#L401), "for a fix and a move: outside the caller's own worktree they need an entry of…" · [`brigade/service/code-scope.test.mjs`](../../../brigade/service/code-scope.test.mjs#L239), "Codex's no for a main checkout or for its worktree wins over its yes for the other".

**C42.** A rename, fix or move changes nothing when one file is outside, linked or changed meanwhile, and a failed step leaves every file as it was. Test: [`brigade/service/code-change.test.mjs`](../../../brigade/service/code-change.test.mjs#L269), "changes nothing when one file is outside, linked, changed meanwhile, or one…" · [`brigade/service/code-change.test.mjs`](../../../brigade/service/code-change.test.mjs#L298), "when a step of a ${what} fails, every file is as it was".

**C43.** No code or interpreter of the worktree's runs; a project's own TypeScript runs only for Claude Code, in a checkout Claude Code's list trusts, and on macOS and Linux only with Claude Code's sandbox off. Test: [`brigade/service/code.test.mjs`](../../../brigade/service/code.test.mjs#L196), "no code and no interpreter of the worktree's runs" · [`brigade/service/code-typescript.test.mjs`](../../../brigade/service/code-typescript.test.mjs#L96), "in a checkout that Claude Code's list trusts, the project's own TypeScript…" · [`brigade/service/code-typescript.test.mjs`](../../../brigade/service/code-typescript.test.mjs#L175), "no TypeScript of the project's runs for another app, and the service's copy…" · [`brigade/service/code-typescript.test.mjs`](../../../brigade/service/code-typescript.test.mjs#L208), "on macOS and Linux, none runs for a caller whose settings turn Claude Code's…".

**C44.** A code tool with no server installed names the missing language and downloads nothing; `install_language_server` takes a listed language alone, and a failed install says so in fixed words. Test: [`brigade/service/code.test.mjs`](../../../brigade/service/code.test.mjs#L528), "with no server installed, a code tool names the missing language and starts no…" · [`brigade/service/code.test.mjs`](../../../brigade/service/code.test.mjs#L542), "install_language_server takes a listed language and nothing else" · [`brigade/service/code.test.mjs`](../../../brigade/service/code.test.mjs#L601), "an install that fails says so in fixed words, the service log has the words of…".

**C45.** With no marker file, or with the setting off, the code tools are off, and a language server stops after its idle limit. Test: [`brigade/service/code.test.mjs`](../../../brigade/service/code.test.mjs#L167), "with no marker file, or with the setting off, the code tools are off" · [`brigade/service/code.test.mjs`](../../../brigade/service/code.test.mjs#L361), "a language server stops after its idle limit, counted from its last call".

**C46.** After an edit, an app's hook tells the agent the errors that edit brought and no other, and an edit that brings none says nothing. Test: [`brigade/service/edits-check.test.mjs`](../../../brigade/service/edits-check.test.mjs#L87), "an edit that brings an error answers that one and no other, and one that brings…".

**C77.** With the service's own TypeScript, a file that imports one of Node's modules in a project with no `@types/node` gets the service's types, with no change to the project; a project with its own types keeps them. Test: [`brigade/service/code-typescript.test.mjs`](../../../brigade/service/code-typescript.test.mjs#L419), "an import of Node's that nothing in the project answers leads the service's copy…" · [`brigade/service/code-typescript.test.mjs`](../../../brigade/service/code-typescript.test.mjs#L433), "with no types of Node installed the copy answers as before, and an answer with…".

**C78.** The code tools' descriptions take at most 6,500 characters together, since every session's context carries them, and each tool that only reads says so to its client. Test: [`brigade/service/code-scope.test.mjs`](../../../brigade/service/code-scope.test.mjs#L429), "the tools that only read say so, and their descriptions keep to their size".

**C79.** The check after an edit answers within 2.5 seconds or says nothing; an error found too late comes once, with the chat's next edit of that file or another. Test: [`brigade/service/edits-check.test.mjs`](../../../brigade/service/edits-check.test.mjs#L164), "what is not checked in time comes with the next edit of the chat, of that file or…".

## Leads

**C47.** A lead's first call of any tool mints one Brigade id of 32 hex digits, which `status` and `join_as_lead` answer, and `status` names the other live leads with their live members. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L438), "a lead gets one id at its first call, status and join_as_lead answer it, and a known id…".

**C48.** `join_as_lead` with a known id makes the caller that lead and the older connection no longer; an unknown id, a member, and a name that a live member or lead holds are refused. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L438), "a lead gets one id at its first call, status and join_as_lead answer it, and a known id…".

**C49.** A lead with no conversation id takes its id back with `join_as_lead` and gets its members back with no `take_over`; one whose conversation id comes back keeps its id across a reconnect and a service restart. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L472), "a lead with no conversation takes its id back with join_as_lead, and its members come…" · [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L491), "a lead whose conversation comes back on a new connection or a restart keeps its id…".

**C50.** A lead-id file that cannot be read is set aside, and the service starts with no lead records. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L513), "a lead-id file that cannot be read is set aside, and the service starts with no lead records".

**C51.** A send to a lead's id or name lands in its inbox with the sender's first line, marked as data, and is handed out once, beside any tool's answer but not one that carries `engine`; a lead with no live connection still takes it, and another lead is named by its Brigade id. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L538), "a member's send to its lead's id or name lands in the lead's inbox with its first line…" · [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L564), "another lead's send names it by its Brigade id as a lead that does not lead you…".

**C52.** A lead's 21st waiting message is refused, members' messages past the hourly cap wait for the hour, another lead's are not counted, and a lead needs no cold-wake line. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L596), "the 21st message is refused, the members' messages past the cap wait for the hour, and…".

**C53.** `wait` with no member answers a message that comes, or nothing within 50 seconds; `wait` on a member returns early when one comes and says so; a member has no inbox to wait on. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L618), "wait with no member answers a message that comes, and wait on a member returns early…" · [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L648), "wait with no member and nothing in the inbox answers within 50 seconds".

**C54.** The mod's queue call answers the entries numbered, `took` takes each out once, and an entry never acknowledged is offered again after 30 seconds and goes to the pull after three tries; a member's queue call is refused. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L669), "the mod's queue call answers the entries numbered and tagged, took takes each out…" · [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L703), "an entry the mod never acknowledges is offered again after 30 seconds, and after three…".

**C55.** An entry handed out by pull leaves only once the answer that carries it is written, and one whose write failed goes again. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L718), "an entry handed out by pull leaves only once the answer that carries it is written…" · [`brigade/service/service.test.mjs`](../../../brigade/service/service.test.mjs#L823), "an answer counts as written only when its write succeeds; none to write and a failed…".

## Quiet traffic

**C56.** A member's message to its lead that says only moving, or whose first line begins `PROGRESS:`, ends no wait of the mod's, and goes once the lead's turn starts. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L753), "GRIM-403: a member's ${kind} message ends no wait of the mod's, and rides the lead's next turn".

**C57.** Any other member's message, and every lead's, wakes the lead, and the routine messages waiting go with it. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L770), "GRIM-403: a member's message of another kind, or another lead's, wakes the lead, and the routine ones waiting go with it".

**C58.** A member's message the same as one it sent that lead in the last hour, which went out, is routine; past the hour it wakes. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L788), "GRIM-403: a member's message the same as one it sent this lead in the last hour waits; one past the hour wakes".

**C59.** A routine message no turn takes wakes the lead after 15 minutes; the lead's turn end stops the ride, and a ride call takes a boolean alone. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L805), "GRIM-403: a routine message no turn takes wakes the lead after 15 minutes, and a wait hears it then" · [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L819), "GRIM-403: the lead's turn end stops the ride, and a ride call takes a boolean alone".

**C67.** A member's turn that ends idle on a bare moving or a `PROGRESS:` line marks its record with `routineEnd` equal to its `stateAt`; one that ends on other text, or none, does not, and working again clears it. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L2025), "GRIM-425: a turn that ends on routine text marks its record with the turn end; real text, none, or a new turn clears it".

**C68.** A turn whose last word was a message to its lead marks its record too, routine or not; text written after the message counts instead. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L2052), "GRIM-425: a turn whose last word was a send to its lead marks its record; text written after the send counts instead".

**C69.** A message to a lead from a session the service runs no member for carries that session's launch folder on its queue entry; a member's carries none. Test: [`brigade/service/members.test.mjs`](../../../brigade/service/members.test.mjs#L2078), "GRIM-425: a message to a lead from a session the service runs no member for carries that session's launch folder; a member's carries none".

**C70.** An app lead's wake note for a routine turn end alone waits its time, then goes; one that comes with a wake note that wakes the lead goes with it, and one held when a waking inbox line goes to the page goes next. Test: [`brigade/service/wakes.test.mjs`](../../../brigade/service/wakes.test.mjs#L972), "GRIM-425: an app lead's wake for a member whose turn ended on a routine word waits for a wake note or inbox line that is not routine, or its time; any other wakes at once".

## The view snapshot

**C60.** Every snapshot the service builds, for each audience, passes `checkView` and carries the header; its keys are the same for a lead on every harness, and none names a harness or an operating system. No test yet: GRIM-426 adds it.

**C61.** A held call with the current version answers within a second of a change to the built snapshot, answers "unchanged" after 20 seconds with none, and answers at once for another epoch; it holds up no restart. No test yet: GRIM-426 adds it.

**C62.** `gh` runs at most once a minute for a repository, however many adapters look at its lead. No test yet: GRIM-426 adds it.

**C63.** A snapshot's members come from the one query, and a lead id in another case finds the same members. No test yet: GRIM-426 adds it.

**C64.** A report of a lead's kept state from anything but that lead's host with its pane key is refused in fixed words with a `NEXT:` line and changes no snapshot. No test yet: GRIM-426 adds it.

**C65.** For a full lead (50 cards with three pull requests each, 50 to-dos, a full decision log, every usage source, 20 waiting entries), the page snapshot is at most 256 KiB and the lead's at most 24 KiB, and each cut has one `omitted` entry whose total matches what was gathered. No test yet: GRIM-426 adds it.

**C66.** `view` answers the caller's own lead alone, with each pull request's title left out and listed as omitted for that audience. No test yet: GRIM-426 adds it.
