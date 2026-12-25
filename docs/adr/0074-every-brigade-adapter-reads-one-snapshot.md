# Every Brigade adapter reads one snapshot the service gathers

Decided in GRIM-426, and built in GRIM-437 to GRIM-444.

**The need.** Each surface gathered a lead's data its own way. The Brigade pane,
which Claude Code had then, read the roster, records, transcripts and decision files and ran `gh` itself.
The service built the panel's object from its own sources. The lead's tools
gathered theirs again. So `gh` ran twice for one repository, and a card's word
and group were decided in six places, which disagreed: a failed member with no
roster card showed under Done and stopped in the pane, but as failed under
Working in the panel.

**Decision.** The Brigade service gathers what a lead's view needs once, into one
snapshot of a written shape, `brigade.view/<major>`. The Brigade page, in an app or
a browser, and the lead's `view` tool only read it. The page draws it through
`view-model.mjs`. The rules behind the snapshot stay in the service:

- **The look:** the service decides each card's final word and group with the
  shared `cardLook`, and no adapter works one out from a raw state.
- **The members:** the snapshot is keyed by the Brigade lead id, and the
  service takes a lead's members from one query.
- **State a host keeps:** a host that keeps part of a lead's state, today a
  Claude Code lead's mod with its roster, log, marks, ticks and level, stays
  its writer. It reports that state to the service, proven by its key.
- **Acts:** every act still goes through the tool that takes it, and the
  snapshot names, for each member, the acts the service would take now.

The snapshot holds no path, session id, token or key. Nothing in its shape or
its gathering names one harness or one operating system.

**What it costs.** The whole snapshot is built again for a change in any part
of it, and [ADR 0075](0075-an-adapter-learns-of-a-change-by-a-held-call.md) says
when. A Claude Code lead's reported state stays in the service's memory while its
host is connected, not only while a browser page is open. The mod still runs a
`gh` watch of its own for the pull requests on the lead's cards, which feeds the
lead's notes and draws nothing.

**Alternatives.** Each surface gathering its own data drifted. Moving a
Claude Code lead's level, log and roster into the service's store was
rejected: a file planted there would undo the mod's press-time check
(GRIM-191). Sending differences in place of whole snapshots was left out: a
lost answer would then leave an adapter wrong.

See [ADR 0048](0048-the-view-rules-stand-in-one-file.md), whose rules
this keeps, and ADRs [0075](0075-an-adapter-learns-of-a-change-by-a-held-call.md),
[0076](0076-a-snapshot-is-capped-and-names-what-it-left-out.md) and
[0077](0077-the-snapshot-shape-lives-in-code-and-changes-by-major.md).

## How this was decided

- **GRIM-426.** The decision. GRIM-437, GRIM-438, GRIM-440, GRIM-441, GRIM-443 and
  GRIM-444 built it.
- **2026-12-25.** GRIM-678 took the Brigade pane out, so the page and `view` are
  what reads the snapshot ([ADR 0096](0096-the-brigade-page-is-the-one-view.md)). The
  mod reads it for its pull request watch and `read_context`.
- **2026-12-23.** GRIM-613 added the watch that the mod still runs itself.
