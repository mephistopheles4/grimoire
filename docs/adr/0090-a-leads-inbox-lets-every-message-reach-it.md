# A lead's inbox lets every message reach it

Built in GRIM-558, from its spec, revision 3. The inbox itself is
[ADR 0052](0052-brigade-lines-reach-the-leads-chat-by-incantations-path.md).

**The need.** With a dozen members, a lead's inbox of 20 filled with reports
held back by the hourly cap, and then refused the oracle's notes and other
reports. The lead had no tool to empty it, and nothing told it so.

**Decision.** Past the hourly cap, a member's message to its lead is not held
for the hour: it rides beside the lead's next answer, and only waking is
capped. The registered oracle's messages go to a room of their own, which never
refuses and drops its oldest past 20, and they wake the lead at most once a
minute. The 20-entry room still refuses, and each refusal is counted into one
note in the inbox and into `status`; `read` with no member takes the whole
inbox.

**What it costs.** A lead past the cap reads more beside its answers. The
oracle's room adds up to 20 entries of memory per lead.

**Alternatives.** A bigger room only moves the point where it fills. Leaving
the oracle in the shared room lets members crowd out the owner's helper.

## How this was decided

- **GRIM-558.** The rooms, the counts and `read` with no member.
- **2026-12-23.** GRIM-613 reworded the opening: ADR 0052 now says this too.
