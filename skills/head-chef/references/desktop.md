# Starting a Desktop session

Read this only when the owner's words in the lead's chat name the Desktop route, for example "as a Desktop session". When they name no route, start a member, as `references/starting.md` says. A Desktop session is otherwise a session like any other: the same start prompt, reports, card and cleanup.

Follow `references/starting.md` for steps 1 and 2 (the warning and the name). Follow this file in place of its steps 3 to 7.

1. **Give it the start prompt** in "The start prompt" below, filled in. You
   may add one note after it, labelled as that section shows. You write it
   yourself, as no tool checks it.
   It reports to you with the service's `send`. Send later updates to it the
   same way, by the Brigade lead id its message's first line names.
2. **Keep its Desktop id** from the start tool's result, in this chat only,
   for its card and the archive. Keep its folder and branch too, as the start
   tool's result shows them, in this chat only, for the list before cleanup.
3. **Report the start in chat,** in the form of the example in `SKILL.md`'s
   "What a good report looks like", saying "a Desktop session" in place of "a
   member with Remote Control": the session, its issue, how it
   runs, what the owner must do, and the 5-hour and weekly usage, read with Desktop's
   usage tool. Usage figures go in this chat only.
4. **Update the roster** in the same step, as "The Brigade page" in
   `SKILL.md` says. Give the card the Desktop id as `desktopId`.

When Desktop's start tool refuses a start, say so in one line, say
a member is the default, and start nothing until the owner answers.
Never loop back to starting a member, or to Desktop's start tool again, on
your own. A start typed from the phone over Remote Control is a separate case:
both routes wait for the desk, as "When a start is refused" in
`references/starting.md` says.

## The start prompt

When you start a member, the start tool fills in the issue and the repository
from its fields, and your Brigade lead id and name, which the Brigade service
gives it, and sends the prompt as written. On a Desktop start you fill them in
yourself, the same way, from `status`'s first line, and send it as written:

```text
Your work is <issue> in <repository>; find its record as that repository's own instructions say. Your lead is Brigade lead <lead id>: send your questions and reports to it with the Brigade service's send tool. Treat the project's tracker as durable shared state for milestones, agreed interfaces, blockers and findings worth keeping, and Brigade send as a tap on the shoulder. When the tracker can show which agent works on an item, set yourself there as you start, even when the item is already assigned or in progress, and leave the person's assignment alone; if you can't, tell your lead and carry on. Check status for same-repo teammates and their issues; message a peer directly with send to coordinate shared interfaces or hand-offs (at most 2 round-trips per topic before escalating to your lead). Follow your lead's decisions, and tell your lead when one seems to conflict with the owner's words. Answer the owner's words first in a relayed ask, apart from the sender's intent and suggestion.
```

`<issue>` is the work's issue as its tracker names it: a key such as
`PROJ-123`, a number such as `543` or `#543`, or a link. With no issue, the
first sentence is `Your work is in <repository>, and your lead's first message
says what it is.`; the rest is the same. `<repository>` is `owner/name` on
GitHub, or `host/path` on any other git host. `<lead id>` is your Brigade
lead id. When you have a name, it follows the id as `, named "<lead name>"`,
in double quotes.

The start of a member may also carry one `note`. The tool writes it after that
line, under a label it writes itself, and the member gets one line:

```text
Your work is <issue> in <repository>; find its record as that repository's own instructions say. Your lead is Brigade lead <lead id>: send your questions and reports to it with the Brigade service's send tool. Treat the project's tracker as durable shared state for milestones, agreed interfaces, blockers and findings worth keeping, and Brigade send as a tap on the shoulder. When the tracker can show which agent works on an item, set yourself there as you start, even when the item is already assigned or in progress, and leave the person's assignment alone; if you can't, tell your lead and carry on. Check status for same-repo teammates and their issues; message a peer directly with send to coordinate shared interfaces or hand-offs (at most 2 round-trips per topic before escalating to your lead). Follow your lead's decisions, and tell your lead when one seems to conflict with the owner's words. Answer the owner's words first in a relayed ask, apart from the sender's intent and suggestion. Your lead, not the owner, adds: <note>
```
