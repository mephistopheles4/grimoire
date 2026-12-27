# Only the owner, or whoever joined the phone room, allows a member's request

Recorded in GRIM-374 from spec 0033.

**The need.** A member must not wait on an owner who may be away, and no model may widen
what a member may do.

**Decision.** The Brigade service holds each permission request. The lead denies it with a
reason that says what to do instead, or passes it to the owner; either way it is denied at
once and the member carries on. A request nobody answers is denied after five minutes.
Passed and timed-out requests, and those the agent cancelled or that were answered
elsewhere, go on the owner's list for a day.

**Only a press on the Brigade page allows**, by the owner or by whoever joined the
phone room, never by a lead or a model:

- in an app's panel, whose tools are declared for the app alone, and where the service
  refuses a call that the app marks as its model's;
- in a page of the panel in a browser, which cannot tell the owner's press from that of a
  model driving the browser (see What it costs);
- in the page on a phone that joined the phone room. The decision is logged under the
  name of who pressed ([ADR 0097](0097-the-brigade-page-goes-through-the-phone-room.md)).

In the panel the owner can allow a long input before the page has loaded all of it. When the
snapshot was over its cap and cut that input, the page offers no Allow until it has read the
whole one ([ADR 0076](0076-a-snapshot-is-capped-and-names-what-it-left-out.md)). When the
service cut an input as it first held the request, nobody can allow it.

**What an Allow gives.** On a request still held, it allows that one call. On an entry of
the owner's list, it is a one-time pass for the same member, kind and input, for at most a
day. Passes are in memory, so none outlives a restart. An entry gets none when its
member has ended, when it is from before a restart, or when its input does not name what the
agent acts on.

The service itself allows two more things, each call once: its own code tools
([ADR 0044](0044-member-code-tools-run-on-the-services-own-allow.md)), and the voice room's
tool from a member that is in the room (brigade-service C169). It denies any other request
that names the voice room's tool at once and holds none, since a held one would show the
lead what was to be said aloud.

**What it costs.** A member whose work needs a new right stops on a denial until the owner
looks at the list. The lead cannot unblock it. No rule of the panel's stops a lead that
drives the browser from pressing Allow there: its judgment and the owner's auto mode decide.

**Alternatives.** The lead allowing at its autonomy level made a model the judge of its own
reach. A Claude Code permission hook routed requests on one harness only.

Holding a passed request until its time runs out, in case the owner is there, kept the
member waiting on them. A denial that ends the member's turn would bring the reason at once,
and cost it the rest of its turn. Standing allow rules on this page were not built: a
process on the machine can drive a page, and a rule would give it more than one pass. A
person can add rules for Brigade's own tools alone, with a command they run in a terminal
(GRIM-818): a Claude Code or Antigravity member can then start and message sessions without
an Allow. An allow by voice
was not built either: the owner's voice reaches the lead as text in its own chat, so it
would be the lead's own call.

## How this was decided

- **Spec 0033.** Before it, a request waited for the owner, and a lead could allow at its
  own autonomy level.
- **GRIM-369** (pull request 973) let a page of the panel in a browser allow. Until then
  such a page allowed nothing.
- **2026-12-23.** GRIM-613 rewrote the page to what holds: an Allow on a held request is no
  pass, and a long input needs no load first.
- **2026-12-25.** GRIM-678 took the Brigade pane out, where a press was signed with the pane's
  key ([ADR 0096](0096-the-brigade-page-is-the-one-view.md)).
- **GRIM-623** (pull request 1235) had the service answer every request that names the voice
  room's tool itself.
- **2026-12-25.** GRIM-680 let a guest of the phone room allow. The owner, asked whether
  guests may: "of course they should have full access".
- **2026-12-25.** GRIM-724 made an Allow of whoever joined count as the owner's in every way.
- **2026-12-27.** GRIM-818 added the command that writes allow rules for Brigade's own tools. With
  them, a Claude Code or Antigravity member's calls of those tools wait for no press. Its other
  requests still do.
