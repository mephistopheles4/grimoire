# An adapter learns of a change by a held call

Proposed in GRIM-426; in force when its code merges.

**The need.** The panel's page asked for the whole snapshot every 2.5
seconds, and the pane ran five timers of its own. Each adapter asking on a
timer costs work while nothing changes, and is late when something does.

**Decision.** The service keeps a `version` for each lead, which grows when
any source of that lead's snapshot changes. It also keeps an `epoch`, a random
id made at each start. An adapter asks with the `epoch` and `version` it last
drew. The service answers at once when the epoch differs or the snapshot
built now differs. Otherwise it holds the call until one does, or for 20
seconds, and then answers that nothing changed. The adapter draws and asks
again. One held call is open per adapter, and a held call holds up no restart.
The only timers left are the service's own reads of what changes outside it:
`gh` every minute for a repository while a lead is looked at, and usage every
five minutes. They run once for all adapters.

**What it costs.** Each open adapter keeps one call waiting. A lead whose
members report often redraws often.

**Alternatives.**

- **Server-sent events:** an `EventSource` cannot send the browser page's
  bearer token, so the token would move into an address.
- **A socket:** it adds a second channel with its own sign-in.
- **A server push to an MCP App page:** the apps carry tool calls to the page,
  not server pushes.
- **Why 20 seconds:** it sits under the page's 30-second patience, as the wake
  queue's hold does.
