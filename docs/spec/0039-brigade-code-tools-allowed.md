# Spec: a member runs Brigade's code tools without a prompt

Status: Draft, revision 4: revision 3 with the owner's ruling on S9.2 (a member's call runs the project's TypeScript, as spec 0025 has it) and the lead's on the other proposed options (GRIM-244). In force when the owner merges it.

Request: GRIM-244. The owner's ask, as the item a session wrote for them gives it: allow Brigade's coding tools permanently on every harness (Claude Code, Antigravity, Codex), `install_language_server` included. The lead added: "The owner wants members on every harness able to use these tools without a prompt each time." The owner, relayed by the lead: "I think what we want is extra allows." None of these is the owner's own text, so S9 asks the owner each ruling this spec needs.

It changes [spec 0033](0033-brigade-permission-policy.md), S1's "Only the owner allows", S4.1 and S6. [Spec 0025](0025-code-tools-in-every-chat.md) holds as it is, S5.2 included (S3.3 here). What it does not name stays as it is there.

Route: the sensitive route the session picked (authorization: which tool calls run with nobody's allow), one ticket, with the security pair on this spec and on the diff.

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. What was measured](#s2-what-was-measured)
- [S3. The tools](#s3-the-tools)
- [S4. Claude Code members](#s4-claude-code-members)
- [S5. Antigravity members](#s5-antigravity-members)
- [S6. Codex members and the agents the owner names](#s6-codex-members-and-the-agents-the-owner-names)
- [S7. Security and data](#s7-security-and-data)
- [S8. Claims](#s8-claims)
- [S9. For the owner](#s9-for-the-owner)
- [S10. Rollout and rollback](#s10-rollout-and-rollback)
- [S11. Out of scope](#s11-out-of-scope)

<!-- /toc -->

## S1. What it is for

**Objective.** A member calls the service's code tools and they run, on Claude Code, Antigravity and Codex, with no permission request to its lead or the owner. Today an Antigravity member's call, and a Claude Code member's unless the owner's own settings allow it, is a request that the lead cannot allow and that times out as a denial after 5 minutes (spec 0033, S4.5). So members cannot use the tools.

**Driver:** the owner's ask on GRIM-244, and spec 0017's: one user, so the lowest upkeep wins.

**Trade-offs.**

| Pull | Side taken | Why |
| -- | -- | -- |
| The owner's control of each allow against a member that uses the tools | The member uses the tools: a fixed allow for the eight tools of S3 | The owner's ask. The allow is fixed in the service's code, so no process, lead or member can widen it at run time, which was spec 0033's reason to leave rules out (S6 there) |
| Each harness's own allow list against the service's own rule | Each harness's own list where it works (Claude Code), the service's rule where it does not (Antigravity) | Antigravity's list does not reach these calls over ACP (M3) |
| Extra allows against a list of the service's own | Extra allows | The owner's words. No owner's or repository's list is written or replaced |
| A member's answers from the project's own TypeScript against no program of the member's running unasked | The project's own TypeScript, as spec 0025 has it (S3.3) | The owner's ruling (S9.2): a guard would bring more friction than it saves, and an editor reads the project's settings and goes with them. It costs that one unasked call can run a program the member wrote, with the service's environment (S7.1) |
| Members of a test copy of the plugin using the tools unasked against no member taken for a lead | No allow for a test copy's members (S4) | A Claude Code member that a test copy starts reaches the installed service as a lead (S7.1), where S3.2 would not hold. It costs testing this change from a checkout: claim 9 runs on the installed plugin |

**Done when** a Claude Code member and an Antigravity member each call `code_diagnostics` and `code_rename` and both run with no request, while a steering tool and any other call ask as today (claim 9).

## S2. What was measured

On 2026-12-06, Windows 11, `agy` 1.5.25, Codex 0.173.0 with the Codex ACP adapter 2.13.0, Claude Code on haiku. Runs M1 to M6 had a stand-in MCP server named `brigade` with tools `code_rename`, `code_other` and `code_diagnostics` that say nothing of what they do, and each was asked to call some of them once. M7 used the installed plugin. The record is on GRIM-244.

| # | Finding |
| -- | -- |
| M1 | Claude Code, `claude -p --permission-mode default`, with `--settings` holding `denyInsteadOfPrompting` and `allow: ["mcp__brigade__code_rename"]`: `code_rename` ran and the other two were denied. With no `allow`, all three were denied |
| M2 | The same, with `--allowedTools mcp__brigade__code_other` added: `code_rename` and `code_other` ran, `code_diagnostics` was denied. A `--settings` allow adds to another source's, and replaces none |
| M3 | Antigravity over ACP asked for `mcp_brigade_code_diagnostics` in `auto`, `default` and `accept-edits` mode, though its log shows the session loaded the owner's own rule `mcp(brigade/code_diagnostics)`. In `auto` the request's `_meta.antigravity.autoReview` says `escalated`, trigger `default_fallback` |
| M4 | Antigravity's request carries, in its own `toolCall`, the call's `name`, `mcp_brigade_<tool>`, beside `kind: other`, `title: "Run mcp_brigade_<tool>"` and `rawInput`; its options are `allow` (`allow_once`) and `deny` (`reject_once`) |
| M5 | `agy acp` refuses `--settings` (it prints its usage and exits); `agy --settings <json> acp` starts, and its allow did not reach the request (as M3) |
| M6 | Codex in `agent` mode, with the owner's Codex settings: the call to `code_rename` ran with no request to the client; Codex's own auto-review ("Guardian Review") passed it. An override of the reviewer through `CODEX_CONFIG` changed nothing |
| M7 | Claude Code with the installed grimoire plugin, in this repository, `--permission-mode default`, `denyInsteadOfPrompting`: with `allow: ["mcp__plugin_grimoire_brigade__code_find"]` the live service's `code_find` ran; with none it was denied under that name |

Not measured: a Claude Code allow next to the owner's user or project settings files (a project file did not load in the untrusted probe folder; Claude Code's documentation says rules of every scope merge); a Codex request for one of the tools, since none came (P1); whether Antigravity reuses a tool call's id; any of it on another system.

## S3. The tools

1. **The list.** The member's code tools are the eight of spec 0025: `code_diagnostics`, `code_references`, `code_symbol`, `code_find`, `code_rename`, `code_fix`, `code_move` and `install_language_server`. One list in the code names them, and a test holds it equal to the names of the service's code tools, so a code tool added later is not allowed until this list takes it. No steering tool (`start`, `send`, `read`, `wait`, `status`, `stop`, `answer`, `take_over`), panel tool or hidden tool is on it.
2. **Where a member writes.** Unchanged: a member reads any checkout and writes its own worktree alone (spec 0025, S3.5, its claims 7 and 8). A Claude Code member is the caller whose launch folder lies in a worktree of the service's own records, and an ACP member the one whose shim carries its id, so neither is taken for a lead that may write elsewhere. A Claude Code member of a test copy's service is not in the installed service's records, so S4 gives it no allow.
3. **Which TypeScript answers a member.** Unchanged (spec 0025, S5.2): in a checkout Claude Code trusts, a Claude Code member's call runs the project's own TypeScript, as a Claude Code lead's does, and Claude Code's sandbox, where it is on, turns that off; any other member's call is answered by the service's TypeScript. The owner ruled it (S9.2). The answer says which TypeScript answered, as today.

## S4. Claude Code members

The start's fixed settings (spec 0033, S3.1) gain `permissions.allow`, one rule a tool, `mcp__plugin_grimoire_brigade__<tool>` (M7). They stay given as one argument, held by no file. Claude Code adds them to the rules of the owner's and the repository's settings (M2), and its allow rules decide before the permission hook (spec 0033, M5), so these calls never reach the hook. Every other call goes on to the hook as today.

A test copy's service gives no `permissions.allow`: its members' starts keep spec 0033's settings as they are. A test copy is the copy that `ownPlace` in `names.ts` already tells apart (a `.git` at the plugin's root, outside the folders where Antigravity and Codex install plugins), and one function there answers both. Such a member loads the installed plugin, so its calls reach the installed service, which has no record of it and takes it for a lead (the threat model's open issue). With no allow, its calls ask as today.

## S5. Antigravity members

Antigravity's own allow list does not reach a member's calls (M3, M5), so the service answers. The Antigravity adapter alone takes an option, `allowsCodeTools`, which no other adapter sets. With it, when a permission request's own `toolCall.name` is exactly `mcp_brigade_<tool>` for a tool of S3, the service answers it with its `allow_once` option at once. The name is read from the request alone, never from a tool call the agent told of before under the same id. The request shows to no lead, keeps no record, goes on no owner's list and starts no timer. A request with no `allow_once` option, any other `name`, or no `name` in its own `toolCall`, goes on as spec 0033 says.

`brigade` is the name the service itself gives its server in `session/new`, and one constant holds it for both.

## S6. Codex members and the agents the owner names

Unchanged. Codex runs the tools under its own auto-review (M6), and its four tools that read say so (`readOnlyHint`, spec 0025 M7), so Codex asks nobody for those. Should Codex still send a request for one, it goes to the lead as spec 0033 says, and times out as a denial when nobody answers (S9.5). An agent the owner named gets no rule: its request's fields are its own.

- **P1:** when a Codex member's request for a code tool first reaches the service, its fields are kept on GRIM-244, and a later change may give the Codex adapter the option of S5 by them.

## S7. Security and data

1. **The attacker** is the threat model's "Text into a session": a member turned by text it read. Before this change a Claude Code member's call of S3 went to the permission hook, and so to the lead and the owner, unless the owner's own settings allowed it; an Antigravity member's went to the lead and the owner each time; a Codex member's passed Codex's auto-review. Now Claude Code and Antigravity members have them unasked:
   - **Reads:** names, lines, types and documentation from any checkout on the machine, through the four tools that read, as spec 0025 lets a member, with the answers going to the member's provider (spec 0025's data legs), and through a project's settings that its own worktree holds, pieces of the files they name. A member's own read of a file outside its worktree still asks. S9.1.
   - **Writes:** its own worktree alone (S3.2), as its own edits already may. The check of a write's folders can race a folder swapped during it (the threat model's open issue); an Antigravity member can now retry that with nobody asked. Its own shell, which Antigravity's auto mode runs unasked, would gain it as much, so no guard is added. A Claude Code member needs its shell for the swap, which still asks.
   - **A program of the member's own.** A Claude Code member can write a TypeScript into its worktree's `node_modules`, or a plugin a `tsconfig.json` names, and have the service run it, outside the member's harness and any sandbox (there is none on Windows), with the service's environment and its secrets, by one unasked `code_diagnostics`. Before this change that call asked; the threat model's open issue says that where the tool is allowed for good, nothing asks, and this change allows it for good for every Claude Code member. The owner accepted it (S9.2). An Antigravity member's call runs the service's TypeScript, so it has no such path.
   - **A member taken for a lead.** A Claude Code member of a test copy's service is a lead in the installed service, so S3.2 would not hold for it: it could write any checkout Claude Code trusts, not its own worktree alone. S4 gives such a member no allow, so its calls ask as today (claim 10).
   - **`install_language_server`:** the latest TypeScript or Python language server from npm, into the service's own folder, which every later code call then runs, with the service's environment and its secrets, with no version pinned (spec 0025, S5.10). The registry, the proxy and the certificate checks are those of the environment of whichever session started the service, one on someone else's branch included. The member picks when. The install sends what npm sends: package names, the machine's address, npm's, Node's and the system's versions, a random id for the run, and the registry's login when one is set, which can reach a proxy in clear (the threat model's open issue). S9.3.
2. **The rule is fixed.** It is in the service's code and the start's fixed settings. No tool, file or message changes it, so no lead, member or process can widen it. Every steering tool a member may call (spec 0017, S3.7) still asks as today.
3. **The control it narrows.** The owner's press is no longer the only allow (spec 0033, S4.1): these eight tools have a fixed one. This change edits each place the threat model says otherwise (claim 8), and the `docs/security/brigade.md` rows on a member's permission requests and on Claude Code's permission rules. S9.4.
4. **The name match.** Antigravity joins a server's name and a tool's with `_`, so another MCP server named `brigade`, or `brigade_code` with a tool `rename`, reads as one of S3. In Claude Code, a project's server whose name comes out as `plugin_grimoire_brigade` would match S4's rules. Such a server comes only from the owner's settings or plugins, or from a repository the owner trusts, whose servers already run their own programs in the member (`docs/security/brigade.md`, "A repository's own hooks and servers"). No guard is added.
5. **Data.** Nothing new is kept. The allowed calls leave no record of the service's, as an allow rule leaves none in Claude Code; the harness's own transcript holds each call. Their inputs no longer reach the lead's transcript or the owner's list, as a request's did.

## S8. Claims

1. A Claude Code member's start gives `--settings` whose `permissions.allow` holds exactly `mcp__plugin_grimoire_brigade__<tool>` for each tool of S3, beside the `denyInsteadOfPrompting` and the hook of spec 0033, unchanged.
2. The list of S3 equals the names of the service's code tools, and holds no steering, panel or hidden tool.
3. An Antigravity member's request whose own `toolCall.name` is `mcp_brigade_<tool>`, for each tool of S3, is answered with its `allow_once` option within a second; the lead's `status` shows no request, and the member's record and the owner's list gain nothing.
4. An Antigravity member's request is held for the lead as today when its `toolCall.name` is `mcp_brigade_start`, `mcp_brigade_answer`, `mcp_other_code_rename` or `mcp_brigade_code_rename_extra`; when it has no `name` though a tool call the agent told of before under the same id had `mcp_brigade_code_rename`; or when it has no `allow_once` option.
5. A Codex member's and a named agent's request named `mcp_brigade_code_rename` is held for the lead as today.
6. Withdrawn in revision 4: the owner kept spec 0025's rule (S9.2), whose own claims hold it.
7. Spec 0025's claims 7 and 8 still hold: a member's `code_rename`, `code_fix` and `code_move` on a file of another checkout are refused.
8. Each place of the threat model that S7.3 narrows names this allow: R5's "only the owner's press in an in-app panel allows"; and, in the open issues on the Brigade service, "no tool call allows a member's permission request", the line on a project's own TypeScript "where the owner allowed the tool for good", which now holds for every Claude Code member's call, and "can ask for an install, and the service asks nobody". The `brigade.md` rows of S7.3 name it too.
9. Live, on GRIM-244, on the installed plugin: a Claude Code member and an Antigravity member started by the service each call `code_diagnostics` and `code_rename` in their worktrees with no request to the lead; each one's `start` call to the service still asks, and so does one call outside S3 (a read of a file outside its worktree, by the harness's own read tool).
10. A Claude Code member's start from a test copy's service gives `--settings` with no `permissions.allow`, as spec 0033 has it; from an installed copy's, with claim 1's.

## S9. For the owner

Each item has a proposed option, which the build takes. Items 3 and 4 need the owner's own words before the merge, and silence is no yes: without item 3's, `install_language_server` leaves the list of S3 and a member's install asks as today; without item 4's, the change does not merge. The owner ruled item 2. The lead ruled that items 1 and 5 to 8 take their proposed option (its decision 651); the owner may still rule otherwise before the merge.

1. **Reads of any checkout, unasked** (S7.1): accept (proposed), or allow the four tools that read only for a file of the member's own worktree. That alternative still lets a project's settings in the member's worktree lead the language server to files elsewhere, and pieces of them reach an answer; only the first option is offered for that route.
2. **Which TypeScript answers a member** (S3.3, S7.1): ruled by the owner, by voice, relayed by the lead (its decision 653): spec 0025's rule stays, so a Claude Code member's call runs the project's TypeScript in a checkout Claude Code trusts, and the owner accepts that one unasked call can run a program the member wrote, with the service's secrets. The owner's words: "This will create more friction than anything. Do you think any other standard tool actually does this? Usually they just read the ts config and go with it." Then, to the lead's say-back: "I agree. Go ahead."
3. **`install_language_server`, unasked** (S7.1): confirm it as yours, with its sends to npm, its login that can reach a proxy in clear, and the installed server running with the service's secrets from the registry the starting session's environment names (proposed); or leave it off the list so a member's install asks as today.
4. **The owner's press is no longer the only allow** (S7.3), for these eight tools: accept (proposed).
5. **Codex** (S6): accept that a Codex member may still be asked, if Codex's auto-review sends a request, until P1 is done (proposed).
6. **The name match** (S7.4): accept with no guard (proposed), or have the service refuse a start whose worktree's `.agents` config names a server that is or starts with `brigade`.
7. **No allow for a test copy's members** (S4, S7.1): take it (proposed), or give them the allow and accept that such a member, a lead in the installed service, can write any checkout Claude Code trusts, unasked.
8. **No record of the allowed calls** (S7.5): accept (proposed), or have the service keep a count per member, with no content.

## S10. Rollout and rollback

- **Rollout.** Claude Code members started after the service runs this version get the allow; one already running keeps its start's settings until it is started again. Antigravity members get it at the service's restart, which ends them (spec 0017, S3.12).
- **Stop** the rollout, and roll back, if any call outside S3 runs unasked on a member, or a member's write lands outside its own worktree.
- **Rollback:** first stop every Claude Code member started under this version, since each keeps the allow until it ends, and the revert alone would leave it allowed. Then revert the change's commit. Members started after the service restarts ask again, as spec 0033 says, and the threat model's lines go back with it.

## S11. Out of scope

- The owner's own sessions, and leads: their harness's own rules decide, as today.
- Antigravity's own allow rules over ACP (M3): Antigravity's to fix.
- Codex's request shape (P1).
- A record of the allowed calls: none, as an allow rule keeps none (S7.5, S9.8).
