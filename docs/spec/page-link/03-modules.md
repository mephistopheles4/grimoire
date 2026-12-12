# Page-link modules

## Ownership

| Module | Files | Owns and leaves to others |
| --- | --- | --- |
| Page link | [`skills/eagle-eye/lib/page-link.mjs`](../../../skills/eagle-eye/lib/page-link.mjs), [`skills/contract/scripts/page-link.mjs`](../../../skills/contract/scripts/page-link.mjs) | The commands, the server that `open` starts, and the script added to the served page. Copies of one file. |
| A page that joins | [eagle-eye's template](../../../skills/eagle-eye/lib/template.html), [the contract skill's](../../../skills/contract/assets/template.html) | The button marked `data-send`, what a send holds, and the copy the same button makes with no link. |
| What the agent does | [Eagle-eye](../../../skills/eagle-eye/SKILL.md#the-page-link), [contract](../../../skills/contract/references/hiring.md#the-page-link) | When to open, wait and close, how a send is said back, and when to give the file instead. |

Groundtrack's page does not use the link.

## Boundaries

| Boundary | What crosses and who can use it | Security record |
| --- | --- | --- |
| Page to agent | What the person sends, and what the agent reads, unsent text included. It reaches the transcript and the model's provider. | [What crosses](../../security/rendering.md#the-page-link) · [Text into a session](../../security/threat-model.md#text-into-a-session) |
| Agent to page | Press, pick, fill and scroll by name. | [The page link](../../security/rendering.md#the-page-link) |
| Browser and server | One page over loopback, with its own content policy plus the link's script by hash. | [What holds it, and what nothing holds](../../security/rendering.md#the-page-link) |
| The link's folder | Unread sends and the secret, in the person's own cache folder, until `close`. | [The page link](../../security/rendering.md#the-page-link) |
| The browser's storage | What a page saves there is the page's to say. | [The hiring interview's data](../../security/hiring-interview.md) |
