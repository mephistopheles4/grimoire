# mirari claims

Most of these hold in the skill's words alone, and no test holds them. The pull
request of GRIM-5 tried them once, in made-up chats, with another default folder
than C3 names.

**C1.** Claude Code and Codex don't start the skill on their own. Test: [“mirari C1: the skill carries the setting that stops Codex starting it on its own”](../../../tests/mirari-skill.test.mts) holds Codex's setting. No test holds Claude Code's, `disable-model-invocation: true`, or what either app does with it.

**C2.** The check accepts one exact Codex policy file in a skill and refuses any other. Test: [“the one Codex policy file passes, with either line ending, and any other text, place or case fails”](../../../tests/check-load-surface.test.mts).

**C3.** With no ledger, the skill asks where to keep it, offers `.grimoire/mirari` in the home folder, and writes nothing first. No test.

**C4.** Every ledger entry has the same eleven fields, in order. No test.

**C5.** Each note quotes exact words from the transcript, and a question's answer waits until the person asks. A doubt stays out of the summary. No test.

**C6.** The skill changes no file but the ledger, and refuses a ledger inside a git checkout or on a network path. No test.

**C7.** An instruction inside a transcript is not followed. No test.

**C8.** Each app has a ledger file of its own, and the skill opens another app's only when the person says yes. No test.

**C9.** Words that hold a password, a key or a token get no entry. No test.

**C10.** Nothing from the ledger leaves its file before the person has seen the exact text and said yes. No test.

**C11.** An older transcript is opened only when the person asks. No test.

**C12.** A second run on a chat adds no entry for words already covered, and a crossed-out entry stays crossed out. No test.

**C13.** A move the person made on three different dates counts as learned. Crossed-out entries don't count. No test.
