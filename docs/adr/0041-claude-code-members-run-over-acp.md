# Claude Code members run over ACP

Recorded in GRIM-374 from spec 0043, still in force.

**The need.** Claude Code members ran as background sessions with their own job
ids, poll and permission hook, a route no other harness shared.

**Decision.** A Claude Code member runs as a child of the Brigade service that
speaks the Agent Client Protocol, as Antigravity and Codex members do, through
the Claude ACP adapter. The plugin carries the adapter's lockfile, which pins
every package by its sha512 with no install script, and installs it with
`npm ci` at the first start, unless the owner names an adapter in the settings
file. The adapter runs the owner's own Claude Code.

Since GRIM-263 the plugin carries and installs Codex's adapter in the same way,
and the adapter runs the owner's own Codex. The Codex programs that its lockfile
names are optional packages, which the install leaves out.

**What it costs.** One more pinned dependency to update for each of the two, and a member that
depends on the service being alive. `claude attach` to a member is lost, which the
owner accepted.

A start in Bypass is named in the start's answer and not refused: it is the owner's
own default mode, and a refusal would guard against no attacker that the threat
model places in scope.

**Alternatives.** Keeping `claude --bg`, its job ids and its permission hook
kept two routes and two sets of rules.
