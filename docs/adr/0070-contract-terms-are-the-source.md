# Contract terms are the source for the built file

**The need.** A person can explain what a reusable helper should do without
being able to write a prompt for it. If edits go straight into the prompt,
the person loses the terms behind the instructions and why they agreed to
them. The owner wanted to repair those terms when a session goes wrong and
keep small amendments easy to review.

**Decision.** Keep the current terms in a contract and their history in a
change log beside it. The agent generates the built file after the person
has read the terms and given the go. Amend the owning clauses and regenerate
only the affected sections for an ordinary change. If a hand edit is worth
keeping, agree to it as a term before regenerating.

**What it costs.** Someone who can edit a prompt in one line has to go back
to the owning clause. Regeneration means the file stays traceable to a
decision, and selective edits keep the diff small. The tool's validator
checks what it supports. It cannot decide whether the instructions express
the person's intent.

**Source.** See the initial interview, the amendment decision and the
change to separate current terms from history in the
[contract change log](../../skills/contract/references/contract.changelog.md),
and the [amend route](../../skills/contract/references/amend.md).
