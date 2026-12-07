# Spec: a member runs Brigade's code tools without a prompt

Status: Draft, revision 1. In force when the owner merges it.

Request: GRIM-244. The owner's ask, as the item a session wrote for them gives it: allow Brigade's coding tools permanently on every harness (Claude Code, Antigravity, Codex), `install_language_server` included. The lead added: "The owner wants members on every harness able to use these tools without a prompt each time." The owner, relayed by the lead: "I think what we want is extra allows."

It changes [spec 0033](0033-brigade-permission-policy.md): S1's "Only the owner allows", S4.1 and S6. What it does not name stays as it is there.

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
- [S10. Out of scope](#s10-out-of-scope)

<!-- /toc -->

## S1. What it is for

**Objective.** A member calls the service's code tools and they run, on Claude Code, Antigravity and Codex, with no permission request to its lead or the owner. Today an Antigravity member's call is a request that the lead cannot allow, and that times out as a denial after 5 minutes (spec 0033, S4.5), so members cannot use the tools.

**Driver:** the owner's ask on GRIM-244, and spec 0017's: one user, so the lowest upkeep wins.

**Trade-offs.**

| Pull | Side taken | Why |
| -- | -- | -- |
| The owner's control of each allow against a member that uses the tools | The member uses the tools: a fixed allow for the eight tools of S3 | The owner's ask. The allow is fixed in the service's code, so no process, lead or member can widen it at run time, which was spec 0033's reason to leave rules out (S6 there) |
| Each harness's own allow list against the service's own rule | Each harness's own list where it works (Claude Code), the service's rule where it does not (Antigravity) | Antigravity's list does not reach these calls over ACP (M3) |
| Extra allows against a list of the service's own | Extra allows | The owner's words. No owner's or repository's list is written or replaced |

**Done when** a Claude Code member and an Antigravity member each call `code_diagnostics` and `code_rename` and both run with no request, while a lead-only tool and any other call ask as today.

## S2. What was measured

On 2026-12-06, Windows 11, `agy` 1.5.25, Codex 0.173.0 with the Codex ACP adapter 2.13.0, Claude Code on haiku. Each run had a stand-in MCP server named `brigade` with tools `code_rename`, `code_other` and `code_diagnostics` that say nothing of what they do, and was asked to call some of them once. The record is on GRIM-244.

| # | Finding |
| -- | -- |
| M1 | Claude Code, `claude -p --permission-mode default`, with `--settings` holding `denyInsteadOfPrompting` and `allow: ["mcp__brigade__code_rename"]`: `code_rename` ran and the other two were denied. With no `allow`, all three were denied |
| M2 | The same, with `--allowedTools mcp__brigade__code_other` added: `code_rename` and `code_other` ran, `code_diagnostics` was denied. A `--settings` allow adds to another source's, and replaces none |
| M3 | Antigravity over ACP asked for `mcp_brigade_code_diagnostics` in `auto`, `default` and `accept-edits` mode, though its log shows the session loaded the owner's own rule `mcp(brigade/code_diagnostics)`. In `auto` the request's `_meta.antigravity.autoReview` says `escalated`, trigger `default_fallback` |
| M4 | Antigravity's request carries the tool call's `name`, `mcp_brigade_<tool>`, beside `kind: other`, `title: "Run mcp_brigade_<tool>"` and `rawInput`; its options are `allow` (`allow_once`) and `deny` (`reject_once`) |
| M5 | `agy acp` refuses `--settings` (it prints its usage and exits); `agy --settings <json> acp` starts, and its allow did not reach the request (as M3) |
| M6 | Codex in `agent` mode, with the owner's Codex settings: the call to `code_rename` ran with no request to the client; Codex's own auto-review ("Guardian Review") passed it. An override of the reviewer through `CODEX_CONFIG` changed nothing |

Not measured: a Claude Code allow next to the owner's user or project settings files (a project file did not load in the untrusted probe folder; Claude Code's documentation says rules of every scope merge); a Codex request for one of the tools, since none came (P1); any of it on another system.

## S3. The tools

The member's code tools are the eight of [spec 0025](0025-code-tools-in-every-chat.md): `code_diagnostics`, `code_references`, `code_symbol`, `code_find`, `code_rename`, `code_fix`, `code_move` and `install_language_server`. One list in the code names them, and a test holds it equal to the names of the service's code tools, so a code tool added later is not allowed until this list takes it.

No steering tool (`start`, `send`, `read`, `wait`, `status`, `stop`, `answer`, `take_over`), panel tool or hidden tool is on it.

