# Spec: one Brigade inbox for every member, version 1

Status: Draft. In force when the owner merges it.
Request: GRIM-105. It changes [spec 0017](0017-brigade-service.md), S3.6, S3.7, S5.5, S11 and claims 1, 9, 11, 12 and 20. What it does not name stays as it is there.
Tier: Standard, on the lead's word.

Note: [spec 0043](0043-brigade-claude-on-acp.md) replaces this spec's Claude Code parts. A Claude Code member runs over ACP, so it takes its messages as S4.2 says for Antigravity and Codex: S4.3, S5, and the rows and refusals of S6 and S7 for a Claude Code member no longer apply.

<!-- toc -->

- [S1. Objective, driver and trade-offs](#s1-objective-driver-and-trade-offs)
- [S2. What was measured](#s2-what-was-measured)
- [S3. Who may send to whom](#s3-who-may-send-to-whom)
- [S4. The inbox](#s4-the-inbox)
- [S5. A Claude Code member's inbox](#s5-a-claude-code-members-inbox)
- [S6. What the sender is told](#s6-what-the-sender-is-told)
- [S7. The cap on wakes](#s7-the-cap-on-wakes)
- [S8. Docs and head-chef](#s8-docs-and-head-chef)
- [S9. Claims](#s9-claims)
- [S10. Left out](#s10-left-out)
- [S11. Picks for the owner to confirm](#s11-picks-for-the-owner-to-confirm)

<!-- /toc -->

## S1. Objective, driver and trade-offs

**Objective.** Every member has one inbox in the Brigade service, on every harness, Claude Code included. Any session that reaches the service, a lead or a member, sends to any live member with `send`, so members on Antigravity, Codex and Claude Code message each other directly, without going through their lead.

**Driver.** The owner, by voice to the lead on 2026-12-07: "why not use the inbox for everybody and that way the other sessions could talk to each other too through the inboxes. That would allow anti gravity and cloud sessions to communicate without having to go through you." And their ruling the same day: everything on this computer is trusted, so a message needs no guard against one model steering another. Spec 0017's driver holds too: one user, so the lowest upkeep wins.

**Why now** (the lead's field notes on GRIM-105): today `send` holds an inbox only for Antigravity and Codex members. A lead reaches a Claude Code member through Claude Code's own cross-session messages, where a hook often bounces the send and a bare name once reached an offline cloud session of the same name.

**Trade-offs**

| Pull | Side taken | Why |
| --- | --- | --- |
| Interaction capability against control: any session sends to any member, or only within a brigade | Any session to any live member | The owner's decision of 2026-12-03, "any session to any other", and their ruling that this computer is trusted |
| Reliability against upkeep: a file for the inbox, or memory | Memory, as held messages are today | A message waits minutes, not days. A restart already warns of what it ends (spec 0017, S3.14), and the inbox is counted there |
| Waking an idle Claude Code member against what is measured | Not woken in version 1 | No route from the service into an idle Claude Code session was measured. The sender is told, and its lead can wake the member with its own app's message. Note: [spec 0055](0055-brigade-lead-in-the-brigade.md) and spec 0043 replace this: the service wakes every member, and a member reaches its lead with `send` (S4). |

**Rollback.** A revert restores spec 0017's `send`. Nothing is migrated: the inbox lives in memory, and a record's `inbox` mark is ignored by an older service.

**Stop condition.** If claim 12's manual check shows that a background (`claude --bg`) member started by the service does not run the hooks of S5, the build stops and comes to the owner.

**Done when** an Antigravity member and a Claude Code member, started by one lead, message each other through `send` and each acts on the other's message, with no word from the lead.

## S2. What was measured

On 2026-12-07, Windows 11, Claude Code 2.1.337, `claude -p` in a throwaway folder with a throwaway MCP server and `--settings` naming two hooks of type `mcp_tool`.

| # | Finding |
| --- | --- |
| M1 | A `Stop` hook whose tool answers `{"decision":"block","reason":"<text>"}` keeps the session going: the model gets `Stop hook feedback:` and the text as a new user turn, and acts on it. The app shows a "stop hook problem" notice for it |
| M2 | A `PostToolUse` hook with matcher `*` reaches every tool, Bash included. Its `additionalContext` reaches the model beside the tool's result |
| M3 | **Each hook is called twice for one event.** When only the first call answered the text and the second answered nothing, the `PostToolUse` text did not reach the model. When both answered it, it did. A block from either `Stop` call kept the session going |
| M4 | `${agent_id}` is empty for the main session |
| M5 | From spec 0027, M2: an `mcp_tool` hook whose server is not there, takes longer than its limit, or answers that it has no such tool changes nothing, and the session goes on |

Not measured: a background session (`claude --bg`), a subagent's tool call, a member started by the service, the desktop app, and any of it on another system. The build's manual check (claim 12) covers the first three, and a run with the service stopped.

## S3. Who may send to whom

1. **`send` takes any live member,** by id or name, from any session that reaches the service: a lead, a member, a helper. The sender needs neither to have started the member nor to lead it. A member's connection may send too, and to itself it is refused. A session reaches the service only through the plugin's shim on this computer, so a cloud session, which runs elsewhere, neither sends nor receives (S10).
2. **`read`, `wait`, `stop`, `answer` and `take_over` keep their rules** (spec 0017, S3.7). A member that has ended but has a tie to a rejoined session ([spec 0038](0038-brigade-rejoin.md), S6) keeps that spec's route: its steering lead's `send` goes to the tie, and anyone else's is refused, since the member has ended. Reading what a member wrote stays its lead's.
3. **A member finds the others with `status`.** To a member, `status` adds every other live member as a lead sees one it does not lead: name, harness, repository, state and whether its lead has gone. It still shows itself and its helpers in full, and never another's request.
4. **A message is signed.** Its first line names the sender, in fixed words, and nothing else is added. The service cannot prove who calls (spec 0017, S1), so the name is the one the caller's connection maps to:

   | Sender | First line |
   | --- | --- |
   | The member's own lead, or the lead of its chain | `A message from the session that leads you, not from the owner:` (today's line, unchanged) |
   | Another member | `A message from <its name>, a member on <harness>, not from the owner:` |
   | Another lead | `A message from a lead session that does not lead you, not from the owner:` |
   | The service | Today's line, unchanged |

   A member's name passes spec 0017's rule for a name, so it holds no line break.

## S4. The inbox

1. **One inbox a member,** in the service's memory: today's held messages, with their sender. At most 20 (spec 0017, S3.11), and the 21st is refused as today. A message is at most 20,000 characters, as `read` answers; a longer one is refused.
2. **An Antigravity, Codex or named-agent member** takes its messages as today: one at a time when it is idle, the service's own first. A message to one idle over an hour still needs `COLD WAKE: <reason>` as its first line.
3. **A Claude Code member** takes its messages through hooks (S5). The `COLD WAKE` rule does not apply, because the service never wakes one.
4. **A member that ends** loses its inbox, as today. A restart of the service drops every inbox, as it drops held messages today.
5. **The lead** sees how many messages wait for each of its members, as `heldMessages` in `status`, and never their text or who sent them.

## S5. A Claude Code member's inbox

1. **Two hooks more** in the member's own settings (spec 0033, S3.1), both of type `mcp_tool` on server `plugin:grimoire:brigade`, as its permission hook is, calling `inbox_hand_off`, a tool in no list. A start by this version marks the dispatch record `inbox: true`.
   - `PostToolUse`, matcher `*`, timeout 3 seconds, input `{ "event": "tool", "session": "${session_id}", "agent": "${agent_id}" }`.
   - `Stop`, timeout 3 seconds, input `{ "event": "stop", "session": "${session_id}", "agent": "${agent_id}" }`.
2. **The hand-off.** A call from a member's connection takes every message in its inbox, in order, joined with a blank line, each with its first line (S3.4).
   - `tool` answers `{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"<the messages>"}}`, as spec 0027's hook does, so they reach the member beside the result of the tool it just ran.
   - `stop` answers `{"decision":"block","reason":"<the messages>"}`, so the member takes them in a new round instead of stopping (M1). That round counts as a wake (S7).
   - With no message, or from a call that names a subagent (a non-empty `agent`), or from any connection that is not a Claude Code member's, the answer has no content and changes nothing.
3. **The duplicate call** (M3). A hand-off is kept for 2 seconds by member and event, and a call of the same member and event in that time gets the same text again. After that it is gone. Two tool calls in parallel within those 2 seconds can both carry the same messages; a message told twice is accepted, a message lost is not. The two calls of M3 came at once, and a stop that follows a round of work comes later than 2 seconds.
4. **A Claude Code member that is idle** is not woken by the service. Its messages wait until it next works: at its next tool call or its next stop. Its lead wakes it with Claude Code's own message tool, as today. Note: [spec 0055](0055-brigade-lead-in-the-brigade.md) and spec 0043 replace this: the service wakes it, on every harness.
5. **A Claude Code member from an earlier run of the service** keeps its inbox mark in its record, and its hooks reach the new service on its own connection, which spec 0017, S3.5 maps to it by its worktree. **One started before this version** has no such hooks, and its record no mark, so a `send` to it is refused: nothing would hand it the message.
6. **When the service is away** (M5), slow, or restarting, each hook changes nothing and the member goes on, at most 3 seconds later per call. With no message the `stop` call never blocks.
7. **What the app shows.** Each `stop` hand-off shows Claude Code's "stop hook problem" notice in the member's session (M1). It is accepted: it shows only when a message came.

## S6. What the sender is told

In fixed words, one line:

| Case | Answer |
| --- | --- |
| An idle Antigravity, Codex or named-agent member took it | `delivered`, as today |
| It waits behind work or other messages | `held`, as today |
| It waits for a working Claude Code member | `held: <name> gets it beside its next tool call, or before it stops.` |
| It waits for an idle Claude Code member | `held: <name> is idle, and the Brigade service cannot wake a Claude Code member. It gets the message when it next works.` |
| Past the cap (S7), to a Claude Code member | `held: <name> has had as many wakes from other members this hour as the cap allows. It gets the message when the hour allows, or beside its next tool call.` |
| Past the cap (S7), to any other member | `held: <name> has had as many wakes from other members this hour as the cap allows. It gets the message once a wake leaves the hour.` |

Note: spec 0043 replaces the Claude Code rows of this table, and [spec 0055](0055-brigade-lead-in-the-brigade.md), S4, adds the answers of a send to a lead.

Refusals, also fixed: an empty message, one over 20,000 characters, a full inbox, a member that has ended or that this run cannot reach, a Claude Code member started before members had an inbox, one idle over an hour without the `COLD WAKE` line, and a send to oneself.

## S7. The cap on wakes

So that two members can't wake each other all night (the owner's decision of 2026-12-03):

1. **A wake** is a message from another member that starts a new turn: one handed to an idle ACP member, or a `stop` hand-off to a Claude Code member that holds such a message. A message from a lead or from the service is never counted and never held back by the cap. Note: [spec 0055](0055-brigade-lead-in-the-brigade.md) counts a member's messages to a lead the same way, 30 an hour (S4.4).
2. **At most 30 wakes an hour for each member,** a setting, `maxWakesPerHour`, counted over the last 60 minutes. The count reads `Date.now()`, and the retry is a timer, so a test moves both with Node's mock timers.
3. **Past the cap** a message from a member still lands in the inbox, and the sender is told so (S6). An ACP member gets it once a wake leaves the hour; a Claude Code member gets it beside its next tool call, which wakes nothing, or at a stop once the hour allows. Messages from a lead behind it are not held back: the next message handed is the oldest one the cap allows.

## S8. Docs and head-chef

- **Head-chef.** Its contract and `SKILL.md`: `send` reaches any live member on any harness, Claude Code included, and a member may message another member directly. A lead may still use its app's own message tool to wake an idle Claude Code member. A member learns the others' names from `status`. Note: [spec 0055](0055-brigade-lead-in-the-brigade.md) adds that a member reaches its lead with `send`, by its Brigade lead id (S4, S6).
- **`docs/security/brigade.md`:** a message's text is in the service's memory until it is handed, and goes into the receiving member's transcript and so to its model's provider. Any session reaches any live member. The lead sees counts only.
- **The threat model:** the trust boundary between sessions on this computer is the owner's ruling of 2026-12-07: they are trusted. A message is from whoever the service maps the caller to.
- **Spec 0017:** S3.6's `send` and `status` lines, S3.7's first point, S5.5 and S11's line on a message to a Claude Code member point here.
- **The tools' own text:** `send`'s description in `tools.ts` says any live member on any harness, and `status`'s that it names the other live members. The refusal that a Claude Code member takes no message goes; the one that it gives no text stays.
- **The Brigade pane** shows nothing new. The lead reads the inbox counts through `status`, which already has `heldMessages`, and never a message's text.

## S9. Claims

| # | Claim | How it is checked |
| --- | --- | --- |
| 1 | A member sends to another member it did not start, on another harness, and the message reaches it with the first line that names the sender | `members.test.mjs`, with the fake agent |
| 2 | A lead sends to a member it does not lead, and the member's first line says so; its own lead's line is today's | `members.test.mjs` |
| 3 | `read`, `stop` and `answer` from a session that neither started nor leads the member are still refused | `members.test.mjs` |
| 4 | A send to oneself, an empty one, one over 20,000 characters and the 21st are refused | `members.test.mjs` |
| 5 | `status` to a member lists every other live member with name, harness, repository, state and lead gone, and no request of another | `members.test.mjs` |
| 6 | `send` to a Claude Code member is held, and its answer says whether the member works or is idle | `claude.test.mjs` |
| 7 | `inbox_hand_off` from that member's connection answers its messages in order: as `additionalContext` for `tool`, as a block for `stop`. The inbox is then empty | `claude.test.mjs` |
| 8 | A second call of the same event within 2 seconds gets the same text; one after gets nothing | `claude.test.mjs` |
| 9 | A call that names a subagent, one from a lead or another member, and one with no message change nothing. A send to a Claude Code member started before this version is refused | `claude.test.mjs` |
| 10 | The 31st wake in an hour from members is held, the sender is told, and it goes once a wake leaves the hour; a lead's message behind it goes at once | `members.test.mjs` |
| 11 | A Claude Code member's settings hold the two hooks, on the server its permission hook names, and `inbox_hand_off` is in no tool list | `brigade-start.test.mjs`, `claude.test.mjs` |
| 12 | Seen live: a real Antigravity member and a real Claude Code member, started by one lead, message each other with `send`, and each acts on the other's message. With the service stopped, the Claude Code member works and stops as before | By hand, recorded in the pull request |

Commands: `athanor run check`, and `athanor run scan` for the head-chef change.

## S10. Left out

- Waking an idle Claude Code member from the service. A follow-up probes the member's own Brigade mod and Claude Code's inbox socket.
- Cloud sessions. One runs on another computer and has no shim that reaches this service. A route for it would cross the machine's boundary and needs a spec and a security review of its own.
- A lasting name for a lead, so a member can message its lead, and a lead another lead. A member's report to its lead stays its message text, which the lead reads.
- A board, groups and a message to everybody.
- A file for the inbox, and the 30 days of the decision of 2026-12-03. They were for a lead's inbox that outlives its session.
- Handing an Antigravity or Codex member a message while it works.

## S11. Picks for the owner to confirm

1. **Memory, not a file** (S1). A message waits in the service until it is handed; a restart drops it, after the warning.
2. **An idle Claude Code member is not woken** in version 1 (S5.4).
3. **The lead sees counts, not member-to-member text** (S4.5).
4. **Any lead may send to any member** (S3.1), as "any session to any other" reads.
5. **A member cannot write to a lead,** nor a lead to another lead (S10). So when a lead writes to a member it does not lead, the member cannot answer it here. Both wait for a lasting name for a lead.
6. **Cloud sessions are left out** (S10), though the owner named them.

Signed: inbox-all-105
