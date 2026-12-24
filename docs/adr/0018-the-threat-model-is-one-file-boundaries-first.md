# The threat model is one file, boundaries first, and the machine is out of scope

From issue 596 (ticket 3 of the-pact issue 542).

The owner's words, 2026-11-12, on the-pact issue 542:

> I think the discrepancy in the size is because Grimoire still has provenance
> in this threat model. Prefer having the threat model much smaller.

> We already have ADRs and logs. I don't think we need to keep provenance at
> all.

**The rule.** `docs/security/threat-model.md` is one file. It starts with the boundaries,
each with what crosses it, the controls that hold it by source (the harness, GitHub, the
pact, this repository's own tools) with when each does not hold, and the residual, as
accepted classes. It has no word cap.

**What stays out of it.** Its provenance (old entries, dated worded-by lines, old row
cross-references and anchors), its candidates and its ranked gaps. How a risk came to be
accepted lives in the ADRs, the issues and the git log, which agents are not told to read.

**Controls and reference pages.** The controls keep their ids, R1 to R12, under their
boundary. The pages [`brigade.md`](../security/brigade.md), [`checks.md`](../security/checks.md),
[`rendering.md`](../security/rendering.md) and [`hiring-interview.md`](../security/hiring-interview.md)
keep the detail behind them. They are reference pages, not part of the threat model, and an
edit that weakens a control they name is a removed control.

**Classes and findings.** A class names only what gets past the controls. A finding that no
class covers is an open issue for the owner. It gets no row, no rating and no candidate
entry. The guide the file is read with is the pact's `review.md`, The threat model section.
This replaces the rule in [ADR 0006](0006-skills-are-dangerous-by-default.md) that a finding
gets a row and a rating. The class that page calls C1 is now "Text steers a session".

**Scope.** The machine is out: the owner's own computer or a sandbox run on it, with
everything made there. So are other accounts, shared temp folders and files at rest on it,
and another installed plugin or any other tool on it. Sync, backup and
audit-log flows sit under one class on the data boundary; a member's Remote Control has a
class of its own.

**Loss of work with no attacker is not a class.** The checks against it stay: the cleaner's
checks, the deny and ask rules and the head chef's gates. A change that loosens them is not
a spec change, and no rule here keeps it for the owner. The owner's words, 2026-11-22, on
the `AGENTS.md` line that did, confirmed with "I agree" after a say-back:

> Yes, we should loosen it. These checks against the rules are done for the
> agent by the agent and they protect nothing and they only add friction.

## How this was decided

- **2026-11-12.** Issue 596, on the owner's words at the top.
- **2026-11-22.** GRIM-42 took the rule on loosening those checks out of `AGENTS.md`.
- **2026-11-26.** GRIM-77 put other installed plugins out of scope. They had sat on the
  install boundary.
- **2026-11-29.** GRIM-40 removed a cap of 3,000 words and its test. The owner's words,
  relayed from the lead session's chat: "just nuke the damn cap now".
- **2026-12-23.** GRIM-612 rewrote the page to what holds, took in ADR 0020 and renamed the
  file, whose name stated the cap.
- **2026-12-23.** The same rule went out of the threat model's Scope, where GRIM-42 had left it.
