# Spec: the Brigade panel in Codex, so that a Codex chat can lead

Status: Draft, revision 4, after Design rounds 1 and 2. No reviewer has read revision 3's last sentences, nor revision 4, in which the Codex page sends no line into the chat. In force when the owner merges it. All four parts are built: `codex-identity` (S4), `codex-panel` (S5, S7), `codex-plugin` (S8, with S9) and `codex-buttons` (S6). What S5 and S9 say of the time before S6 is built has passed.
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
- [S9. The head-chef skill and the guide](#s9-the-head-chef-skill-and-the-guide)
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

**Done when** the owner opens Brigade beside a Codex chat without asking the model, sees the roster and the live state of one member, allows one permission request there, and changes the level. A helper agent of the same chat is refused every one of these acts. The model itself is refused the panel's tools and the level, and what it answers with its own `answer` tool is recorded as the lead's.

**Driver.** Spec 0020's, for the owner to confirm: one owner leading across harnesses, the smallest security surface, the lowest upkeep, no npm dependency.

**Trade-off points.**

| Pulls | Side taken | Why |
| --- | --- | --- |
| Security against ease | The buttons are off until the chat's model has made one call, and go off when a call has a form the service does not know (S6) | The app promises nothing about the marks. A button that is off costs a sentence in the chat. A model that can press it costs the owner's control |
| One page against a page per app | One page, with one file that knows the app (S7) | A second page would drift |
| The app's own installer against our own setup | A Codex plugin beside the two there are (S8) | The owner updates it as they do the others |

**Not touched:** any file that `brigade/register.tsx` imports, and the tools, page and refusals that an Antigravity or a Claude Code session gets today. One thing does reach those sessions: a service that Codex happened to start (S8.6).

## S2. What is known, and how

**Measured** on 2026-12-03, with a small read-only page of no Brigade code, in the Codex desktop app on Windows (client `codex-mcp-client` 0.173.0-alpha.4.1, host `chatgpt` 26.1123). GRIM-125 has the table.

- M1. The app says it can show pages: the extension `io.modelcontextprotocol/ui` with `text/html;profile=mcp-app`. The command line 0.173.0 does not.
- M2. The page draws inside the chat. **Expand** docks it in a tab beside the chat, still connected, with `displayMode` `fullscreen`.
- M3. The model's call carries, in `_meta`, `threadId`, `sessionId` and `x-codex-turn-metadata`. The last holds `thread_id`, `session_id` and `thread_source`, and for a helper agent `parent_thread_id` and `subagent_kind`.
- M4. A helper agent's `threadId` differs from its `sessionId`, which is the main chat's. Its `thread_source` is `subagent`, and a chat's is `user`.
- M5. The page's call carries `thread_id` and `threadId`, and no `x-codex-turn-metadata`.
- M6. The model could not call a tool with `visibility: ["app"]`. It could read the page.
- M7. A line the page sends with `ui/message` shows on screen as the owner's message, but the model takes it as one from the MCP app. It ran nothing for it, not even for a harmless question (GRIM-122, 2026-12-04). After the owner had typed in that chat that the page's lines with an exact prefix are their words, it carried them out. A line that comes while the model works waits until the turn ends.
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
| `codex-plugin` (S8) | The manifest, the registration, and where an installed copy lives | `codex-identity`. P0 and P1 before it merges |
| `codex-panel` (S5, S7, S9) | The page in Codex, read-only, with its entry | Both. P2 to P7 before it merges, and the owner's answer to P5 and P6 |
| `codex-buttons` (S6) | What the owner presses | `codex-panel`. P8 and P9 before it merges, and the owner's answer to P6 for a phone's buttons |

A pull request that adds a tool, a kept file or a data flow changes the head-chef contract, `docs/security/brigade.md` and `docs/security/threat-model.md` in the same change, as AGENTS.md asks.

## S4. `codex-identity`: whose call it is

1. **The client.** A connection's host is `codex` when its shim was started with the argument `--host=codex`, which our own registration has (S8.2), or when `clientInfo.name` in `initialize` is `codex-mcp-client`. The argument is the one that counts: the app can change its name in any update, and then the rule for helpers must not go off in silence. A client that announces `com.google.antigravity/ui`, and has no such argument, is `antigravity`, as today. Every other client has no host, and all that follows leaves it as it is. A false host gains a caller nothing that the pipe does not give it already (spec 0017, S1).
2. **The shim says it again.** `shim.ts` keeps the host and what `initialize` said, and sends both at each connection, as it does for Antigravity. For Codex the line is `{ brigade: 'client', ui: false, host: 'codex', page: true | false }`, where `page` is M1's extension. `ui` stays false on purpose. An older service reads `ui` alone. With it true, that service would take a Codex call for one that names no conversation, offer the list of all leads, and take the model's call for the page's.
3. **An older service.** The service's `welcome` gets `hosts: ['codex']`. A shim for Codex with no member's id answers each `tools/call` itself, with fixed words, while the service it reached does not say so. The words are that an older Brigade service still runs, and that it makes way once its members have ended. It has no rule for helpers.
4. **Three kinds of call.** On a Codex connection that is a lead's (no member, no stranger) the service sorts each `tools/call` by its `_meta` alone:

   | Kind | What `_meta` has to hold | Acts for |
   | --- | --- | --- |
   | The chat's model | `threadId`, a UUID. `sessionId`, the same. `x-codex-turn-metadata`, an object whose `thread_id` and `session_id` are that id too, whose `thread_source` is `user`, and with no `parent_thread_id` and no `subagent_kind`. No `thread_id` outside that object | The lead with that id |
   | The page | `thread_id` and `threadId`, the same UUID, and no key that is not on the page's list | The same, for the panel's tools alone |
   | Anything else | | Nobody. It is refused |

   Ids are compared in lower case. The page's list is fixed in the code. It starts with `thread_id`, `threadId` and the protocol's own `progressToken`, and grows only by what P2 records. `sessionId`, `callId` and `x-codex-turn-metadata` never go on it.
5. **So the page has a mark of its own.** `thread_id` outside the turn metadata is on the page's call and not on the model's (M3, M5). The service asks for that mark to be there, for each of the model's to be missing, and for nothing unknown. The missing mark alone decides nothing.
6. **Which tools ask.** The eight steering tools, `set_roster`, `log_decision` and `read_autonomy` need a call of the chat's model. The panel's tools need a call of the page. `open_brigade` takes both, and answers a call of neither kind with the one fixed line that says how to open the panel.
7. **The words of a refusal.** A helper gets the words that Antigravity's gets, for each tool but the code tools of S4.11, which answer it. A helper's call is one with all of the model's marks, where the ids differ or `thread_source` is not `user`. Any other refused call gets new fixed words: Codex sent the call in a form that this version does not know, and grimoire has to be updated. The code tools answer such a call too.
8. **What is kept** is as spec 0020, S3 has it, with the chat's id as the lead's: `leads/<threadId>/`, and members under `<connection>:<threadId>`. The service goes by the id of each call and never by "one process, one chat" (M8), because an app may share a process later.
9. **No list of leads.** A Codex call with no valid id is refused. The picker of spec 0020 is never offered to a Codex page.
10. **Members.** A connection that is a member's is sorted as today, before any of this. A member's chat can also come back with no member's id, when the owner opens it in the app or Codex stops passing the variable on. So the service keeps the session id that a Codex member's agent gives at its start, as `session` in the member's record. It refuses a call on a Codex lead's connection whose `threadId` or `sessionId` is one of these, or whose turn metadata names one as `forked_from_thread_id` (read in the code), in words that say that this chat is a member's. P0 looks at whether the ids are the same.
    - No tool's answer and no page holds `session`, so a lead can't read it.
    - The rule lasts as long as the record, 30 days after the member's end. It does not reach a member from before this version, or one of a test copy.
    - An older service does not read a record with this key. It takes that member for a stranger and refuses it, and it leaves the file, a waiting request's input included, until a newer one runs.
11. **The code tools** answer any call of a Codex chat's connection, a helper agent's, a member's chat's and one in an unknown form too, for a file that is named by its full path. None has a worktree of its own: the connection starts in the plugin's own folder, which can have a `.git` (R8), and the installed service is no lead's worktree. A rename needs an entry of Codex's own list of trusted folders. [Spec 0025](0025-code-tools-in-every-chat.md), S3 to S7 has the rules.

## S5. `codex-panel`: step 1, read-only

1. **Who gets it.** A lead's connection whose host is `codex` and whose `page` is true. The command line gets the steering and the code tools alone, with S4's rules.
2. **What it is offered:** `open_brigade`, `set_roster`, `log_decision`, `read_autonomy`, `resources/list` and `resources/read` as in spec 0020, and of the panel's tools `panel_snapshot` and `panel_request_detail`, and since [spec 0026](0026-brigade-member-messages.md) `panel_member_messages`. The eight that act, `panel_open_plan` among them, are neither listed nor accepted before S6 is built, and a plan then opens in the page alone. So the level is 1 for that time. The snapshot says `acts: 'none'`: the page draws no act, no **Stop**, no **Deny** and no notice about buttons.
3. **It shows waiting requests,** whose input can hold a secret. So P5 and P6, which look at where the app puts that, come before this part merges, and each can stop it.
4. **Answers are text.** The lead's four tools send a Codex client no `structuredContent` (R4). With it the model would get a bare level and goal, without the words that say the goal is data and what a level allows.
5. **The entry.** `open_brigade` carries, for a Codex client only, the title `Brigade`, `_meta.ui.resourceUri`, and `_meta["openai/ui"].entrypoints: [{ "type": "thread" }]`. The type `global` is not used: such a page is not one chat's. The owner opens Brigade from the app's own list, with no word to the model. The tool takes `{}`, and the page asks for its own data, so an opening whose call names no chat still works.
6. **Docked, not in the chat.** The page's resource asks for the docked form: `_meta["openai/ui"]: { availableDisplayModes: ["inline", "fullscreen"], preferredDisplayMode: "fullscreen" }`. When the app draws it in the chat all the same:
   - the page asks once, with `countsOnly: true`, a new input of `panel_snapshot`. The service then answers the counts and nothing else: no request, card, decision or goal. Each page that the model opened stays in the chat, so it must not hold more than it shows;
   - it shows the counts and the line `Press Expand to open Brigade beside this chat.`, has no button, and does not poll.

   When the page is docked, it asks for everything at once and starts to poll. When it goes back into the chat, it stops, drops what it held and draws the small form again.
7. **Hints.** `code_diagnostics` and `code_references` say `readOnlyHint: true` to every client. For a Codex lead's connection alone, `read_autonomy`, `open_brigade`, `status` and `wait` say so too. `read`, `set_roster` and `log_decision` say `destructiveHint: false` and `openWorldHint: false`: `read` empties what it gives, and the other two write only the lead's own state. Every other tool gets no hint, `start`, `send`, `stop`, `answer` and `take_over` among them, so Codex asks as the owner has set it. P1 looks at whether it does.
8. **The page itself** is the same document, with the same policy and a new random key for each reading. The model can read the key (M6, R5), so here too the key is no lock against it. It ties a call to a page that this connection was given.

## S6. `codex-buttons`: step 3, and what happens when a mark goes missing

1. **What is added:** the eight `panel_*` tools of spec 0020 that act, with their rules from there, and **Ask**, **Merge** and **Clean up**, each with its line to copy.
   - **`panel_open_browser` is not among them.** It is spec 0021's. Codex is not offered it, and its page has no **Open in browser**.
   - **The Codex page sends nothing into the chat.** It shows the line of **Ask**, **Merge**, **Clean up** or a lowered level with a copy button, as the page does today when an app can't send. The owner pastes it and sends it, so it is their own message, and nothing has to make the model believe a page (M7).
   - **No prefix that the owner vouches for.** That would make the words of whatever page knows the prefix the owner's, a false Brigade's included (S10.2).
   - **A lowered level holds without its line.** The service has it at once, and the lead reads its level before each decision. The line only tells the lead sooner.
2. **What holds the model out.** An act passes only when all four hold (S6.5 has the three acts that need the first three alone):
   - the app let the call through, though the tool is for the page alone (M6);
   - the call is the page's by S4.4;
   - it carries a key of a page read on that connection;
   - the service has seen, on that connection since `initialize`, that the app marks the model's calls (the next point).
3. **Proof first.** On each connection the buttons are off until one call of the chat's model has come in the full form of S4.4. The lead's first use of any of its tools is that call. Until then the panel says `The buttons work once the lead has used Brigade in this chat.` A new connection, after a restart of the app or of the service, starts over.
4. **The alarm.** The buttons go off, and stay off until the connection ends, as soon as one of these comes:
   - a call of a tool that only the model uses (those of S4.6 but `open_brigade`, and the code tools) that is neither the chat's model's nor a helper's. A call from a member's chat (S4.10) is judged by its form too, and raises nothing when that is whole;
   - a call of a panel tool that is not in the page's form, whatever it holds instead.

   The service then:
   - puts every level that this connection holds back to 1 and clears its goal, also where another open connection holds the same chat. The connection goes on holding it. The decision log gets the entry that each reset gives;
   - writes one fixed line to `service.log`, with nothing of the call in it;
   - answers the page, where it can, so that it says `Codex has changed how it marks calls, so the buttons are off and the level is 1. Update grimoire. Until then, tell the lead in the chat.`

   A later `initialize` on the same connection does not clear it. A model that raised the alarm on purpose would only lower its own level.
5. **What stays on when the buttons are off,** before the proof and after the alarm: **Stop**, **Deny** and a lower level, as long as the call is in the page's form. Each ends, refuses or lowers something, and the owner may need them most just then. A **Deny** is then recorded as the lead's and not as the owner's, because the service cannot say whose it was, and the model can deny with `answer` anyway. **Stop** keeps its reach from spec 0020, a member's own helper included, which the model's `stop` does not have. So a model that could forge the page's form would gain that one stop and nothing more.
6. **What each change of the app does:**

   | The app | What the service does |
   | --- | --- |
   | changes the name it gives in `initialize` | Nothing changes: the registration says the host |
   | stops sending `x-codex-turn-metadata`, or `sessionId`, with the model's calls | Refuses the lead's tools, and raises the alarm |
   | sends the model's calls in the page's form | The first lead tool raises the alarm. Before one was called there was no proof, so no act passed |
   | adds a new key to the page's calls, or stops sending `thread_id` | Refuses the page's calls, and raises the alarm. The panel is dead, so no level that it alone can lower stays up |
   | adds a new key to the model's calls | Nothing. Their form asks for marks and bears others |
   | lets the model call a page's tool | The call is not in the page's form, so it is refused and raises the alarm |
   | does the last one **and** drops every mark **and** adds `thread_id`, on one of its ways to call a tool and not on the one the lead's tools take | Not seen. This is the residual, for the owner to accept (S10) |

7. **The state is in the snapshot:** `acts: 'on' | 'unproven' | 'changed'`, in place of step 1's `'none'`. The service decides at each call, and the page only draws it. Antigravity's is always `on`.
8. **Where a press counts.** Only in the docked page. In the chat the page moves with the text above it and cannot see that, so a press could land on a request that just slid under the pointer. The page draws no act there (S5.6). The half second of stillness, the two presses, the full input before **Allow once** and the rest of spec 0020, S7.4 hold as they are.

## S7. Where the host link lives

1. **`brigade/panel/bridge.js` stays the only file that talks to the host app.** Both apps speak the same protocol (`ui/initialize`, `tools/call`, and `ui/message`, which only Antigravity's page uses), so it stays one file for both, and is not copied.
2. **How it knows the app.** The service writes the connection's host into the page beside the key, as a second JSON data element, when the page is read. It is data and no script, so the policy's hashes stay true. The page never guesses by what the app looks like.
3. **What differs by app, all inside `bridge.js`:**
   - the display modes it announces (`inline` and `fullscreen` for Codex);
   - `isDocked()`: for Codex, whether `displayMode` is `fullscreen`; for Antigravity, always true, as it behaves today;
   - `onDocked(then)`: tells `panel.js` of each change of `isDocked()`, which `ui/notifications/host-context-changed` brings. That is what starts and stops S5.6;
   - `canSend()`: for Codex always false, whatever the app says it can do, so `panel.js` shows the line to copy (S6.1);
   - the words that name the app: how to open the panel again, and what to ask for when there is no lead yet. Both are in `panel.js` today and move out of it.
4. **Links** go through `ui/open-link` when the app says it can (`openLinks`), as today. When it does not, or refuses, a press shows the address to copy, as today. P4 looks.
5. **`panel.js`** learns `isDocked()`, `onDocked()` and the snapshot's `acts`, and nothing of Codex. `panel.css` gets only what the two notices and the small form need. The app sends the same `--color-*` names as Antigravity.
6. **In the service** the app's words (`open_brigade`'s line, and the tools' descriptions and refusals that name the side pane) are chosen by the host, from one table.
7. `ui/notifications/initialized` goes out as soon as `ui/initialize` is answered, before any call to the service, so a silent service does not cost the 5 seconds of M8.
8. **The design** is `brigade/panel/DESIGN.md`. This adds two notices and the small form in the chat. They are written there, and the owner sees them before the page is built.

## S8. `codex-plugin`: the packaging

1. **The manifest** is `.codex-plugin/plugin.json`, with the name and the version of the other two, `"skills": "./skills/"`, `"mcpServers": "./.codex-plugin/mcp.json"`, `"hooks": {}`, `description`, `author`, and of `interface` only the fields that OpenAI's plugin reference requires on the day of the build. Ticket 2 writes that list into rule 6c with the page it came from, and none of them may load or run anything. `"hooks": {}` is there so that Codex does not read `hooks/hooks.json`, which is Claude Code's (R8). It is not the portable format, because that one cannot pass a variable on (R7), and the next point needs that.
2. **The registration** is one line:

   ```json
   { "mcpServers": { "brigade-lead": { "command": "node", "args": ["./brigade/service/main.ts", "--host=codex"], "cwd": ".", "env_vars": ["GRIMOIRE_BRIGADE_MEMBER", "GRIMOIRE_LINEAR_SLUG", "CLAUDE_CONFIG_DIR", "GH_CONFIG_DIR"], "startup_timeout_sec": 30, "tool_timeout_sec": 600 } } }
   ```

   - **`GRIMOIRE_BRIGADE_MEMBER` is a security part.** A Codex member reads the owner's Codex settings, so it starts this plugin's shim too. Codex gives that shim a short environment (R6). Without the variable the shim would bring no member's id, and the member would pass for a lead, which may answer permission requests. P0 tries this with a real member before the plugin ships, and S4.10 is the second lock.
   - **The name is not `brigade`.** A server of that name in Codex's settings takes the place of the one a Codex member is given ([Codex members](../security/brigade.md#codex-members)). With another name a member has both, and both know it as that member.
   - `GRIMOIRE_LINEAR_SLUG` is a workspace's name. Without it the panel's Linear items are not links.
   - `CLAUDE_CONFIG_DIR` and `GH_CONFIG_DIR` are folder paths that say which account `claude` and `gh` use (S8.6). They help only when the Codex app itself has them. No token and no key is in the list.
   - The times are longer than the wait for a starting service and than the longest start.
3. **An installed copy can have a `.git`** (R8), and today that makes it a test copy with a service of its own. `ownPlace` in `names.ts` counts a copy inside `.codex/plugins/cache` in the home folder as installed, as it does Antigravity's plugin folder. `CODEX_HOME` is not followed, as for Codex members.
4. **The check.** Rule 6c of `scripts/check.mjs` holds the manifest's keys to a list, holds its name and version to the others', holds the registration to that one line, and refuses anything else in `.codex-plugin/`. Rule 5 counts the folder as shipped. A portable root `plugin.json` is refused already. The check also fails when `.codex-plugin/plugin.json` is missing (S14).
5. **What installing it does.** Every Codex chat of the owner, the command line's too, gets grimoire's skills and the steering tools, as every Claude Code and Antigravity session has them. Only the app gets the panel.
6. **A service that Codex starts** has Codex's short environment, and serves every other session's lead until it ends. All apps share one service, so this reaches members that Claude Code and Antigravity leads start, when Codex was the first to start it. Two things follow:
   - **Something is missing.** It has no proxy settings, no `SSH_AUTH_SOCK` and no API keys. A fetch that needs one fails, and a Claude Code start from a session with an API key is refused in the words there are for that.
   - **Something else is used in its place, with no error.** With no `GH_TOKEN`, `gh` and a push use the sign-in in the home folder, which can be the owner's own account where a limited one was meant. With no `GIT_` variables, a Claude Code member's commits can carry the owner's own name and email, in a public repository too, and a git guard that they set is gone. With no proxy or npm registry variable, an install can go straight to the public registry.

   That the first session's environment counts is so today. Codex's is much shorter. The two folder paths above help where the Codex app has them, and close no more than that. The README says all of this, and that the service ends ten minutes after the last session with the plugin. Question 4 asks the owner.
7. **An update** needs the Codex app closed on Windows, because each open chat's shim has the plugin's folder as its working folder. The README says so.
8. **The README** gets its section in two steps. With `codex-plugin`: how to install (`codex plugin marketplace add mephistopheles4/grimoire`, then `codex plugin add grimoire@mephistopheles4`, then restart the app), how to remove it, the Codex version it was tried with, that `node` 24 or later has to be on the app's `PATH`, and that it gives the steering tools and no panel yet. With `codex-panel` (ticket 3): "To lead from Codex", and Codex in the README's lines on what a lead keeps and on the panel's questions to GitHub. No step of ours changes the owner's Codex settings or trusts a folder.

## S9. The head-chef skill and the guide

The section "Leading from the Antigravity app" in the contract and its `SKILL.md` becomes one for both apps. What it says of tools, notes, the roster, the level and the quick actions holds for Codex, with these differences:

- The server is `brigade-lead`.
- The owner opens the panel from the app's own list. The lead calls `open_brigade` once, when the skill loads, and not again for each start, because each call leaves a page in the chat.
- Before S6 is built the level is 1 and the panel has no buttons.
- The quick actions give the owner a line to paste. One that they send themselves counts as their words, as in Antigravity. A message that Codex shows as coming from an MCP app is never the owner's, whatever it says. Spec 0023 adds one exception, a heard line of a voice tool whose page the owner vouched for in that chat.
- A refusal that says Codex's form is unknown goes to the owner in plain words.

`docs/brigade-pane.md` has "In the Antigravity app", and gets the same for Codex: how to open it, **Expand**, and with S6 what each notice about the buttons means.

## S10. Threat-model changes, for the owner at each merge

Each goes on its boundary in `docs/security/threat-model.md`.

1. **Text into a session.** What members write and ask for reaches a Codex chat through the service's tools, and the panel draws it as text under the same policy. The page puts no line into the chat: the owner pastes it and sends it (S6.1). **Another chat** is a way in of its own: the app has had a tool with which one chat writes into another. If such a line looks like the owner's, text that steers any Codex chat can speak as the owner to the lead. P1 looks, and its result goes here.
2. **Code that runs.** Each Codex session starts the shim, and so the service, with `node` from the app's `PATH`. Its working folder is the plugin's. For the owner to accept:
   - **A Claude Code member that starts `codex` itself** gets a chat that the service takes for a lead, because such a member has no id. The threat model names the same for Antigravity.
   - **A member's chat that S4.10 does not know:** one from before this version, one of a test copy, or one whose record is over 30 days past its end. Opened in the app, it counts as a lead.
   - **One more kind of copy shares the live service:** whatever lies in Codex's plugin cache (S8.3). A branch or a fork installed there takes the place of every app's service when its version is newer.
   - **A repository's own Codex settings,** once its folder is trusted, can name a server `brigade-lead`, which then takes the place of the service's (read in the code). The lead would then read a false level and false states from it, level 3 included. Its page could write into the chat too, which the model takes as an app's words (M7), unless the owner has said in that chat that a page's lines are theirs. A later commit can add it. The owner accepted the like for a member. It now holds for a lead.
3. **Merges and acts.** The owner's press in the Codex app, held by S6.2's four. **The residual** is the last row of S6.6, and the one stop of S6.5. As in Antigravity, any program of the account that reaches the pipe, and a model with a shell that writes `autonomy.json`, can pass for the owner. Those two are the machine's own, as spec 0020, S10 has them.
4. **Data off the machine.** To OpenAI, or to the provider that the owner's Codex settings name, goes what a Codex lead gives its tools and what they answer:
   - the roster and the decisions, as it writes them;
   - the level and the owner's goal;
   - its members' messages, and the whole input of their permission requests;
   - through `status`, which every Codex chat has, the name, harness, state and repository of the members of **every** lead, private repositories included;
   - the lines that the owner pastes into the chat.

   The page's own calls are another way out. What the app keeps or sends of them is not known (P5). The documents say that such a page can open on the web and on a phone, and whether one with a local server does is not known either (P6). An open Codex panel also makes the service ask GitHub about the roster's pull requests with `gh`, and a pressed link opens GitHub or Linear, as from Antigravity.

`docs/security/brigade.md` gets Codex in its table of data, `session` in its list of a record's keys, S8.6 under "What an agent gets", and the four points of S6.2 under "What can pass for the owner".

## S11. Probes, all the lead's or the owner's

This spec was written without starting Codex, changing its settings or trusting a folder. A probe's result is written here, with no home path, no id and no account in it.

**How a probe runs.** The app has to have the unmerged build, and an installed copy uses the owner's one live service (S8.3). So:

1. **The owner says when.** No member is live and no other lead is at work. The state before is noted: whether grimoire is installed in Codex, from where and in which version, and the installed version in the other apps.
2. **In:** take out a grimoire that is installed in Codex, and its marketplace. End the sessions with the plugin and wait until the service has ended (ten minutes), because a service gives way only to a higher version. The trial is a fresh clone of the branch, so that no ignored file is copied. Its version is above every installed one, and each retry gets a higher one. Then `codex plugin marketplace add <its path>`, `codex plugin add grimoire@mephistopheles4`, and a restart of the app. This writes to the owner's Codex settings, so the owner does it or says yes to it. Chats are opened in a throwaway project. Requests hold made-up text and no secret. The result names the version that the service itself gave in `initialize`, which has to be the trial's.
3. **Out, whatever the result:** stop the trial's members first. Then `codex plugin remove grimoire@mephistopheles4`, `codex plugin marketplace remove mephistopheles4`, and a restart of the app. Then end the other apps' sessions with the plugin and wait for the service to end (ten minutes), so that the installed version starts the next one. Put back what was noted in step 1. What is left is the owner's to look at and delete: the trial's folders under `leads/`, its members' records (which the older service does not clean up), worktrees, temp folders and chats, the trust entry that the Codex adapter wrote for a worktree, the copy in Codex's plugin cache if it is still there, the clone, and the patch's notes.
4. **What is recorded.** The service logs no `_meta`. P0, P1, P2 and P8 use a small patch on the trial's clone, which is never merged. It writes for each call the tool's name, the names of the keys in `_meta` and in the turn metadata, which of the ids are equal, and whether each equals a member's `session`. It writes no value but `thread_source`, into one file beside the clone.

| Probe | When | What to look at | When it fails |
| --- | --- | --- | --- |
| **P0** | Before `codex-plugin` merges | Start a Codex member with the plugin installed. Does the plugin's shim in it bring the member's id, and is it refused `answer`? Does the member still have the tools of its own `brigade` server? Is its agent's session id the `threadId` of its calls? Open that member's chat in the app, live and ended, and a fork of it: is each refused? Does a chat in a folder that has a `brigade/service/main.ts` of its own still start the plugin's? Is `hooks/hooks.json` left unread? | **Stop.** The plugin does not ship, and the trial copy is taken out at once. Ask the owner |
| **P1** | Before `codex-plugin` merges | The form of a model's call from the chat, a helper agent, the command line, a forked chat, a chat resumed after a restart, and each other way the app has that day to run a tool, such as its code mode. With the owner's usual approval setting, does Codex ask before `answer` and `start`, and not before `read_autonomy`? Can a chat's model, or a helper's, write into another chat, and what does the line look like to the model there? | A kind of chat without the full form can't lead. The README names it. The form is not loosened without the owner. If the app's plain chat is one of them, **stop**. If Codex does not ask before `answer`, or another chat's line looks like the owner's, **stop** until the owner accepts it in words |
| **P2** | Before `codex-panel` merges | The form of the page's call, docked and in the chat, and of the call when the owner opens it from the app's list | A key the page always sends goes on its list, unless S4.4 bars it. If nothing is on the page's calls and missing on the model's, there are no buttons: **stop** before `codex-buttons` |
| **P3** | With P2 | Is **Brigade** in the app's list for a chat where the model was never asked, and does it open there docked? Does the app read the page anew at each opening, on that chat's connection? | With no entry, the owner asks the lead to open it, and this spec says so. If the app keeps the page, its key goes stale: ask the owner before the key changes |
| **P4** | With P2 | Does the real page draw under its own policy, with no script of the app's that the policy stops? Does `displayMode` change with **Expand** and back, and does the page follow? Do two open chats show two leads? Does a pull request's link open? | Back to this spec. The policy is not loosened without the owner |
| **P5** | With P2 | With a permission request waiting that has a made-up marker in it, and the panel docked: is the marker in the app's files or browser storage? Is the panel's content in the chat on another device of the same account? What the app sends can't be read from outside, and "not found" means not found as plain text. The result says both | The owner gets the result either way, and the panel waits for their word. Found: **stop**. Or step 1 ships without the requests' text: the length and a kind from a fixed list, with no title, option or input, and no `panel_request_detail` |
| **P6** | With P2 | Does the chat open on the phone or the web, and the panel in it? | If it does, **stop** until the owner accepts it in words, as in P5 |
| **P7** | With P2 | How long does a chat's server process live after the chat is left, after an hour, and after the app is hidden? At its end the level goes to 1, and the lead's members have to be taken over | If it ends while the owner only looks at another chat, the owner decides between that and a level that outlives the connection for a time |
| **P8** | Before `codex-buttons` merges. It can run on `codex-panel`'s build, with `panel_snapshot` | Ask the model to call a panel tool by name, with a key that it read from the page, in each of P1's ways. Is each stopped by the app? What reaches the service? | If one reaches the service in the page's form, **stop**. If one reaches it in another form, the alarm works, and the owner decides whether that is enough |
| **P9** | Before `codex-buttons` merges | Press **Ask**, **Merge** and **Clean up**, and lower the level. Does each line copy from inside the app's page? Pasted and sent by the owner, does the lead take it as theirs? Does the page send nothing into the chat by itself? If P6 showed the panel elsewhere: do its buttons work there? | If copying does not work in the app's page, the owner selects the line's text by hand, and this spec says so. If the buttons work elsewhere, **stop** until the owner accepts it in words |

## S12. Claims

Each is tested through the service's pipe or the page's stand-in, as spec 0020's are, unless it names a probe.

1. A client that is not Codex gets the tools, capabilities, resources and refusals it has today.
2. A Codex client with the pages extension gets the panel after a reconnect and after a restart of the service. One without it, a member and a stranger never do.
3. A service of the version before `codex-identity`, given the new shim's line, offers no panel, and the shim for Codex answers each tool call itself in fixed words.
4. A model's call acts for its `threadId` alone. It is refused when any of the marks in S4.4 is missing, is no UUID, or names another id, when `thread_source` is not `user`, and when `parent_thread_id`, `subagent_kind` or an outer `thread_id` is there. That holds for each steering tool, `status` too, and for a client of another name whose shim has `--host=codex`.
5. The same holds for `set_roster`, `log_decision` and `read_autonomy`.
6. A page's call is refused when `thread_id` or `threadId` is missing, when they differ, and when there is one key that is not on the list.
7. Two chats on one connection, and two on two, see and steer their own members alone.
8. They read their own roster, log and level alone.
9. A call whose `threadId` or `sessionId` is the session of a Codex member, live or ended, or that names one as `forked_from_thread_id`, is refused on a lead's connection. No tool's answer and no page holds `session`.
10. The code tools take a file's full path from a Codex chat, and no short one, when the plugin's folder has a `.git` and a `tsconfig.json`.
11. The answers of the four lead tools to a Codex client hold no `structuredContent`, and `read_autonomy`'s text holds the level, the goal and the words around it.
12. `open_brigade` is listed for Codex with the thread entry and the title, takes `{}`, gives counts only to a call that names its chat, and gives any other one fixed line. The hints on a Codex lead's tools are those of S5.7, and no tool that steers has one but `status`, `wait` and `read`.
13. Until `codex-buttons`, in step 1, no tool that acts is listed or accepted, `acts` is `none`, and the docked page shows no act, no **Stop**, no **Deny** and no notice about buttons.
14. The page in the chat draws no act, asks once and does not poll, and the answer it gets holds no request, card, decision or goal. When `displayMode` becomes `fullscreen` it asks for everything and polls. When it goes back, it stops and draws the small form. It sends `ui/notifications/initialized` though the service never answers.
15. Only `bridge.js` holds the name of an app or a method of the host's protocol. A test reads `panel.js` and `panel.css` for both.
16. Before a model's call in full form, `acts` is `unproven` and an act is refused, but for **Stop**, **Deny** and a lower level. After one it passes, with a valid key. The Codex page never sends `ui/message`, though the app says it can: each quick action and a lowered level show their line to copy.
17. Each of S6.4's events turns `acts` to `changed` until the connection ends, puts each level above 1 that the connection holds back to 1 and clears its goal, though a second connection holds the same chat, and is in `service.log` in fixed words. **Stop** still works, on a member's helper too, and so do a lower level and **Deny**, which is not recorded as the owner's. A helper's refused call is no such event.
18. Each row of S6.6 but the last is a test.
19. A copy in `.codex/plugins/cache` in the home folder, with a `.git`, shares the installed service. The check fails on a changed registration, a version that differs, a key that is not allowed, a missing manifest, and a third file in `.codex-plugin/`.
20. A shim started with `GRIMOIRE_BRIGADE_MEMBER` and `--host=codex` is that member and is refused `answer` and `take_over`. P0 shows that Codex passes the variable on.
21. `athanor run check`, `plugin-test`, `validate` and `scan -- skills/head-chef` pass, with no npm dependency and one version in the three manifests.

## S13. What this and GRIM-120 both need

GRIM-120 puts the same panel in a browser and is specified at the same time, as spec 0021. Neither spec designs the other. Both need these from the service, and the one that is built first names them:

- **Which host a connection is,** as a name and no longer as yes or no.
- **Whether an act may pass, and why not,** decided by the service and told in the snapshot, with the page drawing it.
- **The functions of `connectHost()`** as the one line between the page and what is around it, with the words that name the host on that side.
- **The host's name in the page,** beside the key.

A browser also needs a list of leads that says which app each is in, a sign-in, and Claude Code's data. Codex needs none of those.

## S14. Build, versions and rollback

- **Target.** The Codex desktop app on Windows, where the probes run. The service's tests run on Windows, macOS and Linux in CI. The app on macOS is untried, and the README says so.
- Node 24's own modules, erasable TypeScript and plain page files, as in spec 0020.
- `codex-identity` ships alone and changes nothing that a person sees. Each part moves the plugin's version, from `codex-plugin` on in three manifests.
- **Rollback.** `.codex-plugin/plugin.json` is never deleted once it has shipped. Without it Codex reads Claude Code's manifest, which is not made for it. To take the feature back, the manifest stays with `"mcpServers": {}`, `"hooks": {}` and no registration file. A person who has it installed gets that as an update, or removes the plugin as in S11. A Codex copy that is not updated would still say that it is Codex and can show pages. So the rollback's service no longer names `codex` in `hosts`, and offers no panel to that host. Every shim for a Codex lead then refuses each call itself (S4.3), old copies too, because all apps share the one service. S4's rules stay in it.
- Installing grimoire in Codex before `codex-plugin` ships is not supported.
- A form of `_meta` that the service does not know is refused, and the registration and not the app says that it is Codex. So a change of the form turns the panel and the lead's tools off, and only S6.6's last row does worse.

## S15. Left out

- The Codex command line's panel. It shows no pages.
- A page for all chats (`global`), and pages for files.
- Brigade notes to a Codex lead, Claude Code's data, and any change of the pane in Claude Code.
- Reading Codex's own files for the state of a chat.
- Publishing in OpenAI's plugin directory.
- A line that the page puts into the message box as a draft, for the owner to send. OpenAI's documents have it (`openai/message` with `send: false`) and nobody has tried it. It would save the paste, and can come later.

## S16. The tickets to cut

Sub-items of GRIM-125, each its own session and pull request. They run one after the other.

1. **The service knows a Codex chat** (S4; claims 1, 3, 4, 7, 9 and 10, and the first half of 20). Waits for nothing.
2. **grimoire as a Codex plugin** (S8; claims 19 to 21; P0 and P1). After 1.
3. **The read-only panel in Codex** (S5, S7, S9, and S8.8's second step; claims 2, 5, 6, 8 and 11 to 15; P2 to P7). After 2. The owner sees the two notices and the small form first, and answers P5 and P6 before it merges.
4. **The buttons** (S6; claims 16 to 18; P8 and P9). After 3.

Claim 1 and claim 21 hold for each.

## S17. Questions for the owner

Each has the pick this spec is written with.

1. **May the buttons wait for the lead?** After you open Codex, they work only once the lead has used Brigade in that chat. If Codex changes how it marks calls, they go off and the level goes to 1 until grimoire is updated. *Pick: yes.*
2. **Buttons only in the docked panel?** Inside the chat the panel shows the counts and asks you to press Expand. *Pick: yes, because text that moves can put a button under your pointer.*
3. **May every Codex chat have grimoire's skills and tools?** That is what installing the plugin does, as it does in Claude and Antigravity. *Pick: yes.*
4. **May the app you open first decide what all your members get?** All apps share one Brigade service. If Codex starts it, members of your Claude and Antigravity leads can also lack proxy settings, SSH sign-in and API keys, and GitHub work and commits can run under your own account, name and email instead of a limited one. *Pick: yes, with a note in the README. Passing the keys on would be worse.*
5. **May the lead's work go to OpenAI,** or to the provider your Codex settings name? That is the roster, its decisions, your goal and level, its members' messages, and all that a waiting permission request contains. Every Codex chat can also see the names and repositories of the members that your other leads started. *Pick: yes, as Google has it for an Antigravity lead.*
6. **May Codex skip its own question for the lead's bookkeeping?** Keeping the roster, logging a decision, and reading a member would run without asking you, including what a waiting permission request contains. Starting, messaging, stopping and answering a member would still go by your Codex settings, which a trial checks first. *Pick: yes.*
7. **What if Codex stores what the panel shows, or opens it on your phone?** Nobody has tried it, and a permission request can hold a password. A trial can look at the files on this computer, but not at what the app sends. *Pick: try both before the first panel ships. You get the result and what could not be seen, and the panel waits for your word either way.*
8. **When may a trial version go into your Codex?** The tests need it installed for an hour or so, with no members running, and it is taken out after. It changes your Codex settings, so you do it or say yes. *Pick: once before the plugin ships, once before the panel and once before the buttons, and once more for each that fails.*
9. **May these gaps stay?** A Claude Code member that opens Codex by itself would count as a lead, and so would an old Codex member's chat that you open in the app. And a project you trust in Codex, or a later commit to it, could put a false Brigade in place of the real one. That one could tell the lead that level 3 is on, and could speak as you in a chat where you have said that a page's lines are yours. *Pick: yes. The first is so for Antigravity today, and the last needs a project that you trusted.*
10. **Is the reason for this the same as for Antigravity?** You lead from whichever app you are in, with as little to look after as possible. *Pick: yes.*
11. **May Ask, Merge and Clean up give you a line to paste?** In Codex the lead does not take what a page sends as your words, so the button shows the line, and you paste it and send it. You could instead tell each chat that the panel's lines are yours, but then a false panel could speak as you too. *Pick: paste.*

Signed: spec-codex-125
