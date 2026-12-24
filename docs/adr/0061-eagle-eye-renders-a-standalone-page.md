# Eagle-eye renders a standalone page

The owner accepted the page for the
[decision to publish eagle-eye](../decisions/publish-eagle-eye.box.json) as
the target. The person needs to try a different configuration and see what
changes. A chat table works for small boxes and gives up the interactive
walk. Hosting every box adds a place to send and maintain decision text.

**Decision.** Keep JSON as the editable box and render one standalone HTML
file with its scripts, styles and fonts embedded. Share the analysis with
the CLI so a person without a browser can still check a box or read a
selection back. Inlining makes the page larger and lets it work from disk
without fetching those assets.

When the person wants the agent to work the page, the Brigade service hosts it
([ADR 0081](0081-skill-pages-on-brigade-mcp-and-mcp-apps.md)).
The standalone file remains available and sends its selection by copy and
paste. See the [design patterns](../spec/eagle-eye/02-design-patterns.md#one-box-feeds-the-page-and-the-command-line).
