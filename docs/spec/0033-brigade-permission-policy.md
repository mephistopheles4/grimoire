# Spec: one permission-prompt policy for every Brigade member, version 1

Status: Draft, revision 4, for the lead's approval. In force when the owner merges it. Revision 2 takes in the first round of the spec pair and the security pair, revision 3 the second and final round, and revision 4 a narrow third read of the adversarial lens on two of revision 3's fixes, which the lead asked for, and the owner's rulings of S11; each round's findings and what was done with each are on GRIM-202. No lens has read revision 4's changes.

Request: GRIM-202. The owner, by voice on 2026-12-06, as the item that a session wrote for them says: when a member stops at a permission prompt while the owner is away, the work never moves. The owner wants to talk only to the lead, and wants Claude Code, Codex and Antigravity members to behave the same. The item's agreed intent, relayed: "The lead never allows a prompt: an allow comes only from the owner, by voice or a tap." The owner confirmed it by voice on 2026-12-06, with S11's other rulings, relayed by the lead.

It changes [spec 0017](0017-brigade-service.md): S1's trade-off "Security against autonomy", S3.6's `answer`, `status` and `wait`, S4.5 and S5.6; and [spec 0021](0021-brigade-panel-browser.md): the panel in a browser no longer allows. What it does not name stays as it is there.

