# The service wakes one registered oracle, which steers nobody

Built in GRIM-487.

**The need.** The oracle holds the big picture across a lead's brigade. Without a wake, it
looks only when somebody asks it to. The Brigade service already looks at every member once
a minute, so it knows when a look is worth one.

**Decision.** One lead session registers with `join_as_lead` and `oracle: on`; a lead with
live members cannot. The service wakes it every 30 minutes while members work, and once for
a problem that the lead was told of 30 minutes ago and that is still there. A wake is the
service's own message in the oracle's inbox. It holds names, states and times, says
which lead each member belongs to, and quotes one cut line of each member's last message to
its lead.

- **The service refuses the registered oracle the tools that steer, and `restart`.** This
  stops a slip, not an attacker: the session can end its registration, and any other session
  keeps its tools.
- **The regular wake comes every 30 minutes.** Work moves too fast for an hourly one. It
  also falls within the hour that Claude keeps a prompt cached after its last use.
- **One line of a member's text, and no more.** State alone calls a session with six jobs in
  a row healthy. The first line of what it last told its lead shows what it does, or waits
  for. It is cut to 200 characters, quoted as data and kept in memory alone.
- **The registration is in memory.** A confirmed restart toward the same or a newer version
  hands it to the next service ([ADR
  0089](0089-a-confirmed-restart-hands-the-brigades-state-to-the-next-service.md)). It ends
  with the service in any other case, and `restart` says so before it is confirmed.
- **The newest registration wins.** A closed Codex or Antigravity chat can still count as
  live, so refusing a second could lock the owner out.

**What it costs.**

- At most 48 regular wakes a day, and one for each stuck turn or lost member. What one wake
  costs in usage is not measured.
- After a crash, an end of the service by itself, a restart toward an older version, or a
  hand-over file that cannot be used, the oracle must register again. A crash
  gives no warning.
- If no member works at the minute a regular wake is due, that wake is skipped.

**What was not chosen:**

- **A field in `lead-ids.json`.** An older service refuses a file with a field it does not
  know and sets it aside, and every lead would lose its id.
- **Rules in the skill alone.** Nothing would hold an oracle that a wake starts with no
  person in the chat.

## How this was decided

- **GRIM-487.** The oracle and its wakes. Before, only the skill's words kept it from
  steering. The owner chose 30 minutes over an hour.
- **GRIM-562.** The registration crosses a confirmed restart.
- **GRIM-835.** A wake quotes that line and says how long ago the member was active. Before, it
  held no member message.
- **2026-12-23.** GRIM-613 rewrote the page to what holds. It dropped the option of a file
  of the registration's own, since the hand-over file now carries it.
