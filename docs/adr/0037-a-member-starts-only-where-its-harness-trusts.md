# A member starts only where its harness trusts

Recorded in GRIM-374 from specs 0017 and 0043, still in force.

**The need.** A member runs as the owner, with the environment of the session
that started the service. Over the Agent Client Protocol the harnesses ask no
trust question of their own, so the service must not open a folder the owner
never trusted.

**Decision.** A start needs a main checkout, reached by no link, whose origin
is the repository named. Each harness then needs its own trust: Claude Code's
`.claude.json` with the trust dialog accepted, Codex's settings, or
Antigravity's trusted workspaces or project folders, matched exactly by real
path. The service keeps no trust list of its own and runs nothing of the
worktree's. An Antigravity member runs in Antigravity's own auto mode, by the
owner's decision of 2026-12-03, so its checker approves most edits and commands
and the lead sees only what that mode still asks.

**What it costs.** A folder the owner never opened in that app cannot host a
member until they trust it there.

**Alternatives.** A service-side trust list would be one more list to keep and
would let the service widen trust. Asking the owner at each start would bring
back the wait the brigade exists to avoid.