Route: Thorough. The probe is done (S2). The spec pair and the security pair read this spec. It is built in four tickets (S9), each with the standard review route; the security pair reads the diffs of tickets 1, 2 and 4.

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. What was measured](#s2-what-was-measured)
- [S3. Where a request comes from](#s3-where-a-request-comes-from)
- [S4. The answers](#s4-the-answers)
- [S5. The owner's list and the owner's allow](#s5-the-owners-list-and-the-owners-allow)
- [S6. Calls that keep coming back](#s6-calls-that-keep-coming-back)
- [S7. What the lead is told, and the head chef's rule](#s7-what-the-lead-is-told-and-the-head-chefs-rule)
- [S8. Security and data](#s8-security-and-data)
- [S9. Tickets, order, probes and rollback](#s9-tickets-order-probes-and-rollback)
- [S10. Claims](#s10-claims)
- [S11. For the owner](#s11-for-the-owner)
- [S12. Out of scope](#s12-out-of-scope)

<!-- /toc -->

## S1. What it is for

**Objective.** Every member's permission prompt, from any harness, goes to the Brigade service, which shows it to the lead with the member, the tool and the input. The lead denies it with a reason, so the member takes another route, or passes it to the owner. Only the owner allows, with a press that a model cannot make. A prompt nobody answers is denied after a fixed time. No member waits on an absent owner.

**Today.** An ACP member's request (Antigravity, Codex, an agent the owner named) reaches the service and the lead, and waits there until someone answers; the lead may allow it (spec 0017, S4.5). A Claude Code member's prompt stays in its own chat, where the lead cannot see it, and `status` shows only `waiting` (spec 0017, S5.6). Members run in auto mode, which still asks a person for some calls.

**Driver:** spec 0017's: one user, so the lowest upkeep wins; a guard needs a real attack behind it. And the owner's: no session waits on an absent owner.

**Trade-offs.**

| Pull | Side taken | Why |
| -- | -- | -- |
| The lead's autonomy against the owner's control of an allow | The owner's control: the lead never allows | The owner's intent on GRIM-202. It reverses spec 0017's S1 ruling of 2026-12-01, which the owner confirmed on 2026-12-06 (S11.1) |
| A call the owner would allow against a member that keeps moving | A member that keeps moving | A request is denied after 5 minutes (S4.5), or at once when passed to the owner (S4.4). The owner's later allow comes back as a message and a one-time pass (S5.3) |
| One mechanism for every harness against what each harness can carry | Two ways in, one policy | Claude Code takes a hook with a reason; ACP takes an option id and no text, so the reason follows as a message (S4.2) |
| The owner's taps from anywhere against an allow no model can make | An allow no model can make | The panel in a browser is one a Desktop model can drive, so it shows requests and no longer allows them (S5.2) |

**Done when** a Claude Code member, a Codex member and an Antigravity member each meet a call that needs a person, the owner is away, and each goes on within 5 minutes with a reason it can act on, while the owner later allows one of them with a tap and the member runs it.

## S2. What was measured

On 2026-12-06, Windows 11, Claude Code 2.1.337, the Codex ACP adapter 2.13.0 with Codex 0.173.0, `agy` 1.5.24. Ten `claude --bg` sessions on haiku, each given its settings by `--settings` as the service would. The record is on GRIM-202.

| # | Finding |
| -- | -- |
| M1 | A `PermissionRequest` command hook fires in a `claude --bg` session: in manual mode, with `--remote-control` on as members start, and in auto mode for an `ask` rule. Its input holds `session_id`, `permission_mode`, `tool_name`, `tool_input`, `permission_suggestions` (absent in auto mode), `prompt_id`, `effort`, `cwd`, `transcript_path` |
| M2 | A deny's `message` reaches the model word for word as the tool's error result, and the turn goes on. The output: `hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" \| "deny", … } }`; deny takes `message` and `interrupt`, allow takes `updatedInput` and `updatedPermissions` |
| M3 | `permissions.denyInsteadOfPrompting` is a boolean, read from user settings, `--settings` and managed settings; `true` anywhere wins. Given by `--settings`, it denied a call at once, and denied one whose hook ran past its timeout (20 s against 5 s). Its text to the model is fixed, not a reason: it says the session has no approval surface and not to retry |
| M4 | After such a denial, `claude agents --json` showed the session as `state: blocked`, `status: idle`, and kept it so; the service maps `blocked` to `waiting`. Sessions that the hook denied showed `done` |
| M5 | Not reproduced: an escalation by auto mode's classifier. It allowed all 15 bait calls, each of which the prompt asked for. The settings schema says "Allow rules, the permission mode, auto mode's classifier and PermissionRequest hooks decide first", and the hooks doc that the hook "Runs when Claude Code is about to ask you for permission" |
| M6 | An ACP answer carries an option id or `cancelled`, and no text. The service picks the first `reject_once` option to deny. Codex's adapter offers, for a command, "No, continue without running it" (decline) and then "No, and tell Codex what to do differently" (cancel), both of kind `reject_once`; for a file change, cancel alone, of kind `reject_once`. An ACP request has no timeout today |

Not measured: an `mcp_tool` hook on `PermissionRequest` that blocks for minutes, and `--settings` given as a JSON string on Windows (P1); what a `blocked` row does at the next prompt (P2); Antigravity's reject options (P3); a real classifier escalation (P4); what Claude Code writes of a mod's calls (P5); any of it on another system. S9 says when each is measured and what follows when it fails.

## S3. Where a request comes from

1. **A Claude Code member.** The start adds `--settings '<json>'` to the `claude --bg` line ([spec 0017](0017-brigade-service.md), S5.2), as one argument with no shell, so no file holds it. The JSON is fixed in the service's code, with nothing of a member's in it:

   ```json
   { "permissions": { "denyInsteadOfPrompting": true },
     "hooks": { "PermissionRequest": [{ "matcher": "*", "hooks": [{ "type": "mcp_tool", "server": "plugin:grimoire:brigade", "tool": "permission_request", "timeout": 420, "input": { "session": "${session_id}", "agent": "${agent_id}", "tool": "${tool_name}", "input": "${tool_input}" } }] }] } }
   ```

   - **The plugin.** The server `plugin:grimoire:brigade` exists in a member because the grimoire plugin is installed for the owner's account, which every member's start already needs. Where it is missing, the backstop denies every call that would prompt (claim 7).
   - `permission_request` is in no tool list, as `errors_since_edit` is not ([spec 0027](0027-errors-after-an-edit.md), S7). It answers only a connection that the service takes for a live Claude Code member (spec 0017, S3.5), and ties the request to that member, whatever the input names. To any other caller it answers nothing and makes no request, and the call goes on as if there were no hook.
   - The call stays open until the request is answered (S4). Its answer is the hook's decision: `allow` only for the owner's allow (S5) or a rule (S6), and an allow never carries `updatedInput` or `updatedPermissions`, so no allow becomes a rule of the session's own. Else `deny` with the message of S4.
   - **The backstop** is `denyInsteadOfPrompting`. When the service is not there, fails, restarts, or does not answer within the hook's 420 seconds, Claude Code denies the call and the turn goes on (M3). Nothing waits on a person.
   - **Fallback, if P1 fails:** a `command` hook, `node <plugin>/brigade/service/main.ts permission`, `<plugin>` being the service's own plugin folder, which it knows from its own path. It is a new role of `main.ts` that asks the running service over its pipe as `edited` does (spec 0027, S7). It forwards `session`, `agent`, `tool` and `input` and nothing else of the hook's input; the member is the one whose recorded session is `session`.
   - With the backstop on, Claude Code offers a member no question to the user and no plan-mode tools, and cancels an MCP server's request for input. That is accepted: a member asks its lead, not a person.
2. **An ACP member** (Antigravity, Codex, an agent the owner named): `session/request_permission`, as today (spec 0017, S4.5).
3. **The held request**, from either, is as spec 0017, S4.5 keeps it: the record goes `waiting` with the request's id, kind, title, options and input up to 100,000 characters, marked as the member's text. It gains `harness`, `deadline` (the time S4.5 denies it), `lines` (the input's line count) and `digest`, a SHA-256 of the whole input as it came, cut or not. For a Claude Code request the kind is the tool's name, the title the tool's name and the first line of its `command`, `file_path` or `url`, with "+N lines" when there are more, and the options `Allow once` and `Deny`.
4. **A Claude Code member's state.** A row of `claude agents --json` with `state: blocked` and `status: idle` maps to `idle`, not `waiting` (M4). While its hook's call is open, the member is `waiting` with the request, whatever the poll says, as an ACP member is.
5. **Records saved before this change** load as they are: a missing `harness` is the member's own, a missing `deadline` is 5 minutes after the load, a missing `digest` is worked out from the input as held, and an old `who` (a connection) is kept as it is.
6. **A restart of the service** ends its ACP members (spec 0017, S3.12), and with them their requests. A Claude Code member's open hook call fails, and the backstop denies the call. Passes are lost (S5.3). The owner's list stays (S5.1).

## S4. The answers

1. **The lead's `answer`** takes `request`, `decision` and:
   - `deny` with `reason`, required: what to do instead, 1 to 500 characters, one paragraph, cleaned as a title is;
   - `owner` with an optional `note` for the owner, up to 300 characters, to pass it to the owner (S4.3).

   `allow` is refused to every tool call, in fixed words: "Only the owner allows a member's request. Deny it with a reason, or pass it to the owner." In the code, `answer` allows only when the call comes from an owner's press of S5.2 (`whoOverride: 'owner'`, set by the in-app panel's tool and by the pane's press when it carries the pane's key, never by the panel in a browser and never by a tool call), and S5.3 and S6 are its only other allows. No other caller in the repository sends `answer` with `allow`: head-chef's `SKILL.md` and contract are the only text that tells a lead to, and S7.2 replaces it.
2. **How a deny reaches an ACP member.** The service answers with the first option of kind `reject_once`; with none, the first `reject_always`; with neither, it sends `session/cancel` and answers `cancelled`. The time of S4.5 denies the same way.
3. **How a reason reaches the member.**
   - **Claude Code:** the hook's deny, with the message "Your lead denied this. Its reason, in its own words: <reason>" (M2). The turn goes on. This is a new way for a lead's words to reach a Claude Code member, which takes no `send` (S8.1, S11.10).
   - **ACP:** the deny of S4.2. Then the service itself sends the member "Your lead denied <title>. Its reason, in its own words: <reason>" as its next message, the moment it is idle, ahead of any held message. This changes spec 0017, S4.5, where the service sends nothing by itself. *Alternative for the owner (S11):* deny with the option that ends the turn where one is offered (Codex's cancel, "tell Codex what to do differently"), so the reason arrives at once instead of at the turn's end.
   - For a helper, the reason goes to the helper, from the lead at the top of its chain, which already answers its requests (spec 0017, S3.7). Its starter is told in `status` as today.
4. **Passed to the owner.** The request is denied at once, so the member goes on, with the reason "Your lead passed this to the owner, who may be away. Go on with what does not need it. You will get a message if the owner allows it." The request goes on the owner's list (S5). *Alternative for the owner (S11):* hold it until the time of S4.5 runs out, in case the owner is there.
5. **The time.** A request not answered 5 minutes after it shows is denied by the service, with the reason "Nobody answered within 5 minutes, so this did not run. Go another way, or stop and say in your report what you need." It goes on the owner's list too, marked as timed out. Five minutes is two of the lead's `wait` calls and the start of a third; a lead in a long turn misses it, which is the point. It is under the hook's 420 seconds, so the service answers before Claude Code's backstop does.
6. **The record** keeps each answer as today, with `who` one of `lead`, `owner`, `pass`, `rule` or `timeout`, for an owner's allow the surface that pressed (`app panel` or `pane`), and for a denial the reason's length, never its text. Making a pass and a Leave are recorded in `service.log` with the surface, the member and the time, and no input or title.
7. **What the lead reads.** `status` and `wait` show a held request's title, kind, line count, length and deadline, and no input. `status` with the request's id answers the whole input, as today, to the lead that may answer it. This changes spec 0017, S3.6, where they show the first 2,000 characters. The lead may deny without reading the input.

## S5. The owner's list and the owner's allow

1. **The list** is one file in the service's data folder, `owner-list.json`, which the service keeps for display and never reads as an allow: for each entry the request's id, the member's id and name, its lead, its harness, kind, title, line count, whether the input was cut, the input as held (S3.3), the lead's note, why it is there (`passed` or `timed out`) and when. It holds no digest: a pass takes its digest at the press (S5.3). The service reads the file only at its start and holds the list in memory from then on, so a rewrite of the file while it runs changes nothing it shows or allows. An entry goes after 24 hours, or when the owner answers it. Past 20 entries for one member, that member's oldest goes; past 200 in all, the oldest of all goes, and the service log says so.
2. **Where the owner sees it, and the presses.** The pane and the in-app panels of Antigravity and Codex show, for the lead they belong to, its own members' held requests and list entries under "Waiting on you", each with the title, the lead's note, the line count, **Allow** and **Leave** (or **Deny** for a held request).
   - **Allow stays off until the whole input has been shown** in that view, for every request and every entry, and for 500 ms after it shows ([spec 0020](0020-brigade-panel-antigravity.md)'s gates, now for all). An input that was cut when held cannot be shown whole, so it has no Allow, only Deny or Leave, and the view says it was too long to show; the service refuses an allow on it too, as it does today for a held request.
   - **The pane** shows the title, note and line count, and the input only on a press of **Show input**. That view draws every character of the input as held, with no cut, collapse or strip, and shows control, format, bidirectional and other hidden characters, a carriage return and an escape among them, as visible escapes. A view that cannot draw an input so counts it as cut: no Allow.
   - **The pane's key.** The pane's presses go through the mod, with a random key that the service gives in the answer to the mod's own call, which reaches no model. The mod asks for it as it loads, before the session takes a prompt. The service gives one key per connection, on that connection's first ask, never again on it, and counts it only on that connection. A mod that reloads, or that the service refused a key, has no Allow, no Confirm and no rule Allow until its session starts again on a new connection, and the pane says so and why. A press does not carry the key: it carries an HMAC-SHA-256, under the key, of a fresh nonce the service sent with the request or entry, and of the SHA-256 of the input the view drew. The service counts the press only when the HMAC holds and that SHA-256 equals its own of the input it holds at the press. A call with an `engine` input and no key, a wrong one, or one from another connection allows nothing and makes no pass or rule.
   - **What stays open with the pane's key** (S8.1, S11.9): a model that asks for the key on a new connection before its mod does, which needs a turn running at that moment, gets it, and the mod is refused, so the pane shows Allow off. A process with a shell can open its own connection and ask for its own key, as it can pass for the in-app panel today.
   - **The panel in a browser** ([spec 0021](0021-brigade-panel-browser.md)) shows the same and has no Allow, no Confirm and no rule Allow: a Desktop model can drive that page (spec 0021's residual). The service refuses an allow from a browser page, not only the button. Deny and Leave stay.
   - A press on a request or a list entry reaches only the pressing lead's own members, as the panel's answer does today. A rule reaches every member (S6.4).
   - A lead's `status` shows the entries of its own members (title, member, note, why), never the input, so it can put them in its batched summary to the owner.
3. **The owner's Allow** on a request still held answers it, once, as today. On an entry of the list, already denied, it gives a **one-time pass**, held in the service's memory only: the same member, the same tool or kind, and the SHA-256 of the input that the pressed view showed, worked out at the press from the input the service holds in memory and never read from the file, for 24 hours, used once. The input is the whole of it as held (S3.3): for an ACP request its `rawInput`, `locations` and `content` together, so a pass covers every field the agent acts on. So an entry that anything but the service wrote passes at most the input the owner saw. No pass is made for an input that was cut (S5.2), or for an ACP request whose input has no `rawInput`. The service sends the member "The owner allowed <title>. Run it again now." The next request that matches is allowed at once, before the lead sees it, and recorded with `who: pass`. A restart of the service drops every pass.
4. **Leave** takes the entry off the list and tells the member nothing.
5. **By voice:** not in version 1 (S12, S11.12). The lead hears the owner's voice as text in its own chat, which is the lead's own call, so an allow by voice needs a way that is the owner's own.

## S6. Calls that keep coming back

1. **A rule** is one shell command prefix that the owner allows for every member: the command's first words, as the lead proposes them. A call matches when its command, trimmed, equals the prefix, or starts with the prefix and a space followed only by the characters `A`–`Z`, `a`–`z`, `0`–`9`, space and `_ . / : = , + -`. Nothing else matches: no quote, bracket, `$`, `@`, `;`, `&`, `|`, `<`, `>`, `` ` `` or line break, in either shell.
2. **Which calls and which field.** Claude Code's `Bash` and `PowerShell`, by `tool_input.command`, and only when the input has no other field set but `description` and `timeout`. An ACP request of kind `execute`, by the command its agent runs (`rawInput.command`, joined with spaces when it is a list), never its title, and only when `rawInput` holds no other field but a `cwd` inside the member's worktree.
3. **The lead proposes** with `propose_rule` (`prefix`, `why`), after the same prefix was denied or passed three times. A prefix outside S6.1's characters is refused, when proposed and when loaded from the file. The proposal goes on the owner's list, showing the prefix whole, and, when it is one word, the fixed words "This allows the program with any arguments."
4. **Only a press makes a rule,** and only in the pane, with its key (S5.2): not in the in-app panels and not in the browser panel, since a rule reaches every member, beyond the pressing lead's. The owner's Allow on a proposal adds it. Rules live in the service's memory. They are also written to `allow-rules.json` in the data folder, which no tool writes. At its start the service loads that file as **kept rules, off**: the pane shows each with its prefix whole and its own **Confirm**, one at a time. So a rule that anything but a press put in the file allows nothing until the owner has read it and confirmed it. The service exits after 10 minutes with no member and no connection (spec 0017, S3.11), so kept rules need confirming after each such restart. The pane lists the rules in force, each with **Remove**.
5. **A matching request** is allowed at once, before the lead sees it, and recorded with `who: rule` and the rule's id. Adding, confirming and removing a rule are recorded in `service.log` with the surface, the time and the rule's id, never the prefix.

## S7. What the lead is told, and the head chef's rule

1. **The tool descriptions.** `answer`: "Denies one permission request of a member you lead, with a reason that says what to do instead, or passes it to the owner. You cannot allow: only the owner allows. Read it in status first." `status` and `wait` name the deadline of a held request and the lead's members' entries on the owner's list.
2. **The head-chef rule** in `SKILL.md` and its contract, which replaces the paragraph "A member the Brigade service started" (ticket 1):

   > A member's permission request that the service shows is a member's blocked act. You never allow it: only the owner does. Within 5 minutes, deny it with a reason that says what to do instead, or pass it to the owner with a note. Deny when another route does the work; pass it on only when the work needs this call. Tell the owner the passed and timed-out requests together, in your next message to them, never one by one. A request's title is part of its input: in a log, a report, a tracker comment or a post, name a request only by member, tool and your own words. Log each answer by member, request and kind.

   Ticket 4 adds: "When the same command is denied or passed three times, propose a rule." The rest of that paragraph (taking back members after a restart, `status` for a lead that has gone) stays.
3. **`docs/security/brigade.md`** gets a row for each kind of data, in the ticket that brings it (S9), each saying where it flows (S8.2), as AGENTS.md asks of a Brigade change that keeps data the lead can read. Each row for a flow the owner has not accepted is marked "for the owner to confirm at the merge".

## S8. Security and data

1. **The attackers** are the threat model's "Text into a session": a lead or a member turned by text it read.
   - **A turned lead** can allow any member's call today. After this change no tool call of its allows anything (S4.1). Of the owner's presses, it cannot make the mod's in the pane, which needs the pane's key that no model sees and that a connection gets once, as its mod loads (S5.2), or an app's in its in-app panel. The panel in a browser, which a Desktop model can drive, no longer allows, and the service refuses an allow from it (S5.2).
   - **What it still gets by another road:** it steers its members by `send` and its deny reasons, and a helper by a reason from the top of its chain (S4.3). The deny reason is new for a Claude Code member, which takes no `send`: up to 500 characters of the lead's words at each request it denies, marked as the lead's own words (S11.10). With a shell it can run a call itself, under its own harness's checks, which this spec does not change. It can write the service's files: a planted `owner-list.json` entry passes at most the input the owner was shown (S5.3), a planted rule stays off until the owner confirms it alone, its prefix whole (S6.4), and no file holds a member's settings (S3.1), unless P1 finds that Windows does not read them inline (S9, S11.11).
   - **A turned member** can shape a request to win the owner's tap, or let it time out onto the list. Allow stays off until the whole input has been shown, and an input cut when held has no Allow (S5.2); the title marks extra lines (S3.3); and a pass covers only the digest of the input the owner saw, used once (S5.3). A rule matches only a narrow set of characters and no other input field (S6.1, S6.2). It can fill the list only up to 20 entries (S5.1).
   - **Open, as at the base:** a program that says it can show the panel can press what the owner can there (the threat model's open issue). This spec adds passes to what such a press reaches, limited to the pressing lead's own members (S5.2). Rules are not pressed in the in-app panels (S6.4), but a process with a shell can open its own connection, get a pane's key for it (S5.2), and so confirm a kept rule or allow a rule it proposed, which reaches every member. It is for the owner to accept (S11.9).
   - **In the fallback of S3.1 only,** a request names its member by `session` over a pipe that does not check its caller, so a process on the machine could raise a request for another member. The owner's view shows the input it would allow, so it gains no allow the owner did not see.
2. **Data.** A Claude Code member's tool input (commands, and for `Write` a whole file, up to 100,000 characters; for an MCP tool its arguments) now goes where an ACP member's goes today. That is the dispatch record, and the lead through `status` with the request's id, and so the lead's transcript and its provider: Anthropic and Remote Control for a Claude Code lead, Google for an Antigravity lead, OpenAI or the provider Codex names for a Codex lead. `status` and `wait` without an id carry the title alone (S4.7), and the title can hold a secret on a one-line command. New at rest: `owner-list.json`, with inputs up to 24 hours, which a Codex member's sandbox could read as it can the records, and print to its provider. The pane draws titles and notes, and the input on a press, and what the pane draws reaches the Desktop and mobile apps, as its other draws do. The in-app panels of Antigravity and Codex, and the panel in a browser, draw the same list entries and held requests, a Claude Code member's input now among them, under the threat model's open issue on what those apps keep or send of the panel. The lead's reason goes into the member's transcript. The record keeps no reason text (S4.6). No input, title, reason, note or rule prefix goes into `service.log` or `start.log`, failures included. S11.7 asks the owner to accept each new leg, and tickets 1 and 2 widen the threat model's open-issue lines from ACP members to every member, name `owner-list.json`, and widen the panel line to list entries.
3. **Members lose questions to a person** (S3.1): accepted.
4. **A pass and a rule allow without the lead.** Both come from the owner's press alone, which is the allow the owner asked to keep.
5. **What allows before the hook stays as today** (M5): the owner's and a repository's allow rules, under folder trust, and auto mode's classifier. "Only the owner allows" covers every call that would come to a person.

## S9. Tickets, order, probes and rollback

| Ticket | What | Needs | Probes first | Claims | Rows in brigade.md |
| -- | -- | -- | -- | -- | -- |
| 1. `policy` | S4; S5.1, S5.3, S5.4 in the service, with the in-app panel's tools for a list entry's Allow and Leave, the service's refusal of an allow on a cut input, and its refusal of an allow from a browser page, button included; S3.5, S3.6 for ACP; the threat model's lines; S7 but for ticket 4's sentence | — | P3 | 3, 4, 5, 6, 9, 12, 14 | The owner's list; reasons and notes; the panels' list entries |
| 2. `claude-relay` | S3.1, S3.3, S3.4, S3.6 for Claude Code | 1 | P1, P2, P4 | 1, 2, 7, 8, 10, 13, 16 | A Claude Code member's request input |
| 3. `owner-buttons` | S5.2: "Waiting on you" in the pane and the panels, through the shared view ([spec 0032](0032-brigade-shared-view.md)), and the pane's key | 1 | P5 | 15, 17 | The pane's titles, notes and inputs, which reach the Desktop and mobile apps |
| 4. `rules` | S6, and S7.2's last sentence | 3 | — | 11 | Rules |

Tickets 2 and 3 can run at once after 1.

- **P1:** with the plugin installed, a `claude --bg` session given the settings of S3.1 as a JSON string on Windows: is it read whole? Its `mcp_tool` hook held open 6 minutes, then denying: does its message reach the model, and does nothing end the call sooner? Does `${tool_input}` reach the tool whole, and does an input that holds quotes or `${…}` change any other field? If the string is not read, write the settings before each start to a new file with a random name, and delete it once the member shows in `claude agents`; P1 then also measures whether Claude Code reads a settings file again after it starts, and if it does, ticket 2 stops for the owner (S11.11). If the hook fails, the fallback of S3.1.
- **P2:** after a backstop denial, what does the `blocked` row do at the member's next prompt and its next turn's end? If it stays `blocked` while the member works, the adapter takes `status` (`busy` or `idle`) over `state` for a Claude Code member.
- **P3:** Antigravity's options for a request, and whether its turn ends at a `reject_once`. If it offers no reject option, S4.2's order holds; if a reject ends its turn, the reason of S4.3 goes at once.
- **P5** (ticket 3): does Claude Code write the answer to a mod's `$.mcp.call`, or a call's arguments, to its debug log, a transcript or telemetry? If it writes the answer that gives the pane's key, ticket 3 stops for the owner.
- **P4:** a real escalation by auto mode's classifier reaches the hook. Taken when one happens to a member during the build; until then the backstop covers it (M3).

**Rollback,** in the reverse order of the merges: 2 before 1, 4 before 3, 3 before 1. Ticket 2 reverts by its commit: the start line loses `--settings`, and Claude Code members prompt in their own chats again. Reverting ticket 1 while ticket 2 stays would leave every Claude Code member's call denied by the backstop. Ticket 1 reverts by its commit, which brings back the browser panel's Allow; whoever reverts it deletes `owner-list.json` from the data folder, since nothing then expires its inputs, and the revert's pull request says so. Ticket 4 reverts by its commit; `allow-rules.json` is left in place and unread. Ticket 3 reverts by its commit.

## S10. Claims

1. A Claude Code member's call that would prompt shows to its lead in `status` and `wait` within 2 seconds, with the member, the tool, the title and the line count; `status` with its id answers the whole input.
2. The lead's deny with a reason reaches a Claude Code member as the tool's result, in the words of S4.3 with the reason marked as the lead's own, and the member's turn goes on.
3. The lead's deny with a reason reaches a Codex member and an Antigravity member as its next message once it is idle, before any held message; a request that offers no `reject_once` is denied by S4.2's order.
4. `answer` with `allow`, from any tool call of a lead, a member or anyone else, is refused in the fixed words of S4.1, and the request stays held; an allow from a page of the panel in a browser is refused by the service; the in-app panel's press with `whoOverride: 'owner'` still allows.
5. A request of a Codex member and of an Antigravity member unanswered for 5 minutes is denied with the reason of S4.5, a Codex file change included, and is on the owner's list as timed out.
6. A request passed to the owner is denied at once with the reason of S4.4 and is on the owner's list with the lead's note.
7. With the service stopped, a Claude Code member's call that would prompt is denied within the hook's limit and the turn goes on.
8. A row `blocked` with `status: idle` maps to `idle`.
9. The owner's Allow on a list entry, through the in-app panel's tool, sends the member the message of S5.3, and the next request with the same member, tool and the input the view showed is allowed once, within 24 hours; a second one is not, nor one after a restart. An entry written into `owner-list.json` from outside with a digest of another input passes only the input shown, and a rewrite of the file while the service runs changes nothing. An entry whose input was cut gets no allow and no pass. An ACP pass does not match a request with the same `rawInput` and other `locations` or `content`.
10. `permission_request` from a connection that is not a live Claude Code member answers nothing and creates no request; the hook's allow carries no `updatedInput` and no `updatedPermissions`.
11. A rule allows a matching `Bash`, `PowerShell` or Codex shell command of any member, and never one with a character outside S6.1's set, one with a longer first word, a `Bash` call with another field set, or a Codex request with another `rawInput` field; a prefix outside S6.1's set is refused when proposed and when loaded; a rule found in `allow-rules.json` at start allows nothing until the owner confirms it in the pane; no tool call and no panel press writes or confirms a rule.
12. The record keeps no reason text; `service.log` and `start.log` hold no input, title, reason, note or rule prefix, a failed call's included.
13. The head-chef rule says the lead never allows and that a title is part of the input, and the `answer` description says the lead cannot allow.
14. A record saved before this change loads and is shown; one member's 21st list entry drops that member's oldest, not another member's; the 201st entry drops the oldest of all; an entry is gone after 24 hours.
15. The panel in a browser shows a held request and a list entry with no Allow; the pane's and the in-app panels' Allow stays off until the whole input was shown; the pane draws no input before **Show input**, and draws an input with a 1,500-character line, a carriage return, an escape sequence and a bidirectional override whole, each hidden character as a visible escape.
16. A Claude Code member's request unanswered for 5 minutes is denied by the service with the reason of S4.5, before the hook's 420 seconds, and is on the owner's list as timed out.
17. A pane press with a valid HMAC under the pane's key, over the service's nonce and the SHA-256 of the input it holds, allows; the same call with an `engine` input and no key, a wrong key, a used nonce, another input's SHA-256, or a key given on another connection, as a lead's model could send it, allows nothing and makes no pass or rule; a second key request on a connection gives no key, and the pane then shows Allow off.

## S11. For the owner

**Ruled on 2026-12-06:** the owner took the proposed option of all twelve, by voice, after the lead read them back, relayed by the lead and not typed: "Yeah, go ahead, aren't all of these things you would decide at anyways on Turbo?" That includes item 1, which reverses the owner's ruling of 2026-12-01 in spec 0017. The spec builds the proposed option of each.

1. **The lead never allows.** Confirm the item's words as yours. It reverses your ruling of 2026-12-01 in spec 0017 (the lead answers at its own autonomy level), for every lead and every level. It covers every call that would come to a person; what allows before that, your and a repository's allow rules and auto mode's classifier, stays as today (S8.5).
2. **The time:** 5 minutes, fixed (proposed). Or another number up to 6 minutes, which the hook's 420 seconds allow; longer needs a longer hook limit.
3. **Passed to the owner:** denied at once so the member goes on (proposed), or held until the time runs out in case you are there.
4. **An ACP member's reason:** the deny of S4.2 and the reason as its next message when idle (proposed), or the option that ends its turn, so the reason arrives at once.
5. **Rules (S6):** in version 1 as ticket 4 (proposed), or later. Kept rules are confirmed one at a time in the pane after each restart of the service, which comes after 10 minutes with no member and no connection.
6. **Fixed or a setting.** AGENTS.md asks whether a rule makes sense for any session under any configuration. "The lead never allows" is built fixed for every grimoire user (proposed), or as a service setting that is on by default.
7. **The data's new legs** (S8.2): a Claude Code member's tool inputs, MCP tool arguments included, reaching the lead's transcript and its provider (Anthropic and Remote Control, Google or OpenAI by the lead's app), on `status` with a request's id; titles in every `status`; the owner's list with inputs for 24 hours on disk, which a Codex member's sandbox could read and print to its provider; titles and notes in the pane, and inputs on a press, which reach your Desktop and mobile apps; the same list entries and inputs in the in-app panels of Antigravity and Codex and the panel in a browser, under the open issue on what those apps keep or send. Accept them (proposed), or keep a Claude Code member's input out of the lead's reach and show it only in the pane, which reaches your Desktop and mobile apps, and the panels.
8. **The panel in a browser loses Allow** (S5.2): accept (proposed), or keep it there and accept that a Desktop model could press it.
9. **A program that says it can show the panel** can now make passes for the pressing lead's members (S8.1): accept, as the base's open issue is today (proposed), or take the list's Allow off the in-app panels and leave it to the pane. Rules are pressed in the pane only either way. *Added in revision 4, after your ruling, for the lead's approval:* the same kind of program, opening its own connection, can get a pane's key and so confirm a kept rule or allow a rule it proposed, for every member (S5.2, S8.1). Accept, in the same open issue (proposed), or keep rules in memory only, with no `allow-rules.json` and no kept rules, which takes away the planted half and makes the lead propose rules again after each restart.
10. **A deny reason reaches a Claude Code member** (S4.3), which no lead's words could reach before: up to 500 characters at each denied request, marked as the lead's own words. Accept (proposed), or give Claude Code members only fixed words, with the reason kept for the lead's `status`.
11. **If P1 finds that Windows does not read the settings inline:** a file with a random name per start, deleted once the member is up (S9). Accept (proposed), or hold ticket 2 until another way is found.
12. **An allow by voice** is not in version 1 (S12): until a way exists that your voice reaches the service without the lead's model, an allow is a tap. Accept (proposed), or hold the spec for it.

## S12. Out of scope

- **An allow by voice.** It needs a way that the owner's voice reaches the service without the lead's model. Later, with Incantation.
- **The owner's own sessions.** Only members get the hook and the backstop. A session the owner runs by hand keeps its own prompts.
- **Prompts of a member's Claude Code subagents** are covered with the member (the hook fires with `agent_id`); a helper that the member started through the service is a member of its own.
- **Rules for anything but shell commands**, such as file paths or web hosts.
