# An adapter learns of a change by a held call

Decided in GRIM-426, and built in GRIM-438.

**The need.** The panel's page asked for the whole snapshot every 2.5
seconds, and Claude Code's Brigade pane, since taken out, ran five timers of its
own. Each adapter asking on a
timer costs work while nothing changes, and is late when something does.

**Decision.** The service gives each answer a `version`, a number that names its
content for that lead. New content gets the next number, and content that comes
back has the number it had, while it is among the last 64. It also keeps an
`epoch`, a random id made at each start. An adapter asks with the `epoch` and
`version` it last drew. The service answers at once when the epoch differs or the
snapshot built now differs. Otherwise it holds the call until one does, or for 20
seconds, and then answers that nothing changed. The adapter draws and asks again.
One held call is open per adapter, and a held call holds up no restart.

While a call is held, and only then, the service builds the snapshot again
twice a second and compares. It reads its own memory and files for that. Its
reads of what changes outside it keep their own pace, once for all adapters:
its `gh` every minute for a repository while a lead is looked at, and Codex's and
Antigravity's usage every 30 minutes. That read comes after five minutes when a
5-hour limit is above 80 percent or the last read gave no limit, and sooner than
30, but never under five, when a limit resets before then.

**What it costs.** Each open adapter keeps one call waiting, and two builds a
second with it. A build of a full lead, 50 cards and 500 decisions, took 8 ms on
the machine this was written on. A lead whose members report often redraws often,
at most twice a second.

**Alternatives.**

- **Waking a held call from a notice of each source:** some changes come with
  no notice, such as a member that stops answering or a file that another
  program wrote. A source that someone forgets to connect would go stale with
  no sign of it. It stays open should the builds ever cost too much.
- **A number that only grows:** two pages of one lead that search for different
  things would change each other's number at every build, and no call of theirs
  would be held.
- **Server-sent events:** an `EventSource` cannot send the browser page's
  bearer token, so the token would move into an address.
- **A socket:** it adds a second channel with its own sign-in.
- **A server push to an MCP App page:** the apps carry tool calls to the page,
  not server pushes.
- **Why 20 seconds:** it sits under the page's 30-second patience, as the wake
  queue's hold does.

## How this was decided

- **GRIM-426.** The decision. GRIM-438 built it.
- **GRIM-615.** Usage is read every 30 minutes, where it was every five.
- **2026-12-23.** GRIM-613 took in the pace of the usage reads.
- **2026-12-25.** GRIM-678 took the Brigade pane out, and its words here with it.
