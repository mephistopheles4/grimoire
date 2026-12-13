# Skill-page channel philosophy

Skills that answer with an interactive page (`eagle-eye`, `contract`, and
`groundtrack`) link that page to the agent that opened it through the Brigade
MCP service. The person clicks **Send** once and the agent receives the page's
structured output without copy-paste; the agent can read the page and work its
named controls when asked.

The driver is the owner's: less copying and pasting between a page and a chat,
one shared host across Claude Code, Antigravity, and Codex, and MCP App panes
where the host supports them.
[ADR 0081](../../adr/0081-skill-pages-on-brigade-mcp-and-mcp-apps.md) (superseding
[ADR 0022](../../adr/0022-a-skills-page-may-be-linked-to-its-agent.md)).

- **The static file still stands alone.** Each skill's `render.mjs --out` writes
  a self-contained `.html` file with zero network or bridge code, so the person
  can always ask for the file and copy from it.
- **One shared host in Brigade.** Instead of per-skill bridge scripts,
  `brigade/service/` hosts `skill_page_*` tools, the unified MCP App resource
  `ui://brigade/pages/skill-page.html`, and the multi-page loopback WebSocket
  server (`skill-web.ts`). Each skill supplies only a pure non-CLI `page.mjs`
  builder module.
- **Sending and Reset stay the person's acts.** The agent reads controls and
  drives inputs/selections when asked, and `skill_page_act` refuses `[data-send]`
  and `Reset`.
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
- *Named controls against arbitrary script.* `skill_page_act` works through the
  accessible control tree and typed skill state, never `eval` or arbitrary JS.
