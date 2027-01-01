# Grimoire reaches Antigravity only through agy

Recorded in GRIM-411, still in force.

This document is the project's own reading of Google's terms, not legal advice.

## Context

Google's [Antigravity Additional Terms](https://antigravity.google/terms)
(Section 6, as read on 2026-12-10; the page carries no date and Google revised
it in early December) restrict how third-party software may interact with
Antigravity. In short, Section 6 forbids using Antigravity-provided
entitlements or credentials (such as OAuth tokens) in third-party software
outside the official runtime, modifying or bypassing the runtime, using the
harness as a raw model proxy, or pooling one plan across multiple users. At
the same time, it permits driving the official runtime through its supported
interfaces — headless CLI, Agent Client Protocol (ACP), Model Context Protocol
(MCP) servers, and hooks — including from a third-party UI or as a subagent
started by another harness.

## Decision

grimoire reaches Antigravity only by running the unmodified `agy` program
through its supported interfaces — headless CLI, ACP, MCP, and hooks — and by
opening it in a terminal window, on the press of the owner or of whoever joined the
phone room, for a person at the computer to type into. The one exception is a link into
Antigravity's desktop app, `antigravity://open`, for a new head chef: on such a press
it opens a new chat with a fixed line in the message box, and a person at the computer presses
Send. No other link into the app is allowed. For the Brigade page, the service also reads the text
of a lead's own conversation from the record on this computer that a hook names, and from the whole
copy beside it. It changes neither file. grimoire never
reads, copies, or sends Antigravity's tokens or credentials, never modifies or
bypasses the runtime, never uses the harness as a raw model proxy, and never
calls Google's Antigravity or model servers directly.

`AGENTS.md` ("Antigravity: only through agy") states this rule for every agent
working in the repository, and `tests/antigravity-only-agy.test.mts` enforces
it across every non-test code file.

## Comparison with the terms

| What grimoire does | Files | Verdict |
| --- | --- | --- |
| Starts Antigravity members as `agy acp` (unmodified CLI, headless, ACP) | [`brigade/service/acp.ts`](../../brigade/service/acp.ts) | Allowed — supported headless CLI, third-party UI via ACP, and subagent started from another harness. |
| Sends member prompts over ACP `session/prompt` | [`brigade/service/acp.ts`](../../brigade/service/acp.ts) | Allowed — standard ACP interface. |
| Opens a member's conversation in a terminal window with `agy --conversation <id> --no-server`, on the owner's press | [`brigade/service/acp.ts`](../../brigade/service/acp.ts), [`brigade/service/terminal.ts`](../../brigade/service/terminal.ts) | Taken as allowed — the unmodified program with a person at the keyboard. Section 6 gives examples of supported interfaces, and neither names nor excludes this one (read on 2026-12-23). |
| Opens a new chat in the desktop app with a link, `antigravity://open`, that puts head-chef's name in the message box, on a press in the form **Start a new head chef** (GRIM-864) | [`brigade/service/new-lead.ts`](../../brigade/service/new-lead.ts) | Taken as allowed: the link is documented by Google, opens the unmodified app, carries no credential, and a person presses Send. Section 6 permits the unmodified app through supported interfaces and gives examples; a link is not among them, nor is it ruled out (read on 2026-12-31). |
| Delivers lead wakes and panel updates through Brigade's MCP tools | [`mcp_config.json`](../../mcp_config.json), [`brigade/service/wakes.ts`](../../brigade/service/wakes.ts), [`brigade/service/panel.ts`](../../brigade/service/panel.ts) | Allowed — supported MCP server interface. |
| Runs edit-error checks and the pact's guard through Antigravity hooks | [`hooks.json`](../../hooks.json), [`brigade/service/edited.ts`](../../brigade/service/edited.ts) | Allowed — supported hooks interface. |
| Tells the Brigade service on the same computer of a member's transcript path, and of any other chat its id, its folder and the first line of its last message, for the page's recent chats (GRIM-863), and the path of its record, for a lead's own chat (GRIM-869) | [`hooks.json`](../../hooks.json), [`brigade/service/hook-burn.ts`](../../brigade/service/hook-burn.ts) | Allowed — supported hooks interface, whose input holds these fields. |
| Reads the text of a lead's own conversation from the record that the hook names, and its whole copy beside it, for the Brigade page (GRIM-869) | [`brigade/service/agy-talk.ts`](../../brigade/service/agy-talk.ts) | Taken as allowed: the record is a local file that the supported hooks interface names, it holds no credential, and nothing is changed or sent to Google. Its format is not documented and may change. |
| Reads plan usage by running `agy usage --json` | [`brigade/service/usage.ts`](../../brigade/service/usage.ts) | Allowed — the unmodified CLI handles its own auth and grimoire touches no token; the JSON output format is undocumented and may break. |
| Reads Antigravity settings files for trusted folders and checks the plugin install path | [`brigade/service/trust.ts`](../../brigade/service/trust.ts), [`brigade/service/names.ts`](../../brigade/service/names.ts) | Allowed — not covered by Section 6's credential or runtime restrictions; returns local folder paths alone and never reads sign-in data. |
| Adds Brigade's own rules to Antigravity's two permission lists, or takes them out, when a person runs `brigade/allow.mts` and types `yes` (GRIM-818) | [`brigade/allow-rules.ts`](../../brigade/allow-rules.ts) | Taken as allowed — not covered by Section 6's credential or runtime restrictions. One list is documented; the app's own is not, so it is never made, only added to. |
| Runs several members in parallel on the owner's single account | [`brigade/service/acp.ts`](../../brigade/service/acp.ts), [`brigade/service/members.ts`](../../brigade/service/members.ts) | Allowed — the terms bar pooling across multiple users, not one owner running parallel sessions on their own account. |
| Uses Claude models inside Antigravity | Antigravity's own model selection | Covered by Section 8 — Anthropic's terms apply to Claude models accessed through Antigravity. |

## Not allowed and never done

- Using Antigravity OAuth tokens or entitlements in third-party software outside the official runtime.
- Modifying or bypassing the Antigravity runtime.
- Using Antigravity as a raw model proxy.
- Sharing or pooling one plan across multiple users.

## Consequences

- A breach of Section 6 risks losing Antigravity access (with an appeal path), not the underlying Google account.
- Because the terms page carries no date, re-read it when Google updates the terms and update this ADR if any row changes.
- Reading quota through `agy usage --json` keeps grimoire off tokens and undocumented servers, at the cost of depending on an undocumented CLI output shape that may change.
- This ADR records the project's reading of the terms and is not legal advice.

## How this was decided

- **2026-12-10.** GRIM-411 recorded the decision.
- **2026-12-23.** GRIM-427: the owner may have `agy` in a terminal window
  ([ADR 0094](0094-a-terminal-claims-a-member-before-its-program-ends.md)).
- **2026-12-25.** GRIM-724: a joined phone's press opens that window on the computer too.
  It is the same unmodified `agy`, typed into there.
- **2026-12-27.** GRIM-818: a command that a person runs may write Brigade's own rules into
  Antigravity's two permission lists, so that it stops asking before each call of a Brigade tool.
- **2026-12-31.** GRIM-863: the hook also tells the service on this computer of chats that are no
  member's, for the page's list of recent chats.
- **2026-12-31.** GRIM-864: the owner allowed the link into the desktop app, for starting a new head chef
  and nothing more.
- **2027-01-01.** GRIM-869: the hook also tells the service the path of the record, for each chat that is not a member's, and
  the service reads a lead's conversation from it. Taken as allowed in the spec that the owner said yes to.
  The lead had the Decision name this reading, so that the rule and the table say the same.
