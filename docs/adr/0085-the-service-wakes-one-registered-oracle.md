# The service wakes one registered oracle, which steers nobody

Proposed in GRIM-487; in force when its code merges.

**The need.** The oracle holds the big picture across a lead's brigade, and
looked only when somebody asked it to. The Brigade service already looks at
every member once a minute, so it knows when a look is worth one.

**Decision.** One lead session registers with `join_as_lead` and `oracle: on`.
The service wakes it every 30 minutes while members work, and once for a problem
that the lead was told of 30 minutes ago and that is still there. A wake is the
service's own message in the oracle's inbox. It holds names, states and times,
and says which lead each member belongs to.

- **The service refuses the registered oracle the tools that steer.** Before,
  only the skill's words forbade them. This stops a slip, not an attacker: the
  session can end its registration, and any other session keeps its tools.
- **The regular wake comes every 30 minutes.** The owner chose it over an hour,
  because work moves fast. It also falls within the hour that Claude keeps a
  prompt cached after its last use.
- **The registration is in memory alone.** It ends with the service, and
  `restart` says so before it is confirmed.
- **The newest registration wins.** A closed Codex or Antigravity chat can
  still count as live, so refusing a second could lock the owner out.

**What it costs.**

- At most 48 regular wakes a day, and one for each stuck turn or lost member.
  What one wake costs in usage is not measured.
- After a restart the oracle must register again. A crash gives no warning.
- If no member works at the minute a regular wake is due, that wake is skipped.

**What was not chosen:**

- **A field in `lead-ids.json`.** An older service refuses a file with a field
  it does not know and sets it aside, and every lead would lose its id.
- **A file of its own.** A Claude Code oracle comes back under a new id after a
  restart, so the mod would have to change too.
- **Rules in the skill alone.** Nothing would hold an oracle that a wake starts
  with no person in the chat.

Amended by [ADR 0089](0089-a-confirmed-restart-hands-the-brigades-state-to-the-next-service.md): a confirmed restart hands lead inboxes, held messages and the oracle's registration to the next service in a file it deletes once read.
