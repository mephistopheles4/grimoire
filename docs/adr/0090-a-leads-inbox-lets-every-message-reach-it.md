# A lead's inbox lets every message reach it

Recorded in GRIM-558, from its spec, revision 3. It supersedes the sentence of
[ADR 0040](0040-any-session-sends-to-any-live-member.md) that puts a lead's
inbox under the members' hourly cap, and amends the queue of
[ADR 0052](0052-brigade-lines-reach-the-leads-chat-by-incantations-path.md).

**The need.** With a dozen members, a lead's inbox of 20 filled with reports
held back by the hourly cap, and then refused the oracle's notes and other
reports. The lead had no tool to empty it, and nothing told it so.

**Decision.** Past the hourly cap, a member's message to its lead is no longer
held for the hour: it rides beside the lead's next answer, and only waking is
capped. The registered oracle's messages go to a room of their own, which never
refuses and drops its oldest past 20, and they wake the lead at most once a
minute. The 20-entry room still refuses, and each refusal is counted into one
note in the inbox and into `status`; `read` with no member takes the whole
inbox.

**What it costs.** A lead past the cap reads more beside its answers. The
oracle's room adds up to 20 entries of memory per lead.

**Alternatives.** A bigger room only moves the point where it fills. Leaving
the oracle in the shared room lets members crowd out the owner's helper.
