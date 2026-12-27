# contract design patterns

## Generate from terms and keep the reason beside them

The [template](../../../skills/contract/references/template.md) defines
the parts, levels and marks. Proposed, Confirmed and Decided tell a reader
whether a term was drafted, accepted as drafted, or supplied or rewritten
by the person. That origin is separate from whether a harness enforces
the term. The [amend route](../../../skills/contract/references/amend.md)
asks about the change in chat, changes the source, records why and
regenerates only the affected sections in an ordinary amendment. The
person's go is their approval of the pull request, or their word in chat. See [ADR
0070](../../adr/0070-contract-terms-are-the-source.md).

## Hold agreed wording where exact text matters

For a skill, optional schedules keep agreed text verbatim and name the
clauses it carries out and where it goes. A schedule can go in a section
of the skill or its references. Heading or file homes let a small
amendment change only its own text. On the hiring page, fields declared
`"markdown": true` in `kinds.json` (`schedule.text` and `example.text`)
render a formatted Preview via `marked`'s lexer and DOM nodes alone (never
its HTML renderer), with a Write tab, compact formatting bar, and stacked
wide editor that leave untouched text byte-for-byte identical. See [ADR
0071](../../adr/0071-contract-schedules-keep-agreed-text.md).

## Keep harness formats in bindings

The build reads the binding for the target agent or main file. It records
extra settings as decided terms, uses the harness's validator where the
binding supports it and discloses any unvalidated output or capability
the file cannot enforce. See [ADR
0072](../../adr/0072-contract-keeps-harness-formats-in-bindings.md).

## Use one block for the page hand-back

The interview script builds a self-contained page. Pasting from the file
and sending through the hosted skill page hand back the same answer-block
format, covered by the [contract browser test](../../../tests/skill-pages-browser.test.mts) ("contract browser flow: …") and [MCP App iframe test](../../../tests/skill-pages-browser.test.mts) ("MCP App sandboxed iframe …").
The script checks the block against the draft and clause kinds,
then lists the changes and what goes back to the person in chat. Hashes
catch a mismatch with the draft or clause kinds. The person's authority
comes from the conversation. See [ADR
0009](../../adr/0009-the-hiring-page-is-a-local-file.md) and [ADR
0081](../../adr/0081-skill-pages-on-brigade-mcp-and-mcp-apps.md).
