# Eagle-eye design patterns

## Decisions combine across rows

A row asks one question, and a configuration takes one option per row. Whole
positions belong in presets. An edge records a conflict or a requirement
between rows, with a reason and an evidence tier. Measured and sourced edges
name their evidence. A strawman marks an alternative worth ruling out and
can survive as the chosen option. The findings expose weak evidence, gaps
and relations that follow from chains of edges.
[Box decision](../../adr/0060-eagle-eye-draws-decisions-as-a-box.md) ·
[Writing edges](../../../skills/eagle-eye/reference/writing-edges.md)

## One box feeds the page and the command line

The renderer validates the box before writing HTML. The browser and the
command line share the analysis and selection parser. The page adds a
finding based on which rows the reader opened. Presets let the reader walk
the chosen set and try a different one. A box can also carry a tour.
[Stand-alone render decision](../../adr/0061-eagle-eye-renders-a-standalone-page.md) ·
[Box file](../../../skills/eagle-eye/reference/box-file.md)

## The person confirms a change to the box in chat

Page edits change the pane or tab's working selection. When hosted via
`skill_page_open` (in an MCP App pane or on `127.0.0.1` at `/p/<pageId>`),
the send button delivers the set back to the agent; on a static `.html`
fallback from `render.mjs`, it copies the restore code for the person to paste
into chat. The agent reads the changed rows back by name and waits for the
person to confirm the set before editing the box.
[Skill procedure](../../../skills/eagle-eye/SKILL.md#when-to-stop-and-ask) ·
[Skill pages on Brigade MCP](../../adr/0081-skill-pages-on-brigade-mcp-and-mcp-apps.md) (superseding [ADR 0022](../../adr/0022-a-skills-page-may-be-linked-to-its-agent.md))

## The audit ranks edges for rereading

The skill checks argued edges for weakness patterns itself. The optional
audit ranks only argued edges and uses shuffled controls drawn from sourced
or measured edges. In a selection audit, it scores argued conflicts and
unmet requirements for that selection against the full box's controls.
The skill records its own dispositions. Scores leave tiers and the box
unchanged.
[Audit decision](../../adr/0062-eagle-eye-keeps-the-audit-optional.md) ·
[Audit procedure](../../../skills/eagle-eye/reference/audit.md)
