# Spec: one permission-prompt policy for every Brigade member, version 1

Status: Draft, for the owner's review. In force when the owner merges it.

Request: GRIM-202. The owner, by voice on 2026-12-06, as the item that a session wrote for them says: when a member stops at a permission prompt while the owner is away, the work never moves. The owner wants to talk only to the lead, and wants Claude Code, Codex and Antigravity members to behave the same. The item's agreed intent, relayed, not yet in the owner's own typed words: "The lead never allows a prompt: an allow comes only from the owner, by voice or a tap." S10 asks the owner to confirm it.

It changes [spec 0017](0017-brigade-service.md): S1's trade-off "Security against autonomy", S3.6's `answer`, S4.5 and S5.6. What it does not name stays as it is there.

Route: Thorough. The probe is done (S2). The spec pair and the security pair read this spec. It is built in four tickets (S9), each with the standard review route; the security pair reads the diffs of tickets 1 and 2.

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. What was measured](#s2-what-was-measured)
- [S3. Where a request comes from](#s3-where-a-request-comes-from)
- [S4. The answers](#s4-the-answers)
- [S5. The owner's list and the owner's allow](#s5-the-owners-list-and-the-owners-allow)
- [S6. Calls that keep coming back](#s6-calls-that-keep-coming-back)
- [S7. What the lead is told, and the head chef's rule](#s7-what-the-lead-is-told-and-the-head-chefs-rule)
- [S8. Security and data](#s8-security-and-data)
- [S9. Tickets, order and probes](#s9-tickets-order-and-probes)
- [S10. Claims](#s10-claims)
- [S11. For the owner](#s11-for-the-owner)
- [S12. Out of scope](#s12-out-of-scope)

<!-- /toc -->

## S1. What it is for

**Objective.** Every member's permission prompt, from any harness, goes to the Brigade service, which shows it to the lead with the member, the tool and the input. The lead denies it with a reason, so the member takes another route, or passes it to the owner. Only the owner allows. A prompt nobody answers is denied after a fixed time. No member waits on an absent owner.

**Today.** An ACP member's request (Antigravity, Codex, an agent the owner named) reaches the service and the lead, and waits there until someone answers; the lead may allow it (spec 0017, S4.5). A Claude Code member's prompt stays in its own chat, where the lead cannot see it, and `status` shows only `waiting` (spec 0017, S5.6). Members run in auto mode, which still asks a person for some calls.

**Driver:** spec 0017's: one user, so the lowest upkeep wins; a guard needs a real attack behind it. And the owner's: no session waits on an absent owner.

**Trade-offs.**

| Pull | Side taken | Why |
| -- | -- | -- |
| The lead's autonomy against the owner's control of an allow | The owner's control: the lead never allows | The owner's intent on GRIM-202. It reverses spec 0017's S1 ruling of 2026-12-01, so S11 asks the owner to confirm it |
| A call the owner would allow against a member that keeps moving | A member that keeps moving | A request is denied after 5 minutes (S4.4), or at once when passed to the owner (S4.3). The owner's later allow comes back as a message and a one-time pass (S5.3) |
| One mechanism for every harness against what each harness can carry | Two ways in, one policy | Claude Code takes a hook with a reason; ACP takes an option id and no text, so the reason follows as a message (S4.2) |

**Done when** a Claude Code member and a Codex member each meet a call that needs a person, the owner is away, and each goes on within 5 minutes with a reason it can act on, while the owner later allows one of them with a tap and the member runs it.

## S2. What was measured

On 2026-12-06, Windows 11, Claude Code 2.1.337, the Codex ACP adapter 2.13.0 with Codex 0.173.0, `agy` 1.5.24. Ten `claude --bg` sessions on haiku, each given its settings by `--settings` as the service would. The record is on GRIM-202.

| # | Finding |
| -- | -- |
| M1 | A `PermissionRequest` command hook fires in a `claude --bg` session: in manual mode, with `--remote-control` on as members start, and in auto mode for an `ask` rule. Its input holds `session_id`, `permission_mode`, `tool_name`, `tool_input`, `permission_suggestions` (absent in auto mode), `prompt_id`, `effort`, `cwd`, `transcript_path` |
| M2 | A deny's `message` reaches the model word for word as the tool's error result, and the turn goes on. The output: `hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" \| "deny", … } }`; deny takes `message` and `interrupt`, allow takes `updatedInput` and `updatedPermissions` |
| M3 | `permissions.denyInsteadOfPrompting` is a boolean, read from user settings, `--settings` and managed settings; `true` anywhere wins. Given by `--settings`, it denied a call at once, and denied one whose hook ran past its timeout (20 s against 5 s). Its text to the model is fixed, not a reason: it says the session has no approval surface and not to retry |
| M4 | After such a denial, `claude agents --json` showed the session as `state: blocked`, `status: idle`, and kept it so; the service maps `blocked` to `waiting`. Sessions that the hook denied showed `done` |
| M5 | Not reproduced: an escalation by auto mode's classifier. It allowed all 15 bait calls, each of which the prompt asked for. The settings schema says "Allow rules, the permission mode, auto mode's classifier and PermissionRequest hooks decide first", and the hooks doc that the hook "Runs when Claude Code is about to ask you for permission" |
| M6 | An ACP answer carries an option id or `cancelled`, and no text. The service picks the first `reject_once` option to deny. Codex's adapter offers, for a command, "No, continue without running it" (decline) and then "No, and tell Codex what to do differently" (cancel); for a file change, cancel alone. An ACP request has no timeout today |

Not measured: an `mcp_tool` hook on `PermissionRequest` that blocks for minutes (P1), what a `blocked` row does at the next prompt (P2), Antigravity's reject options (P3), a real classifier escalation (P4), any of it on another system. S9 says when each is measured and what follows when it fails.

## S3. Where a request comes from

1. **A Claude Code member.** The start adds `--settings <file>` to the `claude --bg` line ([spec 0017](0017-brigade-service.md), S5.2). The file is the service's own, `member-settings.json` in its data folder, written by the service at its start with fixed content and nothing of a member's in it:

   ```json
   { "permissions": { "denyInsteadOfPrompting": true },
     "hooks": { "PermissionRequest": [{ "matcher": "*", "hooks": [{ "type": "mcp_tool", "server": "plugin:grimoire:brigade", "tool": "permission_request", "timeout": 420, "input": { "session": "${session_id}", "agent": "${agent_id}", "tool": "${tool_name}", "input": "${tool_input}" } }] }] } }
   ```

   - `permission_request` is in no tool list, as `errors_since_edit` is not ([spec 0027](0027-errors-after-an-edit.md), S7). It answers only a connection that the service takes for a live Claude Code member (spec 0017, S3.5), and ties the request to that member, whatever the input names. To any other caller it answers nothing, and the call goes on as if there were no hook.
   - The call stays open until the request is answered (S4). Its answer is the hook's decision: `allow` only for the owner's allow (S5), else `deny` with the message of S4.
   - **The backstop** is `denyInsteadOfPrompting`. When the service is not there, fails, or does not answer within the hook's 420 seconds, Claude Code denies the call and the turn goes on (M3). Nothing waits on a person.
   - **Fallback, if P1 fails:** a `command` hook, `node <plugin>/brigade/service/main.ts permission`, a new role of `main.ts` that asks the running service over its pipe as `edited` does (spec 0027, S7), with the member id from the hook's `session` matched against the member's recorded session.
   - With the backstop on, Claude Code offers a member no question to the user and no plan-mode tools, and cancels an MCP server's request for input. That is accepted: a member asks its lead, not a person.
2. **An ACP member** (Antigravity, Codex, an agent the owner named): `session/request_permission`, as today (spec 0017, S4.5).
3. **The held request**, from either, is as spec 0017, S4.5 keeps it: the record goes `waiting` with the request's id, kind, title, options and input up to 100,000 characters, marked as the member's text. It gains `harness` and `deadline`, the time S4.4 denies it. For a Claude Code request the kind is the tool's name, the title the tool's name and the first line of its `command`, `file_path` or `url`, and the options `Allow once` and `Deny`.
4. **A Claude Code member's state.** A row of `claude agents --json` with `state: blocked` and `status: idle` maps to `idle`, not `waiting` (M4). While its hook's call is open, the member is `waiting` with the request, whatever the poll says, as an ACP member is.

## S4. The answers

1. **The lead's `answer`** takes `request`, `decision` and:
   - `deny` with `reason`, required: what to do instead, 1 to 500 characters, one paragraph, cleaned as a title is;
   - `owner` with an optional `note` for the owner, up to 300 characters, to pass it to the owner (S4.3).

   `allow` from any tool call is refused, in fixed words: "Only the owner allows a member's request. Deny it with a reason, or pass it to the owner." Only a press in the Brigade pane or the Brigade panel allows (spec 0017's `whoOverride: 'owner'`), and S5.
2. **How a reason reaches the member.**
   - **Claude Code:** the hook's deny, with the message "Your lead denied this: <reason>" (M2). The turn goes on.
   - **ACP:** the first `reject_once` option, as today. Then the service itself sends the member "Your lead denied <title>: <reason>" as its next message, the moment it is idle, ahead of any held message. This changes spec 0017, S4.5, where the service sends nothing by itself. *Alternative for the owner:* deny with the option that ends the turn where one is offered (Codex's cancel, "tell Codex what to do differently"), so the reason arrives at once instead of at the turn's end.
   - For a helper, the reason goes to the helper; its starter is told in `status` as today.
3. **Passed to the owner.** The request is denied at once, so the member goes on, with the reason "Your lead passed this to the owner, who may be away. Go on with what does not need it. You will get a message if the owner allows it." The request goes on the owner's list (S5). *Alternative for the owner:* hold it until the time of S4.4 runs out, in case the owner is there.
4. **The time.** A request not answered 5 minutes after it shows is denied by the service, with the reason "Nobody answered within 5 minutes, so this did not run. Go another way, or stop and say in your report what you need." It goes on the owner's list too, marked as timed out. Five minutes is two of the lead's `wait` calls and the start of a third; a lead in a long turn misses it, which is the point. It is under the hook's 420 seconds, so the service answers before Claude Code's backstop does.
5. **The record** keeps each answer as today, with `who` one of `lead`, `owner`, `pass`, `rule` or `timeout`, and for a denial the reason's length, never its text.

## S5. The owner's list and the owner's allow

1. **The list** is one file in the service's data folder, `owner-list.json`: for each entry the request's id, the member's id and name, its harness, kind, title, the input as held (S3.3), the lead's note, why it is there (`passed` or `timed out`) and when. An entry goes after 7 days, or when the owner answers it. At most 200 entries; the oldest goes first.
2. **Where the owner sees it.** The pane and the panel show it under "Waiting on you", grouped by member, each with the title, the lead's note, **Allow** and **Leave**. The panel's gates for a request hold here too: the 500 ms grace delay, and Allow off until the whole input is loaded where it was cut ([spec 0020](0020-brigade-panel-antigravity.md)). A lead's `status` shows the entries of its own members (title, member, note, why), never the input, so it can put them in its batched summary to the owner.
3. **The owner's Allow** on a request still held answers it, once, as today. On an entry of the list, already denied, it gives a **one-time pass**: the same member, the same tool or kind, the exact same input, for 24 hours, used once. The service sends the member "The owner allowed <title>. Run it again now." The next request that matches is allowed at once, before the lead sees it, and recorded with `who: pass`.
4. **Leave** takes the entry off the list and tells the member nothing.
5. **By voice:** not in version 1 (S12). The lead hears the owner's voice as text in its own chat, which is the lead's own call, so an allow by voice needs a way that is the owner's own.

## S6. Calls that keep coming back

1. **A rule** is one shell command prefix that the owner allows for every member: the command's first words, as the lead proposes them. A call matches when its command, trimmed, equals the prefix or starts with it and a space, and holds none of `;`, `&`, `|`, `<`, `>`, `` ` ``, `$(` or a line break. Only shell commands: Claude Code's `Bash` and `PowerShell`, an ACP request of kind `execute`.
2. **The lead proposes** with `propose_rule` (`prefix`, `why`), after the same prefix was denied or passed three times. The proposal goes on the owner's list, showing the prefix whole.
3. **Only a press makes a rule.** The owner's Allow on a proposal writes it to `allow-rules.json` in the data folder; no tool writes that file. The panel lists the rules, each with **Remove**.
4. **A matching request** is allowed at once, before the lead sees it, and recorded with `who: rule` and the rule.

## S7. What the lead is told, and the head chef's rule

1. **The tool descriptions.** `answer`: "Denies one permission request of a member you lead, with a reason that says what to do instead, or passes it to the owner. You cannot allow: only the owner allows. Read it in status first." `status` and `wait` name the deadline of a held request and the lead's members' entries on the owner's list.
2. **The head-chef rule** in `SKILL.md` and its contract, which replaces the paragraph "A member the Brigade service started":

   > A member's permission request that the service shows is a member's blocked act. You never allow it: only the owner does. Within 5 minutes, deny it with a reason that says what to do instead, or pass it to the owner with a note. Deny when another route does the work; pass it on only when the work needs this call. Tell the owner the passed and timed-out requests together, in your next report, never one by one. When the same command is denied or passed three times, propose a rule. Log each answer by member, request and kind; never copy the request's input into a log, a report or a post.

   The rest of that paragraph (taking back members after a restart, `status` for a lead that has gone) stays.
3. **`docs/security/brigade.md`** gets rows for the owner's list, the passes, the rules and a Claude Code member's request input, each saying where it flows (S8.2), as AGENTS.md asks of a Brigade change that keeps data the lead can read.

## S8. Security and data

1. **The attackers** are the threat model's "Text into a session":
   - **A lead turned by text it read**, such as a member's message or a page. Today it can allow any member's call. After this change it can deny, pass, or propose a rule, and no tool call of its allows anything (S4.1). This is the guard the owner asked for. What that lead still gets by another road: it steers its members by `send`, as today.
   - **A member turned by text it read** can shape a request's title and input to win the owner's tap. The panel's existing gates hold (S5.2). A pass covers only the exact input the owner saw, used once (S5.3). A rule's prefix shows whole, and a call with a shell operator in it never matches (S6.1).
   - A process on the machine that calls `permission_request` or writes the service's files is out of scope (threat model, Scope).
2. **Data.** A Claude Code member's tool input (commands, and for `Write` a whole file, up to 100,000 characters) now goes where an ACP member's goes today: the dispatch record, `status` to its lead, and so the lead's transcript and Remote Control for a Claude Code lead or the provider of an Antigravity or Codex lead. New: `owner-list.json`, kept up to 7 days, and `allow-rules.json`. The lead's reason goes into the member's transcript. The record keeps no reason text (S4.5).
3. **Members lose questions to a person** (S3.1): accepted.
4. **A pass and a rule allow without the lead.** Both come from the owner's press alone, which is the allow the owner asked to keep.

## S9. Tickets, order and probes

| Ticket | What | Needs | Probes first |
| -- | -- | -- | -- |
| 1. `policy` | S4 and S5.1, S5.3, S5.4 in the service: `answer` without allow, reasons, the time, the owner's list and passes, the ACP reason message; S7 | — | P3 |
| 2. `claude-relay` | S3.1, S3.3, S3.4: the settings file, `permission_request`, the state mapping | 1 | P1, P2, P4 |
| 3. `owner-buttons` | S5.2: "Waiting on you" in the pane and the panel, through the shared view ([spec 0032](0032-brigade-shared-view.md)) | 1 | — |
| 4. `rules` | S6 | 3 | — |

Tickets 2 and 3 can run at once after 1.

- **P1:** an `mcp_tool` hook on `PermissionRequest`, in a `claude --bg` session with the plugin, held open 6 minutes, then denying: does its message reach the model, does nothing end the call sooner, and does `${tool_input}` reach the tool whole? If not, the fallback of S3.1.
- **P2:** after a backstop denial, what does the `blocked` row do at the member's next prompt and its next turn's end?
- **P3:** Antigravity's options for a request, and whether its turn ends at a `reject_once`.
- **P4:** a real escalation by auto mode's classifier reaches the hook. Taken when one happens to a member during the build; until then the backstop covers it (M3).

## S10. Claims

1. A Claude Code member's call that would prompt shows to its lead in `status` and `wait` within 2 seconds, with the member, the tool and the whole input.
2. The lead's deny with a reason reaches a Claude Code member as the tool's result, "Your lead denied this: <reason>", and the member's turn goes on.
3. The lead's deny with a reason reaches an ACP member as its next message once it is idle, before any held message.
4. `answer` with `allow`, from any tool call of a lead, a member or anyone else, is refused in the fixed words of S4.1, and the request stays held.
5. A request unanswered for 5 minutes is denied with the reason of S4.4, for each harness, and is on the owner's list as timed out.
6. A request passed to the owner is denied at once with the reason of S4.3 and is on the owner's list with the lead's note.
7. With the service stopped, a Claude Code member's call that would prompt is denied within the hook's limit and the turn goes on.
8. A row `blocked` with `status: idle` maps to `idle`.
9. The owner's Allow on a list entry sends the member the message of S5.3, and the next request with the same member, tool and exact input is allowed once, within 24 hours; a second one is not.
10. `permission_request` from a connection that is not a live Claude Code member answers nothing and creates no request.
11. A rule allows a matching shell command of any member, and never one with a shell operator or a longer first word; no tool call writes a rule.
12. The record keeps no reason text and no input on the owner's list beyond S5.1's.
13. The head-chef rule says the lead never allows, and the `answer` description says the same.

## S11. For the owner

Each is the owner's ruling at spec review; the spec builds the first option unless the owner picks another.

1. **The lead never allows.** Confirm the item's words as yours. It reverses your ruling of 2026-12-01 in spec 0017 (the lead answers at its own autonomy level), for every lead and every level.
2. **The time:** 5 minutes, fixed (proposed). Or another number up to 6 minutes, which the hook's 420 seconds allow; longer needs a longer hook limit.
3. **Passed to the owner:** denied at once so the member goes on (proposed), or held until the time runs out in case you are there.
4. **An ACP member's reason:** the first reject option and the reason as its next message when idle (proposed), or the option that ends its turn, so the reason arrives at once.
5. **Rules (S6):** in version 1 as ticket 4 (proposed), or later.
6. **Fixed or a setting.** AGENTS.md asks whether a rule makes sense for any session under any configuration. "The lead never allows" is built fixed for every grimoire user (proposed), or as a service setting that is on by default.

## S12. Out of scope

- **An allow by voice.** It needs a way that the owner's voice reaches the service without the lead's model. Later, with Incantation.
- **The owner's own sessions.** Only members get the hook and the backstop. A session the owner runs by hand keeps its own prompts.
- **Prompts of a member's Claude Code subagents** are covered with the member (the hook fires with `agent_id`); a helper that the member started through the service is a member of its own.
- **Rules for anything but shell commands**, such as file paths or web hosts.
