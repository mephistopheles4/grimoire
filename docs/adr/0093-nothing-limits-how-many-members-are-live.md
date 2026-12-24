# Nothing limits how many members are live

Built in GRIM-233, from its spec. The limits that do hold are in
[ADR 0038](0038-brigade-bounds-members-by-settings-no-tool-writes.md).

**The need.** The service once refused a start or a resume once 8 members were live.
A lead that orchestrates needs as many members as the work has parts, and the
limit was one for the whole service, so a single session could fill it and
block every other lead.

**Decision.** The service never refuses a start or a resume for how many
members are live. The setting `maxMembers`, both checks and their refusal are
gone, with no opt-in, and a `maxMembers` left in `settings.json` has no effect.
Depth 2, 20 held messages, 30 wakes an hour, 10 idle minutes and the refusal of
a live member's name stay. A lead with a shell outside a sandbox can start as
many sessions without the service, so the limit stopped only an honest mistake.

**What it costs.** A loop of starts can run until the machine's memory, its
disk (each member has a worktree) or the account's usage gives out. The service
has no limit on usage: a pause on it belongs to the configuration a person
runs. That reason, a shell that can start sessions anyway, does not cover a
session whose shell is restricted but whose `start` call goes through, such as
a sandboxed Codex member at depth 1, or a session whose shell commands wait on
a permission. Text that misleads one could make it start helpers without end.
That is unlikely, nobody has tried it, and it stays as a residual with no new
guard. A person who set a low limit on purpose loses it, and nothing at run
time says so.

What still stands: depth 2 ends a chain of members that start members, and
`status` lists a lead's live members. The pane draws up to 50 that have no
roster card and counts the rest. To stop a runaway, stop the member that starts
the helpers first, then each helper: a lead cannot stop a helper while its
starter lives, though the owner's Stop in the panel can. A confirmed `restart`
resumes the members it ends, so it is no way out.

**Alternatives.** An opt-in would keep the setting, both checks, the refusal
and their tests for a limit nobody asked to have. A higher default only moves
the point where it refuses.

## How this was decided

- **GRIM-233.** The limit of 8 went.
- **2026-12-23.** GRIM-613 reworded the opening: ADR 0038 no longer names the limit.
