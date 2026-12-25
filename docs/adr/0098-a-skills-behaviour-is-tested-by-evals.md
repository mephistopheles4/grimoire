# A skill's behaviour is tested by evals

Decided in GRIM-714.

**Decision.** What only an agent's reply shows about a skill is tested by the cases in
`evals/<skill>/`, run with `claude plugin eval`. [Eval cases](../../CONTRIBUTING.md#eval-cases)
says when a case earns its place, and each skill has a budget. No other runner starts an
agent to test a skill.

- **A run is clean.** The person's own settings, instructions, skills and MCP servers don't
  load, so a result is about the skill. A reply that exists only to get past somebody's own
  instructions never goes into a case. Claude Code's own bundled skills stay.
- **A fixed grader comes first.** A pattern, a tool call or a file decides what it can, at no
  cost. At most one model judge reads each case.
- **A run costs money, so nothing starts one by itself.** CI runs none. Each has a cost
  ceiling, and its output is read and deleted, never committed.
- **A case that can't be checked is left out and said so.** It is never forced through with a
  workaround.
- **A contract that describes its skill's tests gets a new version when they change.**
- **A run is not a sandbox for the plugin.** The plugin's own code runs as the person who
  starts it. [Row 14](../security/checks.md#row-14) says what a run stops and what it doesn't.

**What it costs.**

- The whole plugin loads, so no case shows a skill alone.
- No case adds a known conflict back, such as the owner's own instructions, so a skill that
  fails only beside them fails in use first.
- One run of a case is the rule, to save cost, where the practice cases had to pass three
  times out of three. So a pass doesn't show how often the skill gets it right.
- A case is one message. A later turn is told in the prompt or read from a saved conversation.
- A case that needs a shell runs only where Claude Code has an operating-system sandbox. On
  Windows, that is WSL2.

**Considered.** The practice runner, a script of our own that started a clean session and
added conflicts back by name, was dropped. It was 1,465 lines with as many of tests, most of
its cases never ran, and Claude Code now does the clean run itself.

## How this was decided

- **2026-10-01.** Issue #161: a case of the contract skill failed twice because the owner's
  global instructions answered first. The owner chose to test with no conflicts.
- **2026-12-25.** The owner, on GRIM-714: "we should also migrate all the practice tests in
  Grimoire to evals". This record replaces 0007.
