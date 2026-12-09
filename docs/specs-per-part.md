# Proposal: specs per part

Status: a proposal for the owner to review (GRIM-360). Nothing is migrated by
it. On approval it becomes an ADR and a new `docs/spec/README.md`, and this
file goes.

<!-- toc -->

- [The problem](#the-problem)
- [What the owner asked for](#what-the-owner-asked-for)
- [The layout](#the-layout)
- [The four documents](#the-four-documents)
- [What stays out](#what-stays-out)
- [One home per fact](#one-home-per-fact)
- [How a change updates a part](#how-a-change-updates-a-part)
- [Retiring the numbered specs](#retiring-the-numbered-specs)
- [What else changes](#what-else-changes)
- [How the DeepSeek harness does it](#how-the-deepseek-harness-does-it)
- [Questions for the owner](#questions-for-the-owner)

<!-- /toc -->

## The problem

`docs/spec/` holds 52 numbered specs (0001 to 0053, no 0045), about 15,500
lines. Each records one change. A later change patches an earlier spec with a
note at its top and leaves the body alone, so no file says what a part is
today. The body of 0017 still describes the Claude Code path that 0043
replaced, and 0042's Claude Code sections no longer apply. Agents read those
bodies and act on them.

The rest of the repo cites the specs about 1,200 times across 240 files,
mostly as
"spec 0017, S6.5" in a comment or a test name. Those citations point into the
same stale bodies.

One spec here already works the other way: `docs/spec/groundtrack.md` is
amended in place when the skill's behaviour changes.

## What the owner asked for

- Specs shaped by the app's boundaries: one folder per part, each holding a
  few numbered documents, starting with the philosophy, then the design
  patterns, then the modules.
- Specs that state the humans' intent. The code stays the source of truth, so
  the specs stay small and are easy to update when something changes.
- The decisions in today's numbered specs kept as ADRs, and no spec history.
- No CI check that ties a code change to a spec change.

## The layout

`docs/spec/` keeps its name, so the rule in `AGENTS.md` to read its changes
closely still holds. It holds one folder per part and a README that lists
them:

```text
docs/spec/
  README.md            the parts, one line each, and the rules below
  incantation/
    01-philosophy.md
    02-design-patterns.md
    03-modules.md
    04-claims.md
  brigade/
  head-chef/
  groundtrack/
  eagle-eye/
  contract/
  page-link/
  checks-and-release/
```

The parts, from the code and the specs today:

| Part | Code | Numbered specs it absorbs |
| --- | --- | --- |
| `incantation` | `skills/incantation/`, `brigade/voice/`, the voice parts of `brigade/` (`voice-page.ts`, `voice-relay.ts`, `mic-*`, `phone-*`) | 0001 to 0003, 0009, 0012, 0013, 0016, 0018, 0023, 0028, 0029, 0034, 0035, 0037, 0044, 0050, 0051, 0053; 0054 when PR 956 lands |
| `brigade` | `brigade/service/`, the mod and its pane (`brigade/*.ts`), `brigade/panel/`, `brigade/adapters/` | 0006, 0008, 0010, 0011, 0017, 0019 to 0022, 0025 to 0027, 0030 to 0033, 0036, 0038, 0039, 0041 to 0043, 0046 to 0049, 0052 |
| `head-chef` | `skills/head-chef/` | 0007, 0014 |
| `groundtrack` | `skills/groundtrack/` | `groundtrack.md` |
| `eagle-eye` | `skills/eagle-eye/` | 0005 |
| `contract` | `skills/contract/` | none |
| `page-link` | `page-link.mjs`, shared by eagle-eye and contract | 0024 |
| `checks-and-release` | `scripts/`, athanor, the scan, CI and the release workflow | 0004, 0015, 0040 |

A part is a boundary: code that one owner-facing purpose holds together, with
named ways in and out. When a part's documents grow too long to reread whole
before a change, the part splits into two folders; it does not grow more
document kinds.

## The four documents

Every part has the same four, so an agent knows where to look before it opens
one. Each is written in the present tense and says what is, never what
changed.

1. **`01-philosophy.md`: why the part exists.** Who it serves, what it is for,
   what it is not for, and the owner's lines it never crosses (for Incantation:
   the mic opens only on the owner's press; local engines hear and speak). The
   business driver and the side taken in each lasting trade-off. A page or
   less.
2. **`02-design-patterns.md`: the shapes the code repeats, and why.** For
   example: one process owns a file and every other reader asks it; a refusal
   names its way out; a listener speaks to the server over one pipe with a
   version. Each pattern says where it is used and links the ADR that chose
   it, if one did. A builder reads this before adding code, so new code takes
   the same shape.
3. **`03-modules.md`: the modules and the boundaries.** Each module: what it
   owns, its files or folder, and what it must not do. Each boundary, inside
   the part and to other parts: what crosses it (data, a process, a socket on
   `127.0.0.1`, a file), who may cross, and the row of the threat model or
   `docs/security/` page that covers it. This is the capability map the
   spec-driven-development skill asks for, kept current.
4. **`04-claims.md`: the claims that matter.** The behaviours a person relies
   on, each a sentence that can be checked, with an id that never changes and
   is never reused (`C1`, `C2` and on; a removed claim leaves a gap). Each
   claim names the test that holds it, or says no test does. A claim is a
   promise, not a description: "a prompt nobody answers is denied after 5
   minutes" is a claim; the colour of the Deny button is not. Code and tests
   cite a claim as "incantation C7".

A part may add a fifth document only when the owner agrees that none of the
four fits.

## What stays out

- **What the code says plainly:** colours, sizes, exact strings, flag lists,
  file-by-file walkthroughs, version pins, the order of calls. A number goes in
  only when it is a promise (a timeout the owner relies on, a limit ADR 0004
  set), and then as a claim.
- **History:** "used to", "now", "revision 4", which item changed what, who
  approved it when. That lives in the PR, the Linear item and the ADRs.
- **Work not built yet.** A draft's unbuilt parts live on its Linear item
  until they are built. The documents describe the part that exists.
- **Change-only material:** measurements and probes, ticket cuts, review
  findings and dispositions, acceptance claims for one change. They go on the
  Linear item or the PR.
- **What another home already holds** (next section).

## One home per fact

| Fact | Home | Part documents |
| --- | --- | --- |
| A skill's agreed terms | its `CONTRACT.md`, which generates `SKILL.md` | link it, never restate it |
| How a page looks | `brigade/voice/DESIGN.md`, `brigade/panel/DESIGN.md` | link it |
| A term | `CONTEXT.md` | use it; a new term goes there |
| Why a hard-to-reverse choice was made | `docs/adr/` | link it |
| A threat and its control | `docs/security/` | link the row from `03-modules.md` |
| How to run, test and contribute | `CONTRIBUTING.md` | link it |
| What the part is, today | `docs/spec/<part>/` | this |

## How a change updates a part

- **Write the spec as an edit.** At Design, the change's spec is the edit to
  the part's documents, in place and in the present tense, plus this change's
  own acceptance claims, measurements and ticket cut on the Linear item. The
  owner reviews the edit in a draft PR; Build lands the code in the same PR or
  in PRs stacked on it. When it merges, the documents describe the part as it
  now is.
- **Edit only what the change makes false.** A change that leaves every
  sentence true, such as a new button colour, edits no spec document.
- **A decision worth keeping is an ADR.** A choice that is hard to reverse, or
  that rejected an alternative a later reader would reach for, gets an ADR in
  the same PR. The part documents link it; they do not argue it.
- **The code wins.** When a sentence and the code disagree, the code is the
  truth. Fix the sentence in the change at hand, or file it on Linear.
- **No CI check** ties code changes to spec changes, as the owner decided.
  The table-of-contents check covers the documents like any other doc.

## Retiring the numbered specs

Part by part, starting with the Incantation pilot:

1. **Write the part's four documents from the code**, each sentence checked
   against the code and each claim against its test, not copied from the old
   specs. The old specs are read only to find the intent and the decisions.
2. **Harvest the decisions.** For each numbered spec the part absorbs, list
   the decisions still in force: drivers, trade-off sides, rejected
   alternatives, limits chosen on purpose. Each one an existing ADR does not
   already hold, and that a later reader would need, becomes an ADR. Most
   specs yield none or one; behaviour is not a decision.
3. **Re-point the citations.** Every "spec NNNN, S…" in the part's code,
   tests, CI and docs is rewritten to cite a claim, a part document or an ADR,
   or dropped where the comment stands without it.
4. **Remove the numbered specs** the part absorbs, once nothing cites them.
   A spec that spans parts (0017 does) goes when the last of them is done.
   `docs/spec/README.md` names the last commit that held the numbered specs,
   so history stays one `git show` away. Removal is better than an archive
   folder: an archive is stale text an agent can still find and act on.

Spec 0054 (PR 956) is folded into Incantation and Brigade after it merges.

## What else changes

Each lands with the step that needs it, not in this proposal's PR.

- **`AGENTS.md`:** "Read `docs/spec/` changes closely" stays. Add one line:
  before changing a part, read its four documents; when the code and a
  document disagree, the code wins and the document is fixed. "Domain docs"
  gains `docs/spec/<part>/` beside `CONTEXT.md` and `docs/adr/`.
- **`CONTRIBUTING.md`:** a short "Specs" section with the update rules above.
  The seven lines that cite numbered specs move to claims or ADRs, and "Raising a
  budget is a spec change" becomes an edit to the part's claims.
- **`docs/layout.md`:** a section on `docs/spec/<part>/` and its four numbered
  documents.
- **`docs/spec/README.md`:** rewritten as the list of parts and the rules
  here. Its "add a numbered file" rule goes.
- **`docs/agents/issue-tracker.md`:** "the parent item keeps the spec until it
  lands in `docs/spec/`" becomes "until its edit to the part's documents
  merges".
- **`tests/spec-index.test.mjs`:** it holds the README to naming every
  top-level spec file under "All specs" and "Read these first", a rule that
  came from the pact. It reads only top-level files, so part folders pass it
  untouched; once the numbered files are gone, it either checks the list of
  parts or goes, decided with the pact's rule below.
- **`scripts/toc.config.json`:** no change. Part documents over 100 lines get
  a table of contents like any other doc; none needs an exclusion.
- **`CONTEXT.md`:** a term for **Part** (a boundary of the app with its own
  spec folder), added through `/domain-modeling`.
- **The spec-driven-development skill:** the skill itself is unchanged. It
  already keeps a project's own spec system. Here its capability map is the
  part's `03-modules.md`, its spec is the edit to the part's documents, and
  its per-change content (assumptions, acceptance criteria, ticket cut) goes
  on the Linear item.
- **The pact's `tracker.md`** rule "Specs in the tree", which decides when a
  numbered spec is in force, lives in the-pact, not here. It needs a change
  there or an override in this repo.

## How the DeepSeek harness does it

The DeepSeek harness (`deepseek-ai/deepseek-harness`, read at commit
`da0d984`) is not laid out as numbered documents per part. What it shares
with this proposal:

- **One page per subsystem.** `docs/subsystems/` has a reference page for
  each subsystem (`voice-input.md`, `lsp.md`, `worktrees.md` and others),
  saying what it is, the data it moves and its API.
- **One home per fact.** `docs/AGENTS.md` gives a table of document tiers,
  each with its job and what does not belong in it: decision rationale goes to
  decision notes, incidents to postmortems, how-tos to a cookbook.
- **Current state only.** The same file's first writing rule is to document
  current state and keep history in commits, PRs and decision notes; archived
  notes are frozen history and never current authority.
- **Numbering where order matters.** Numbered files appear in its tutorial
  (`docs/cordis-tutorial/01-first-plugin.md` and on) and in its numbered
  design rules, not in its subsystem pages.

This proposal takes the same rules and adds the owner's fixed, numbered set
per part, so every part reads in the same order.

## Questions for the owner

1. **The parts.** Is Brigade one part, or two (the service; the mod with its
   pane and panel)? Are `page-link` and `checks-and-release` parts of their
   own?
2. **Remove or archive** the numbered specs? The proposal removes them and
   names their last commit.
3. **Unbuilt intent.** Drafts with unbuilt parts (0047's held ticket, 0052)
   keep those parts on their Linear items, not in the part documents. Agreed?
4. **A citation check.** No check ties code to specs. Would a check that only
   fails a citation of a claim id that does not exist be welcome, or is it
   the same problem?
5. **The pact's rule.** Change "Specs in the tree" in the-pact, or override it
   here?
