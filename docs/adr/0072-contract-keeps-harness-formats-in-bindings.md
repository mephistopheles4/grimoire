# Contract keeps harness formats in bindings

**The need.** The person agrees to capabilities such as where an agent
may write. Claude Code, Codex and Antigravity use different file formats
and keys, and cannot all enforce the same limits. The owner wanted tool
changes to have one place to go.

**Decision.** Keep capabilities in plain words in the contract, name the
target harness, and use a binding to generate its file. Record extra
settings as explicit decisions and disclose what the binding cannot
enforce or validate. This keeps the agreement readable as harness keys
change.

**What it costs.** Each binding needs to be kept current with its
harness. A capability in the contract can still depend on the person
choosing appropriate settings in the harness. A validator result
provides evidence only for what that validator reads.

**Source.** See the target bindings decision in the [contract change
log](../../skills/contract/references/contract.changelog.md) and the
bindings for [Claude Code](../../skills/contract/references/binding-claude.md),
[Codex](../../skills/contract/references/binding-codex.md) and
[Antigravity](../../skills/contract/references/binding-antigravity.md).
