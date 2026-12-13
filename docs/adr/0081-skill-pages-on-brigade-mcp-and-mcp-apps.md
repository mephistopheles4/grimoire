# Skill pages run on the Brigade MCP service and MCP Apps

Accepted as built in GRIM-465. Supersedes
[ADR 0022](0022-a-skills-page-may-be-linked-to-its-agent.md), which linked
`eagle-eye` and `contract` pages through per-skill copies of `page-link.mjs`.

**The need.** Per-skill `page-link.mjs` required every skill with a page to
ship and sync an identical HTTP/SSE server script, required the agent to run a
shell `wait` command in the background, left `groundtrack` without interactive
linking, and could not host pages inside Antigravity's or Codex's MCP App
panes.

**Decision.** Interactive skill pages for `eagle-eye`, `contract`, and
`groundtrack` are hosted by the existing persistent Brigade MCP service
(`brigade/service/`):

- **Model tools:** `skill_page_open`, `skill_page_read`, `skill_page_act`,
  `skill_page_wait` (fallback when no relay or MCP App pane handles delivery),
  and `skill_page_close`.
- **Unified MCP App shell:** `ui://brigade/pages/skill-page.html`
  (`text/html;profile=mcp-app`) bundles all three skill views behind a
  Trusted-Types-strict CSP (`connect-src 'none'`, `sha256-...` script hashes)
  and communicates with the service through the app-only tool `skill_page_sync`
  (`_meta.ui.visibility: ['app']`, `init`, `poll` via `openHolds`, `ack`,
  `state`, `submit`, `popout`, `detach`).
- **Multi-page loopback browser host (`skill-web.ts` + `page-bridge.js`):**
  Hosts with no MCP App pane (`claude-code`, CLI hosts) and popped-out MCP App
  pages open on `http://127.0.0.1:<keptPort>/p/<pageId>#<secret>` over HTTP and
  WebSocket (`ws`, `maxPayload: 1 MiB`). Unlike `web.ts` (one page at a time for
  the Brigade panel), `skill-web.ts` serves multiple concurrent skill pages on
  a persisted port (`<data>/skill-pages-port.json`, falling back to ephemeral
  port `0` on `EADDRINUSE`) so `contract`'s browser `localStorage` origin stays
  stable across reloads and restarts.
- **Shared non-CLI skill builders (`page.mjs`):** Each skill's `render.mjs`
  remains an unconditional CLI entrypoint (`--check`, `--out`, `--text`,
  `--answers`, `--clean`), while `skills/eagle-eye/lib/page.mjs`,
  `skills/contract/scripts/page.mjs`, and `skills/groundtrack/scripts/page.mjs`
  export pure `loadPageInput`, `renderStaticHtml`, and `validateContractAnswers`
  for both CLI scripts and `skill-pages.ts`. Static `render.mjs --out` output
  stays 100% network-free with zero bridge code.
- **Queue delivery without polling:** In Claude Code, submissions enqueue via
  `members.enqueueLeadNotice` and wake the session immediately through
  `brigade/lead-relay.ts` (`[brigade]` non-routine entry). In Antigravity and
  Codex MCP Apps, submissions arrive via `ui/message`; in Codex, payloads carry
  the chat's `[brigade <code>]` vouch prefix outside and before
  `<skill_page_data untrusted="true">`.
- **Pinned runtime dependencies without bare specifiers (`brigade/deps/`):**
  `@modelcontextprotocol/sdk` (wrapped behind custom `BrigadeTransport` in
  `wire.ts` to preserve `brigade:` control frames, `C51` write-flush commit,
  pre-`initialize` calls, repeated `initialize`, `askClient`, `params._meta`,
  and exact JSON-RPC error codes), `@modelcontextprotocol/ext-apps`, and `ws`
  are pinned in `brigade/deps/deps-package.json` / `deps-package-lock.json`
  (mirrored in `tests/container/` for offline `athanor` runs) and loaded by
  resolved path in `brigade/service/deps.ts`, preserving the repository's zero
  root `package.json` and zero bare-specifier invariants.

**What it costs.**

- Adding three pinned npm runtime dependencies for the Brigade service
  (`@modelcontextprotocol/sdk`, `@modelcontextprotocol/ext-apps`, `ws`),
  installed atomically with `--ignore-scripts --omit=optional` into
  `<data>/deps/<lockSha256_16>/` (or pre-staged via `GRIMOIRE_DEPS_DIR`).
- What an agent reads or receives from a hosted page (including unsent fields)
  reaches the session's transcript and model provider; a page opened in a
  browser remains readable to extensions or same-account processes able to reach
  `127.0.0.1` (accepted under [the threat model](../security/threat-model.md)
  and [rendering security](../security/rendering.md#the-page-link)).

**What was not chosen.**

- **Keeping per-skill `page-link.mjs` scripts.** Duplicates server logic,
  cannot mount inside MCP App panes, and forces shell `wait` polling.
- **A separate sibling `pages` MCP server.** Would churn every pinned host
  manifest (`brigade/mcp.json`, `mcp_config.json`, `.codex-plugin/mcp.json`),
  run a second daemon and pipe per install/test copy, and duplicate host
  detection, Codex vouching, `lead-relay.ts` inbox delivery, and `opener.ts`.

**What still holds from ADR 0022.**

- Static `render.mjs --out` files carry no network or bridge code and remain the
  offline/private fallback.
- `[data-send]` and `Reset` controls are marked `[only for the person]` and
  refused by `skill_page_act`.
- Page submissions and read snapshots are data, wrapped in
  `<skill_page_data untrusted="true">` with control characters and embedded
  closing tags escaped.
