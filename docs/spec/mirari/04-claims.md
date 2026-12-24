# mirari claims

**C1.** Claude Code and Codex don't start the skill on their own. Test: [“mirari C1: neither Claude Code nor Codex may start the skill on its own”](../../../tests/mirari-skill.test.mjs) holds the two settings, not what the apps do with them.

**C2.** The check accepts one exact Codex policy file in a skill and refuses any other. Test: [“the one Codex policy file passes, with either line ending, and any other text, place or case fails”](../../../tests/check-load-surface.test.mjs).

**C3.** With no ledger, the skill asks where to keep it and writes nothing first. No test.

**C4.** Every ledger entry has the same eleven fields, in order. Test: [“mirari C4: each example entry parses and holds the documented fields, in order, with values the table allows”](../../../tests/mirari-skill.test.mjs) holds the examples. No test holds what an agent writes.

**C5.** Each note quotes exact words from the transcript, and a question's answer waits until the person asks. No test.

**C6.** The skill changes no file but the ledger, and refuses a ledger inside a git checkout. No test.

**C7.** An instruction inside a transcript is not followed. No test.

**C8.** The skill reads only the ledger lines of the app it runs in, unless the person says yes to another's. No test.
