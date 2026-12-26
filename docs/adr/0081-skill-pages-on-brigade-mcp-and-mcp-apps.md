# Skill pages run on the Brigade MCP service and MCP Apps

Built in GRIM-465.

**The need.** A page opened from disk can only give text to copy. The owner's words,
2026-12-04:

> We could simply allow pages to add a button, and that button could export
> whatever it needs to the session that is running it.

> I think a big key point is I want Claude to be able to interact with the page.
> So we could do something like use incantation, and I could verbally tell Claude
> what to change on the page, and Claude would do it for me.

A first version gave each skill its own copy of a small server, `page-link.mjs`. It
required every skill with a page to ship and sync an identical HTTP/SSE server
script, required the agent to run a shell `wait` command in the background, left `groundtrack` without interactive
linking, and could not host pages inside Antigravity's or Codex's MCP App
panes.

**Decision.** Interactive skill pages for `eagle-eye`, `contract`, and
`groundtrack` are hosted by the existing persistent Brigade MCP service
(`brigade/service/`):

- **Model tools:** `skill_page_open`, `skill_page_read`, `skill_page_act`,
  `skill_page_wait` (fallback when no relay or MCP App pane handles delivery),
  and `skill_page_close`.
- **Unified MCP App shell:** `ui://brigade/pages/skill-page.html`
  (`text/html;profile=mcp-app`) bundles all three skill views and the self-check behind a
  Trusted-Types-strict CSP (`connect-src 'none'`, `sha256-...` script hashes)
  and communicates with the service through the app-only tool `skill_page_sync`
  (`_meta.ui.visibility: ['app']`, `init`, `poll` via `openHolds`, `ack`,
  `state`, `submit`, `sent`, `popout`, `detach`, and `check` for the self-check). One card of a page is live at a
  time (page-link C33).
- **Multi-page loopback browser host (`skill-web.ts` + `page-bridge.js`):**
  Hosts with no MCP App pane (CLI hosts, and `claude-code` unless its app draws pages and the call names neither `browser` nor the kind `page`) and popped-out MCP App
  pages open on `http://127.0.0.1:<keptPort>/p/<pageId>#<secret>` over HTTP and
  WebSocket (`ws`, `maxPayload: 1 MiB`). Unlike `web.ts` (one page at a time for
  the Brigade panel), `skill-web.ts` serves multiple concurrent skill pages on
  a persisted port (`<data>/skill-pages-port.json`, falling back to ephemeral
  port `0` on `EADDRINUSE`) so `contract`'s browser `localStorage` origin stays
  stable across reloads and restarts.
- **In Claude Code (GRIM-719)** a page can open in the chat where the app says that it draws pages.
  The service tells the page's calls from the model's by the start of the call's tool-use id,
  `toolu_mcp_call_`. Claude documents that nowhere, so a call without it is refused: if the mark
  goes away, pages in Claude's chat stop working, and pages still open in the browser. The mark says
  that a page the app drew made the call, not that the page is ours or that a person pressed.
  Claude also hides the tool from the model. Claude may ask the person at each call of a page, so
  one that the app held is made again only at a press. When Claude never asks for a page that opened
  in the chat, the page opens in the browser (page-link C41).
- **The Brigade panel in Claude's chat (GRIM-767)** goes by the same mark and the same way of asking. It is
  the lead's own that the chat's mod reported, since Claude's calls name no conversation. No hook of grimoire
  answers Claude's question before a page's call: the owner may allow the page's tools by name in their own settings.
- **Shared non-CLI skill builders (`page.mjs`):** Each skill's `render.mjs`
  remains an unconditional CLI entrypoint (`--check`, `--out`, `--text`,
  `--answers`, `--clean`), while `skills/eagle-eye/lib/page.mjs`,
  `skills/contract/scripts/page.mjs`, and `skills/groundtrack/scripts/page.mjs`
  export pure `loadPageInput`, `renderStaticHtml`, and `validateContractAnswers`
  for both CLI scripts and `skill-pages.ts`. Static `render.mjs --out` output
  stays 100% network-free with zero bridge code.
- **Any self-contained page (GRIM-657):** `skill_page_open` also takes `skill: "page"`
  with the full path of an `.html` file, so another plugin's page can send to the chat
  with no sending code of its own. Brigade names no plugin and keeps no list of pages.
  Such a page always opens in the browser, since an MCP App pane runs only the scripts
  built into it, and on a second port (`<data>/outside-pages-port.json`), since a browser
  keeps storage by origin and `contract`'s answers are in the first one's.
