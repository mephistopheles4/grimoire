# mirari modules

| Module | Owns |
| --- | --- |
| [`CONTRACT.md`](../../../skills/mirari/references/CONTRACT.md) | The terms |
| [`SKILL.md`](../../../skills/mirari/SKILL.md) | The steps of a run, generated from the terms |
| [`ledger.md`](../../../skills/mirari/references/ledger.md) | The ledger's place, fields, reading and writing |
| [`apps.md`](../../../skills/mirari/references/apps.md) | Transcripts and cards, app by app |
| [`openai.yaml`](../../../skills/mirari/agents/openai.yaml) | Codex's switch against starting the skill unasked |

## Boundaries

| Boundary | What crosses | Security record |
| --- | --- | --- |
| Transcript and chat | Old text, a stranger's included, read again as data | [Text into a session](../../security/threat-model.md#text-into-a-session) |
| Ledger and chat | The person's exact words, to the chat's model provider | [Data off the machine](../../security/threat-model.md#data-off-the-machine) |
| Skill folder and Codex | One fixed policy text | [Codex installs the same root too](../../../CONTRIBUTING.md) |
