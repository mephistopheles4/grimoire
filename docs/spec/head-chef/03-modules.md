# Head-chef modules

The [contract](../../../skills/head-chef/references/CONTRACT.md) owns the
skill's terms. Head-chef is text and ships no script. The tools it calls
belong to the Brigade parts.

## Ownership

| Module | Files | Owns and leaves to others |
| --- | --- | --- |
| Skill | [`SKILL.md`](../../../skills/head-chef/SKILL.md) | What the lead does in a turn: starts, sends, relays, levels, the log, the owner's yes and the brigade's record. Generated from the contract. |
| Contract | [`CONTRACT.md`](../../../skills/head-chef/references/CONTRACT.md), [change log](../../../skills/head-chef/references/contract.changelog.md) | The terms, each with its mark, the exact text of every section, and the history of both. |
| Starting | [`starting.md`](../../../skills/head-chef/references/starting.md), [`desktop.md`](../../../skills/head-chef/references/desktop.md) | The steps of a start (including optional `stage` and `tier`), what a refused start means, and the fresh session for a new model, a cold member, or separate plan and build stages. The Desktop route only on the owner's words. |
| Cleanup | [`cleanup.md`](../../../skills/head-chef/references/cleanup.md) | The owner's yes, the list, the stop or archive, and the cleaner. |
| Posting | [`posting.md`](../../../skills/head-chef/references/posting.md) | The temporary file that a post's free text goes through. |
| Roster | [`roster.md`](../../../skills/head-chef/references/roster.md) | The shape of a `set_roster` call, its caps and its refusals. The mod checks them. |
| Evals | [`evals/head-chef/`](../../../evals/head-chef/) | What only a model's reply shows, within the [eval budget](../../../CONTRIBUTING.md#eval-cases). |

## Boundaries

| Boundary | What crosses and who can use it | Security record |
| --- | --- | --- |
| Owner and lead | The owner's chat words, typed or heard, and presses on the Brigade page, the owner's or those of whoever joined the phone room. Only these set a level, a goal or a yes. | [Merges and acts](../../security/threat-model.md#merges-and-acts) · [The head chef's guards](../../security/brigade.md#summary-part-2-the-head-chefs-guards) |
| Lead and member | The start prompt, messages and reports, over the Brigade service. Each side takes the other's text as a message from another session. | [Text into a session](../../security/threat-model.md#text-into-a-session) |
| Lead and the Brigade tools | Starts, stops, sends, the roster, the log and the level. The tools refuse what they can judge. | [`brigade-service` claims](../brigade-service/04-claims.md) · [`brigade-panel` claims](../brigade-panel/04-claims.md) |
| Lead and the tracker or GitHub | Posts, merges and closes, each on the owner's yes or as the level allows, with no error text in them. In a private tracker that is not on GitHub, ticket writes need no yes. | [Merges and acts](../../security/threat-model.md#merges-and-acts) |
| Lead and the owner's cleaner | The folders the owner's yes covers and that the lead knows from its own starts. The cleaner is the owner's program. | [Cleanup decision](../../adr/0016-cleanup-is-the-owners-yes-in-chat.md) |
