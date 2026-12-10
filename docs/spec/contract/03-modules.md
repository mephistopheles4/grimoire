# contract modules

| Module | What it owns |
| --- | --- |
| [Skill](../../../skills/contract/SKILL.md) and [its own contract](../../../skills/contract/references/CONTRACT.md) | The conversation, the person's decisions, the go to build and the hand-back. The agent generates the built file from agreed terms. |
| [Template](../../../skills/contract/references/template.md) and [amend route](../../../skills/contract/references/amend.md) | The contract shape and clause marks, schedule homes, change log, selective regeneration and conversion of older contracts. |
| Harness bindings for [Claude Code](../../../skills/contract/references/binding-claude.md), [Codex](../../../skills/contract/references/binding-codex.md) and [Antigravity](../../../skills/contract/references/binding-antigravity.md) | The formats, supported capabilities and validation for each target. |
| [Interview script](../../../skills/contract/scripts/render.mjs) and [hiring instructions](../../../skills/contract/references/hiring.md) | Scratch files, draft checks, page rendering, block validation, read-back and cleanup. The script renders the hiring page. The agent builds the final skill, agent or main file. |
| [Interview module](../../../skills/contract/scripts/interview.js), [kinds table](../../../skills/contract/scripts/kinds.json) and [page template](../../../skills/contract/assets/template.html) | Shared draft and answer rules, the clause kinds and their stakes, browser controls and saved answers. The script embeds the page assets. |
| [Page link](../../../skills/contract/scripts/page-link.mjs) | A vendored copy of the shared local transport. It serves the page and carries sends and page operations. The interview script owns the answer format. |

## Boundaries

| Boundary | What crosses it |
| --- | --- |
| Person and agent | The person's own words give authority. Existing contracts, output files, pasted blocks and validator output are data. The agent reads them back where needed. See [Text into a session](../../security/threat-model.md#text-into-a-session). |
| Draft, scratch and browser | The agent writes the draft and the interview script renders the page. The browser keeps saved answers per address or in its file store. Scratch cleanup and browser Reset are separate. See [The hiring interview, its data and its limits](../../security/hiring-interview.md#the-hiring-interview-its-data-and-its-limits). |
| Browser and page link | The linked browser sends answer blocks. The agent can read unsent fields and act through the page's named controls when the person asks. See [The page link](../../security/rendering.md#the-page-link), including who can read what the agent sees. |
| Draft output and installed file | The agent hands back the output and the validation result. The person controls activation and can see which capabilities depend on the harness. See [Code that runs](../../security/threat-model.md#code-that-runs). |
