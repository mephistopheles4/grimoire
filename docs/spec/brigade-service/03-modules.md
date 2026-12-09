# Brigade service modules

The [security record](../../security/brigade.md#the-brigade-service) owns the
service's bounds in detail. The code defines runtime behaviour. Paths below are
under `brigade/service/` unless they say otherwise.

## Ownership

| Module | Files | Owns and leaves to others |
| --- | --- | --- |
| Shim and lifecycle | [`main.ts`](../../../brigade/service/main.ts), [`shim.ts`](../../../brigade/service/shim.ts), [`service.ts`](../../../brigade/service/service.ts), [`copies.ts`](../../../brigade/service/copies.ts), [`names.ts`](../../../brigade/service/names.ts), [`wire.ts`](../../../brigade/service/wire.ts) | Starts one service per data folder, passes each line between a harness and the service, exits when idle and restarts for a newer version. Reads the settings file and never writes it. Leaves what a call means to the modules below. |
| Callers and tools | [`tools.ts`](../../../brigade/service/tools.ts), [`hosts.ts`](../../../brigade/service/hosts.ts), the caller rules in [`members.ts`](../../../brigade/service/members.ts) | Settles who a connection is at its hello, lists the tools that caller may see and routes each call. Refuses a member the lead's tools and a stranger everything. |
| Members and inboxes | [`members.ts`](../../../brigade/service/members.ts) | Keeps each member's state, steering lead, inbox, permission requests and rejoin ties in memory. Decides who may steer, send, read, answer, admit and resume. Leaves starting a program to the adapters. |
| Harness adapters | [`acp.ts`](../../../brigade/service/acp.ts), [`adapters.ts`](../../../brigade/service/adapters.ts), [`trust.ts`](../../../brigade/service/trust.ts), the pinned [Claude Code adapter](../../../brigade/adapters/claude-code/) | Run Antigravity, Codex, Claude Code and named agents as ACP children, each in its own worktree. Check the harness's own trust list and find its program. Report requests and states to the member rules and never answer a request themselves, except the fixed allow of a member code tool. |
| Start and worktree | [`checkout.ts`](../../../brigade/service/checkout.ts), [`worktree.ts`](../../../brigade/service/worktree.ts), [`npm.ts`](../../../brigade/service/npm.ts), [`processes.ts`](../../../brigade/service/processes.ts), [`ports.ts`](../../../brigade/service/ports.ts) | Check the main checkout and its origin, fetch, make and lock the worktree, install from the lockfile, and run each program by absolute path with no shell. End only the program a record names after a crash. |
| Owner's list and passes | [`owner-list.ts`](../../../brigade/service/owner-list.ts), the pass rules in [`members.ts`](../../../brigade/service/members.ts) | Keeps requests that were passed to the owner, timed out or cancelled, already denied. Holds the owner's one-time passes in memory for a day. The input of an entry never reaches a file. |
| Pane keys | [`pane-keys.ts`](../../../brigade/service/pane-keys.ts), [`../pane-key.ts`](../../../brigade/pane-key.ts) | Gives a Claude Code lead's mod one key per connection, checks the HMAC of each owner press, and renews a key after a restart only by the shim's proof. Leaves drawing the press to the pane. |
| Records and logs | [`files.ts`](../../../brigade/service/files.ts) | Writes one dispatch record a member, the start log, the service log and each member's kept messages in the data folder, and removes those of members that ended over 30 days ago. |
| Code tools | [`code.ts`](../../../brigade/service/code.ts), [`edits.ts`](../../../brigade/service/edits.ts), [`fixes.ts`](../../../brigade/service/fixes.ts), [`problems.ts`](../../../brigade/service/problems.ts), [`local-files.ts`](../../../brigade/service/local-files.ts), [`local-files-first.ts`](../../../brigade/service/local-files-first.ts) | Answer the eight code tools for any chat, from local paths alone, and write a change only when every file it touches may change. |
| Language servers | [`language-servers.ts`](../../../brigade/service/language-servers.ts), [`lsp.ts`](../../../brigade/service/lsp.ts), [`typescript.ts`](../../../brigade/service/typescript.ts), [`node-types.ts`](../../../brigade/service/node-types.ts), [`python-answer.ts`](../../../brigade/service/python-answer.ts), [`python-packages.ts`](../../../brigade/service/python-packages.ts) | Install a listed language's server on request, pick whose TypeScript answers, and stop an idle server. Read a project's packages as data and run nothing of the worktree's. |
| Errors after an edit | [`edits-check.ts`](../../../brigade/service/edits-check.ts), [`edited.ts`](../../../brigade/service/edited.ts) | Answer an app's hooks before and after an edit with the errors that edit brought. Hold no edit up and start no service. |
| Web transport | [`web.ts`](../../../brigade/service/web.ts), [`opener.ts`](../../../brigade/service/opener.ts) | Serves one page at a time on `127.0.0.1` behind a one-time link, and opens a link in its app with no shell. Knows nothing of what the page is for, and writes no file or log. |

The Brigade panel's modules that run in this process (`panel*.ts`, `leads.ts`,
`seats.ts`, `pulls.ts`, `wakes.ts`, `usage.ts`) belong to
[`brigade-panel`](../brigade-panel/03-modules.md). Incantation's
(`mic.ts`, `phone*.ts`, `sound-socket.ts` and the voice parts of `opener.ts`
and `words.ts`) belong to [`incantation`](../incantation/03-modules.md).

