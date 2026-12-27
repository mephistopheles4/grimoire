# contract claims

## Interview and build

**C1.** The skill shows the whole marked contract before asking for the go to build. Eval: [chat shows whole](../../../evals/contract/chat-shows-whole/graders/criteria.md) covers the chat route.

**C2.** The hiring page is the default for a new contract, and it opens before the skill's first question. The skill then asks one question at a time and fills in the person's answers on it, never the reason for building; no test covers how it leads. The skill uses chat if the person asks for it or cannot use the page. Evals: [page default](../../../evals/contract/page-default/graders/criteria.md), [asks for chat](../../../evals/contract/asks-for-chat/graders/criteria.md), [Node missing](../../../evals/contract/fallback-node-missing/graders/criteria.md) and [fallback after render](../../../evals/contract/fallback-after-render/graders/criteria.md).

**C3.** The person supplies the reason for building and gives authority to build. The skill leaves activation to the person. No test. See [the interview](../../../skills/contract/SKILL.md#the-interview), [build](../../../skills/contract/SKILL.md#build) and [hand-back](../../../skills/contract/SKILL.md#hand-back) rules.

**C4.** An ordinary amendment records the edit in the source contract and change log and regenerates only the affected sections. The skill asks about the change in chat and waits for the answer; the final go is the person's approval of the pull request, or their go in chat where there is none. Eval: [change in chat](../../../evals/contract/change-in-chat/graders/criteria.md) covers the question. See [Amend mode](../../../skills/contract/references/amend.md#the-steps).

**C5.** The page export marks answers according to how they were made. Test: [“marks follow the rules for every way an answer is made”](../../../tests/contract-interview.test.mts).

**C6.** The draft check refuses unknown keys and over-limit drafts. A refused draft produces no page. Tests: [“--check refuses an unknown key at every level, naming where it is and never its value”](../../../tests/contract-render.test.mts), [“--check refuses a draft past each limit, naming the limit, and passes one at it”](../../../tests/contract-render.test.mts) and [“--out refuses a draft its check refuses, and writes no page”](../../../tests/contract-page.test.mts).

**C7.** The answer block carries hashes of the draft and kinds table. The check refuses a mismatched draft or stale kinds table. Tests: [“the block holds exactly its keys and binds itself to the draft and the kinds table by hash”](../../../tests/contract-interview.test.mts), [“--answers refuses each case in the spec's list, naming the field”](../../../tests/contract-render.test.mts) and [“--answers refuses a block made with an older kinds table, asking for the page again”](../../../tests/contract-render.test.mts).

**C8.** The page waits for a pick before showing a proposal on a high-stakes question. The [reveal test](../../../tests/contract-page.test.mts) (“a high-stakes question shows no proposal and no fields until the person picks…”) checks the decision helper and selected source patterns. The first display has no browser test. Read-back lists high-stakes clauses, flagged and restored answers, and the other cases that need push-back. Test: [“--answers lists for push-back every high-stakes clause, every removal or re-kind of one, every flag, every restored answer, every removal another clause names, and every warned field”](../../../tests/contract-render.test.mts).

## Page data and hand-back

**C9.** Rendered draft strings stay data. The standalone page loads its assets from inside the file. Tests: [“--out writes a page that holds every hostile draft string as data, inside its own script block”](../../../tests/contract-page.test.mts) and [“the page loads nothing from the network, and its policy allows exactly its own scripts and styles”](../../../tests/contract-page.test.mts).

**C10.** Saved answers survive reload and enter an exported block as Proposed until kept. Reset removes the selected contract’s saved answers. The published example keeps no answers. Tests: [restore and export](../../../tests/contract-interview.test.mts) (“restore: saved answers survive a reload, come back marked restored and counted…”), [Keep control](../../../tests/contract-page.test.mts) (“a planted restored value keeps its restored mark until its own Keep…”), [Reset control](../../../tests/contract-page.test.mts) (“Reset holds against a second press and a long stay on the button…”), [Reset storage scope](../../../tests/contract-interview.test.mts) (“Reset removes every key under the contract's prefix and no other key…”) and [example settings, source and null-store calls](../../../tests/contract-page.test.mts) (“--site builds a page with no store, no Reset and no folder”).

**C11.** The script refuses to create a scratch folder in a Git worktree. Cleanup removes the page, answer block and text for a field, and deletes the draft only when requested. Tests: [“--new-folder refuses a parent inside a git work tree”](../../../tests/contract-render.test.mts) and [“--clean deletes the page, the answers file and the text for a field, and the draft only with --draft, leaving any other file”](../../../tests/contract-render.test.mts).

**C12.** The skill asks the person to Reset before closing the link or deleting the page. The [fallback after render eval](../../../evals/contract/fallback-after-render/graders/criteria.md) covers asking for Reset and waiting for confirmation before deletion on that route. Ordinary [hand-back](../../../skills/contract/references/hiring.md#the-hand-back-and-the-deletes) has no dedicated eval.

## Schedules

**C13.** A schedule names one or more clauses from the body parts. The repository checks contracts with schedules against their shipped homes. Tests: [“a schedule with no refs is refused, and so is a ref outside the eight body parts”](../../../tests/contract-interview.test.mts) and [“every contract with a schedules part matches its homes (checks 1 to 7)”](../../../tests/contract-schedules.test.mts).

**C14.** Markdown fields (`schedule.text` and `example.text`) render formatted previews via `marked`'s lexer and DOM nodes alone (raw HTML stays literal text, images render as alt text, links do not navigate, and pathological input falls back to plain text), preserve untouched Markdown byte-for-byte across tab switches and the expanded editor, and keep short plain fields unchanged. Tests: [Markdown AST and guards](../../../tests/contract-interview.test.mts) (“Interview.markdownParts reads GFM constructs…”), [editor controls and round-trip](../../../tests/contract-page.test.mts) (“markdown fields default to Preview when non-empty…”), and [browser and MCP App rendering](../../../tests/skill-pages-browser.test.mts) (“GRIM-816: contract schedule Markdown preview…”).
