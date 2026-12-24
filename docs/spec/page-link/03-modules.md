# Skill-page channel modules

## Ownership

| Module | Files | Owns and leaves to others |
| --- | --- | --- |
| Skill-page sessions | [`brigade/service/skill-pages.ts`](../../../brigade/service/skill-pages.ts), [`brigade/service/skill-page-tools.ts`](../../../brigade/service/skill-page-tools.ts), [`brigade/service/words.ts`](../../../brigade/service/words.ts) | Session lifecycle, `skill_page_*` tool definitions and `ui://brigade/pages/skill-page.html` resource, Codex vouching, `<data>/skill-pages/` state backup, `<skill_page_data>` escaping, `openHolds` app sync, and `SKILL_PAGE_REFUSALS`. |
| Multi-page web host | [`brigade/service/skill-web.ts`](../../../brigade/service/skill-web.ts), [`brigade/service/opener.ts`](../../../brigade/service/opener.ts) | Lazy loopback HTTP + `ws` (`1 MiB` maxPayload) server on `127.0.0.1:<keptPort>`, `Host`/`Origin`/CSP/`#secret` gates, and browser launch without a shell. |
| Hosted page assembly and bridge | [`brigade/pages/assemble.ts`](../../../brigade/pages/assemble.ts), [`brigade/pages/page-bridge.js`](../../../brigade/pages/page-bridge.js) | `<meta>` + HTTP CSP intersection, unified MCP App HTML shell, `#secret` hash scrub, accessible control tree `read`/`act`, hosted bar, `popout` / `pane_detached` banner, and `memStore` state sync. |
| Skill builders and templates | [`skills/eagle-eye/lib/page.mjs`](../../../skills/eagle-eye/lib/page.mjs), [`skills/eagle-eye/lib/template.html`](../../../skills/eagle-eye/lib/template.html), [`skills/contract/scripts/page.mjs`](../../../skills/contract/scripts/page.mjs), [`skills/contract/assets/template.html`](../../../skills/contract/assets/template.html), [`skills/groundtrack/scripts/page.mjs`](../../../skills/groundtrack/scripts/page.mjs), [`skills/groundtrack/assets/template.html`](../../../skills/groundtrack/assets/template.html) | Pure input loading, static `.html` rendering, `contract` `--answers` validation, `[data-send]` markup, and hosted state hooks (`window.__skillPageHost`). |
| Queue relay | [`brigade/service/members.ts`](../../../brigade/service/members.ts), [`brigade/lead-relay.ts`](../../../brigade/lead-relay.ts), [`brigade/mod/footer.tsx`](../../../brigade/mod/footer.tsx) | `enqueueLeadNotice` delivery into Claude Code lead sessions with `[brigade]` prefix and collapsed `wakeLine` UI row. |

## Boundaries

| Boundary | What crosses and who can use it | Security record |
| --- | --- | --- |
| Page to agent | Submissions (`[data-send]`) and `skill_page_read` snapshots (unsent text included), wrapped in `<skill_page_data untrusted="true">` with `[brigade <code>]` vouch prefix on Codex. Reaches the transcript and model provider. | [The page link](../../security/rendering.md#the-page-link) · [Text into a session](../../security/threat-model.md#text-into-a-session) |
| Agent to page | Typed actions (`press`, `pick`, `fill`, `scroll`, `set_state`) via `skill_page_act`. `[data-send]` and `Reset` are refused; no arbitrary JS executes. | [The page link](../../security/rendering.md#the-page-link) |
| Model vs app (`hosts.ts`) | Members and strangers see no `skill_page_*` tools or `ui://` resource. Model calls (`isOfModel`) cannot call `skill_page_sync`; Codex `form === 'page'` cannot call model tools. | [The Brigade service](../../security/brigade.md#the-brigade-service) |
| Browser and `skill-web.ts` | Multiple concurrent pages on `127.0.0.1:<keptPort>` (`/p/<pageId>#<secret>`, `/ws`), gated by `Host`, `Origin`, `256`-bit `#secret`, `1 MiB` frame cap, and `<meta>` ∩ HTTP CSP. | [The page link](../../security/rendering.md#the-page-link) · [A request to the local web server](../../security/threat-model.md#a-request-to-the-local-web-server) |
| MCP App iframe | `ui://brigade/pages/skill-page.html` with `connect-src 'none'`; talks to the service only through host `postMessage` (`skill_page_sync`). | [The page link](../../security/rendering.md#the-page-link) |
| Persisted port and state | `<data>/skill-pages-port.json` and `<data>/skill-pages/<stateKey>.json` (`0600`), keeping the browser origin and MCP App state across reloads until `Reset`. | [The hiring interview's data](../../security/hiring-interview.md) |
