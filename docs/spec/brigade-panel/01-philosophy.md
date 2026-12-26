# Brigade panel philosophy

The Brigade panel shows one owner what their lead and its members are doing,
and takes the owner's own presses. It is one page, which the Brigade service
serves on every app. In Antigravity and the Codex app it stands beside the chat, and in Claude's
app in the chat or beside it.
For a Claude Code lead, `/brigade` opens it in the chat where the app draws pages.
Elsewhere, and with `/brigade browser`, it opens in an ordinary browser on this
machine, or in Claude Desktop's Browser pane, and the other leads can open it
there too. In Claude Code the Brigade mod draws no view of its own: it keeps the
lead's state, its tools and its notes.
[One page](../../adr/0096-the-brigade-page-is-the-one-view.md) It does not plan or run work: the lead's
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

The rules for the groups, words and levels stand apart from the drawing, in one
file that the page, the service and the mod load.
[Shared rules](../../adr/0048-the-view-rules-stand-in-one-file.md)

The page gathers no data of its own. It draws the one snapshot the Brigade
service gathers for a lead, the lead reads that same snapshot through `view`, and
each learns of a change by one held call, never a timer. What the page shows, the
lead can read, but for outside text that no lead tool gave before. A Claude Code
lead's mod keeps the roster, the decision log, the marks and the level, which is
what `read_autonomy` answers, and reports them to the service.
[What each adapter reads](../brigade-service/02-design-patterns.md#a-leads-view-is-gathered-once) ·
[One snapshot](../../adr/0074-every-brigade-adapter-reads-one-snapshot.md) ·
[Held call](../../adr/0075-an-adapter-learns-of-a-change-by-a-held-call.md)
