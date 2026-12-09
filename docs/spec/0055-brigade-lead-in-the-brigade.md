# Spec: the lead is in the brigade, version 1

Status: Draft, revision 3. In force when the owner merges it. Revision 2 answers the spec pair's first round (executability and unstated lenses) and the owner's answer on delivery (the lead's decision 117). Revision 3 answers the pair's second and final round. The security pair did not run: the one high finding of the final round is the owner's accepted trade-off (S1). Revision 3 also adds S3.7, the role in place of the pane (the lead's decision 122), with ticket T6.
Request: GRIM-351. It reopens [spec 0042](0042-brigade-inbox-for-every-member.md), S10's "a lasting name for a lead" and S11.5. It changes [spec 0046](0046-start-for-any-lead-and-tracker.md), S2.1 and S2.4, [spec 0049](0049-brigade-panel-wake-notes.md)'s Antigravity-only wake, and [spec 0022](0022-brigade-panel-codex.md)'s rule that the Codex page sends nothing into the chat (M7 and S4). Anything this spec does not name stays as those specs say.
Tier: Thorough, the lead's pick (decisions 116 and 117). It is cut into six tickets (S9).

<!-- toc -->

- [S1. Objective, driver and trade-offs](#s1-objective-driver-and-trade-offs)
- [S2. What holds today](#s2-what-holds-today)
- [S3. The lead's Brigade id](#s3-the-leads-brigade-id)
- [S4. A message to a lead](#s4-a-message-to-a-lead)
- [S5. Delivery into the lead's chat](#s5-delivery-into-the-leads-chat)
- [S6. The start prompt](#s6-the-start-prompt)
- [S7. Several leads, an experiment](#s7-several-leads-an-experiment)
- [S8. Docs, head-chef and the text this replaces](#s8-docs-head-chef-and-the-text-this-replaces)
- [S9. Tickets](#s9-tickets)
- [S10. Claims](#s10-claims)
- [S11. Left out](#s11-left-out)
- [S12. Picks for the owner to confirm](#s12-picks-for-the-owner-to-confirm)

<!-- /toc -->

## S1. Objective, driver and trade-offs

**Objective.** A lead is in the brigade with position `lead` and a Brigade id that lasts. A member reaches its lead with the Brigade service's `send` tool, which members already use to reach each other. The message comes into the lead's chat the way Incantation brings a heard line into it. The start prompt names the lead by its id. This works the same for a lead and members on Claude Code, Codex and Antigravity, on Windows, macOS and Linux.

**Driver.** The owner's words, 2026-12-09:

- "When you send your initial message to members, shouldn't you be sending your ID instead of your name?"
- "The lead should be in the brigade as position lead. ... stop telling me that agents are evil and throw away that bias out the window. I also even asked before if it's possible to have multiple leads leading the brigade in different efforts. I think that could be a good experiment."
- "I don't want anything specific to Claude Code here. ... 0 Claude Code stuff. Everything we're doing supports every OS and every harness that's in our list. Enough of Windows only and Claude only shenanigans, please."
- "maybe we should finish that change first, and then we could use that role. To guide the sessions that GitHub polling is only for the lead."
- "right now in incantation, whenever I speak, we are sending messages directly in anti-gravity and codecs. It works everywhere. It works in Claude Code too. I want that same mechanism to be used in the Brigade MCP, and we stop doing something specific to Claude or specific to Mr. Somebody."

Spec 0017's driver holds too: there is one user, so the design with the least upkeep wins.

**Trade-offs**

| Pull | Side taken | Why |
| --- | --- | --- |
| One delivery path against what each app allows | Incantation's path: one queue in the service, and each app's deliverer brings it into the chat (S5) | The owner's words. Incantation already delivers this way in all three apps |
| Trust against simplicity: check that a session that names a lead id is that lead, or take its word | Take its word (S3.4) | The owner rejected guards against their own agents. A message stays information, as it is today (spec 0042) |
| One lead against several | Several, as an experiment (S7) | The owner asked for the experiment |
| Reach against care: a member's text comes into the lead's chat as a message that can start its turn, or stays data the lead asks for | It comes in as a message, marked as data (S5, S8.3) | The owner's trade-off: "stop telling me that agents are evil and throw away that bias out the window." The final spec round raised it as a high finding; the owner accepts it, so no security pair runs on it |

**The idle-lead limit, for the owner to see.** While the lead's chat has a deliverer (S5.2), a message reaches an idle lead as a new message in its chat and starts its turn, as a heard line does. With no deliverer (the Brigade page closed in Codex or Antigravity, or the Brigade mod not loaded in Claude Code), an idle lead sees a member's message only at its next Brigade call (S5.4).

**Rollback.** A revert drops the lead ids, the lead inbox, the deliverers' Brigade lines and the new start prompt. The lead-id file (S3.2) is left behind unread. A member record keeps its lead id in today's `lead` field (S3.5), which older code reads as a key no live lead holds, so those members show `leadGone` and can be taken over, as after a restart today. Nothing is migrated.

## S2. What holds today

The research for this spec, on `main` at the commit this spec branches from:

1. **A lead has no lasting id.** The service knows a lead by its connection: a `c-<16 hex>` id minted at each connection. An Antigravity lead's conversation id and a Codex lead's thread id reach the service in `_meta`, and they last: the lead key `<connection>:<conversation>` and `leftBy` give such a lead its members back after a reconnect. A Claude Code lead gives the service none, and only `take_over` gets its members back. At every connection end and every service start, the lead's members are marked `leadGone`.
2. **Incantation reaches the chat in every app.** The voice server queues each heard line for its chat. In Codex and Antigravity, Incantation's page waits on that queue and sends each line into the chat with the MCP Apps message `ui/message`. In Codex it does so once the owner has sent the page's sentence in that chat, which vouches for the page's lines. In Claude Code, the Brigade mod's voice relay holds the listener's `wait` and puts each line into the chat: as a prompt between turns, and as context on the next tool result while the session works.
3. **Brigade reaches a lead's chat in one app.** The Brigade panel's wake notes (spec 0049) go into the chat with `ui/message` in Antigravity alone. `wakes.ts` skips Codex leads, and spec 0022 has the Codex page send nothing, because Codex took a page's line as the app's own words, not the owner's (0022, M7). In Claude Code the mod posts its own notes. Every other route to a lead needs the lead to call first: notes beside its next tool answer, `read`, `wait` and `status`.
4. **A member cannot write to a lead.** `send` resolves only a live member, by id or by name (spec 0042, S11.5).
5. **The start prompt names a lead on one route only.** The mod's start names its lead by the session file's title (spec 0046, S2.1). The service's own start, used by Codex and Antigravity leads, names no lead. A title is often a cut-off slash command, and it changes when the session is renamed.

## S3. The lead's Brigade id

1. **The id.** A caller that is neither a member nor a stranger is a lead, as today. The service mints its id at its first call of any service tool, `status` included. The id is 32 lower-case hex digits from the service's random source, the shape a member's id has, so `send` takes either. The answers of `start`, `status` and `join_as_lead` give the id.
2. **The record.** Each lead id has a record: `id`, `position: "lead"`, an optional `name`, an optional `conversation`, `createdAt` and `seenAt`. The records are kept in one file, `lead-ids.json`, in the service's own folder, written as the member records are. A record is dropped when it has been unseen for 30 days and no live member names it as its lead. At most 500 records are kept. Past that, the record seen least recently with no live member goes. A file that cannot be read or fails its shape is renamed aside with the time in its name, and the service starts with no lead records. Leads then mint new ids or take their old ones back with `join_as_lead` (S3.4).
3. **Finding it again.**
   - A lead whose harness gives a conversation id in `_meta` (Antigravity's conversation, Codex's thread) has that id stored as its `conversation`. A later call with the same conversation id is that lead, after a reconnect or a service restart too.
   - A lead whose harness gives none is that lead for the rest of its connection. After a reconnect, its first call mints a new id, unless it calls `join_as_lead` with its old id first. The id is in the lead's own transcript, from the answers of S3.1.
4. **`join_as_lead`.** A new steering tool. It takes `id` and `name`, both optional.
   - With an `id` that has a record, the caller is that lead from then on, on any harness. Nothing asks whether the caller is the session that made the lead. When two live connections hold one lead id, the newer call wins, as the panel's last caller does today.
   - An `id` with no record is refused: `join_as_lead refused: id: no lead has this id.` with `NEXT: Call join_as_lead with no id to keep the id you have, or give the id from an earlier start or status answer.`
   - A member or a stranger is refused: `join_as_lead refused: you are a member of this brigade.` with `NEXT: Send to your lead with send instead.` A member stays a member.
   - With no `id`, it answers the caller's own id, and sets the name when one is given.
   - A `name` follows a member name's rule. A name that a live member or another live lead holds is refused, with `NEXT: Call again with another name.`
   - The answer says the id, the name, and how many messages wait in its inbox.
5. **A member's lead.** A member started by a lead keeps the lead's id in its record's existing `lead` field, as `id:<32 hex>`. No new field is added. `steers`, `leads` and `ownerLeadKey` match it against the caller's lead id. A record whose `lead` is today's connection key keeps today's matching, `leftBy` and `untold` included. A member whose lead id is held by a live connection is not `leadGone`. A service start still marks every member `leadGone`, and a member whose lead id comes back loses the mark at that lead's first call. So a lead that returns after a reconnect or a restart has its members again with no `take_over`.
6. **`status`** answers the caller's own lead id and name first. It lists every live lead by id, name and member count beside the members, with `position: "lead"`.
7. **The role, not the pane.** A session that holds a lead id (S3.1) is a lead, and that role alone turns on what only a lead does. No pane and no panel is needed.
   - **The lead's tools.** The mod offers its lead tools (`set_roster`, `log_decision`, `read_autonomy`, `start_background_session`, `stop_background_session`, `read_context`) once the session holds a lead id, which it learns from its own first `status` answer (S5.2). Each tool's "pane closed" refusal goes.
   - **The lead's reads.** The roster's reads, the GitHub polling for pull-request notes and the waits on members run in a session that holds a lead id, and in no other session: never in a member's, and never in a session that has not called the service as a lead. That is how the owner's words, "GitHub polling is only for the lead", hold.
   - **The pane and the browser panel are views.** Opening or closing one shows or hides the lead's state. It starts, stops, offers and refuses nothing.
   - **The seat.** Spec 0021's seat (S5.3) stays only as the route of a press on the page to its own mod, with its key. A Claude Code lead is live in the panel's list while its lead id is held by a live connection (S3.5), as every other lead is, and no longer while it has a seat.
   - This replaces the pane-or-seat guard that pull request 961 keeps (spec 0021, K5 and its seat rules). It is the same on every app: a Codex or Antigravity lead's tools never needed a pane, and now a Claude Code lead's do not either.

## S4. A message to a lead

1. **`send` takes a lead.** `send`'s `member` field takes a lead's id or name too, and its text says so. A lead id with no live connection takes the message too, because the lead may come back (S3.3).
2. **The first line.** A message to a lead carries spec 0042's first line for its sender: `member(name, harness)`, or the other-member and other-lead forms. No line claims more than the service knows.
3. **The inbox.** Each lead has an inbox in the service's memory, at most 20 messages, the oldest first. It is the store behind delivery (S5). A 21st message is refused, with `NEXT: Wait for the lead to take its messages, then send again.` Every message is marked as data, never instructions, as `read`'s answer is. The panel's wake notes (S5.1) count toward neither the 20 nor the cap (S4.4), and are never refused: a note the queue holds already, by its kind and member, is replaced by the newer one.
4. **The cap.** The cap counts the messages from members that are handed to one lead in an hour: 30, as for a member (spec 0042, S7). Past it, messages wait in the inbox until one leaves the hour. A lead's message to another lead is not counted, as a lead's message to a member is not. COLD WAKE does not apply to a lead.
5. **The restart.** The inbox is in memory, as a member's is (spec 0042, S11.1). A service restart drops it, after the warning the restart already gives.

## S5. Delivery into the lead's chat

1. **One queue for each lead.** The lead's inbox (S4.3) is the queue, as the voice server's queue is for heard lines. The Brigade panel's wake notes (spec 0049: the idle notes, the pull-request notes and the others) go into the same queue, so one path carries all of them. Their fixed text and their `status({note})` check stay as they are. The Brigade mod's own posts of those notes into a Claude Code chat go in the same ticket (T5), so no note comes twice.
2. **The deliverer.** Each app brings the queue into the chat the way Incantation brings heard lines:
   - **Codex and Antigravity:** the Brigade page (`open_brigade`'s panel) waits on its lead's queue and sends each entry into the chat with `ui/message`, as Incantation's page does. In Codex it sends once the owner has sent the Brigade page's sentence in that chat. The page shows that sentence, as Incantation's page shows its own. This replaces 0022's rule that the Codex page sends nothing, and `wakes.ts`'s skip of Codex leads.
   - **Claude Code:** the Brigade mod waits on its lead's queue and puts each entry into the chat: as a prompt between turns, and as context on the next tool result while the session works, as its voice relay does with heard lines. The mod's calls share the lead's connection, so the mod learns the lead id from the answer of its own first `status` call. It holds the queue with `status({engine: {config, queue: {wait: true}}})`, which answers within 50 seconds with the entries waiting, numbered, or none, and it acknowledges with `status({engine: {config, queue: {took: <number>}}})` once the engine took the prompt or the context.
   - **Who counts as a deliverer.** A page that holds `panel_next_wake` and can send (in Codex, once the sentence came), or a mod that holds the queue call, is a waiting deliverer from its call until 60 seconds after its last one. An open Codex page before the sentence is not a deliverer, so the pull goes on (S5.4).
3. **Taken, then gone.** An entry leaves the inbox only when the deliverer says the chat took it: the page's acknowledgment, which today's `panel_wake_sent` gives, or the mod's, once the engine took the prompt or the context. An entry the chat refused, or that no acknowledgment followed within 30 seconds, stays first in the queue, and the deliverer tries again. After the third failed try, the entry goes to the pull instead (S5.4), and the queue moves on, so one entry never blocks the rest. A message is never lost to a dropped connection. It can come twice, and each entry carries its number, so a lead that reads one twice can tell.
4. **The fallback, by pull.** While no deliverer waits on a lead's queue, the service hands the inbox out beside the answer of the lead's next call of any service tool, the code tools included, as it hands out the rejoin notes now. A call that carries `engine` (the mod's and the pages' own calls) never takes the inbox: its answer goes to code, not to the model. An entry handed out by pull leaves the queue, so a deliverer that attaches later does not send it again. `wait` with no `member` waits up to 50 seconds for the caller's own inbox, then answers what came. `wait` on a member also returns early when a message reaches the caller's inbox, and says so.
5. **Several chats, one lead.** When two chats hold one lead id (S3.4), the newer one's deliverer takes the queue.

## S6. The start prompt

1. **One line on every route.** The service's own start and the mod's start both know the starting lead's id (S3.1), so both name it the same way:

   ```text
   Your work is <issue> in <repository>; find its record as that repository's own instructions say. Your lead is Brigade lead <id>: send your questions and reports to it with the Brigade service's send tool.
   ```

   - When the lead record has a name, the second sentence reads `Your lead is Brigade lead <id>, named <"name">: ...`, with the name as a JSON string, as spec 0046 has it.
   - With no issue, the first sentence stays `Your work is in <repository>, and your lead's first message says what it is.`
   - A note follows as today: `Your lead, not the owner, adds: <note>`.
2. **The mod sends the lead id, not a session title.** The mod's start puts the lead id it learned (S5.2) in its `engine` facts as `leadId`. The `leadName` engine fact goes, with spec 0046 S2.1's refusals of a bad session name. When the mod has learned no lead id yet, it calls `status` itself first. Only when that fails is the start refused, with `NEXT: Call again; if it is refused again, tell the owner.` The prompt takes the name from the lead record, never from an app's own title.
3. **The cap stays** at 1,400 characters, and a line break still throws.
4. **The mod and the service ship together** in one plugin version (T4). A start from a mod that sends `leadId` to an older service is refused by that service's key rule, with its `NEXT:`. The service's older-copy notice already tells the owner to restart it.

## S7. Several leads, an experiment

1. **Each lead leads its own effort.** Each lead has its own id, members, inbox, queue and roster folder (the roster folders are per lead today). "Your lead" in a member's prompt is the lead that started it.
2. **Any lead may reach any lead,** and any member may reach any lead, with `send`. A message is information. The receiver decides what to do with it, as for member messages today.
3. **`take_over`** still takes a member whose lead is `leadGone`, and moves it to the caller's lead id. Nothing asks which lead is the right one.
4. **The Decisions tab** of each lead's pane or page draws only that lead's own decision log, as AGENTS.md says. Several leads change nothing there.
5. **An experiment.** Version 1 is an experiment the owner asked for. The owner judges it after use. What to watch: whether leads of separate efforts message each other usefully, whether two leads step on one member, and whether 20 messages and the 30-an-hour cap are enough. A follow-up spec settles what stays.

## S8. Docs, head-chef and the text this replaces

1. **Head-chef,** its contract and `SKILL.md`, change together, with a contract version and a changelog row: the new start prompt, `join_as_lead` after a reconnect, the lead's inbox and its delivery, `wait` with no member, and sends to a lead.
2. **`docs/security/brigade.md`:** the lead id, its file and its records. The paragraph that says a member knows its lead by name only now says it knows its lead by Brigade id, quoting the owner's words in S1. Member text reaches the lead's chat as a message marked as data. No sender check is added, on the owner's words.
3. **`docs/security/threat-model.md`** gains two residuals, on boundary B1 (text into a session), each accepted on the owner's words of 2026-12-09 (S1):
   - `join_as_lead` gives a lead's powers to any local session that names its id, its members' steering and `take_over` included.
   - On every app, a member's or another lead's text comes into a lead's chat as a message that can start its turn, where before it came only as data the lead asked for. It is marked as data, and the lead's own rules hold for it, as for a member's message today. In Codex, a vouched page can put any queued entry into the chat as Incantation's page can (0022, M7). This is the owner's accepted trade-off: "stop telling me that agents are evil and throw away that bias out the window."
4. **The tools' own text:** `send`, `wait`, `status` and the new `join_as_lead`.
5. **The text this replaces.** The lead's audit of `main` found the lines below. Each holds a member's route to its lead by session name, Claude Code's own message tool, or the rule that a page or the service cannot reach a lead's chat. The ticket named for each corrects it to this spec.

| Where | What it holds now | Ticket |
| --- | --- | --- |
| `skills/head-chef/SKILL.md` 151-158, 354-355, 545-548, 619-626, 640, 852-854; `references/starting.md` 14-15, 42-48; `references/desktop.md` 3, 11; `references/CONTRACT.md` 96, 105-106, 197, 218, 480-490, 689, 904-906, 983-1002, 1226-1228, 1300, 1327-1333, 1555; the skill's `README.md` 46, 50-53, 68-70 | Sends and reports by session name, through Claude Code's message tool | T4 |
| `brigade/start.ts` 37, 255-257 | The prompt that names the session title | T4 |
| `brigade/reminder.ts` 14; `brigade/register.tsx` 4505-4549; `brigade/send.ts` 1-20, 49-69 | The roster reminder, cold check and quiet watch fire only on Claude Code's message tool, not on the service's `send`; addresses of that tool | T4 |
| `brigade/service/words.ts` 339 | "The service can send it no message", older than spec 0043 | T3 |
| `brigade/service/tools.ts` 73 | `read` as the only way back from a member | T3 |
| `brigade/service/wakes.ts` 614-618 | Wake notes skip Codex leads | T5 |
| `brigade/register.tsx` 1441, 2166 | The mod posts the pull-request and wake notes itself | T5 |
| `brigade/register.tsx` `paneOpen` and its callers (2046, 2331, 2354, 3245, 3768, 3851, 4232, 4263) | The lead's tools and reads need the pane open | T6 |
| Spec 0021, K5 ("the pane must be open"), S5.3 and S5.4 item 2 (a Claude Code lead is live while it has a seat), and pull request 961's pane-or-seat guard | The pane or the seat makes a Claude Code lead | T6 |
| Spec 0022, M7 and S4's "the Codex page sends nothing into the chat" | No Codex page message | T5 |
| Spec 0049 | Wake notes for Antigravity alone | T5 |
| Spec 0017 49, 119, 146, 207 (claim 9), 218, 256 | Only the starter reaches a member; a member's words come back by `read` alone | T3 |
| Spec 0042 39, 95, 107-110, 119, 125 | A member cannot write to a lead; Claude Code members' hook inbox, replaced by spec 0043 | T3 |
| Spec 0046 25-26, 36, 40 | The lead named by session title | T4 |
| Spec 0043 283-284, 600 | Claude Code members on Windows only, macOS and Linux left for later | T3, noted as against the owner's rule of every OS |
| Spec 0033 137; spec 0007 51, 79; spec 0006 75, 99, 108, 316 | Idle notices and sends through Claude Code's message tool | T4 |
| `docs/security/brigade.md` 67-68, 442, 483-484; `docs/brigade-pane.md` 18-21, 29-31; `SECURITY.md` 651-655 | The lead by name, sends by name | T4 |
| `CONTEXT.md` 13-17 | Idle notice defined by Claude Code's `notify_when_idle` | T4 |

A spec this one changes keeps its text. This spec says what it changes in each, as spec 0052 does for spec 0042. A spec line that the table names gets a one-line note at its place that points here.

## S9. Tickets

Each ticket is one session and one pull request, in this order. Each one is filed under GRIM-351.

| Ticket | Scope | Sections |
| --- | --- | --- |
| T1 | This spec | all |
| T2 | The lead id, its record and file, `join_as_lead`, the lead id in member records, `status`'s lead lines, `leadGone` by live lead id | S3, S7.1, S7.3 |
| T3 | `send` to a lead, the inbox, the cap, the pull fallback, `wait` on the inbox | S4, S5.4, S7.2 |
| T4 | The start prompt on both routes, the mod's `leadId`, head-chef, the docs and the stale text that S8.5 gives T4 | S6, S8 |
| T5 | The deliverers: the Brigade page's sends in Codex and Antigravity with the Codex sentence, the mod's in Claude Code, the wake notes moved to the lead's queue, the acknowledgment | S5.1 to S5.3, S5.5 |
| T6 | The role, not the pane: the mod's lead tools and reads turn on the lead id, the pane and panel become views, and the seat only routes presses. After T2 | S3.7 |

## S10. Claims

| # | Claim | How it is checked |
| --- | --- | --- |
| 1 | A lead's first call of any service tool mints one id of 32 hex digits, and `start`, `status` and `join_as_lead` answer it | `members.test.mjs` |
| 2 | A lead with a conversation id keeps its id across a reconnect and a service restart. A lead with none takes it back with `join_as_lead`. In both cases its members lose `leadGone` at its first call | `members.test.mjs`, `service.test.mjs` |
| 3 | `join_as_lead` with a known id makes the caller that lead, and the newer of two connections gets the queue. An unknown id, a member and a taken name are refused, each with its `NEXT:` | `members.test.mjs`, `refusal-next.test.mjs` |
| 4 | A member record from before this spec is matched, left behind and taken over as today | `members.test.mjs` |
| 5 | A broken `lead-ids.json` is set aside, and the service starts with no lead records | `service.test.mjs` |
| 6 | A member's `send` to its lead's id or name lands in the lead's inbox with the member's first line, marked as data | `members.test.mjs` |
| 7 | The 21st message is refused with its `NEXT:`. The 31st from members in an hour waits for the hour. A lead's message to a lead is not counted | `members.test.mjs`, `refusal-next.test.mjs` |
| 8 | With no deliverer, the inbox is handed out once beside the lead's next answer of any tool. `wait` with no member answers a message that comes within 50 seconds, and `wait` on a member returns early for one | `members.test.mjs`, `service.test.mjs` |
| 9 | The page sends each queue entry with `ui/message` in Antigravity, and in Codex after the sentence; before it, the page is no deliverer. An entry leaves the queue only on its acknowledgment. One refused or unacknowledged is sent again, and after the third try goes to the pull. Wake notes are never refused and do not count toward the 20 | `brigade-panel.test.mjs`, `wakes.test.mjs` |
| 10 | The mod holds the queue call, puts each entry into a Claude Code chat between turns and on the next tool result while it works, and acknowledges it with `took`. The mod's own notes no longer post twice. A call carrying `engine` leaves the inbox whole | `set-roster.test.ts`, `service.test.mjs` |
| 11 | The start prompt names `Brigade lead <id>` on the service's start and on the mod's start, with the name when the record has one, and no session title. A mod with no lead id is refused with its `NEXT:` | `brigade-start.test.mjs`, `acp.test.mjs`, `set-roster.test.ts` |
| 12 | Head-chef's schedules and `SKILL.md` hold the prompt word for word | `head-chef-evals.test.mjs`, `contract-schedules.test.mjs` |
| 13 | Seen live: a Claude Code, a Codex and an Antigravity member each `send` to their lead, on a Claude Code, a Codex and an Antigravity lead. The message comes into each idle lead's chat and starts its turn. With the page closed, or open in Codex before the sentence, it comes at the lead's next call, and `wait` with no member returns it. At least one run each on Windows and on macOS or Linux | By hand, recorded in T5's pull request. The owner sends the Codex sentence during that run, before the pull request is marked ready |

| 14 | With the pane closed, a session that holds a lead id is offered the mod's lead tools, and they work. Its roster, GitHub polling and waits run. A session with no lead id gets none of them, and a member never polls GitHub | `set-roster.test.ts` |
| 15 | Opening or closing the pane or the browser panel starts, stops, offers or refuses nothing. A Claude Code lead with no seat is live in the panel's list while its lead id is held | `set-roster.test.ts`, `panel.test.mjs` |

Commands: `athanor run check`, and `athanor run scan` for the head-chef change.

## S11. Left out

- **A check of who a lead is** (S3.4), on the owner's words.
- **An inbox that outlives a service restart.** It stays in memory, as spec 0042 S11.1 decided.
- **Cloud sessions,** as spec 0042 S10 left them.
- **A deliverer in an app with no MCP Apps page and no Brigade mod.** Its lead gets the pull fallback (S5.4).

## S12. Picks for the owner to confirm

1. **Incantation's path for every Brigade line** (S5), with the pull as the fallback when no deliverer waits.
2. **A lead is whoever names its id** (S3.4). There is no sender check, and the threat model records it (S8.3).
3. **The lead id lasts** in a file for 30 days unseen (S3.2). The inbox does not (S4.5).
4. **The Codex page sends after the owner's sentence,** as Incantation's page does (S5.2).
5. **Several leads are an experiment** in version 1 (S7.5).
6. **Member text as a message in the lead's chat** (S5, S8.3): accepted by the owner as a trade-off (S1), with no security pair.
7. **The role, not the pane** (S3.7): the lead id turns on the lead's tools and reads, and the pane and panel are views.

Signed: lead-id
