# Brigade service design patterns

<!-- toc -->

- [One service, many shims](#one-service-many-shims)
- [The hello settles who is calling](#the-hello-settles-who-is-calling)
- [Every harness through one adapter shape](#every-harness-through-one-adapter-shape)
- [A start is a fixed sequence](#a-start-is-a-fixed-sequence)
- [A request is held, never allowed by a model](#a-request-is-held-never-allowed-by-a-model)
- [Messages wait in an inbox](#messages-wait-in-an-inbox)
- [A lead's inbox is a queue into its chat](#a-leads-inbox-is-a-queue-into-its-chat)
- [Code tools read local disks and run nothing of the worktree's](#code-tools-read-local-disks-and-run-nothing-of-the-worktrees)
- [Refusals come from fixed tables](#refusals-come-from-fixed-tables)

<!-- /toc -->

## One service, many shims

Each harness starts a shim as its MCP server. The shim passes each message to
the account's one service over a pipe, and starts the service when none
answers. The service outlives the session that started it and exits when no
connection or member needs it. A test copy of the plugin gets its own service
and data folder, so a new version can be tried while sessions use the
installed one. A newer shim gets a service of its version once no member is
live.
[One service decision](../../adr/0042-one-service-per-account-and-one-per-test-copy.md) ·
[Restart decision](../../adr/0039-the-service-restarts-on-the-owners-word.md)

## The hello settles who is calling

A connection is settled once, at the hello: a member by the id its shim
brings or by a launch folder inside a live member's worktree, a lead
otherwise, and a stranger when the id is unknown. A lead's first call of any
tool mints its Brigade id, and a later call with the same conversation id, or
`join_as_lead` with the id, is that lead again. What a caller may see and
steer follows from that: a lead steers the members it started or took over,
and a member's connection never gets `answer`, `take_over` or `admit`. A
stranger may call nothing.
[Who may do what](../../security/brigade.md#the-brigade-service) ·
[Lead id decision](../../adr/0051-a-lead-is-whoever-names-its-brigade-id.md)

## Every harness through one adapter shape

Antigravity, Codex, Claude Code and an agent the owner names each run as a
child of the service that speaks the Agent Client Protocol, one JSON-RPC
message a line. Each adapter only says where it may start, how its program is
found and what its agent reports. The rules for callers, inboxes and requests
live in one place, the same for every harness.
[Claude Code on ACP](../../adr/0041-claude-code-members-run-over-acp.md)

## A start is a fixed sequence

A start checks the folder and the harness's trust, fetches origin, makes a
locked worktree at the fetched commit, installs the repository's packages
from its lockfile, sets the model, the effort and then the mode, and sends a
fixed first turn. A worktree that cannot be made, or an agent that does not
open, ends the start in fixed words and leaves no lock. A failed fetch or
install is told in the answer, and the start goes on.
[Start decision](../../adr/0043-a-start-fetches-origin-and-installs-from-the-lockfile.md) ·
[Harness trust](../../adr/0037-a-member-starts-only-where-its-harness-trusts.md)

## A request is held, never allowed by a model

A member's permission request is held whole. The lead reads it and denies it
with a reason or passes it to the owner; either way the member carries on. Only
the owner's press in the Brigade panel or pane allows, with a key the service
gave that pane alone, and the pass covers exactly the input the owner saw.
The service's own allow covers one fixed case: a member code tool, called by
an Antigravity member or by a Claude Code member under the plugin's adapter.
[Owner allows](../../adr/0036-only-the-owner-allows-a-members-request.md) ·
[Pane key](../../adr/0045-a-pane-key-comes-back-only-by-the-shims-proof.md) ·
[Code tools allow](../../adr/0044-member-code-tools-run-on-the-services-own-allow.md)

## Messages wait in an inbox

Each live member has one inbox in the service's memory. A send to an idle
member is delivered; to a working member whose harness takes steering, it is
taken into the turn at the next tool call; otherwise it is held and goes out
in order when the member is idle. The lead alone interrupts or pauses a member
it steers. A member idle for over an hour takes a send only when the first line
names a cold wake.
[Inbox decision](../../adr/0040-any-session-sends-to-any-live-member.md) ·
[Mid-work decision](../../adr/0047-a-message-reaches-a-working-member-at-its-next-tool-call.md)

## A lead's inbox is a queue into its chat

Each lead has an inbox of at most 20 messages in the service's memory, and
the panel's wake notes join it there. A deliverer that waits on the queue,
the Brigade page or the Brigade mod, brings each entry into the lead's chat
and says when the chat took it; only then does the entry leave. After three
failed tries an entry goes to the pull. While no deliverer waits, the inbox
rides beside the lead's next answer of any tool, except a call that carries
`engine`, whose answer goes to code. `wait` with no member waits on the inbox.

Only what matters wakes a lead (GRIM-403). A member's message that says only
moving, begins `PROGRESS:`, or repeats one it sent that lead in the last hour
is routine. A deliverer is not handed a routine message until a message that
wakes the lead goes with it, the Brigade mod says the lead's turn runs, or 15
minutes pass. The routine kinds are a closed list: every other message wakes
the lead, and needs no tuning.

The rule lives once, in [`routine.ts`](../../../brigade/routine.ts), which the
lead inbox, the panel's wake notes and the Brigade mod import (GRIM-425). It
covers a member's turn end too. The service keeps a member's last word in its
turn, the last message it wrote or a message it sent its lead, whichever came
last. When the turn ends idle on a routine word or such a message, the record
gets `routineEnd`, equal to its `stateAt`: a time, never the text. A wake note
for that idle, and a pull request note the mod's rule calls routine, wait as a
routine message does. A page sees no turn of its lead's to ride, so they go
with the next wake note that wakes the lead, right after an inbox line that
wakes it goes to the page, or once the first has waited 15 minutes. A message
to a lead from a session the service runs no member for carries the folder
that session's connection gave, beside its text and never in it, so the
Brigade mod can match it to a session it tracks by file.
[Delivery decision](../../adr/0052-brigade-lines-reach-the-leads-chat-by-incantations-path.md)

## Code tools read local disks and run nothing of the worktree's

The code tools take a file's full path from any chat, open only local paths,
and run language servers the service installed. A project's own TypeScript
runs only for Claude Code, in a checkout Claude Code's list trusts. A member or
a Claude Code lead changes its own worktree; any other change needs the
caller's own app to trust that checkout. A change that would touch a file
outside, through a link, or changed meanwhile changes nothing.
[Code tools](../../security/brigade.md#the-brigade-service)

## Refusals come from fixed tables

Every refusal, start failure and restart notice is a fixed sentence from the
service's word tables, followed by a `NEXT:` line. An agent's or a program's
own error text goes to the service log, never into an answer, a record or a
start log.
[Refusals rule](../../../AGENTS.md#refusals)
