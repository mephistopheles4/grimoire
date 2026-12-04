# The Brigade service, version 1

Status: Draft. It is in force when the owner merges it. The text below is revision 3 as the owner approved it on 2026-12-01; only the title, this paragraph, the request line, the contents list, the last sentence of the first point of S3.7, the first point of S3.5 and the first three sentences of S7 differ. S6.3 to S6.6 differ too, and with them the list of what was not measured, S8's "Always" line and claims 21 and 25: GRIM-94's probes and reviews showed the approved text there to be wrong or open to a better rule, and GRIM-95 added to S6.6 how an install runs. GRIM-95 also changed S4.1 and claim 4, on the owner's answer of 2026-12-03 that a project in their Antigravity app counts as trusted, S4.4 and S8's "Never" line, on their decision of the same day that an Antigravity member starts in Antigravity's auto mode, and S3.1, S3.2 and claim 2. A list of plugin folders kept the service from starting in the Claude desktop app. The owner asked that every installed copy share one service and a test copy have its own; how the two are told apart is for them to confirm at the merge. GRIM-106 added S4.8, S4.9 and claims 34 to 38, and changed S3.6, S3.9 and claim 5 to match: the owner asked on 2026-12-03 that the service control a member's effort, and agreed to the pause. They have not read that text yet. GRIM-108 added S4.10 and claims 39 to 46, and changed S3.1, S3.6, S4.1, S4.2, S4.4, S4.5, S4.9, S8, S9 and S11 to match: the owner accepted its spec on 2026-12-03. That the service also takes out every `GIT_` variable, for every ACP agent, came after that and is for them to confirm at the merge. GRIM-112 changed the temp folder point of S4.10 and claim 42: the service leaves what is in that folder, which the owner accepted on 2026-12-03. GRIM-149 narrowed S6.3's overriding-method refusal to TypeScript and added a note to Python rename answers. [Spec 0025](0025-code-tools-in-every-chat.md) changed S3.5, S6, S8's "Never" line and claim 21 to match: which files a code tool takes, and from whom. It is built in eight tickets, so a section describes code that may not exist yet.

Request: GRIM-35.

<!-- toc -->

