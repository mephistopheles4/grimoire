# Checks and release modules

How a person uses them is in [CONTRIBUTING](../../../CONTRIBUTING.md). The
scanners have their own page, [scanners.md](../../security/scanners.md).

## Ownership

| Module | Files | Owns and leaves to others |
| --- | --- | --- |
| The check | [`scripts/check.mjs`](../../../scripts/check.mjs), [`scripts/lib/`](../../../scripts/lib/) | Every rule over the tree, then the test suite. Its head comment lists the rules. |
| Container runs | [`athanor.json`](../../../athanor.json), [`tests/container/`](../../../tests/container/) | The local commands, their time limit and the image with Claude Code, SkillSpector and Chromium. athanor itself is a separate program. |
| Agent guard | [`scripts/agent-check-guard.mjs`](../../../scripts/agent-check-guard.mjs) | Refuses an agent's plain `gh pr merge`. Registered for Claude Code, Codex and Antigravity. |
| Skill scan | [`scripts/skillspector-scan.mts`](../../../scripts/skillspector-scan.mts), [gate](../../../scripts/skillspector-gate.mts), [probe](../../../scripts/skillspector-probe.mts), [`skillspector.yml`](../../../.github/workflows/skillspector.yml) | Which skills are scanned and whether the findings pass. The scanner is NVIDIA's. |
| CI | [`check.yml`](../../../.github/workflows/check.yml), [`zizmor.yml`](../../../.github/workflows/zizmor.yml), [`weekly-audit.yml`](../../../.github/workflows/weekly-audit.yml), [`scripts/npm-audit.mts`](../../../scripts/npm-audit.mts), [`scripts/python-audit.mts`](../../../scripts/python-audit.mts), [`scripts/voice-pins-audit.mts`](../../../scripts/voice-pins-audit.mts) | The tiers, the platforms and the gate, the dependency audits, and the weekly look at the voice's pinned files. |
| Title check | [`scripts/release.mjs`](../../../scripts/release.mjs), [`pr-title.yml`](../../../.github/workflows/pr-title.yml) | The title's form, who set a major, who may move the version, and that the body closes or keeps open each ticket worked on. |
| Release | [`release.yml`](../../../.github/workflows/release.yml), [`release-please-config.json`](../../../release-please-config.json), [`.release-please-manifest.json`](../../../.release-please-manifest.json) | What release-please releases: the three root manifests, and the release's tag in the marketplace listing and in the README's Antigravity command. A manifest added under `plugins/<name>/` needs its own entry in the config, or its version never moves. No check says so. The release pull request, tag and release are the action's. |
| Engine check | [`scripts/claude-page-check.mts`](../../../scripts/claude-page-check.mts), [`scripts/make-lead-check.mts`](../../../scripts/make-lead-check.mts), their [bench](../../../scripts/lib/real-claude.mts), [fake model](../../../scripts/lib/fake-model.mts), [session](../../../scripts/lib/claude-session.mts), probes [page](../../../scripts/lib/page-probe.mts) and [lead](../../../scripts/lib/lead-probe.mts) | What Claude Code does with a call from a page in the chat, and with a command that a mod runs in its chat, which Anthropic does not document. It drives a real Claude Code with a stand-in for the model. What Claude Desktop itself does is not covered. |
| Test helpers | [`tests/check-fixture.mts`](../../../tests/check-fixture.mts), [`brigade/service/wait.mts`](../../../brigade/service/wait.mts) | The small trees the rules are tested on, and the waits. |

## Boundaries

| Boundary | What crosses and who can use it | Security record |
| --- | --- | --- |
| A branch and the machine that checks it | The branch's code and its image build. Read the container files of a branch you did not write first. | [Code that runs](../../security/threat-model.md#code-that-runs) · [Run the check in a container](../../../CONTRIBUTING.md#run-the-check-in-a-container) |
| The scanner and its packages | Third-party code, pinned in the image, whose output an agent reads. | [SkillSpector](../../security/scanners.md) |
| CI and what it fetches | Pinned actions and packages, with no secret in the jobs. | [Row 9](../../security/checks.md#row-9) |
| Pull request, title and release | A release reaches every plugin install through its tag, and a merge reaches `npx skills` and a clone at once. The release job's action holds write access through the workflow's token. | [Merges and acts](../../security/threat-model.md#merges-and-acts) |
| The owner's settings | The `main` ruleset, the ruleset that blocks moving or deleting a `v*` tag, the setting that lets Actions open pull requests, and squash merging with the commit message "Pull request title": the title becomes the subject on `main`, and no pull request body, which can hold the owner's words, becomes history there. No file here can read or change them. | [Merges and acts](../../security/threat-model.md#merges-and-acts) |
