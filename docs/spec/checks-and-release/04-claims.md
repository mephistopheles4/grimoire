# Checks and release claims

## The check

**C1.** Each skill that ships artifacts has a registry row, and the check validates every artifact with the renderer its row names (the second test breaks a flightpath file alone). Test: [`tests/registry.test.mjs`](../../../tests/registry.test.mjs#L76), "the registry has a row for every skill that ships artifacts" · [`tests/registry.test.mjs`](../../../tests/registry.test.mjs#L121), "the check validates a flightpath file, and fails on a broken one".

**C2.** A citation of a part's claim that the part does not define fails. Test: [`tests/spec-claims.test.mjs`](../../../tests/spec-claims.test.mjs#L10), "a defined claim passes, and deleting it breaks its tracked citation".

**C20.** A claim number that a part defines more than once fails, and the failure names each line. Test: [`tests/spec-claims.test.mjs`](../../../tests/spec-claims.test.mjs#L60), "a claim number defined twice in one part fails and names each line; the…".

**C3.** Every test a workflow runs has a route through an athanor command. Test: [`tests/check-ci-routes.test.mjs`](../../../tests/check-ci-routes.test.mjs#L24), "a test CI runs with no athanor route fails the check, each one named".

**C4.** Each table of refusals and each skill script that the test lists gives a refusal its next step, printed last. Test: [`tests/refusal-next.test.mjs`](../../../tests/refusal-next.test.mjs#L20), "each table of refusals gives every refusal in it a next step, and no other key" · [`tests/refusal-next.test.mjs`](../../../tests/refusal-next.test.mjs#L165), "a refusal from each skill script says what failed, then its next step on the…".

**C5.** Each skill's eval cases stay within its budget. Test: [`tests/eval-budget.test.mjs`](../../../tests/eval-budget.test.mjs#L58), "each skill's eval cases are within its budget".

## An agent's own runs

**C6.** While athanor works, an agent's host check or host test run is refused, in the shells of Claude Code, Codex and Antigravity; a fallback with a reason passes. Test: [`tests/agent-check-guard.test.mjs`](../../../tests/agent-check-guard.test.mjs#L117), "the flag with a reason lets the host check through, with athanor present" · [`tests/agent-check-guard.test.mjs`](../../../tests/agent-check-guard.test.mjs#L75), "a host test run is refused in PowerShell too" · [`tests/agent-check-guard.test.mjs`](../../../tests/agent-check-guard.test.mjs#L421), "Antigravity's shell tools are read, and its other tools pass" · [`tests/agent-check-guard.test.mjs`](../../../tests/agent-check-guard.test.mjs#L415), "Codex reads a command in either shell, so a PowerShell-only form is refused".

**C7.** A plain `gh pr merge` is refused, with athanor or without. Test: [`tests/agent-check-guard.test.mjs`](../../../tests/agent-check-guard.test.mjs#L383), "a plain gh pr merge is refused, in each form, with athanor or without (GRIM-353)".

## The skill scan

**C8.** The scanner's pin has one home that the workflow and the image both read, and the image's list holds pinned versions and hashes alone. Test: [`tests/skillspector-scan.test.mjs`](../../../tests/skillspector-scan.test.mjs#L56), "claim 1: the scanner pin has one home, and the workflow and the image read it" · [`tests/skillspector-scan.test.mjs`](../../../tests/skillspector-scan.test.mjs#L69), "claim 1: the dependency list holds pinned versions and sha256 hashes and…".

**C9.** `athanor run scan` scans every skill, or the ones named, with the arguments, baseline and gate that CI uses; the test holds its own copy of the arguments, and none compares it with CI's. Test: [`tests/skillspector-scan.test.mjs`](../../../tests/skillspector-scan.test.mjs#L76), "claim 2: with no argument, every folder with a SKILL.md is scanned, in name…" · [`tests/skillspector-scan.test.mjs`](../../../tests/skillspector-scan.test.mjs#L83), "claim 2: with arguments, only those folders are scanned, one trailing slash…" · [`tests/skillspector-scan.test.mjs`](../../../tests/skillspector-scan.test.mjs#L102), "claim 3: each scan and gate gets CI's arguments, and the reports stay outside…".

**C10.** A red or broken scan makes the result red, and the skills after it are still scanned. Test: [`tests/skillspector-scan.test.mjs`](../../../tests/skillspector-scan.test.mjs#L131), "claim 4: a red gate makes the result 1, and the skills after it are still…" · [`tests/skillspector-scan.test.mjs`](../../../tests/skillspector-scan.test.mjs#L139), "claim 4: a scan that broke is red, skips its gate and prints why".

**C11.** Outside athanor the scan says which command to run and scans nothing. Test: [`tests/skillspector-scan.test.mjs`](../../../tests/skillspector-scan.test.mjs#L157), "claim 4: a scanner that is not found exits 1 at once and names athanor run scan".

## The version and the release

**C12.** A change that leaves the version alone passes, and one that moves it beside any other change fails and names the manifest. Test: [`tests/check-version.test.mjs`](../../../tests/check-version.test.mjs#L11), "a skill change that leaves the version alone passes" · [`tests/check-version.test.mjs`](../../../tests/check-version.test.mjs#L19), "moving the version alongside other changes fails and names each manifest".

**C13.** A branch that changes only versions, release-please's records and the release's tag in the listing and the README passes as a release. Any other commit on it fails it. Test: [`tests/check-version.test.mjs`](../../../tests/check-version.test.mjs#L76), "a commit that changes nothing but the manifest versions passes as a release" · [`tests/check-version.test.mjs`](../../../tests/check-version.test.mjs#L84), "release-please's manifest and version.txt may move with a release, holding the…" · [`tests/check-version.test.mjs`](../../../tests/check-version.test.mjs#L136), "a release branch with any other commit on it fails, however its commits…" · [`tests/check-version.test.mjs`](../../../tests/check-version.test.mjs#L112), "a release moves its tag in the listing and the README, and any other…".

**C14.** A title that is no Conventional Commit subject is refused. Test: [`tests/release.test.mjs`](../../../tests/release.test.mjs#L41), "a title that is no Conventional Commit subject is refused".

**C15.** Only the owner's account sets a major, in the title. A major marked past the title, in the body or a commit, is refused from anyone. Only the owner's pull requests change release-please's config. Test: [`tests/release.test.mjs`](../../../tests/release.test.mjs#L59), 'a "!" another account set is refused, the last rename to this title counting' · [`tests/release.test.mjs`](../../../tests/release.test.mjs#L72), "what release-please reads past the title, in a commit's body or the pull…" · [`tests/release.test.mjs`](../../../tests/release.test.mjs#L93), "only a pull request the owner's account opened changes release-please's…".

**C16.** Only release-please's pull request, from its branch in this repository, moves the version, and by one step. Test: [`tests/release.test.mjs`](../../../tests/release.test.mjs#L104), "a pull request that moves the version from any branch but release-please's…" · [`tests/release.test.mjs`](../../../tests/release.test.mjs#L129), "release-please's pull request moves the version by one step, and no more".

**C17.** The release workflow holds no secret, variable, environment or app token, starts no other workflow, and pins release-please by commit. Test: [`tests/release.test.mjs`](../../../tests/release.test.mjs#L221), "the release workflow holds no secret, variable, environment or app token,…" · [`tests/release.test.mjs`](../../../tests/release.test.mjs#L231), "the release workflow starts no other workflow: the release pull request's…".

**C18.** release-please moves the three root manifests, and the release's tag in the listing and the README, from one record of the version. Test: [`tests/release.test.mjs`](../../../tests/release.test.mjs#L244), "release-please bumps the three root manifests from one record of the…" · [`tests/release.test.mjs`](../../../tests/release.test.mjs#L253), "release-please moves the release tag in the listing and in the README's…".

**C19.** After each merge the open release pull request is brought up to date, and merging it tags the release. GitHub holds its checks until the owner approves the run. No test: it is seen on the release pull request.

**C21.** The marketplace listing names this repository at the tag of the manifests' version, and so does the README's Antigravity command. The check fails on anything else. Test: [`tests/check-manifests.test.mjs`](../../../tests/check-manifests.test.mjs#L31), "a marketplace entry that is not the latest release of this repository fails…" · [`tests/check-manifests.test.mjs`](../../../tests/check-manifests.test.mjs#L56), "a README whose Antigravity command names no release, or another one, fails".
