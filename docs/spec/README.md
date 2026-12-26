# Specs

These documents say what each part does today and the intent behind it. See the
[decision](../adr/0024-specs-describe-each-part-today.md).

## Parts

- [Incantation](incantation/01-philosophy.md) — hands-free voice and invited
  multiplayer for Claude Code, Codex and Antigravity. See the
  [patterns](incantation/02-design-patterns.md), [modules](incantation/03-modules.md)
  and [claims](incantation/04-claims.md).
- [Brigade service](brigade-service/01-philosophy.md) — the local service that
  starts, follows and steers members on every harness, and gives every chat
  the code tools. See the [patterns](brigade-service/02-design-patterns.md),
  [modules](brigade-service/03-modules.md) and [claims](brigade-service/04-claims.md).
- [Brigade panel](brigade-panel/01-philosophy.md) — the panel in the apps and
  in a browser, and the Brigade mod in Claude Code. See the
  [patterns](brigade-panel/02-design-patterns.md), [modules](brigade-panel/03-modules.md)
  and [claims](brigade-panel/04-claims.md).
- [Head-chef](head-chef/01-philosophy.md) — the skill that lets one chat lead several sessions. See the [patterns](head-chef/02-design-patterns.md), [modules](head-chef/03-modules.md) and [claims](head-chef/04-claims.md).
- [groundtrack](groundtrack/01-philosophy.md) — a call graph for a plan or change. See the [patterns](groundtrack/02-design-patterns.md), [modules](groundtrack/03-modules.md) and [claims](groundtrack/04-claims.md).
- [Eagle-eye](eagle-eye/01-philosophy.md) — coupled decisions in a morphological box. See the [patterns](eagle-eye/02-design-patterns.md), [modules](eagle-eye/03-modules.md) and [claims](eagle-eye/04-claims.md).
- [contract](contract/01-philosophy.md) — agree the terms for a reusable skill, agent or CLAUDE.md, then build from them. See the [patterns](contract/02-design-patterns.md), [modules](contract/03-modules.md) and [claims](contract/04-claims.md).
- [mirari](mirari/01-philosophy.md) — shows a person their own thinking from a chat's transcript. See the [patterns](mirari/02-design-patterns.md), [modules](mirari/03-modules.md) and [claims](mirari/04-claims.md).
- [Page link](page-link/01-philosophy.md) — hosts interactive skill pages (`eagle-eye`, `contract`, `groundtrack`) and any self-contained `.html` page on the Brigade MCP service and MCP Apps. See the [patterns](page-link/02-design-patterns.md), [modules](page-link/03-modules.md) and [claims](page-link/04-claims.md).
- [Checks and release](checks-and-release/01-philosophy.md) — the one command, the local runs, CI, the skill scan and how a release is made. See the [patterns](checks-and-release/02-design-patterns.md), [modules](checks-and-release/03-modules.md) and [claims](checks-and-release/04-claims.md).

## A part's four documents

1. `01-philosophy.md` records who the part serves, its purpose, its business
   driver, and the limits and trade-offs the owner relies on.
2. `02-design-patterns.md` explains the patterns the part repeats, where it uses
   them, and why. Link to the ADR that chose a pattern where one exists.
3. `03-modules.md` maps what each module owns and what crosses each boundary.
   Link to the threat-model or security-doc row covering a boundary.
4. `04-claims.md` records behaviours people rely on and names the test that
   holds each claim, or says when no test does. A claim starts at the beginning
   of a line with `**C<n>.**`. Cite it as `<part> C<n>`. Keep a claim's ID for
   its lifetime and leave a gap when it is removed. Link a test by its file, with
   the test's name beside the link and no line number. The claims of the
   Brigade service, the Brigade panel and Incantation link to no test, and neither do some of
   other parts: there each test names the claims it holds, in its title or in a comment line right above it such as `// Holds brigade-service C5.`

The check fails a citation of a claim that its part does not define, a claim
number that a part defines twice, and a link in these documents to a line of a file.
In the claims of the Brigade service, the Brigade panel and Incantation it also fails a claim that no test names, unless the
claim ends with "No test holds it.", a claim of over 800 characters, and a link to a test.

A change's spec is a document on its Linear item, never a file here: see
[the issue tracker doc](../agents/issue-tracker.md#a-changes-spec-is-a-document-on-its-item).

Git keeps the numbered specs of single changes that this folder once held, at
`git show <commit>:docs/spec/<file>`: `90aed2d0` is the last commit that holds
Incantation's first 18, `7b4db86e` the last that holds 0004, 0007, 0011, 0014,
0015, 0024, 0040 and 0054, `c7c0e92f` the last that holds 0008, 0010, 0025,
0027, 0039 and 0046, and `e43976a9` the last that holds the other 21.
