# Eagle-eye modules

The [contract](../../../skills/eagle-eye/CONTRACT.md) owns the skill's terms.
The code defines its runtime behavior. The skill's entry point names its
tools and works with Node 24 or later.

## Ownership

| Module | Files | Responsibility |
| --- | --- | --- |
| Skill | [Skill](../../../skills/eagle-eye/SKILL.md), [contract](../../../skills/eagle-eye/CONTRACT.md), [references](../../../skills/eagle-eye/reference/) | Turns the discussion into rows, options and edges. Explains findings and handles the person's confirmations. |
| Box format and renderer | [Schema](../../../skills/eagle-eye/box.schema.json), [renderer](../../../skills/eagle-eye/render.mjs) | Accepts box JSON, checks its shape and cross-references, and either prints the findings or writes a self-contained HTML file. |
| Analysis and page | [Analysis library](../../../skills/eagle-eye/lib/eagle-eye.js), [page template](../../../skills/eagle-eye/lib/template.html), [font rules](../../../skills/eagle-eye/lib/faces.js), [assets](../../../skills/eagle-eye/assets/) | Shares selection parsing, conflict and requirement analysis, and findings with the command line. The template handles the views, presets, tour, coach and export. The renderer embeds the browser code, styles and fonts in the page. |
| Skill-page host | [Skill page builder](../../../skills/eagle-eye/lib/page.mjs), [Brigade skill-page modules](../page-link/03-modules.md) | Pure box loader and static HTML renderer shared by `render.mjs` and the Brigade MCP service (`skill_page_*`, MCP App `ui://brigade/pages/skill-page.html`, and `skill-web.ts`). |
| Edge audit | [Audit script](../../../skills/eagle-eye/audit.mjs) | Builds requests from the box, selects a route, checks responses and ranks argued edges for rereading. It can write a separate JSON report. |

## Boundaries

| Boundary | What crosses | Security record |
| --- | --- | --- |
| Box file to rendered page | The renderer embeds box text as data. The template and analysis library escape text where they draw it. The standalone page loads its scripts, CSS and fonts from the file. | [Rendering](../../security/rendering.md) |
| Linked page to agent and back | The Brigade MCP channel carries selected sets, `<skill_page_data untrusted="true">` control descriptions, and typed actions. Text the agent reads can reach the chat provider. In a hosted tab or pane, picks stay out of the address. | [Page link](../../security/rendering.md#the-page-link) · [Threat model](../../security/threat-model.md#text-into-a-session) |
| Audit to paid provider | A request carries the edge reason, the problem and the two options' context. The selected provider gets its own key. On the OpenRouter route the request also reaches TypeSafe. | [What the audit sends](../../security/edge-audit.md#what-it-sends) · [Who receives it](../../security/edge-audit.md#who-receives-it) |
| Audit to Clef | With an explicit opt-in the audit asks the installed Pact tool to ensure Clef is ready. It posts the audit state to the returned loopback endpoint. | [Local audit route](../../security/edge-audit.md#the-local-route) |
