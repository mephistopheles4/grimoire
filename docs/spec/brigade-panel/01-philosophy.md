# Brigade panel philosophy

The Brigade panel shows one owner what their lead and its members are doing,
and takes the owner's own presses. In Claude Code it is the Brigade pane that
the Brigade mod draws beside the chat. In Antigravity and the Codex app it is
a page the Brigade service serves beside the chat, and on this machine it can
also open in an ordinary browser. It does not plan or run work: the lead's
skill does that through the Brigade service.

The driver is one owner leading across apps with little upkeep and a small
security surface. The look answers one question first: does anything wait for
the owner?

- **One lead's own records.** The Decisions tab draws only the current lead's
  log, and the panel shows a lead only its own members.
  [Decisions tab](../../adr/0017-the-decisions-tab-draws-only-the-current-leads-log.md)
- **Decision text stays in plain local files.** The log, its marks and its
  archive live in the plugin's data folder, one log a lead session.
  [Plain files](../../adr/0010-the-mod-keeps-decision-text-in-plain-files.md)
- **The lead is told, never polled for.** The mod hands the lead one note when
  a member goes quiet or a pull request moves, so the lead keeps no timer and
  the mod holds no idle rule of its own.
  [No idle rule](../../adr/0019-the-brigade-mod-holds-no-idle-rule.md)
- **Every Brigade line takes one path into the chat.** Members' messages and
  wake notes reach the lead's chat through the page in Antigravity and Codex
  and through the mod in Claude Code, as Incantation's heard lines do.
  [Delivery decision](../../adr/0052-brigade-lines-reach-the-leads-chat-by-incantations-path.md)

A full decision log moves its oldest entries to an archive the tab still
draws, so a limit never drops the lead to Manual. Cleanup of a member's
worktree is the owner's yes in chat, not a press the panel runs.
[Archive decision](../../adr/0046-a-full-decision-log-archives-and-never-drops-the-level.md) ·
[Cleanup decision](../../adr/0016-cleanup-is-the-owners-yes-in-chat.md)

The pane and the panel draw the same groups, words and levels from one shared
file, so the owner reads one product in every app, and each surface keeps its
own drawing. [Shared view](../../adr/0048-the-pane-and-the-panel-share-one-view.md)

Neither gathers its own data. Both draw the one snapshot the Brigade service
gathers for a lead, the lead reads that same snapshot through `view`, and each
learns of a change by one held call, never a timer. What the pane shows, the
lead can read, but for outside text that no lead tool gave before. The pane
keeps three things of its own: the roster, the level, which is what
`read_autonomy` answers, and this session's usage, which the engine alone reads.
[What each adapter reads](../brigade-service/02-design-patterns.md#a-leads-view-is-gathered-once) ·
[One snapshot](../../adr/0074-every-brigade-adapter-reads-one-snapshot.md) ·
[Held call](../../adr/0075-an-adapter-learns-of-a-change-by-a-held-call.md)