## Boundaries

| Boundary | What crosses and who can use it | Security record |
| --- | --- | --- |
| Harness and shim | One JSON-RPC message a line over standard input and output. Each harness starts its own shim; a member's shim brings its member id. | [The Brigade service](../../security/brigade.md#the-brigade-service) · [Text into a session](../../security/threat-model.md#text-into-a-session) |
| Shim and service | The pipe, named for the account and the data folder. Any process of the account can connect; the service does not authenticate callers. The shim also passes its version and, on a first connection, the pane key's renewal secret. | [The Brigade service](../../security/brigade.md#the-brigade-service) |
| Service and member agents | Each ACP child gets the task, its messages and the environment of the session that started the service. Its requests come back held. Its error text goes to the service log alone. | [Claude Code members](../../security/brigade.md#claude-code-members) · [Codex members](../../security/brigade.md#codex-members) · [Code that runs](../../security/threat-model.md#code-that-runs) |
| Service and the network | `git fetch` of origin, `npm ci` of a member's lockfile, the pinned adapter and language-server installs, and `gh` reads. Members reach their own providers. | [What leaves the machine](../../security/brigade.md#what-leaves-the-machine) · [Data off the machine](../../security/threat-model.md#data-off-the-machine) |
| Service and the owner's presses | A Claude Code lead's mod presses with its pane key; the panel in an app presses through tools the model cannot call. Only those allow. | [The Brigade panel](../../security/brigade.md#the-brigade-panel) · [Merges and acts](../../security/threat-model.md#merges-and-acts) |
| Service and a browser | One page on `127.0.0.1` at a time, signed in by a one-time link, with Host and Origin checks. | [The Brigade panel in a browser](../../security/brigade.md#the-brigade-panel-in-a-browser) · [A request to the local web server](../../security/threat-model.md#a-request-to-the-local-web-server) |
| Code tools and the disk | Reads of local paths a caller names, a `.git` file points at or a language server answers; writes inside the worktree or a checkout the caller's app trusts. | [The Brigade service](../../security/brigade.md#the-brigade-service) · [Code that runs](../../security/threat-model.md#code-that-runs) |
| Service and the Brigade panel | The panel's modules read members, requests and records through the member rules, in this process. | [`brigade-panel` modules](../brigade-panel/03-modules.md) |
| Service and Incantation | The voice modules run in this process and use the web transport and opener. | [`incantation` modules](../incantation/03-modules.md) |
