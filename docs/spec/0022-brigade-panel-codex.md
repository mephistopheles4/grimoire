# Spec: the Brigade panel in Codex, so that a Codex chat can lead

Status: Draft, revision 1. In force when the owner merges it. Nothing here is built.
Request: GRIM-125. It follows [spec 0020](0020-brigade-panel-antigravity.md), the same panel in Antigravity.
Tier: Thorough, with the security pair on this spec and on each diff, because S6 rests on telling the owner's press from the model's call.

<!-- toc -->

- [S1. Objective, driver and trade-offs](#s1-objective-driver-and-trade-offs)
- [S2. What is known, and how](#s2-what-is-known-and-how)
- [S3. Parts and order](#s3-parts-and-order)
- [S4. `codex-identity`: whose call it is](#s4-codex-identity-whose-call-it-is)
- [S5. `codex-panel`: step 1, read-only](#s5-codex-panel-step-1-read-only)
- [S6. `codex-buttons`: step 3, and what happens when a mark goes missing](#s6-codex-buttons-step-3-and-what-happens-when-a-mark-goes-missing)
- [S7. Where the host link lives](#s7-where-the-host-link-lives)
- [S8. `codex-plugin`: the packaging](#s8-codex-plugin-the-packaging)
- [S9. The head-chef skill](#s9-the-head-chef-skill)
- [S10. Threat-model changes, for the owner at each merge](#s10-threat-model-changes-for-the-owner-at-each-merge)
- [S11. Probes, all the lead's or the owner's](#s11-probes-all-the-leads-or-the-owners)
- [S12. Claims](#s12-claims)
- [S13. What this and GRIM-120 both need](#s13-what-this-and-grim-120-both-need)
- [S14. Build, versions and rollback](#s14-build-versions-and-rollback)
- [S15. Left out](#s15-left-out)
- [S16. The tickets to cut](#s16-the-tickets-to-cut)
- [S17. Questions for the owner](#s17-questions-for-the-owner)

<!-- /toc -->

## S1. Objective, driver and trade-offs

**Objective.** A chat in the Codex desktop app leads a brigade, and the Brigade panel stands beside it. The panel comes in three steps:

1. **Read-only.** It shows that chat's sessions, decisions and pull requests.
2. **Tied to its chat.** The chat is the lead. A helper agent of that chat is refused.
3. **The buttons.** The owner answers permission requests, stops members and sets the autonomy level there.

The owner sees the steps in that order. In the code the tie comes first, because a panel cannot show "that chat's" sessions without it. So step 2's rule (S4) is built first, and step 1's page stands on it.

**Done when** the owner opens Brigade beside a Codex chat without asking the model, sees the roster and the live state of one member, allows one permission request there, and changes the level, while a helper agent of the same chat and the model itself are refused each of those acts.

**Driver.** Spec 0020's, for the owner to confirm: one owner leading across harnesses, the smallest security surface, the lowest upkeep, no npm dependency.

**Trade-off points.**

| Pulls | Side taken | Why |
| --- | --- | --- |
| Security against ease | The buttons are off until the chat's model has made one call, and go off when a call has a form the service does not know (S6) | The app promises nothing about the marks. A button that is off costs a sentence in the chat. A model that can press it costs the owner's control |
| One page against a page per app | One page, with one file that knows the app (S7) | A second page would drift |
| The app's own installer against our own setup | A Codex plugin beside the two there are (S8) | The owner updates it as they do the others |

**Not touched:** any file that `brigade/register.tsx` imports, and what an Antigravity or a Claude Code session gets today.

## S2. What is known, and how

**Measured** on 2026-12-03, with a small read-only page of no Brigade code, in the Codex desktop app on Windows (client `codex-mcp-client` 0.173.0-alpha.4.1, host `chatgpt` 26.1123). GRIM-125 has the table.

- M1. The app says it can show pages: the extension `io.modelcontextprotocol/ui` with `text/html;profile=mcp-app`. The command line 0.173.0 does not.
- M2. The page draws inside the chat. **Expand** docks it in a tab beside the chat, still connected, with `displayMode` `fullscreen`.
- M3. The model's call carries, in `_meta`, `threadId`, `sessionId` and `x-codex-turn-metadata`. The last holds `thread_id`, `session_id` and `thread_source`, and for a helper agent `parent_thread_id` and `subagent_kind`.
- M4. A helper agent's `threadId` differs from its `sessionId`, which is the main chat's. Its `thread_source` is `subagent`, and a chat's is `user`.
- M5. The page's call carries `thread_id` and `threadId`, and no `x-codex-turn-metadata`.
- M6. The model could not call a tool with `visibility: ["app"]`. It could read the page.
- M7. A line the page sends with `ui/message` arrives as the owner's message.
- M8. The app started one server process for each chat. The page has 5 seconds to send `ui/notifications/initialized`.

**Read** on 2026-12-03 in OpenAI's public code, `openai/codex` at `8e5955eb`, and in the `openai/mcp-extensions` specification. The app's own build can differ, so each one that matters has a probe in S11.

- R1. A tool gets an entry that the owner opens by hand with `_meta["openai/ui"].entrypoints: [{ "type": "thread" }]`. The app then calls the tool with `{}`, shows the page as `fullscreen`, and gives each chat a page of its own. The specification does not say what `_meta` that call has.
- R2. The marks in M3 are in no document we found, and OpenAI's pages say of client hints that a server must bear their absence and not authorize by them. The code leaves `x-codex-turn-metadata` out when it cannot make it. It adds `callId` to a model's call too.
- R3. The app server adds `threadId` to a page's call itself, from the chat that the page is in.
- R4. When a tool's answer has `structuredContent`, the model gets that in place of the text.
- R5. A model's read of a resource carries no mark, so the service cannot tell it from the app's.
- R6. An MCP server gets a short list of environment variables, and any other only when its registration names it in `env_vars`.
- R7. In a plugin with a `.codex-plugin/plugin.json`, a relative `cwd` is taken from the plugin's folder, and nothing expands `${PLUGIN_ROOT}`. The portable format (a root `plugin.json`) expands it and takes no `env_vars`.
- R8. An install copies the whole source folder, a `.git` included, to `.codex/plugins/cache/<marketplace>/<plugin>/<version>/` in the home folder. Codex reads `hooks/hooks.json` there unless the manifest says something about hooks itself.
- R9. A tool with no hints about what it does needs an approval before the model's call. One with `readOnlyHint`, or with both `destructiveHint` and `openWorldHint` set to false, does not. A page's call does not go through that approval.
- R10. Codex finds a plugin through `.claude-plugin/marketplace.json`, which this repository has.

## S3. Parts and order

| Part | What | Needs |
| --- | --- | --- |
| `codex-identity` (S4) | The service knows a Codex client, knows whose call it is, and refuses a helper | none |
| `codex-plugin` (S8) | The manifest, the registration, and where an installed copy lives | `codex-identity` |
| `codex-panel` (S5, S7, S9) | The page in Codex, read-only, with its entry | both |
| `codex-buttons` (S6) | What the owner presses | `codex-panel`, and probes P1 to P4 passed |

A pull request that adds a tool, a kept file or a data flow changes the head-chef contract, `docs/security/brigade.md` and `docs/security/threat-model.md` in the same change, as AGENTS.md asks.

## S4. `codex-identity`: whose call it is

1. **The client.** When `clientInfo.name` in `initialize` is `codex-mcp-client`, the connection's host is `codex`. A client that announces `com.google.antigravity/ui` is `antigravity`, as today. Every other client has no host, and all that follows leaves it as it is. A wrong name gains a caller nothing that the pipe does not give it already (spec 0017, S1).
2. **The shim says it again.** `shim.ts` keeps what `initialize` said and sends it at each connection, as it does for Antigravity. For Codex the line is `{ brigade: 'client', ui: false, host: 'codex', page: true | false }`, where `page` is M1's extension. `ui` stays false on purpose. An older service reads `ui` alone. With it true, that service would take a Codex call for one that names no conversation, offer the list of all leads, and take the model's call for the page's.
3. **Three kinds of call.** On a Codex connection that is a lead's (no member, no stranger) the service sorts each `tools/call` by its `_meta` alone:

   | Kind | What `_meta` has to hold | Acts for |
   | --- | --- | --- |
   | The chat's model | `threadId`, a UUID. `sessionId`, the same. `x-codex-turn-metadata`, an object whose `thread_id` and `session_id` are that id too, whose `thread_source` is `user`, and with no `parent_thread_id` and no `subagent_kind`. No `thread_id` outside that object | The lead with that id |
   | The page | `thread_id` and `threadId`, the same UUID, and no key that is not on the page's list | The same, for the panel's tools alone |
   | Anything else | | Nobody. It is refused |

   Ids are compared in lower case. The page's list is fixed in the code. It starts with `thread_id`, `threadId` and the protocol's own `progressToken`, and grows only by what P1 records.
4. **So the page has a mark of its own.** `thread_id` outside the turn metadata is on the page's call and not on the model's (M3, M5). The service asks for that mark to be there, for each of the model's to be missing, and for nothing unknown. The missing mark alone decides nothing.
5. **Which tools ask.** The eight steering tools, `set_roster`, `log_decision` and `read_autonomy` need a call of the chat's model. The panel's tools need a call of the page. `open_brigade` takes both, and answers a call of neither kind with the one fixed line that says how to open the panel. The code tools ask nothing of this, as today. A Codex lead's connection starts in the plugin's folder, so they refuse it as they do an Antigravity lead.
6. **The words of a refusal.** A helper gets the words that Antigravity's gets. A helper's call is one with all of the model's marks, where the ids differ or `thread_source` is not `user`. Any other refused call gets new fixed words: Codex sent the call in a form that this version does not know, and grimoire has to be updated.
7. **What is kept** is as spec 0020, S3 has it, with the chat's id as the lead's: `leads/<threadId>/`, and members under `<connection>:<threadId>`. The service goes by the id of each call and never by "one process, one chat" (M8), because an app may share a process later.
8. **No list of leads.** A Codex call with no valid id is refused. The picker of spec 0020 is never offered to a Codex page.
9. **Members.** A connection that is a member's is sorted as today, before any of this.

## S5. `codex-panel`: step 1, read-only

1. **Who gets it.** A lead's connection whose host is `codex` and whose `page` is true. The command line gets the steering and the code tools alone, with S4's rule on the first.
2. **What it is offered:** `open_brigade`, `set_roster`, `log_decision`, `read_autonomy`, `resources/list` and `resources/read` as in spec 0020, and of the panel's tools `panel_snapshot` and `panel_request_detail`. The seven that act are neither listed nor accepted before S6 is built. So the level is 1 for that time.
3. **Answers are text.** The lead's four tools send a Codex client no `structuredContent` (R4). With it the model would get a bare level and goal, without the words that say the goal is data and what a level allows.
4. **The entry.** `open_brigade` carries, for a Codex client only, the title `Brigade`, `_meta.ui.resourceUri`, and `_meta["openai/ui"].entrypoints: [{ "type": "thread" }]`. The type `global` is not used: such a page is not one chat's, and its lines go to whichever chat is open. The owner opens Brigade from the app's own list, with no word to the model. The tool takes `{}`, and the page asks for its own data, so an opening whose call names no chat still works.
5. **Docked, not in the chat.** The page's resource asks for the docked form: `_meta["openai/ui"]: { availableDisplayModes: ["inline", "fullscreen"], preferredDisplayMode: "fullscreen" }`. When the app draws it in the chat all the same, the page asks for its data once, shows the counts and the line `Press Expand to open Brigade beside this chat.`, has no button, and does not poll. Each page that the model opened stays in the chat, and ten that poll would be ten times the questions.
6. **Hints.** For a Codex client alone, `read_autonomy`, `open_brigade`, `status`, `read` and `wait` say `readOnlyHint: true`. `set_roster` and `log_decision` say `destructiveHint: false` and `openWorldHint: false`, because both write only the lead's own state. `start`, `send`, `stop`, `answer`, `take_over` and the install of a language server get no hint, so Codex asks as the owner has set it.
7. **The page itself** is the same document, with the same policy and a new random key for each reading. The model can read the key (M6, R5), so here too the key is no lock against it. It ties a call to a page that this connection was given.

## S6. `codex-buttons`: step 3, and what happens when a mark goes missing

1. **What is added:** the seven other `panel_*` tools, with their rules from spec 0020, and the lines of **Ask**, **Merge**, **Clean up** and a lowered level, sent with `ui/message`.
2. **What holds the model out.** An act passes only when all four hold:
   - the app let the call through, though the tool is for the page alone (M6);
   - the call is the page's by S4.3;
   - it carries a key of a page read on that connection;
   - the service has seen, on that connection since `initialize`, that the app marks the model's calls (the next point).
3. **Proof first.** On each connection the buttons are off until one call of the chat's model has come in the full form of S4.3. The lead's first use of any of its tools is that call. Until then the panel says `The buttons work once the lead has used Brigade in this chat.` A new connection, after a restart of the app or of the service, starts over.
4. **The alarm.** The buttons go off, and stay off until the connection ends, as soon as one of these comes:
   - a call of a tool that only the model uses (those of S4.5 but `open_brigade`) that is neither the chat's model's nor a helper's;
   - a call of a panel tool that carries any of the model's marks, so the app let the model through.

   The service then puts every level that the connection holds back to 1, as it does when a connection ends, and writes one fixed line to `service.log`. The panel says `Codex has changed how it marks calls, so the buttons are off. Update grimoire. Until then, tell the lead in the chat.` A later `initialize` on the same connection does not clear it.
5. **What stays on when the buttons are off:** **Stop** and **Deny**, as long as the page's own call is known. The model can do both with its own `stop` and `answer`, so nothing is won by taking them from the owner. A **Deny** then is recorded as the lead's and not as the owner's, because the service cannot say whose it was.
6. **What each change of the app does:**

   | The app | What the service does |
   | --- | --- |
   | stops sending `x-codex-turn-metadata`, or `sessionId`, with the model's calls | Refuses the lead's tools. The alarm turns the buttons off and the level to 1 |
   | sends the model's calls in the page's form | The first lead tool raises the alarm. Before one was called there was no proof, so no act passed |
   | adds a new key to the page's calls, or stops sending `thread_id` | Refuses the page's calls. The page says that it does not know this version of Codex. The level stays as it is, and the lead goes on |
   | adds a new key to the model's calls | Nothing. Their form asks for marks and bears others |
   | lets the model call a page's tool | The call carries the model's marks, so it is refused and raises the alarm |
   | does the last one **and** drops every mark **and** adds `thread_id`, on one of its ways to call a tool and not on the one the lead's tools take | Not seen. This is the residual, for the owner to accept (S10) |

7. **The state is in the snapshot:** `acts: 'on' | 'unproven' | 'changed'`. The service decides at each call, and the page only draws it. Antigravity's is always `on`.
8. **Where a press counts.** Only in the docked page. In the chat the page moves with the text above it and cannot see that, so a press could land on a request that just slid under the pointer. The page draws no act there (S5.5). The half second of stillness, the two presses, the full input before **Allow once** and the rest of spec 0020, S7.4 hold as they are.

## S7. Where the host link lives

1. **`brigade/panel/bridge.js` stays the only file that talks to the host app.** Both apps speak the same protocol (`ui/initialize`, `tools/call`, `ui/message`), so it stays one file for both, and is not copied.
2. **How it knows the app.** The service writes the connection's host into the page beside the key, as a second JSON data element, when the page is read. It is data and no script, so the policy's hashes stay true. The page never guesses by what the app looks like.
3. **What differs by app, all inside `bridge.js`:**
   - the display modes it announces (`inline` and `fullscreen` for Codex);
   - `isDocked()`: for Codex, whether `displayMode` is `fullscreen`; for Antigravity, always true, as it behaves today;
   - the words that name the app: how to open the panel again, and what to ask for when there is no lead yet. Both are in `panel.js` today and move out of it.
4. **`panel.js`** learns `isDocked()` and the snapshot's `acts`, and nothing of Codex. `panel.css` gets only what the two notices and the small form need. The app sends the same `--color-*` names as Antigravity.
5. **In the service** the app's words (`open_brigade`'s line, and the tools' descriptions and refusals that name the side pane) are chosen by the host, from one table.
6. `ui/notifications/initialized` goes out as soon as `ui/initialize` is answered, before any call to the service, so a silent service does not cost the 5 seconds of M8.
7. **The design** is `brigade/panel/DESIGN.md`. This adds two notices and the small form in the chat. They are written there, and the owner sees them before the page is built.

## S8. `codex-plugin`: the packaging

1. **The manifest** is `.codex-plugin/plugin.json`, with the name and the version of the other two, `"skills": "./skills/"`, `"mcpServers": "./.codex-plugin/mcp.json"`, `"hooks": {}` and the `interface` fields that Codex asks for. `"hooks": {}` is there so that Codex does not read `hooks/hooks.json`, which is Claude Code's (R8). It is not the portable format, because that one cannot pass a variable on (R7), and the next point needs that.
2. **The registration** is one line:

   ```json
   { "mcpServers": { "brigade-lead": { "command": "node", "args": ["./brigade/service/main.ts"], "cwd": ".", "env_vars": ["GRIMOIRE_BRIGADE_MEMBER", "GRIMOIRE_LINEAR_SLUG"], "startup_timeout_sec": 30, "tool_timeout_sec": 600 } } }
   ```

   - **`GRIMOIRE_BRIGADE_MEMBER` is a security part.** A Codex member reads the owner's Codex settings, so it starts this plugin's shim too. Codex gives that shim a short environment (R6). Without the variable the shim would bring no member's id, and the member would pass for a lead, which may answer permission requests. P0 tries this with a real member before the plugin ships.
   - **The name is not `brigade`.** A server of that name in Codex's settings takes the place of the one a Codex member is given ([Codex members](../security/brigade.md#codex-members)). With another name a member has both, and both know it as that member.
   - `GRIMOIRE_LINEAR_SLUG` is a workspace's name and no secret. Without it the panel's Linear items are not links.
   - The times are longer than the wait for a starting service and than the longest start.
3. **An installed copy can have a `.git`** (R8), and today that makes it a test copy with a service of its own. `ownPlace` in `names.ts` counts a copy inside `.codex/plugins/cache` in the home folder as installed, as it does Antigravity's plugin folder. `CODEX_HOME` is not followed, as for Codex members.
4. **The check.** Rule 6c of `scripts/check.mjs` holds the manifest's keys to a list, holds its name and version to the others', holds the registration to that one line, and refuses anything else in `.codex-plugin/`. Rule 5 counts the folder as shipped. A portable root `plugin.json` is refused already.
5. **What installing it does.** Every Codex chat of the owner, the command line's too, gets grimoire's skills and the steering tools, as every Claude Code and Antigravity session has them. Only the app gets the panel.
6. **A service that Codex starts** has Codex's short environment, and serves every other session's lead until it ends. So it has no proxy settings, no `SSH_AUTH_SOCK` and no API keys. Members it starts have fewer secrets. A fetch that needs one of these fails, and a Claude Code start from a session with an API key is refused in the words there are for that. The README says so, and that the service ends ten minutes after the last session with the plugin.
7. **An update** needs the Codex app closed on Windows, because each open chat's shim has the plugin's folder as its working folder. The README says so.
8. **The README** gets "To lead from Codex": `codex plugin marketplace add mephistopheles4/grimoire`, install grimoire from the plugin list, restart the app. No step of ours changes the owner's Codex settings or trusts a folder.

## S9. The head-chef skill

The section "Leading from the Antigravity app" in the contract and its `SKILL.md` becomes one for both apps. What it says of tools, notes, the roster, the level and the quick actions holds for Codex, with these differences:

- The server is `brigade-lead`.
- The owner opens the panel from the app's own list. The lead calls `open_brigade` once, when the skill loads, and not again for each start, because each call leaves a page in the chat.
- Before S6 is built the level is 1 and the panel has no buttons.
- A refusal that says Codex's form is unknown goes to the owner in plain words.

## S10. Threat-model changes, for the owner at each merge

Each goes on its boundary in `docs/security/threat-model.md`.

1. **Text into a session.** What members write and ask for reaches a Codex chat through the service's tools, and the panel draws it as text under the same policy. A line pressed twice there counts as the owner's words, as in Antigravity.
2. **Code that runs.** Each Codex session starts the shim, and so the service, with `node` from the app's `PATH`. Its working folder is the plugin's, and no repository's. A Codex member starts it too and is known by its id (P0).
3. **Merges and acts.** The owner's press in the Codex app, held by S6.2's four. **The residual** is the last row of S6.6. As in Antigravity, any program of the account that reaches the pipe, and a model with a shell that writes `autonomy.json`, can pass for the owner. Those two are the machine's own, as spec 0020, S10 has them.
4. **Data off the machine.** What a Codex lead gives its tools and what they answer, its members' messages and requests included, goes to OpenAI, or to the provider that the owner's Codex settings name. The lines sent to the chat go there too. What the app keeps or sends of the page's own calls is not known (P5), and a permission request's input there can hold a secret. The documents say that such a page can open on the web and on a phone. Whether one with a local server does, and what then leaves the machine, is not known either (P6).

`docs/security/brigade.md` gets Codex in its table of data, and the four points of S6.2 under "What can pass for the owner".

## S11. Probes, all the lead's or the owner's

This spec was written without starting Codex, changing its settings or trusting a folder. A probe runs on the built part it names, from a throwaway project, and its result is written here.

| Probe | When | What to look at | When it fails |
| --- | --- | --- | --- |
| **P0** | Before `codex-plugin` merges | Start a Codex member with the plugin installed. Does the plugin's shim in it bring the member's id, and is it refused `answer`? Does the member still have the tools of its own `brigade` server? | **Stop.** The plugin does not ship. Ask the owner |
| **P1** | Before `codex-panel` merges | Write down every key of `_meta`, by name, for a call of the chat's model, a helper agent, the docked page, the page in the chat, the opening from the app's list, and the command line. Also for a forked chat, a chat resumed after a restart, and a tool called from Codex's code mode if the app has it | A key the page always sends goes on its list, unless the model's calls have it too. If nothing is on the page's calls and missing on the model's, **stop** before `codex-buttons` |
| **P2** | With P1 | Is **Brigade** in the app's list for a chat where the model was never asked, and does it open there docked? Does the app read the page anew at each opening, on that chat's connection? | With no entry, the owner asks the lead to open it, and this spec says so. If the app keeps the page, its key goes stale: ask the owner before the key changes |
| **P3** | With P1 | Does the real page draw under its own policy, with no script of the app's that the policy stops? Is `displayMode` `inline` in the chat and `fullscreen` docked? Do two open chats show two leads? | Back to this spec. The policy is not loosened without the owner |
| **P4** | Before `codex-buttons` merges | Ask the model to call a panel tool by name, with a key that it read from the page, in a chat, from a helper, and from code mode. Is each stopped by the app? What reaches the service? | If one reaches the service in the page's form, **stop**. If one reaches it with the model's marks, the alarm works, and the owner decides whether that is enough |
| **P5** | With P4 | What does the app write to disk of a page's calls, while a permission request with a made-up marker in it waits? | Written into the threat model as it is, for the owner |
| **P6** | With P4 | Does the chat open on the phone or the web with the panel in it, and do its buttons work there? | The same |
| **P7** | With P2 | How long does a chat's server process live after the chat is left, after an hour, and after the app is hidden? At its end the level goes to 1, and the lead's members have to be taken over | If it ends while the owner only looks at another chat, the owner decides between that and a level that outlives the connection for a time |

## S12. Claims

Each is tested through the service's pipe or the page's stand-in, as spec 0020's are, unless it names a probe.

1. A client that is not Codex gets the tools, capabilities, resources and refusals it has today.
2. A Codex client with the pages extension gets the panel after a reconnect and after a restart of the service. One without it, a member and a stranger never do. A service of the version before this one, given the new shim's line, offers no panel.
3. A model's call acts for its `threadId` alone. It is refused when any of the marks in S4.3 is missing, is no UUID, or names another id, when `thread_source` is not `user`, and when `parent_thread_id`, `subagent_kind` or an outer `thread_id` is there. That holds for each steering tool, `status` too, and for `set_roster`, `log_decision` and `read_autonomy`.
4. A page's call is refused when `thread_id` or `threadId` is missing, when they differ, and when there is one key that is not on the list.
5. Two chats on one connection, and two on two, see and steer their own members alone, and read their own roster, log and level.
6. The answers of the four lead tools to a Codex client hold no `structuredContent`, and `read_autonomy`'s text holds the level, the goal and the words around it.
7. `open_brigade` is listed for Codex with the thread entry and the title, takes `{}`, gives counts only to a call that names its chat, and gives any other one fixed line.
8. In step 1 no tool that acts is listed or accepted, and the page shows no button that does.
9. Before a model's call in full form, an act is refused and `acts` is `unproven`. After one it passes, with a valid key.
10. Each of S6.4's events turns `acts` to `changed` until the connection ends, puts each level above 1 that the connection holds back to 1 and clears its goal, and is in `service.log` in fixed words. **Stop** and **Deny** still work, and that **Deny** is not recorded as the owner's. A helper's refused call is no such event.
11. Each row of S6.6 but the last is a test.
12. The page in the chat draws no act, asks once and does not poll. Docked, it polls and acts. It sends `ui/notifications/initialized` though the service never answers.
13. Only `bridge.js` holds the name of an app or a method of the host's protocol. A test reads `panel.js` and `panel.css` for both.
14. A copy in `.codex/plugins/cache` in the home folder, with a `.git`, shares the installed service. The check fails on a changed registration, a version that differs, a key that is not allowed, and a third file in `.codex-plugin/`.
15. A shim started with `GRIMOIRE_BRIGADE_MEMBER`, under a client with Codex's name, is that member and is refused `answer` and `take_over`. P0 shows that Codex passes the variable on.
16. `athanor run check`, `plugin-test`, `validate` and `scan -- skills/head-chef` pass, with no npm dependency and one version in the three manifests.

## S13. What this and GRIM-120 both need

GRIM-120 puts the same panel in a browser and is specified at the same time, as spec 0021. Neither spec designs the other. Both need these from the service, and the one that is built first names them:

- **Which host a connection is,** as a name and no longer as yes or no.
- **Whether an act may pass, and why not,** decided by the service and told in the snapshot, with the page drawing it.
- **The functions of `connectHost()`** as the one line between the page and what is around it, with the words that name the host on that side.
- **The host's name in the page,** beside the key.

A browser also needs a list of leads that says which app each is in, a sign-in, and Claude Code's data. Codex needs none of those.

## S14. Build, versions and rollback

- Node 24's own modules, erasable TypeScript and plain page files, as in spec 0020.
- `codex-identity` ships alone and changes nothing that a person sees. Each part moves the plugin's version, from `codex-plugin` on in three manifests.
- **Rollback.** Without `.codex-plugin/` a new install has none of this. S4's rule for helpers stays in as long as a plugin is out there, so the manifest goes first and the rule last.
- A form of `_meta` that the service does not know is refused, so the worst a changed app does is turn the panel and the lead's tools off.

## S15. Left out

- The Codex command line's panel. It shows no pages.
- A page for all chats (`global`), and pages for files.
- Brigade notes to a Codex lead, Claude Code's data, and any change of the pane in Claude Code.
- Reading Codex's own files for the state of a chat.
- Publishing in OpenAI's plugin directory.

## S16. The tickets to cut

Sub-items of GRIM-125, each its own session and pull request. They run one after the other.

1. **The service knows a Codex chat** (S4; claims 1 to 5, and the first half of 15). Waits for nothing.
2. **grimoire as a Codex plugin** (S8; claims 14 to 16; P0). After 1.
3. **The read-only panel in Codex** (S5, S7, S9; claims 6 to 8, 12 and 13; P1 to P3 and P7). After 2. The owner sees the two notices and the small form first.
4. **The buttons** (S6; claims 9 to 11; P4 to P6). After 3, and only with P1 to P4 passed.

## S17. Questions for the owner

Each has the pick this spec is written with.

1. **May the buttons wait for the lead?** After you open Codex, they work only once the lead has used Brigade in that chat. If Codex changes how it marks calls, they go off and the level goes to 1 until grimoire is updated. *Pick: yes.*
2. **Buttons only in the docked panel?** Inside the chat the panel shows the counts and asks you to press Expand. *Pick: yes, because text that moves can put a button under your pointer.*
3. **May every Codex chat have grimoire's skills and tools?** That is what installing the plugin does, as it does in Claude and Antigravity. *Pick: yes.*
4. **May the lead's work go to OpenAI?** What a Codex lead writes and reads goes there: the roster, its decisions, its members' messages and their permission requests. *Pick: yes, as Google has it for an Antigravity lead.*
5. **May Codex skip its own question for the lead's bookkeeping?** Keeping the roster, logging a decision and reading a member would run without asking you. Starting, messaging, stopping and answering a member would still go by your Codex settings. *Pick: yes.*
6. **What if the panel also opens on your phone?** Nobody has tried it. *Pick: try it before the buttons ship, then you decide.*
7. **Is the reason for this the same as for Antigravity?** You lead from whichever app you are in, with as little to look after as possible. *Pick: yes.*

Signed: spec-codex-125
