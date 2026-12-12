# The code tools ask for trust only to change a file

Recorded in GRIM-375 from spec 0025, still in force.

**The need.** An agent in any chat should find a symbol's uses and a file's
errors, and make a rename, a fix or a move, as an editor does. Asking the owner
to trust each folder a second time would stop the agents from using the tools.

**Decision.** A code tool that reads takes any git checkout on this machine and
asks for no trust, because the service's own programs run nothing of the
project. A change outside the caller's own worktree needs the trust the owner
already gave that checkout in the caller's own app. A member, and a client that
is none of the three apps, change only their own worktree. A
fix is applied only as edits: one that is a command is neither listed nor run.

The project's own TypeScript runs for Claude Code alone, only in a checkout
Claude Code trusts, and on macOS and Linux only with Claude Code's sandbox off. Every other chat gets the service's copy.

**What it costs.** A chat reads code from checkouts nobody opened in its app,
and that text goes to its model's provider. A project on a version that
TypeScript 6 cannot read gets poorer answers outside Claude Code.

**Alternatives.** A trust list of the service's own would be a second box to
answer. The project's TypeScript for every app would let a sandboxed chat put a
program in `node_modules` and have the service run it outside the sandbox. A
TypeScript 7 of the service's own is a native program, which the guard that
keeps file calls on local disks cannot hold.
