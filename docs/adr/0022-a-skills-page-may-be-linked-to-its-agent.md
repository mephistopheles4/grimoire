# A skill's page may be linked to its agent, through a server on this machine

> Superseded by [ADR 0081](0081-skill-pages-on-brigade-mcp-and-mcp-apps.md):
> interactive skill pages are now hosted by the Brigade MCP service and MCP Apps
> (`skill_page_*`, `ui://brigade/pages/skill-page.html`, and `skill-web.ts`),
> and the per-skill `page-link.mjs` scripts have been retired. What follows is
> the record of the original per-skill bridge.

Accepted when the owner merges GRIM-150, from
[spec 0024](https://github.com/mephistopheles4/grimoire/blob/7b4db86e/docs/spec/0024-page-channel.md). The skills had no server, and their
pages made no network request. Both stay true of the file that a renderer writes.

**The need.** The owner's words, 2026-12-04:

> We could simply allow pages to add a button, and that button could export
> whatever it needs to the session that is running it.

> I think a big key point is I want Claude to be able to interact with the page.
> So we could do something like use incantation, and I could verbally tell Claude
> what to change on the page, and Claude would do it for me.

A page opened from disk can do neither. It can only give text to copy.

**Decision.** When a skill opens its page, a small server on `127.0.0.1` gives it
to the browser, and adds one script to it. The page's button then sends to the
agent, and the agent reads and works the page. The linked page talks to that server
and to nothing else. This holds for everyone who installs the skill, with no setting
to switch it on.

It is one file, `page-link.mjs`, that each skill carries a copy of. It knows nothing
of what a page sends. A page joins with a button.

**What it costs.** A page with a web address can be read by more than a file can: by
an extension that may read every site, by a model that drives the browser, and by a
sandbox that reads the owner's files and reaches `127.0.0.1`. The owner chose ease over
that. [The threat model](../security/threat-model.md) has it as an accepted class, and
[the page link section](../security/rendering.md#the-page-link) has the detail.

**What was not chosen:**

- **The file only, with copy and paste.** It stays as the other way: when no
  browser can be reached, and when the person asks for the file.
- **The server of the Brigade panel** (spec 0021). It loses its page when the page
  loads again, has no stream to the page and no way in for an agent, and takes 64 KiB
  at most.
- **Commands that each page defines.** The agent works through the names that the
  page shows, so a page that nobody changed works too.

**What would change it.** A need for a command that runs script in the page, or for a
listener on another address. Each is a new decision by the owner.
