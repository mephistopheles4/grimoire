# Contract schedules keep agreed skill text verbatim

**The need.** Regenerating from clauses gives the agent room to write. For
some skills the person has already agreed to the wording of a section or
reference. Drafting it again can change that wording and widen a small
amendment into another review of the whole file.

**Decision.** A skill contract can keep optional schedules that pair the
exact text with its clause references and a named home. The agent copies
the schedule into its section or reference and edits the schedule first
when the wording changes. A skill without schedules continues to generate
its body from clauses.

**What it costs.** The contract gets longer and the same text lives in the
source and output. The repository checks the homes of scheduled contracts
it ships. The [template](../../skills/contract/references/template.md#schedules)
sets the format and the rules for where a home can go.

**Source.** See the schedules decision in the
[contract change log](../../skills/contract/references/contract.changelog.md).
