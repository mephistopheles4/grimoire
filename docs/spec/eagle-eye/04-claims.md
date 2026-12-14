# Eagle-eye claims

Automated test links point to existing cases. The [practice plan](../../practice-tests/eagle-eye.md)
describes conversation tests, with early runs in the [dated log](../../logs/practice-tests/eagle-eye.md).
The full practice run is pending. The skill handles confirmations in chat.

## The discussion and the box

**C1.** A request by name starts the box. When eagle-eye notices three or more open decisions with at least two coupled, it offers the box and waits before building. A request for the quick route keeps it out. The [dated log](../../logs/practice-tests/eagle-eye.md) records S1, S2 and Q1. The [step-in cases](../../practice-tests/eagle-eye.md#step-in-cases-3) use at least four decisions, leaving the three-decision threshold untested. The remaining [stay-quiet cases](../../practice-tests/eagle-eye.md#stay-quiet-cases-3) have no recorded run.

**C2.** The skill uses a chat table for two or three decisions and a scratch box file and page for four or more. It keeps a box in the project's records on request. No automated test covers the skill's depth or retention rules.

**C3.** The renderer refuses a box with a [missing brief](../../../tests/render.test.mjs#L662), [two chosen options in one row](../../../tests/render.test.mjs#L615), an [edge to an unknown option](../../../tests/render.test.mjs#L625), a [measured edge without a source](../../../tests/render.test.mjs#L633), or [presets with no option-setting step](../../../tests/render.test.mjs#L651). Each link points to its refusal test.

**C4.** The CLI prints the problem first. `--check` writes no page. `--sel` can read a different selection and report what fails, and refuses unknown option IDs. Tests cover [output order](../../../tests/render.test.mjs#L68), [check without a page](../../../tests/render.test.mjs#L81), [a selected conflict](../../../tests/render.test.mjs#L88) and [unknown options](../../../tests/render.test.mjs#L159).

**C5.** The analysis reports the rows whose active edges are all argued, or their count when there are more than three. It reports derived relations and whether they are already stated, and reports a cycle of requirements once. Tests cover [named rows](../../../tests/render.test.mjs#L103), [counted rows](../../../tests/render.test.mjs#L118), [cycles](../../../tests/render.test.mjs#L223) and [stated relations](../../../tests/render.test.mjs#L271).

## The page

**C6.** The generated page carries its code and assets in one file, with an ignored `.local.html` name by default. Box text cannot end the embedded JSON block or substitute template contents. Tests cover the [default filename](../../../tests/render.test.mjs#L324), [absence of network loads](../../../tests/render.test.mjs#L338), [script block integrity](../../../tests/render.test.mjs#L401) and [literal substitution](../../../tests/render.test.mjs#L454).

**C7.** A hosted eagle-eye page keeps picks out of its address and preserves valid picks on hot reload. The agent can read and work named controls via `skill_page_read` / `skill_page_act`, but cannot press `[data-send]` or `Reset`. Unlinked (`render.mjs --out`), the send button copies the export (and falls back to the visible export textarea when clipboard fails inside a restricted iframe). Tests: [eagle-eye browser flow](../../../tests/skill-pages-browser.test.mjs#L389), [MCP App sandboxed iframe](../../../tests/skill-pages-browser.test.mjs#L538) and [absence of network loads](../../../tests/render.test.mjs#L338).

**C8.** The agent says the changed rows back by name for a sent or pasted set and edits the box only after the person confirms in chat. [Practice case P2](../../practice-tests/eagle-eye.md#promised-stops-session-4-in-this-order) exercises the pasted set and has no recorded run. The plan has no corresponding linked-send confirmation case.

## The audit

**C9.** Before a real audit the skill probes and dry-runs it, then says what goes to whom, how many requests of what size and who pays. It requires the person's confirmation, which the person's own instructions can give for every run. The [dated S2 run](../../logs/practice-tests/eagle-eye.md) covers paid-route disclosure. [Practice case P1](../../practice-tests/eagle-eye.md#promised-stops-session-4-in-this-order) has no recorded run and supplies a paid key. The plan has no local-route confirmation case. CLI tests cover [probe](../../../tests/audit.test.mjs#L218) and [dry run](../../../tests/audit.test.mjs#L255) without sends.

**C10.** On the paid routes, TypeSafe takes precedence when both keys are set. OpenRouter pins TypeSafe as its sole upstream. A run ranks argued edges and uses shuffled controls. It needs at least four controls to calibrate its flags. Tests cover [OpenRouter's upstream](../../../tests/audit.test.mjs#L122), [TypeSafe precedence](../../../tests/audit.test.mjs#L143), [ranking with six controls](../../../tests/audit.test.mjs#L335) and [uncalibrated ranking](../../../tests/audit.test.mjs#L387).

**C11.** The selection audit asks about argued edges behind a failing set and keeps the full box's controls. A set that holds, or fails only on evidenced edges, sends nothing. Tests cover [selection audit](../../../tests/audit.test.mjs#L487), [a set that holds](../../../tests/audit.test.mjs#L543) and [a failure only on sourced edges](../../../tests/audit.test.mjs#L561).

**C12.** Clef requires `EAGLE_EYE_AUDIT_PROVIDER=clef`. Probe, provider lookup and dry run leave Clef untouched. An unknown setting supplies no route, including when keys are set. A Clef dry run gives the local cost and warns for state over 30,000 characters. Tests cover [route lookup](../../../tests/audit.test.mjs#L894), [dry run](../../../tests/audit.test.mjs#L924) and [the state warning](../../../tests/audit.test.mjs#L1001).

**C13.** A real Clef run calls `ensure --wait 60` from the caller's folder and retries while starting, up to three calls. It requires a ready address of the form `http://127.0.0.1:<port>`. If startup fails or the address is invalid, it exits 3 before sending. Tests use a stand-in for [ready and ranking](../../../tests/audit.test.mjs#L838), [refused states and sample invalid URLs](../../../tests/audit.test.mjs#L943) and [retries](../../../tests/audit.test.mjs#L977). The refusal tests omit paid keys and sample the URL rules. The code has no paid fallback after failed startup.

**C14.** Clef requests carry no key, Origin or model field. Both audit keys stay out of the Clef child environment. The script validates the eight returned probabilities, refuses an invalid answer with exit 4, and labels a successful JSON report `clef-local`. Tests use a stand-in for the [report label](../../../tests/audit.test.mjs#L838), [request and child environment](../../../tests/audit.test.mjs#L858) and [invalid answers](../../../tests/audit.test.mjs#L1013).
