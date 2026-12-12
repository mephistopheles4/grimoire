# Spec: a Brigade message mid-work, interrupt and pause, version 1

Status: Draft. In force when the owner merges it.
Request: GRIM-332. It changes [spec 0042](0042-brigade-inbox-for-every-member.md), S4.2, S6 and S10's line on handing an Antigravity or Codex member a message while it works. What it does not name stays as it is there.
Tier: Standard, the building session's pick, which the lead accepted.

<!-- toc -->

- [S1. Objective, driver and trade-offs](#s1-objective-driver-and-trade-offs)
- [S2. What was measured](#s2-what-was-measured)
- [S3. A message to a working member](#s3-a-message-to-a-working-member)
- [S4. Interrupt and pause](#s4-interrupt-and-pause)
- [S5. The cap on wakes](#s5-the-cap-on-wakes)
- [S6. Docs and head-chef](#s6-docs-and-head-chef)
- [S7. Claims](#s7-claims)
- [S8. Left out](#s8-left-out)
- [S9. Picks for the owner to confirm](#s9-picks-for-the-owner-to-confirm)

<!-- /toc -->

## S1. Objective, driver and trade-offs

**Objective.** A working member takes its lead's message during its turn, at its next tool call, and goes on. The lead can also end a member's turn and keep its session: `pause` leaves the member idle with its context, and `interrupt` does the same, then hands the member the lead's message as its next prompt.

**Driver.** Before this spec, a message to a working member waited until that member was idle. On 2026-12-08 a member that worked through eight pieces in a row held its lead's messages for all of them, a 15-minute check at each. The owner, by voice: "Brigade shouldn't queue messages like that. ... we should almost be interrupting the sessions to tell them, like, what if there's a major correction, right?" Later the same day: "I don't know why we're not allowing the lead to pause sessions. That doesn't sound good." Spec 0017's driver holds too: one user, so the lowest upkeep wins.

**Trade-offs**

| Pull | Side taken | Why |
| --- | --- | --- |
| Interaction against focus: every message mid-work, or only ones the lead marks urgent | Every message mid-work by default; `interrupt` is the urgent one | The owner's direction. A message mid-work does not stop the work: the member reads it and decides |
| Reach against upkeep: a hook that adds the message to a tool's result on Antigravity too, or only the adapter's own route | Only the adapter's own route | Nobody has measured whether a hook runs under `agy acp`, and the hook would start a process at every tool call of every Antigravity session (S8) |
| Control against simplicity: a member may interrupt or pause another | Only the member's steering lead may | One member ending another's turn is a new power. Nothing asked for it |

**Rollback.** A revert restores spec 0042's `send`. The pause mark lives in memory alone, and nothing is migrated.

## S2. What was measured

On 2026-12-08, Windows 11, in a throwaway git folder, a raw ACP client spoke to each adapter as the service starts it. Each prompt was short: run a 20-second `ping`, then a steer or a cancel. Each session was ended afterwards. The record is on GRIM-332.

| # | Harness | Finding |
| --- | --- | --- |
| R1 | Claude Code, `claude-agent-acp` 0.115.0 | `initialize` answers `_meta.steering.supported: true`. A `_session/steering` request during the turn answered `{"outcome":"injected"}` in 1 ms. The model read it at its next tool step and acted on it in the same turn's reply. The turn kept its `session/prompt` and ended `end_turn` |
| R2 | Codex, `codex-acp` 2.13.0 | The same as R1, `injected` in 5 ms |
| R3 | Antigravity, `agy acp` 1.5.26 | No steering: `_session/steering` answers `-32601 Method not found` |
| R4 | Antigravity | A second `session/prompt` during a turn makes both prompts answer `end_turn` at once while the agent works on: its next prompt waited about 35 s. The message got in, but the service would read the member as idle while it works |
| R5 | All three | `session/cancel` during a tool call: the prompt answers `cancelled` within 50 ms. The next prompt in the same session remembered what the session was told before |

The steering request has a `_meta.steering.idleBehavior` of `promptRequired`: with no turn under way, it answers `{"outcome":"promptRequired"}` and starts nothing.

Not measured: a steer while a permission request waits (the Claude Code adapter's source holds such a steer until the request settles), a helper's turn, the desktop apps, and any of it on another system.

## S3. A message to a working member

1. **The steer.** The ACP adapter of a member keeps whether `initialize` offered steering. While a turn is under way, the prompted one or one the agent started itself (spec 0043, S5.3), `send` puts the message, under its first line (spec 0042, S3.4), into that turn with `_session/steering` and `idleBehavior: promptRequired`.
2. **What the sender is told.** `injected` takes the message out of the inbox. The sender is told `delivered mid-work: <name> reads it at its next tool call, and its turn goes on.` An agent that offers no steering is never asked. `promptRequired` (the turn ended meanwhile), an error, or no answer within 5 seconds keeps the message in the inbox, and it is handed out at the next idle, as before.
3. **A harness that takes none.** Once a member's adapter has answered that it offers no steering, a message to it while it works is held, and the sender is told: `held: <name> is working, and its harness takes no message mid-work. It gets the message when it is idle next; interrupt ends its turn now.` A new program of the member, after a resume, is asked again.
4. **Order.** Held messages are steered one at a time, the oldest first. While a steer is under way nothing is handed out as a prompt: a member that goes idle meanwhile is handed what the steer did not take once it settles, the oldest first, so no younger message jumps ahead.

## S4. Interrupt and pause

1. **Who.** `interrupt` and `pause` are steering tools, each taking `member`. `interrupt` also takes `message`. Only the session that steers the member may call them, as for `stop`. Any other caller is refused with spec 0017's words for a member that is not yours.
2. **Pause.** On a member in a turn, `pause` sends `session/cancel` and waits until the member is idle, at most 10 seconds. It answers one of these:
   - `paused: <name>'s turn was ended, and it sits idle with its session and context. It takes no message until your next send.`
   - `paused: <name> was told to end its turn and has not ended it yet. Once it is idle it takes no message until your next send.` (the 10 seconds passed first)
   - `paused: <name> was idle, and takes no message until your next send.` (the member had no turn to end)
   - `<name> is paused already. Your next send unpauses it.`

   A request the member waits on is answered as cancelled, as ACP's cancel asks of a client, and the lead no longer sees it. A harness with no cancel is refused while its member is in a turn, with the next step to wait for the turn to end or stop it.
3. **While paused.** The member is handed nothing: no held message and no service notice. A send to it is held, and its sender is told: `held: <name> is paused. Its lead's next send unpauses it, and the message goes out after that one.` `status` shows its lead `paused: true`. The mark is in memory alone. It goes when the member ends, and when the service restarts.
4. **Unpause.** A send from the member's own lead, or the lead of its chain, unpauses it, and that message goes first, ahead of any service notice that waits. A member that starts a turn by itself is no longer paused. A compaction of its context that its harness starts is no turn of the member's: it stays paused, and what is held waits on for that send (GRIM-452).
5. **Interrupt.** On a member in a turn, `interrupt` puts the message first in its inbox, then ends its turn as S4.2 does, without the mark. The message is never steered, even by a steer already under way, and at the idle it goes as the next prompt, ahead of any service notice. A harness with no cancel refuses it while its member is in a turn, as `pause` does. It answers `delivered: <name>'s turn was ended, and it took your message as its next prompt, with its session and context.` When the 10 seconds pass first, it answers `held: <name> was told to end its turn and has not ended it yet. Your message is first in its inbox and goes as soon as it is idle.` On a member with no turn under way, `interrupt` is a `send`.
6. **The pane's wake notes.** A `pause` disarms the lead's idle note for that member, as `stop` does. An `interrupt` arms it, as `send` does.

## S5. The cap on wakes

A message taken mid-work starts no turn, so it is no wake (spec 0042, S7.1). The cap neither counts it nor holds it back.

## S6. Docs and head-chef

- **Head-chef**, its contract and `SKILL.md`, under "Sending and idle notices": say what `send` does to a working member on each harness, and add `interrupt` and `pause`, each logged as a decision.
- **`docs/security/brigade.md`**: the tool counts, the steering tools, who may call the two new ones, and in the inbox paragraph where a steered message goes and what `session/cancel` does. A steered message reaches the same transcript and provider as a held one, only sooner.
- **The tools' own text:** `send` names `delivered mid-work` and the unpause, and `interrupt` and `pause` say what they do.
- **The Brigade pane** draws nothing new. The lead reads `paused` through `status`.

## S7. Claims

| # | Claim | How it is checked |
| --- | --- | --- |
| 1 | A lead's and a member's message to a working member whose harness steers are taken mid-work, in order, with their first lines, and no wake is counted | `members.test.mjs` |
| 2 | A turn that just ended holds the message to the next idle. A harness that answered it takes none is not asked again, and the sender is told why | `members.test.mjs` |
| 3 | A pause ends the turn, and the member is handed nothing until its lead's next send, which goes first and unpauses it. A second pause, a pause of an idle member and one whose turn ends late say so. A member that does not steer it is refused | `members.test.mjs` |
| 4 | An interrupt is the steering lead's, ends the turn and hands the message as the next prompt, ahead of what was held. Late, it says so and the message still goes first. A steer in flight does not take it. On an idle member it is a send | `members.test.mjs` |
| 5 | A working member whose harness has no cancel is neither paused nor interrupted, and the refusal names what to do | `members.test.mjs`, `refusal-next.test.mjs` |
| 6 | Over ACP, an agent that offers steering gets `_session/steering` with `promptRequired`, and acts on it in its turn. `pause` and `interrupt` send `session/cancel`, and the session is the same one throughout. A pause of a member that waits on a request answers the request as cancelled | `acp.test.mjs`, with the fake agent |
| 7 | Over ACP, an agent that offers no steering is never asked, and an interrupt still ends its turn and hands the message | `acp.test.mjs` |
| 8 | Seen live (S2): a real Claude Code and a real Codex member take a steered message, and all three keep their context after a cancel | By hand, the record on GRIM-332 |

Commands: `athanor run check`, and `athanor run scan` for the head-chef change.

## S8. Left out

- An Antigravity member mid-work. Its `PostToolUse` command hook can rewrite a tool's result, but nobody has measured whether it runs under `agy acp`, and it would start a process at every tool call of every Antigravity session. A follow-up can measure it.
- A member interrupting or pausing another member.
- A pause that outlives a service restart.
- The issue's note on running the full check once before a push. The lead left it out of this change.

## S9. Picks for the owner to confirm

1. **Every message mid-work** where the harness takes one (S3.1), and `interrupt` is the only urgent form.
2. **The cap leaves a mid-work message alone** (S5).
3. **`interrupt` and `pause` are the steering lead's alone** (S4.1).
4. **Antigravity is held until idle** in version 1 (S8).

Signed: messages-332
