# Eagle-eye philosophy

Eagle-eye serves a person who has to make choices that affect each other.
One option can rule out a choice in another row or make that choice necessary.
The person needs to see those consequences before accepting a set. The
[skill's contract](../../../skills/eagle-eye/CONTRACT.md) gives the agent the
job of laying out the choices and explaining the findings. The person owns
the decision and decides when to stop.

The driver is a decision the person can check and explain. The box makes an
agent's reasoning visible by recording why each edge exists and what backs
it. A configuration can hold on the edges in the box and still be wrong
because an edge or a decision is missing. The findings give the person places
to look. [Box decision](../../adr/0060-eagle-eye-draws-decisions-as-a-box.md)

Depth follows the number of decisions. Two or three decisions fit in a chat
table with its edges. Four or more earn a scratch box file and a page. The
person can ask for the quick route and continue one choice at a time. Once
they accept a set, the agent debriefs in chat and keeps the box in project
records only on request.

The page makes it easy to try another set without changing the box file.
Hosting the page through Brigade MCP (`skill_page_open`, inside an MCP App pane
or on `127.0.0.1` at `/p/<pageId>`) gives the agent access to read and act
on the open page, including text the person has yet to send. The person can
fall back to the standalone `.html` file from `render.mjs` when they want to
decide what to paste into chat. A sent or pasted set gets a read-back in the
person's words before they confirm any durable change.
[Skill pages on Brigade MCP](../../adr/0081-skill-pages-on-brigade-mcp-and-mcp-apps.md) (superseding [ADR 0022](../../adr/0022-a-skills-page-may-be-linked-to-its-agent.md))

The optional audit costs time and can send decision text to a paid provider.
The skill describes the route and cost before the person confirms. An
explicit local route trades the convenience of automatic discovery for a
predictable receiver. On either route the score helps the person decide what
to reread. The evidence tier still comes from the source of the edge.
[Audit decision](../../adr/0062-eagle-eye-keeps-the-audit-optional.md)
