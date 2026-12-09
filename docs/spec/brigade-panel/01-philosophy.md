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

- **The owner's presses are the owner's alone.** The autonomy level, an Allow,
  a Dismiss or a quick action comes from a press or from a command the owner
  typed. A model's tool call cannot set the level, log as the owner, or call a
  tool that belongs to the page. [Owner allows](../../adr/0036-only-the-owner-allows-a-members-request.md)
- **The yes comes after the text.** A permission request is drawn whole, and
  Allow is offered only after the page has drawn all of it. A browser page
  allows nothing. [Panel design](../../../brigade/panel/DESIGN.md)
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

A full decision log moves its oldest entries to an archive the tab still
draws, so a limit never drops the lead to Manual. Cleanup of a member's
worktree is the owner's yes in chat, not a press the panel runs.
[Archive decision](../../adr/0046-a-full-decision-log-archives-and-never-drops-the-level.md) ·
[Cleanup decision](../../adr/0016-cleanup-is-the-owners-yes-in-chat.md)

The pane and the panel draw the same groups, words and levels from one shared
file, so the owner reads one product in every app, and each surface keeps its
own drawing. [Shared view](../../adr/0048-the-pane-and-the-panel-share-one-view.md)