What each tool may do does not change: a member reads any checkout and writes its own worktree alone (spec 0025, S3.5). A Claude Code member is the caller whose launch folder lies in its worktree, and an ACP member the one whose shim carries its id, so neither is taken for a lead that may write elsewhere.

## S4. Claude Code members

The start's fixed settings (spec 0033, S3.1) gain `permissions.allow`, one rule a tool, `mcp__plugin_grimoire_brigade__<tool>`. They stay given as one argument, held by no file. Claude Code adds them to the rules of the owner's and the repository's settings (M2), and its allow rules decide before the permission hook (spec 0033, M5), so these calls never reach the hook. Every other call goes on to the hook as today.

## S5. Antigravity members

Antigravity's own allow list does not reach a member's calls (M3, M5), so the service answers. When an Antigravity member's permission request names, as the tool call's `name`, exactly `mcp_brigade_<tool>` for a tool of S3, the service answers it with its `allow_once` option at once. It shows to no lead, keeps no record, goes on no owner's list and starts no timer. A request with no `allow_once` option, any other `name`, or no `name` at all, goes on as spec 0033 says.

`brigade` is the name the service itself gives its server in `session/new`, and one constant holds it for both. The rule is in the Antigravity adapter alone.

## S6. Codex members and the agents the owner names

Unchanged. Codex runs the tools under its own auto-review (M6), and its four tools that read say so (`readOnlyHint`, spec 0025 M7), so Codex asks nobody for those. Should Codex still send a request for one, it goes to the lead as spec 0033 says (P1). An agent the owner named gets no rule: its request's fields are its own.

- **P1:** when a Codex member's request for a code tool first reaches the service, its fields are kept on GRIM-244, and a later change may add Codex to S5 by them.

## S7. Security and data

1. **The attacker** is the threat model's "Text into a session": a member turned by text it read. Before this change it needed a person's allow, on Antigravity, for each call of S3. Now it has them unasked:
   - **Reads:** a file of any checkout on the machine, through the four tools that read, as spec 0025 lets a member, with what they answer going to the member's provider (spec 0025's data legs). Before, an Antigravity member asked first. Claude Code members ran under the owner's permission mode, and Codex members under Codex's auto-review.
   - **Writes:** its own worktree alone (S3), as its own edits already may.
   - **`install_language_server`:** the latest TypeScript or Python language server from npm, into the service's own folder, which the code tools then run, with no version pinned (spec 0025, S5.10). The owner accepts it on GRIM-244.
2. **The rule is fixed.** It is in the service's code and the start's fixed settings. No tool, file or message changes it, so no lead, member or process can widen it. Every steering tool a member may call (spec 0017, S3.7) still asks as today.
3. **The name match.** Antigravity joins a server's name and a tool's with `_`, so another MCP server named, say, `brigade_code` with a tool `rename` reads as `mcp_brigade_code_rename`. Such a server comes only from the owner's Antigravity settings, the owner's plugins or a trusted repository's `.agents` folder, each of which already runs its own programs in the member (`docs/security/brigade.md`, "A repository's own hooks and servers"). No guard is added.
4. **Data.** Nothing new is kept. The allowed calls leave no record, which is what an allow rule leaves in Claude Code too.

## S8. Claims

1. A Claude Code member's start gives `--settings` whose `permissions.allow` holds exactly `mcp__plugin_grimoire_brigade__<tool>` for each tool of S3, beside the `denyInsteadOfPrompting` and the hook of spec 0033, unchanged.
2. The list of S3 equals the names of the service's code tools, and holds no steering, panel or hidden tool.
3. An Antigravity member's request named `mcp_brigade_<tool>`, for each tool of S3, is answered with its `allow_once` option within a second; the lead's `status` shows no request, and the member's record and the owner's list gain nothing.
4. An Antigravity member's request named `mcp_brigade_start`, `mcp_brigade_answer`, `mcp_other_code_rename`, `mcp_brigade_code_rename_extra`, or with no `name`, or with no `allow_once` option, is held for the lead as today.
5. A Codex member's and a named agent's request named `mcp_brigade_code_rename` is held for the lead as today.

## S9. For the owner

1. **The reads in S7.1:** a turned member reads any checkout on the machine with nobody asked, and what it reads goes to its provider. Accept (proposed), or allow the four tools only in the member's own worktree.
2. **The name match in S7.3:** accept with no guard (proposed), or have the service also refuse a start whose worktree's `.agents` config names a server that starts with `brigade_`.

## S10. Out of scope

- The owner's own sessions, and leads: their harness's own rules decide, as today.
- Antigravity's own allow rules over ACP (M3): Antigravity's to fix.
- Codex's request shape (P1).
