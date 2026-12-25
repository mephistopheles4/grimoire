# Brigade service philosophy

The Brigade service lets one owner's lead session start, follow and steer
member sessions on this machine, on Claude Code, Codex, Antigravity or an
agent the owner names. It also gives every chat the same code tools. It is one
background process per account, reached through a shim that each harness
starts as an MCP server. It does not plan the work, judge it or merge it:
the lead's skill and the owner's configuration decide those.

The driver is work that keeps moving across harnesses while the owner is
away, without a session waiting on them and without any session gaining a
right the owner did not give.

- **Only the owner allows, or whoever joined the phone room.** A lead denies a member's permission request or
  passes it to the owner. A request nobody answers is denied at its deadline
  and goes on the owner's list. [Owner allows](../../adr/0036-only-the-owner-allows-a-members-request.md)
- **The service widens no trust.** A member starts only in a main checkout
  that its harness already trusts, and the service runs nothing of the
  worktree's own. [Harness trust](../../adr/0037-a-member-starts-only-where-its-harness-trusts.md)
- **It stays on this machine.** It listens on a pipe for the account, and on
  `127.0.0.1` only for a page the owner opens. It reaches the network only to
  fetch origin, install a member's locked packages, install a pinned adapter or
  language server, and ask `gh`. [Loopback decision](../../adr/0021-the-brigade-service-may-listen-on-127-0-0-1.md) ·
  [What leaves the machine](../../security/brigade.md#what-leaves-the-machine)
- **Members are bounded, but not in number.** Nesting depth, held messages and
  wakes an hour have limits the owner can change in the settings file, which
  no tool writes. [Limits](../../adr/0038-brigade-bounds-members-by-settings-no-tool-writes.md)
  How many members are live has no limit.
  [No live-member limit](../../adr/0093-nothing-limits-how-many-members-are-live.md)
- **A restart is the owner's word.** A newer version waits until no member is
  live. The lead may restart sooner only after the owner sees what a restart
  would end. [Restart decision](../../adr/0039-the-service-restarts-on-the-owners-word.md)

The service does not authenticate callers on its pipe: the owner's account
and machine are inside the trust boundary, and a member's identity comes from
what its own shim says at the hello. Any session may message any live member,
so agents can talk without the lead; the cold-wake rule and the hourly wake
limit keep that from waking stale or busy members by accident.
[Inbox decision](../../adr/0040-any-session-sends-to-any-live-member.md) ·
[Threat model](../../security/threat-model.md#boundaries)

A lead is in the brigade too, with a Brigade id that outlasts its connection.
Members send to it as they send to each other, the start prompt names it by
that id, and whoever names the id is that lead, on the owner's word that no
guard stands against their own agents. What members write comes into the
lead's chat the way Incantation brings a heard line, marked as data, on every
harness and every system.
[Lead id decision](../../adr/0051-a-lead-is-whoever-names-its-brigade-id.md) ·
[Delivery decision](../../adr/0052-brigade-lines-reach-the-leads-chat-by-incantations-path.md)

Several leads at once, each with its own effort, members, inbox and roster, are
an experiment that the owner asked for on 2026-12-09. Any lead may message any
other, and nothing asks which lead is the right one for a member. The owner
judges it in use: whether leads of separate efforts help each other by message,
whether two leads step on one member, and whether the inbox's limits are enough.

The service gathers what a lead's view needs once, into one snapshot of a
written, versioned shape, and every adapter only reads it: the Brigade page, in
an app or a browser, and the lead's own `view` tool. Rules stay in the service and
acts stay its tools, so the two cannot disagree about the data, and a new surface
needs no gathering of its own.
[One snapshot decision](../../adr/0074-every-brigade-adapter-reads-one-snapshot.md) ·
[What each adapter reads](02-design-patterns.md#a-leads-view-is-gathered-once)

Claude Code members run over the same protocol as the others, through an
adapter the plugin installs from its lockfile, on the owner's own Claude Code.
One route serves every harness, at the cost of an extra pinned dependency.
[Claude Code on ACP](../../adr/0041-claude-code-members-run-over-acp.md)