- [S1. Objective, driver and trade-offs](#s1-objective-driver-and-trade-offs)
- [S2. Capability map (approved by the owner)](#s2-capability-map-approved-by-the-owner)
- [S3. `service`](#s3-service)
- [S4. `acp-adapter`](#s4-acp-adapter)
- [S5. `claude-adapter`](#s5-claude-adapter)
- [S6. `language-servers`](#s6-language-servers)
- [S7. `antigravity-plugin`](#s7-antigravity-plugin)
- [S8. How it is built](#s8-how-it-is-built)
- [S9. The owner](#s9-the-owner)
- [S10. Claims](#s10-claims)
- [S11. Out of scope](#s11-out-of-scope)

<!-- /toc -->

What changed from revision 2, in short: a connection from inside a member's worktree is that member; `answer` is back with the lead that started the member or took it over; a takeover is its own logged call, `take_over`; `status` shows a lead only its own members in full; a request's whole input is kept and the short view is marked as cut; crash recovery checks a process before it ends it; more claims; every ticket takes the standard review route.

## S1. Objective, driver and trade-offs

**Objective.** Head-chef can lead from any harness that can reach the service. One local service starts, follows and steers members on Claude Code, on Antigravity CLI and on any ACP agent the owner names, and gives every session the same language-server tools. The Claude Code mod becomes a wrapper around the service.

**Done when** a lead in Claude Code starts one Claude Code member and one Antigravity member, follows both to done in the pane, and a member renames a TypeScript symbol through the service.

**Driver** (the owner, in chat): one user, so the lowest upkeep wins. Keep one start path. Do what editors and existing orchestrators do; a guard with no counterpart there and no finding behind it stays out. The service is not a sandbox. The lead is autonomous within head-chef's three levels.

**Trade-off points.**

* **Maintainability against reliability.** The mod's start moves in version 1. Side taken: move it, so two start paths are not kept. The driver decides.
* **Security against interaction capability.** A language server installs unpinned on request, and child programs inherit the service's environment. Side taken: as editors do. The owner ruled both.
* **Security against autonomy.** The lead answers a member's permission request at its own autonomy level. Side taken: autonomy. The owner ruled it and heard the risk.
* **Security against upkeep.** The service does not authenticate its callers. It tells a member from a lead by the member id or by the worktree the connection comes from, as other orchestrators fix a worker's role when it starts. Side taken: upkeep. The owner ruled it; what it leaves open is in S9's threat-model lines.
* **Performance against interaction capability.** A language server starts on the first call and stops when idle.

**Target.** Windows 11 is the owner's machine and the measured one. The check also runs on Linux and macOS in CI, so the pipe has a POSIX form (S3.1). Node 24 is on PATH; each harness is signed in by the owner.

**Rollback.** Each module lands alone. Reverting `claude-adapter` restores the mod's own start; the older mod ignores dispatch records.

**Stop conditions.** A failed probe in S3.12, S5.1, S5.4, S5.8, S6.5 or S7 stops that ticket and comes to the owner.

**Measured** on 2026-12-01 (Node 24.22.0, `agy` 1.5.20, Claude Code 2.1.333): `agy acp` is an ACP stdio server on the existing sign-in that sends permission requests to its caller and applies no folder trust; Antigravity lists trusted folders in `trustedWorkspaces`; `claude --bg` refuses an untrusted folder with exit 1; Claude Code has no command that messages a background session.

**Not measured; each is a probe in the ticket named:** the service outliving the session that started it on Windows (`service`); the mod calling the plugin's own MCP server, the state words of `claude agents --json`, and a background member's shim reporting its worktree as its launch folder (`claude-adapter`); whether `agy acp` loads a workspace's own config, where Antigravity keeps its settings file, and whether `agy` resolves to an executable (`acp-adapter`); whether Antigravity loads a plugin's `skills/` folder and whether its Node runs TypeScript as it is (`antigravity-plugin`).

## S2. Capability map (approved by the owner)

| Module id | Responsibility | Depends on |
| -- | -- | -- |
| `service` | The service process, the shim, the pipe, the tools, the dispatch record, the start log | none |
| `acp-adapter` | Antigravity members and owner-named ACP agents | `service` |
| `language-servers` | The client, the three code tools, detection and install | `service` |
| `claude-adapter` | Claude Code members in background mode, the MCP registration, and the mod as a wrapper | `service` |
| `antigravity-plugin` | A plugin that lets an Antigravity session reach the service | `service` |

Build order: `service`, then `acp-adapter` and `language-servers` side by side, then `claude-adapter`, then `antigravity-plugin`. Until an adapter lands, `start` refuses its harness, and Claude Code members start the old way.

The ticket cut says, for each open Brigade issue that overlaps (GRIM-71, 41, 60, 33, 23, 15, 14, 12, 10), whether a ticket absorbs it, needs it first, or leaves it alone.

## S3. `service`

1. **Names.** Data folder: `~/.grimoire/brigade-service/`, or a test copy's `~/.grimoire/brigade-test-<id>/` (the next point), with `records/`, `start.log`, `service.log`, `settings.json`, `tools/` and `tmp/`, which has one folder per Codex member (S4.10). Pipe: `\\.\pipe\grimoire-brigade-<account name>-<id>` on Windows, where the id is made from the data folder's path; elsewhere a socket file in the data folder, removed and made again when nothing answers on it. Version: one version, the same in both plugin manifests; the check refuses a difference.
2. **One process per user, and one more for each test copy.** The shim starts it, detached, when the pipe does not answer. Every installed copy of the plugin shares one service, wherever its app keeps it. A test copy has a service of its own, so a new version can be tried while a session works on the installed one. Both plugins ship the same service code. Two shims racing end with one service; the loser connects.
   * A test copy is one whose root, the folder that holds `.claude-plugin/`, has a `.git` of its own, a folder or a file. The folders above it don't count, because a home folder can be a checkout. A copy in Antigravity's plugin folder, `~/.gemini/config/plugins`, is always an installed one: `agy plugin install` leaves the `.git` there, so a checkout installed that way counts as installed too. Only Antigravity loads a copy from there, so the Claude Code pane does not make this exception: a session given that folder by hand shows no members.
   * A test copy's data folder and pipe are named from the real path of its root. Its records, settings, tools and logs are its own, its pane reads them, and it neither connects to another copy's service nor asks it to restart.
   * An ACP member gets the shim of the copy whose service started it. Any other shim in a member's session is that of the plugin its harness loads, most often the installed one. So under a test service a Claude Code member has the tools of the installed service, as a lead, and the shim Antigravity starts by itself brings the installed service an id it doesn't know and may call nothing.
   * This keeps two versions from meeting by accident. It is no barrier to an attacker: a program of the owner's account can make any folder look like either kind, or connect to any pipe.
3. **The shim** is a stdio MCP server with no dependency. It forwards each JSON-RPC message to the service and sends two facts once on connect: its launch folder and, when it was given one, a member id.
4. **Its own name.** The service gives its real name and version in every handshake with a harness.
5. **Who is calling.** The service makes a member id of 128 random bits at each start. In order:
   * A connection that brings a member id is that member, at its recorded depth. An ACP member's shim gets its id in the server entry of `session/new`. Its agent also has the id in its environment, so a shim the agent starts by itself, such as an installed plugin's, brings it too. Two ids that differ make a caller that may call nothing.
   * A connection with no id whose launch folder lies inside a live member's recorded worktree is that member, at that member's depth.
   * Any other connection is a lead, at depth 0.

   A member's connection is never offered `answer` or `take_over`. The caller's own worktree is the member's recorded worktree, or for a lead the worktree that holds its launch folder. A lead in Codex or Antigravity has none, because the app launches its connection in the plugin's own folder. A self-reported name is logged and decides nothing.
6. **Tools,** on server `brigade`: `start`, `send`, `read`, `wait`, `status`, `stop`, `answer`, `take_over`, and the four of S6.
   * `start` takes the mod's fields unchanged (name, repository, issue, model, effort, lead, folder, one optional note under the mod's note rules) plus `harness`: `claude-code`, `antigravity`, `codex`, or an agent's name from the settings file. Through the wrapper, `lead` is compared with the caller's engine name, as today. From any other caller it is checked by its shape and logged as the claimed name. `start` answers the member's id, or a refusal. What an ACP member gets of the model and the effort, and what the answer says of it, is S4.8.
   * `send` delivers when the member is idle and otherwise holds the message, answering `delivered` or `held`. It holds at most 20 for one member, in order, and refuses the next. It refuses a member idle for over an hour unless the message's first line is `COLD WAKE: <reason>`, as the mod does.
   * `read` answers one member's agent message text since the last read, capped at 20,000 characters and marked as a member's text. It never carries thoughts, tool-call content or terminal output.
   * `wait` watches one member and returns on a state change, or after at most 60 seconds.
   * `status` answers from the dispatch records. To a lead: its own and taken-over members in full; for every other member the name, harness, repository, state and whether its lead has gone, and never a request's title or input. To a member: itself and the members it started. With a request's id, it answers that request's whole input, only to the lead that may answer it.
   * `stop` ends one member.
   * `answer` gives allow or deny to one held permission request, named by its id (S4.5).
   * `take_over` makes the calling lead the lead of one member whose lead has gone.
7. **Who may steer a member.**
   * `send`, `read` and `stop`: only the connection that started the member, or the lead that took it over. When the member that started a helper has ended, the lead at the top of the chain steers the helper.
   * `wait`: the same, and the lead at the top of the member's chain, so a lead can watch a helper.
   * `answer`: only the lead that started the member or took it over. For a helper, that is the lead at the top of its chain.
   * A member may start helpers and steer them.
   * `take_over` works only on a member whose lead's connection has ended, and never from a member's connection. It writes a start-log line with the connection's id. No other call takes a member over.
8. **The dispatch record** is one file per member and the authority on its state. Fields: id, name, harness, repository, worktree, issue, starter, lead, lead gone, depth, state, state time, heartbeat, for an ACP member the child's process id, start time and program path, pending request (id, kind, title, input, option labels), answered requests (id, answer, time, who). It holds no note, no Remote Control link and no error text. States: `starting`, `working`, `waiting`, `idle`, `done`, `failed`, `stopped`. Writes follow the mod's rules: one at a time, shape-checked, capped, a path check first. Records of ended members are removed after 30 days.
9. **Fixed words.** Every refusal, `failed` reason and log outcome comes from a closed list. A child's error output, a JSON-RPC error message and an exception's text are never shown or stored outside `service.log`. One refusal adds more than fixed words: that of a model or an effort names what the agent offers, to the caller alone (S4.8). No tool reads `service.log`, no fixed word points a session to it, and its lines are dropped after 30 days.
10. **The start log** gets one line a start or takeover: time, harness, repository, the folder's name, the connection's id, the member id when a member called, the claimed name and the outcome. No tool reads it. Lines older than 30 days are dropped.
11. **Limits,** each a setting: depth 2; 8 live members; 20 held messages; the service exits after 10 minutes with no member and no connection.
12. **Lifetime.** A member outlives its lead. When the service stops, it ends its ACP members; background Claude Code members belong to Claude Code and go on. *Probe first:* the service, started by a shim inside a harness session, still answers after that session closes.
13. **After a crash.** On start, the service marks `failed` each ACP record it does not hold whose heartbeat is older than 2 minutes, and unlocks its worktree. It ends the recorded child only when a running process has the recorded id, start time and program path. Otherwise it ends nothing.
14. **Version check.** On connect the shim compares versions. An older service restarts as soon as it holds no member; until then it serves and says a restart waits. An older shim is served as it is. **Its session is told** (GRIM-123): one line in fixed words, with the two versions and the update command of its app, in the answer to `initialize`. A session that initialized with a service since replaced gets the line once, beside the answer to its first call of a steering or code tool. The service keeps in memory whom it told, so a session that stays open while the service is replaced is told once by each. The lead is told of a member on an older copy in the answer to its start, which waits up to ten seconds for a Claude Code member to connect, and in `status` and `wait`. The versions are those of the copies that connect, and no network is asked, so when every copy is equally old nothing is said. A version that is not three numbers with dots, in at most 20 characters, counts as none and reaches no text.

## S4. `acp-adapter`

1. **The trust check,** for `antigravity`. That for `codex` is in S4.10. A main checkout passes when one of two lists names it. Both count by an exact match of resolved paths, case-folded on Windows as the mod's `samePath` does: an entry covers only itself, never a folder inside or around it. The refusal names both ways for the owner to trust a folder.
   * `trustedWorkspaces` in Antigravity's own settings file, `~/.gemini/antigravity-cli/settings.json`: the folders the owner trusted in Antigravity's terminal.
   * The projects of the Antigravity app, in `~/.gemini/config/projects/`. Only a project's main folder counts, `projectResources.resources[].gitFolder.folderUri`, and never the worktrees under `environments`. This is the owner's own rule (2026-12-03): they added those projects themselves. It does not copy what Antigravity does, which was not measured. The files' format is Antigravity's own and undocumented, so a file of another shape, or one that can't be read, names no folder: a change of shape refuses and never passes. A change in what a project file means is not seen: a file Antigravity keeps for a project the owner removed, or makes by itself, would still count.
   * With neither list readable, no folder passes. One that can't be read blocks nothing the other one names.
2. **Agents the owner adds.** `settings.json` may name further ACP agents, each a name and a command. No tool writes that file. `start` takes the name, never a command; only the name appears in a record, a log, an answer or a card. The service keeps no trust list of its own, so such an agent starts wherever the checkout and origin checks pass. One name is not free: `codex` names the command of Codex's adapter and gets the rules of S4.10.
3. **The start.** The service runs the mod's checkout and origin checks and the fetch of spec 0010, makes a worktree under `<main checkout>/.claude/worktrees/` on a branch named as the mod names one, from the fetched default branch, and locks it with `git worktree lock`, with a reason that carries the member id, while the member lives. It runs spec 0008's lockfile install there, as the mod's start does. It runs the agent there as a child with no shell, found by absolute path outside the worktree; a program found only as a `.cmd` launcher refuses, as the mod's lookup does. It sends the mod's fixed-form start prompt as the first `session/prompt`, over stdio, never on a command line.
4. **The mode.** An Antigravity member starts in Antigravity's own `auto` mode, by the owner's decision of 2026-12-03, whatever mode the owner's settings name. After `session/new` and before the first prompt, the service sends `session/set_mode` with `auto`, when the answer to `session/new` offers it. When it is not offered, or Antigravity refuses it or does not answer within 5 seconds, the member starts in the mode it has. The service asks for no other mode and passes no mode flag, `--dangerously-skip-permissions` least of all. An agent the owner added keeps its own mode. A Codex member starts in `agent` or not at all (S4.10).
   * In `auto`, Antigravity's own checker approves most edits and commands, and the lead sees only the requests it still sends (S4.5).
   * **Measured** on 2026-12-03 (`agy` 1.5.23, Windows): `session/new` offers `default`, `accept-edits`, `auto` and `plan`, with `default` as the current one. In `default`, `git log -1 --stat` sent a request. In `auto`, that command, a one-line edit and `git ls-remote` on a public repository sent none. What `auto` still asks about, and whether it runs commands in a sandbox, were not measured.
5. **A permission request** sets the record to `waiting` and stores its id, kind, title as one cleaned line, option labels, and its whole input up to 100,000 characters, marked as the member's text. `status` and `wait` show the first 2,000 characters; a longer input is marked as cut, with its full length. The lead reads it and answers at its autonomy level. Allow maps only to an allow-once option; with none, `answer` refuses and the request stays held. Deny maps to a reject-once option. The record keeps each answer. A denial can end the member's turn with no report, and nobody has told it why. So the answer to a denial says: if the member goes idle, send it a message that says what was denied and what to do instead. For a helper that another member steers, it says to message that member, because only that one may `send` to the helper. The service sends nothing by itself.
6. **Send, read, stop** map to `session/prompt` with a fixed first line that names the text as a session's message, the collected agent message chunks, and `session/cancel` followed by the end of the child. A member's reply to its lead is its message text; the lead gets it with `read`.
7. **Probe first:** whether `agy acp` loads config files from the worktree. If it does, the ticket brings a check rule for those files to the owner.
8. **The model and the effort.** After `session/new` and before the mode, the service sets the model and then the effort with `session/set_config_option`, for every ACP harness, one call at a time. It sends each call even when the value is the current one.
   * **What is offered** comes from the agent's `configOptions`: the first option of type `select` whose `category`, or with none its `id`, is `model`, and the same for `thought_level`. Grouped values count as one list. Only values `start` can take count: a model that fits the rule for its `model` field, and the efforts `low`, `medium`, `high`, `xhigh` and `max`. A setting with no such value counts as not offered. The efforts are those in the answer to the model's call, because they depend on the model.
   * **Names match exactly.** The model is the harness's own id, so `opus` is not `claude-opus-5-5`. `max` is never turned into `xhigh`, nor the other way round.
   * **Refused** is a model or an effort that is not offered where others are. The caller's answer names what is: at most 20 models and how many more there are, or the efforts. The start also fails when a call gets an error, no answer within 5 seconds, or an answer that does not show the value asked for. No record and no log has the list.
   * **After a refusal** the agent is ended, the record is `failed`, and the worktree is unlocked and stays with its branch, so the next try needs another name. The agent's list is known only once its session is open, so this comes after the fetch and the install.
   * **The answer** of a start that passed says what was set. An agent that offers neither takes its own model and effort, one that offers one of them gets that one, and the answer says what was not passed.
   * **Measured** on 2026-12-03 (`agy` 1.5.23, Windows): it offers 8 models; `xhigh` on `gemini-4-neon` but not on `claude-opus-5-5`; no effort on the two orchestrator models tried. Setting the model can change the effort. That a turn really runs on what `configOptions` names was not measured.
9. **The pause.** An Antigravity member's first prompt goes out 10 seconds after its model, effort and mode are set, by the owner's decision of 2026-12-03, because Antigravity loads its connectors after `session/new` and a turn seems to keep those it began with. It is once, with no check of any connector, and later messages don't wait. A connector that takes longer is there from the next message on. The member stays `starting` meanwhile. The pause ends at once, with no prompt, when the member is stopped, the service closes or the agent ends. An agent the owner added has none, and neither has a Codex member. If Antigravity or the protocol gains a ready signal, the signal replaces the pause.
10. **Codex.** It has no ACP of its own, so `codex` runs the adapter `@agentclientprotocol/codex-acp`, which the owner installs and names in `settings.json` under `agents.codex`.
   * **The trust check** runs where Antigravity's does. A main checkout passes only when `~/.codex/config.toml` names it under `projects` with `trust_level = "trusted"`. The service looks itself because the protocol has no trust step and the adapter marks every folder as trusted, one the owner marked as untrusted too ([issue 690](https://github.com/agentclientprotocol/codex-acp/issues/690); look at this check again when it is fixed). `CODEX_HOME` is not followed: whoever set it would choose the list. An entry counts by an exact match of resolved paths, with case ignored on Windows, and covers only itself. A network path counts for nothing and is not opened. So the entry that the adapter writes for a member's worktree does not let its main checkout pass. One that Codex wrote for the main checkout by itself does count. When two entries name the folder and one is not trusted, it is refused.
   * **What trust covers.** It is trust in whatever the folder's default branch holds at each start. A commit there can name an MCP server, which starts before any prompt and with nobody asked.
   * **The reader** is no TOML parser. It knows a line `[projects.'<path>']` or `[projects."<path>"]`, where double quotes may escape only `\\` and `\"`. The entry runs to the next line that starts with `[`, and is trusted only when it holds exactly one `trust_level` line, with `"trusted"`. A comment after either line is ignored. Any other form names no folder. A file with a multi-line string counts as unreadable, because such a string could hold text that looks like an entry. One refusal says that the owner has not trusted the folder, another that the file is missing or in a form the service does not read. The service keeps nothing from the file and never writes it.
   * **The command** must be a program and one full path, that of the adapter's file, which exists and lies outside the folder. The service cannot tell whether that file is the adapter: only the owner writes the settings, and a program that does not speak the protocol fails the start. The service finds `codex` as it finds any program and gives its path to the adapter as `CODEX_PATH`, so a member runs the Codex the owner installed and not the copy the adapter brings. With no usable command, one of another shape, no adapter file or no Codex, the refusal says which.
   * **The environment.** The service takes out every variable that starts with `CODEX_` or `OPENAI_`, and `MODEL_PROVIDER`, `DEFAULT_AUTH_REQUEST`, `INITIAL_AGENT_MODE`, `DISABLE_MCP_CONFIG_FILTERING` and `APP_SERVER_LOGS`. They could choose another account, provider, configuration or mode, or a folder for a log of the session. The list was read in the code of adapter 2.13.0.
   * **The mode** is `agent`, in which Codex's own reviewer decides most requests. The service sets it after the model and the effort. When it is not offered, is refused or is not confirmed within 5 seconds, the start fails and the agent is ended. That is stricter than for Antigravity, because a settings file could have picked a wider mode.
   * **The temp folder.** The member's TEMP, TMP and TMPDIR name `tmp/<member id>/` in the data folder, because Codex lets its sandbox write to the temp folder. When it can't be made, the start fails. After the member ends or its start fails, it is removed if it is empty and no program holds it. One with anything in it stays, and so does one left by a crash, until the owner deletes it. The service does not delete what is in it: Node does that by path, and a program that outlived the member could meanwhile swap a folder there for a link, so that files outside would go.
   * **What the service leaves to Codex's own settings:** the kind of sandbox and web search.
   * **Measured** on 2026-12-03 on one Windows machine: with adapter 2.8.0 and Codex 0.172.0, the sign-in, model and effort, messages, permission requests, `stop`, and a call of `status` by the member; with adapter 2.13.0 and Codex 0.173.0, in the `mxc` sandbox, a commit and a push to a local remote, which Codex's reviewer approved. Not tried: a push to GitHub, a start through this code (claim 46), another system.

## S5. `claude-adapter`

1. **The route.** The plugin registers the shim as an ordinary MCP server. The check gains one rule that admits that registration file. *Probe first:* the mod can call the plugin's own server with `$.mcp.call`.
2. **The start core moves** into the service with no change in behaviour: the same fields, checks, fetch, `claude --bg -w`, refusals and answer text. The wrapper passes in the facts only the engine holds: the caller's name, roster titles, live session names and names tried since the pane loaded. A start from another harness checks the name against dispatch records instead.
3. **The mod is a wrapper.** `start_background_session` and `stop_background_session` keep their names and inputs and call the service.
4. **State.** The adapter polls `claude agents --json` every 15 seconds for the members it started and maps its states onto the record's. *Probe first:* that command's state words. `read` for a Claude Code member answers that this harness cannot do it.
5. **Sends stay in the wrapper,** through the mod's `SendMessage` route. `send` for a Claude Code member from another harness answers that this harness cannot do it.
6. **Permission prompts** of a background Claude Code member are Claude Code's own and are not relayed.
7. **The pane** draws members of every harness from dispatch records, each card naming its harness, and still draws a member that has only a roster card. Roster cards stay as they are.
8. **Probe first:** a background member's shim reports that member's worktree as its launch folder, so S3.5's second rule holds for it.

## S6. `language-servers`

1. **Detection.** The module acts only when the file's project root, the nearest folder at or above it inside the worktree, holds a marker: `tsconfig.json` or `package.json` for TypeScript, `pyproject.toml` for Python. One setting turns the module off.
2. **Tools:** `code_diagnostics`, `code_references`, `code_rename`. A call names a file, a line and the symbol's text; the service finds the column and takes the first match on the line unless the call's `occurrence` says which. The file is a full path, or one from the top of the caller's own worktree (S3.5). It may be one of any checkout on this machine. [Spec 0025](0025-code-tools-in-every-chat.md), S3 has the whole rule, and S4 has when a rename outside the caller's own worktree is allowed. In the rest of this section "the worktree" is the checkout that holds the file.
3. **Rename** applies the server's edits itself. It checks each edit's target on its real path. If one target is outside the worktree or is a link, a hard link included, it changes nothing and says so. A folder inside the worktree that holds its own `.git` is another worktree, so it is outside. A rename stays in one project: asked from a file whose symbol is defined in another project of the worktree, or in TypeScript for a method that overrides or implements one there, it changes nothing and says so, and an answer for a project that is not the whole worktree says that the rest was not searched. A Python rename cannot tell whether a method overrides one outside the project, so its answer says that a base class outside the project is left as it was. Each edit must replace the symbol's own text, or nothing is changed. Where the old name is also another name's, as in a re-export or an object's shorthand, the language server keeps it there (`new as old`, `old: new`), and the answer says how often. It answers the files changed and the count.
4. **Servers** are keyed by worktree, project root and language, and for Python by the packages S6.5 finds: when a package is installed or removed, the next call starts a new server and the old one stops. A `.pth` file edited in place is read when the next server starts. One starts on the first call and stops after 15 idle minutes. At most 6 run; the longest idle stops first. Before each answer the service looks through the project and sends the server each source file that is new or has changed, so an answer knows every change made before its call; a watcher's word can come after it. The look skips `node_modules`, `__pycache__`, folders whose name starts with a dot, virtual environments and folders that hold their own `.git`. A server gets at most 2,000 source files of at most 1 MB each, and an answer says when there are more.
5. **Whose code runs.** The service always runs its own installed TypeScript, never the worktree's copy, with plugin loads from the project off and automatic type downloads off. Each server runs as `node <the package's JS entry> --stdio`, by absolute path, with its working folder in the tools folder, never in a worktree, and with the service's environment less the variables that say which session or member a program belongs to. The TypeScript server takes the worktree's copy when its own is missing, so it is not started then. pyright takes its Python interpreter only from the service's settings, as a full path. With none set it would run the `python` it finds, so it is given a path in the tools folder that leads nowhere, and the answer says that no interpreter is set. It is not started when something lies at that path.

   With no interpreter set, the service looks in the project's root for `.venv`, then `venv`: a folder that holds a `pyvenv.cfg` file and a `site-packages` folder, where no step from the root to `site-packages` is a link. pyright would learn its packages by running a Python that prints where they are. A module of the service's own, loaded into pyright's process first (`node --import`), answers that question in its place, so no program runs and nothing is written into the project. The answer is `site-packages` and the folders its `.pth` files name, where an editable install lies, but only those inside the worktree, with no link on the way. pyright asks only when the project's own settings name no environment, so one they name is kept, and `pythonInterpreter` turns the look off. The code tools' answer says which folder was looked in. pyright's `extraPaths` setting was tried and is not used: it comes before an environment the project names, and is dropped when the project sets its own.

   *Probed* with typescript-language-server 6.1.0, typescript 6.0.3 and pyright 1.1.414 on Windows and Linux: so started, neither runs a program of the worktree's, whatever its settings name or its virtual environment holds.
6. **Install.** With no server installed, a code tool names the missing language and starts no download. `install_language_server` takes a language from S6.7, never a package name, and runs npm through its JS entry with its working folder and prefix in the tools folder. The TypeScript install includes `typescript@6`, the latest major that still has the `lib/tsserver.js` the language server runs; version 7 has none. A repeat call takes the latest version, of `typescript` within that major. No package's install script runs. npm is the one that lies beside the service's own Node; with none there, the call is refused. One install runs at a time, for at most 5 minutes, and ends with the service. The language's servers stop when it starts, and its code tools are refused until it ends, so no server runs files of two versions. An install that was cut short leaves a mark in the tools folder: the language then counts as not installed, and the next install starts clean. Who asks follows the lead's autonomy level.
7. **First languages:** TypeScript through `typescript-language-server`, Python through `pyright`.

## S7. `antigravity-plugin`

The repository's root is a plugin for Antigravity as it is for Claude Code: a manifest, `.antigravity-plugin/plugin.json`, and an MCP entry, `mcp_config.json`, that starts the shim, so an Antigravity session lists the service's tools and can lead. So there is one copy of the service code and of the skills, and the version is the same as the Claude Code plugin's. The check gains rules for the two files. *Probes first:* Antigravity loads the plugin's `skills/` folder, which is how head-chef's skill reaches a lead there; if it does not, the ticket stops and comes to the owner. And whether its Node runs TypeScript as it is; if not, the shim ships as plain JavaScript. The pane in Antigravity is not part of this version; [spec 0020](0020-brigade-panel-antigravity.md) adds a panel there.

## S8. How it is built

* **Stack:** Node 24 built-ins and TypeScript that Node runs as it is. No npm dependency.
* **Structure:** the service's code in `brigade/service/`, under the check's existing `brigade/` rules; tests beside the code.
* **Commands:** `athanor run check`, `athanor run plugin-test`, `node --test <file>`.
* **Child programs** start with an argument list and no shell, found by absolute path outside any worktree (for `gh`, see S4.1 of [spec 0020](0020-brigade-panel-antigravity.md)). They inherit the service's environment, as editors' do. A member's agent, `claude`, `gh`, npm's install of a language server and the language servers get it less the variables that say which session or member a program belongs to; an ACP member's agent gets its own id. An ACP member's agent also gets no variable that starts with `GIT_`: one agent's git settings are not another's, and they can name the account it commits and pushes as. The price is that an owner who sets such a variable for the whole machine loses it in these members. What a Codex member gets is in S4.10.
* **Tests:** each claim in S10 has a test that can fail. A fake ACP agent and a fake language server stand in; the real ones run in a manual check each ticket records.
* **The mod's start tests.** The rule tests pass unchanged against the moved core. The in-engine tests keep their inputs and expected answer text, against a stand-in for the `brigade` server. Their expectations on the programs run, the arguments and the order move unchanged into the service's tests.
* **Review route** (the owner's ruling): every ticket takes the standard route. The security pair is offered once at Test on a ticket whose diff changes S3.5, S3.7 or S4.5; the owner takes the offer or not.
* **Always:** update the head-chef contract, its `SKILL.md`, the Brigade security page and the threat-model line in the same change as a tool or kept data. The code tools and the install need no head-chef text: how the work inside a session is done is not its concern.
* **Ask first:** a further change to head-chef's rules, a new download, a new file the service reads from a harness. The owner agreed to Codex's `config.toml` on 2026-12-03, for its project entries alone.
* **Never:** read a harness's sign-in or token file, but for the trust entries of `.claude.json`, of which nothing is kept ([spec 0025](0025-code-tools-in-every-chat.md), S4), pass a mode flag, set a mode other than those S4.4 and S4.10 name, send a member single model turns.

## S9. The owner

**Decided:** threat-model lines ride in each ticket's diff and are ruled at merge; worktree location; the limits; the capability map; no closed harness list; round 1's seven decisions; round 2's five.

**Head-chef changes,** in the `service` ticket: the "Never lifted" entry on a member's blocked act is removed, and the contract gains three lines:

* "A member's permission request that the service shows is a member's blocked act. Handle it at your autonomy level, as any other act; only the lead that started the member, or took it over, answers it."
* "Log the answer by member, request and kind; never copy the request's input into a log, a report or a post."
* "Check `status` for members whose lead has gone, and decide stop or continue at your level."

**Threat-model lines the tickets carry:** the service under "Code that runs"; unpinned installs; the inherited environment, accepted; the removed head-chef control; a member process that connects from outside its worktree with no id is taken for a lead; a session with the plugin that is not a head-chef lead may take over a member whose lead has gone; a lead may answer a long request without reading all of it; a member's task, messages and the code it reads going to Google or an added agent's provider; member output and permission requests entering the lead's transcript, and from there Remote Control for a Claude Code lead or Google for an Antigravity lead; a Codex member's task, messages, code and command output going to OpenAI or the provider Codex's settings name, its reviewer, a trusted repository's own Codex files, and what its sandbox changes on Windows and can read; the fetch of origin before ACP starts; what an install request sends; dispatch records as a file kind a session reads; `service.log` as the file that holds raw child error text.

**Owner steps:** trust the test checkout in Antigravity before `acp-adapter`'s manual check; install the plugin into Antigravity before `antigravity-plugin`'s manual check; install the adapter, name it in `settings.json` and trust the test checkout in Codex before claim 46's manual check; run "Done when" once after the last merge.

## S10. Claims

1. The shim, with no service running, starts it. A lead's connection lists twelve tools; a member's lists ten, without `answer` and `take_over`.
2. Two shims at once reach one service. Installed copies of the plugin in different folders share one service, and each test copy starts its own.
3. `start` with a harness name that is neither built in nor in the settings file, or a folder that fails the checkout or origin check, is refused in fixed words and writes a start-log line with no note text.
4. An Antigravity start in a checkout that neither `trustedWorkspaces` nor a project of the Antigravity app names, in a subfolder of a named one, or in a sibling whose name extends a named one, is refused and starts no child. With neither readable it is refused, and a bad project file passes nothing.
5. An ACP start that passes writes a record that goes from `starting` to `working` to `idle` or `done`, in a locked worktree after the lockfile install, and its first turn is the fixed form. From an agent that offers neither, model and effort are not passed, and the answer says so.
6. A permission request sets the record to `waiting`; `answer` deny ends the tool call; allow never picks an always option; an `answer` naming another request is refused; the record keeps the answer.
7. An input longer than 2,000 characters is shown marked as cut with its full length, and `status` with the request's id answers it whole.
8. A connection with no id from inside a live member's worktree is that member: `answer` and `take_over` from it are refused, and a start from it lands one deeper than that member.
9. `answer` from a lead that neither started the member nor took it over is refused. `send`, `read` or `stop` from a connection that did not start the member is refused.
10. `take_over` is refused while the member's lead is connected. After that connection ends, `status` marks the member, `take_over` writes a start-log line, and the new lead then steers and answers.
11. `status` to a lead that did not start a member carries no request title or input for it. `status` to a member carries only itself and the members it started.
12. `send` to a working member answers `held` and arrives in order once it is idle; the 21st is refused; a send to a member idle over an hour is refused without the `COLD WAKE:` line.
13. `read` answers at most 20,000 characters of agent message text and no thought, tool-call content or terminal output.
14. `wait` returns within 60 seconds with no change, and at once on a change.
15. A start at depth 3, or past the live-member limit, is refused.
16. A record holds no note, no Remote Control link and no error text. Records, start-log lines and `service.log` lines older than 30 days are dropped.
17. The mod's start and stop tests pass as S8 places them, with inputs, answer text and expected programs unchanged.
18. A Claude Code start in an untrusted folder returns the harness's refusal to the lead.
19. A Claude Code member's record moves from `working` to `done` from the polled listing. The pane shows it, an ACP member and a member that has only a roster card, each with its harness.
20. `read` for a Claude Code member, and `send` to one from another harness, answer that this harness cannot do it.
21. `code_rename` changes every reference inside the project, and nothing when it cannot reach the symbol itself. It changes nothing when one edit's real path is outside the worktree or is a link. A code tool refuses a file in no checkout, and a member a rename outside its own worktree.
22. With no marker file, or with the module's setting off, the code tools answer that the module is off.
23. With no server installed, a code tool names the missing language and starts no download; a diagnostics call on a JavaScript project starts no npm process.
24. A TypeScript copy planted in the worktree, an interpreter the project's config names, and a `python.exe` at the project root never run.
25. `install_language_server` refuses anything but a listed language and runs npm in the tools folder; a repeat call takes the latest version, of `typescript` within major 6.
26. `code_diagnostics` and `code_references` answer for a TypeScript file and a Python file against the fake server. A seventh server stops the one idle longest.
27. An agent named in the settings file starts over ACP by its name; its command appears in no record, log or answer.
28. A fake agent that fails with secret-shaped error text leaves that text in no answer, record or start-log line.
29. With no member and no connection, the service exits after its idle limit; a language server stops after its own. A service that stops ends its ACP members.
30. A newer shim with no live member gets a restarted service of its version; with one, the service stays and says a restart waits. An older shim is served, and its session is told once that its copy is older; the lead is told of a member on an older copy. A session on the same or a newer copy is told nothing, and a malformed version reaches no text.
31. After a crash, a stale ACP record is `failed` and its worktree is unlocked on the next start. The recorded child is ended when id, start time and program path match; a process that reuses the id is left alone.
32. An Antigravity session with the plugin lists the service's tools and starts a member.
33. The check passes (`athanor run check`) with no dependency added, and refuses two manifests whose versions differ.
34. Where an ACP agent offers both, the model is set, then the effort, then the mode, then the first prompt goes out. The effort is checked against the new model's list, and the answer names both.
35. A model or an effort that is not offered is refused with what is. The agent is ended, its worktree is unlocked and stays, the record is `failed`, and no prompt was sent. The list is in no record and no log.
36. A setting that gets an error, no answer, or an answer with another value fails the start, and no prompt is sent.
37. An agent that offers one of the two gets that one, and the answer says what was not passed.
38. An Antigravity member's first prompt waits for the pause, an added agent's does not, and a stop during the pause sends none.
39. `start` on `codex` in a main checkout that Codex's settings trust starts the member, with its path in either quote form.
40. It is refused before any fetch, worktree, install or agent for a folder marked untrusted, one inside a trusted folder, a sibling of a trusted one, one of which only a worktree is trusted, two entries that disagree, a `trust_level` in a later table, a file with a multi-line string, and a missing file. The last two get the second refusal. A key in that file is in no answer, record or log.
41. With no usable entry under `agents.codex`, a command of the wrong shape, no adapter file, or no Codex or only a `.cmd`, the refusal says which.
42. Before its first prompt a Codex member gets `agent` mode, the installed Codex as `CODEX_PATH`, none of the variables S4.10 names, and a temp folder of its own. After the member ends or its start fails, that folder is gone if it was empty and no program held it. Otherwise it stays with all that is in it, and a link that a program swaps in there meanwhile leads to no deletion outside. No ACP member gets a `GIT_` variable.
43. A Codex start where `agent` is not offered, is refused or gets no answer fails, and no prompt is sent.
44. A denial's answer tells the one who answered whom to message when the member goes idle, for a member and for a helper.
45. Another agent named in the settings file starts with no trust check and none of S4.10's rules, even when it is the same adapter.
46. A real Codex member, started by the normal first prompt in a repository with a real origin and a tracker, calls `status`, does a small item, commits and pushes, takes a message and stops, with nothing left running. The rights on `records/`, `settings.json` and `tools/` are the same before and after, and a sandboxed command can't write there. Whether it can read there is written down, and whether it can reach the service's pipe with the member's id dropped, and so is what the member does after Codex's reviewer refuses a command. This is a manual check on the owner's machine.
47. In a project with a `.venv` or `venv` and no pyright settings, pyright is told of its packages, one installed after the server started included. An environment the project's settings name and an interpreter the owner set are kept, and no environment is taken from a link. The answer's line about the interpreter names the folder that was looked in.

## S11. Out of scope

* A Codex plugin, and Codex as the lead.
* An install of Codex's adapter by the service, a choice of mode per member, and full access in any form.
* Undoing what Codex changes on Windows, or the trust entry its adapter writes.
* A repository, or the owner's own Codex settings, that names an MCP server `brigade`. By the adapter's code it takes the place of the service's, so the member has none of the service's tools and what it sends to them goes to that server. The lead sees nothing unusual.
* Session resume after the service restarts.
* The pane as an MCP App inside Antigravity.
* A message to a Claude Code member from a lead on another harness.
* A hook that hands a Claude Code member's own permission prompt to the lead.
* Authenticating callers of the service.
* Mutation testing.
* Shared machines, and any isolation of the service's own.

Signed: brainstorm-brigade-mcp
