# Skill-page channel philosophy

Skills that answer with an interactive page (`eagle-eye`, `contract`, and
`groundtrack`) link that page to the agent that opened it through the Brigade
MCP service. The person clicks **Send** once and the agent receives the page's
structured output without copy-paste; the agent can read the page and work its
named controls: when asked, or in a contract interview to lead it.

The driver is the owner's: less copying and pasting between a page and a chat,
one shared host across Claude Code, Antigravity, and Codex, and MCP App panes
where the host supports them.
[ADR 0081](../../adr/0081-skill-pages-on-brigade-mcp-and-mcp-apps.md).

- **The static file still stands alone.** Each skill's `render.mjs --out` writes
  a self-contained `.html` file with zero network or bridge code, so the person
  can always ask for the file and copy from it.
- **One shared host in Brigade.** Instead of per-skill bridge scripts,
  `brigade/service/` hosts `skill_page_*` tools, the unified MCP App resource
  `ui://brigade/pages/skill-page.html`, and the multi-page loopback WebSocket
  server (`skill-web.ts`). Each skill supplies only a pure non-CLI `page.mjs`
  builder module.
- **A page another plugin brings is hosted the same way.** `skill_page_open`
  takes any self-contained `.html` file as the kind `page`, so a plugin with a
  page of its own needs no server and no sending code. Brigade names no such
  plugin and keeps no list of them (GRIM-657).
- **Sending and Reset stay the person's acts.** The agent reads controls and
  drives inputs/selections on the person's words, and `skill_page_act` refuses `[data-send]`
  and `Reset`. A page of the kind `page` runs scripts that are not grimoire's,
  and they can send with no press.
- **What comes back is untrusted data.** Page reads and submissions are wrapped
  in `<skill_page_data untrusted="true">` with control characters and embedded
  closing tags escaped, and carry no instructions.

**Trade-offs.**

- *Ease against privacy.* Serving a page over `127.0.0.1` lets browser
  extensions or same-account processes able to reach loopback read or drive it
  more easily than a `file://` page, and what an agent reads (including unsent
  fields) reaches the session's transcript and model provider. The owner chose
  ease; [the page link section](../../security/rendering.md#the-page-link)
  records the boundaries.
- *Unified host against standalone skill folders.* Hosting on Brigade avoids
  duplicating servers, Codex vouching, and `lead-relay` delivery in every skill,
  at the cost of three pinned npm packages (`@modelcontextprotocol/sdk`,
  `@modelcontextprotocol/ext-apps`, `ws`) installed once per data folder.
- *Any page against pages of our own.* The owner chose that a page grimoire did
  not write may send text to the chat unasked, and that what it holds could reach
  any website. [The threat model](../../security/threat-model.md#accepted-threat-classes)
  has the words.
- *Named controls against arbitrary script.* `skill_page_act` works through the
  accessible control tree and typed skill state, never `eval` or arbitrary JS.
