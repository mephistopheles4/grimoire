# Only the owner allows a member's request

Recorded in GRIM-374 from spec 0033.

**The need.** A member must not wait on an owner who may be away, and no model may widen
what a member may do.

**Decision.** The Brigade service holds each permission request. The lead denies it with a
reason that says what to do instead, or passes it to the owner; either way it is denied at
once and the member carries on. A request nobody answers is denied after five minutes.
Passed and timed-out requests, and those the agent cancelled or that were answered
elsewhere, go on the owner's list for a day.

**Only the owner's press allows:**

- in the Claude Code pane, signed with the pane's key, once **Show input** has shown the
  input;
- in an app's panel, where the service refuses a call that the app marks as its model's;
- in a page of the panel in a browser.

The panel allows a long input with no load of it first. When the snapshot was over its cap
and cut that input, the page offers no Allow until it has read the whole one
([ADR 0076](0076-a-snapshot-is-capped-and-names-what-it-left-out.md)). Nothing allows an
input that was cut when it was held.

**What an Allow gives.** On a request still held, it allows that one call. On an entry of
the owner's list, it is a one-time pass for the same member, kind and input, for at most a
day. Passes are in memory, so none outlives a restart.

The service itself allows one more thing: a call of its own code tools, once
([ADR 0044](0044-member-code-tools-run-on-the-services-own-allow.md)).

**What it costs.** A member whose work needs a new right stops on a denial until the owner
looks at the list. The lead cannot unblock it. A model can drive a browser page: whether a
lead presses Allow there is left to its judgment and the owner's auto mode, with no rule of
the panel's.

**Alternatives.** The lead allowing at its autonomy level made a model the judge of its own
reach. A Claude Code permission hook routed requests on one harness only.

Holding a passed request until its time runs out, in case the owner is there, kept the
member waiting on them. A denial that ends the member's turn would bring the reason at once,
and cost it the rest of its turn. Standing allow rules were not built: a process on the
machine can get a pane's key, and a rule would give it more than one pass. An allow by voice
was not built either: the owner's voice reaches the lead as text in its own chat, so it would
be the lead's own call.

## How this was decided

- **Spec 0033.** Before it, a request waited for the owner, and a lead could allow at its own
  autonomy level.
- **GRIM-369** (pull request 973) let a page of the panel in a browser allow. Until then such
  a page allowed nothing.
- **2026-12-23.** GRIM-613 rewrote the page to what holds: an Allow on a held request is no
  pass, and a long input needs no load first.