- **Queue delivery without polling:** In Claude Code, submissions enqueue via
  `members.enqueueLeadNotice` and wake the session immediately through
  `brigade/lead-relay.ts` (`[brigade]` non-routine entry). In Antigravity and
  Codex MCP Apps, submissions arrive via `ui/message`; in Codex, payloads carry
  the chat's `[brigade <code>]` vouch prefix outside and before
  `<skill_page_data untrusted="true">`.
- **The agent works a page through the names it shows.** Press, pick, fill and scroll
  need no command of the page's own. `set_state` uses the hook each template defines,
  `window.__skillPageHost`.
- **Pinned runtime dependencies without bare specifiers (`brigade/deps/`):**
  `@modelcontextprotocol/sdk` (wrapped behind custom `BrigadeTransport` in
  `wire.ts` to preserve `brigade:` control frames, `C51` write-flush commit,
  pre-`initialize` calls, repeated `initialize`, `askClient`, `params._meta`,
  and exact JSON-RPC error codes), `@modelcontextprotocol/ext-apps`, and `ws`
  are pinned in `brigade/deps/deps-package.json` / `deps-package-lock.json`
  (mirrored in `tests/container/` for offline `athanor` runs) and loaded by
  resolved path in `brigade/service/deps.ts`, so the root `package.json` still holds
  scripts only and nothing loads a package by its bare name at run time.

**What it costs.**

- The three pinned npm packages above, the Brigade service's first.
  `deps-package.json` lists every one it has now. They are installed atomically
  with `--ignore-scripts --omit=optional` into
  `<data>/deps/<lockSha256_16>/` (or pre-staged via `GRIMOIRE_DEPS_DIR`).
- What an agent reads or receives from a hosted page (including unsent fields)
  reaches the session's transcript and model provider; a page opened in a
  browser remains readable to extensions or same-account processes able to reach
  `127.0.0.1`. The owner chose ease over that: it is an accepted class in
  [the threat model](../security/threat-model.md), and
  [the page link section](../security/rendering.md#the-page-link) has the detail.

- A page of the kind `page` runs scripts grimoire did not write. They can send text into
  the chat with no press, as often as they like, until the page is closed, and can take
  what the page holds or is given to any website. The owner accepted both
  ([the threat model](../security/threat-model.md#accepted-threat-classes)).

**What was not chosen.**

- **The file only, with copy and paste.** It stays as the other way, for when no page can
  be hosted or the person asks for the file.
- **Keeping per-skill `page-link.mjs` scripts.** Duplicates server logic,
  cannot mount inside MCP App panes, and forces shell `wait` polling.
- **The Brigade panel's own server.** When this was weighed, it lost its page on a
  reload, had no stream to the page and no way in for an agent, and took 64 KiB at most.
- **A separate sibling `pages` MCP server.** Would churn every pinned host
  manifest (`brigade/mcp.json`, `mcp_config.json`, `.codex-plugin/mcp.json`),
  run a second daemon and pipe per install/test copy, and duplicate host
  detection, Codex vouching, `lead-relay.ts` inbox delivery, and `opener.ts`.

**What holds of every page.**

- Static `render.mjs --out` files carry no network or bridge code and remain the
  offline/private fallback.
- `[data-send]` and `Reset` controls are marked `[only for the person]` and
  refused by `skill_page_act`.
- Page submissions and read snapshots are data, wrapped in
  `<skill_page_data untrusted="true">` with control characters and embedded
  closing tags escaped.

**What would change it.** A need for a command that runs script in the page, or for a
listener on another address than `127.0.0.1`. Each is a new decision by the owner.

## How this was decided

- **2026-12-04.** GRIM-150, on the owner's words above: a page may be linked to its agent,
  for everyone who installs the skill, with no setting to switch it on.
- **2026-12-13.** GRIM-465 moved the pages from the per-skill servers to the Brigade service.
- **2026-12-23.** GRIM-612 took in what still held of ADR 0022.
- **2026-12-24.** GRIM-657 added pages that grimoire did not write, on the owner's yes to what they can do.
- **2026-12-25.** GRIM-719 gave a page in an app one live card, since two cards of a page took each other's
  commands, and `sent`, by which the page says that the app took its send. It also let the pages open in Claude
  Code's chat, so that a person there works on a page beside the talk, as in the other two apps.
- **2026-12-26.** GRIM-719 opened contract, eagle-eye and groundtrack in that chat by default, on the owner's yes to it.
- **2026-12-26.** GRIM-767 took the Brigade panel into Claude's chat too, on the owner's words that it works in
  Codex and Antigravity already, and that they can add allow rules to stop the questions.
