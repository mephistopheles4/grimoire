# Checks and release claims

## The check

**C1.** Each skill that ships artifacts has a registry row, and the check validates every artifact with the renderer its row names (the second test breaks a flightpath file alone). Test: [`tests/registry.test.mts`](../../../tests/registry.test.mts), "the registry has a row for every skill that ships artifacts" · [`tests/registry.test.mts`](../../../tests/registry.test.mts), "the check validates a flightpath file, and fails on a broken one".

**C2.** A citation of a part's claim that the part does not define fails. Test: [`tests/spec-claims.test.mts`](../../../tests/spec-claims.test.mts), "a defined claim passes, and deleting it breaks its tracked citation".

**C20.** A claim number that a part defines more than once fails, and the failure names each line. Test: [`tests/spec-claims.test.mts`](../../../tests/spec-claims.test.mts), "a claim number defined twice in one part fails and names each line; the…".

**C22.** A link in a spec document to a line of a file fails, and the failure names the line that holds it. Test: [`tests/spec-claims.test.mts`](../../../tests/spec-claims.test.mts), "a spec link to a line of a file fails, and the same link without the line passes".

**C3.** Every test a workflow runs has a route through an athanor command. Test: [`tests/check-ci-routes.test.mts`](../../../tests/check-ci-routes.test.mts), "a test CI runs with no athanor route fails the check, each one named".

**C25.** Every Node test file under `brigade/` is imported by a test file of `tests/`, so the check and CI run it, and is named in the macOS and the Windows job of `check.yml`, in a step with no condition; a test file that `check.yml` names and that does not exist fails; a `*.test.*` file under `tests/` or `brigade/` whose name no runner takes fails. Test: [`tests/brigade-tests-run.test.mts`](../../../tests/brigade-tests-run.test.mts), "every Node test file under brigade/ is imported by a test file of tests/, which…" · [`tests/brigade-tests-run.test.mts`](../../../tests/brigade-tests-run.test.mts), "every Node test file under brigade/ is named in the macOS and the Windows job of check.yml" · [`tests/brigade-tests-run.test.mts`](../../../tests/brigade-tests-run.test.mts), "every test file that check.yml names exists, for node --test runs the others and…" · [`tests/brigade-tests-run.test.mts`](../../../tests/brigade-tests-run.test.mts), "bad case: a file that only another job, a comment or a step with a condition names is left out of its job" · [`tests/brigade-tests-run.test.mts`](../../../tests/brigade-tests-run.test.mts), "bad case: a test file with an ending or in a folder that no runner takes is named".

**C26.** A new `.mjs`, `.cjs` or `.js` that `tests/old-scripts.txt` does not list fails with a next step, and so does a line there whose script is gone. Test: [`tests/old-scripts.test.mts`](../../../tests/old-scripts.test.mts), "every script in the old format is on the list, and every script on the list is…" · [`tests/old-scripts.test.mts`](../../../tests/old-scripts.test.mts), "bad case: a new .mjs, .cjs or .js and a listed script that is gone are each…".

**C27.** The test-hygiene lint reports each planted bad case in a `.mts` test file as in a `.mjs` one, and sees a read of a shipped `.mts` file. Test: [`tests/test-hygiene.test.mts`](../../../tests/test-hygiene.test.mts), "every file of the tests passes the test-hygiene lint, after its canary of…".

**C28.** No file that ships names a file of `tests/`, which the plugin validator does not read in CI. Test: [`tests/old-scripts.test.mts`](../../../tests/old-scripts.test.mts), "nothing that ships names a file of tests/" · [`tests/old-scripts.test.mts`](../../../tests/old-scripts.test.mts), "bad case: a shipped script and a hooks file that name a file of tests/ are each…".

**C24.** A test file in which no test has started or ended for 330 s is ended, and the log names it, its last test and what it left open; the check, CI's own jobs and athanor's commands each load that watch. A file that the watch ends counts as failed, and the processes still under it are ended too. A program that started before its parent is not one of them, since Windows gives out an ended parent's number again. A healthy slow file is not touched. Test: [`tests/hang-watch.test.mts`](../../../tests/hang-watch.test.mts), "a test file that passes and never exits is ended and named with the child it…" · [`tests/hang-watch.test.mts`](../../../tests/hang-watch.test.mts), "a file that could finish by itself once the watch ends its first child still…" · [`tests/hang-watch.test.mts`](../../../tests/hang-watch.test.mts), "a program that started before the file is not its child, though its own parent…" · [`tests/hang-watch.test.mts`](../../../tests/hang-watch.test.mts), "the check ends a test file that never exits, names it and fails" · [`tests/hang-watch.test.mts`](../../../tests/hang-watch.test.mts), "every other place that runs the Node tests loads the watch and a limit for one…" · [`tests/hang-watch.test.mts`](../../../tests/hang-watch.test.mts), "a healthy file that runs past the limit in all passes, and the real limit is…".

**C4.** Each table of refusals and each skill script that the test lists gives a refusal its next step, printed last. Test: [`tests/refusal-next.test.mts`](../../../tests/refusal-next.test.mts), "each table of refusals gives every refusal in it a next step, and no other key" · [`tests/refusal-next.test.mts`](../../../tests/refusal-next.test.mts), "a refusal from each skill script says what failed, then its next step on the…".

**C5.** Each skill's eval cases stay within its budget. Test: [`tests/eval-budget.test.mts`](../../../tests/eval-budget.test.mts), "each skill's eval cases are within its budget".

**C29.** The engine check finds what the pages in Claude's chat rest on: the mark on a page's call, who is asked about it in each mode, that the chat's model cannot make it, and that it takes no message that waits for the lead. It asks no real model, needs no sign-in, leaves nothing behind, and says "skipped" where there is no Claude Code. Test: [`tests/claude-page-check.test.mts`](../../../tests/claude-page-check.test.mts), "its facts hold, with no sign-in, and it leaves the home and the temporary folder as they were".

## An agent's own runs

**C6.** While athanor works, an agent's host check or host test run is refused, in the shells of Claude Code, Codex and Antigravity; a fallback with a reason passes. Test: [`tests/agent-check-guard.test.mts`](../../../tests/agent-check-guard.test.mts), "the flag with a reason lets the host check through, with athanor present" · [`tests/agent-check-guard.test.mts`](../../../tests/agent-check-guard.test.mts), "a host test run is refused in PowerShell too" · [`tests/agent-check-guard.test.mts`](../../../tests/agent-check-guard.test.mts), "Antigravity's shell tools are read, and its other tools pass" · [`tests/agent-check-guard.test.mts`](../../../tests/agent-check-guard.test.mts), "Codex reads a command in either shell, so a PowerShell-only form is refused".

**C7.** A plain `gh pr merge` is refused, with athanor or without. Test: [`tests/agent-check-guard.test.mts`](../../../tests/agent-check-guard.test.mts), "a plain gh pr merge is refused, in each form, with athanor or without (GRIM-353)".

## The skill scan

**C8.** The scanner's pin has one home that the workflow and the image both read, and the image's list holds pinned versions and hashes alone. Test: [`tests/skillspector-scan.test.mts`](../../../tests/skillspector-scan.test.mts), "claim 1: the scanner pin has one home, and the workflow and the image read it" · [`tests/skillspector-scan.test.mts`](../../../tests/skillspector-scan.test.mts), "claim 1: the dependency list holds pinned versions and sha256 hashes and…".

**C9.** `athanor run scan` scans every skill, or the ones named, with the arguments, baseline and gate that CI uses; the test holds its own copy of the arguments, and none compares it with CI's. Test: [`tests/skillspector-scan.test.mts`](../../../tests/skillspector-scan.test.mts), "claim 2: with no argument, every folder with a SKILL.md is scanned, in name…" · [`tests/skillspector-scan.test.mts`](../../../tests/skillspector-scan.test.mts), "claim 2: with arguments, only those folders are scanned, one trailing slash…" · [`tests/skillspector-scan.test.mts`](../../../tests/skillspector-scan.test.mts), "claim 3: each scan and gate gets CI's arguments, and the reports stay outside…".

**C10.** A red or broken scan makes the result red, and the skills after it are still scanned. Test: [`tests/skillspector-scan.test.mts`](../../../tests/skillspector-scan.test.mts), "claim 4: a red gate makes the result 1, and the skills after it are still…" · [`tests/skillspector-scan.test.mts`](../../../tests/skillspector-scan.test.mts), "claim 4: a scan that broke is red, skips its gate and prints why".

**C11.** Outside athanor the scan says which command to run and scans nothing. Test: [`tests/skillspector-scan.test.mts`](../../../tests/skillspector-scan.test.mts), "claim 4: a scanner that is not found exits 1 at once and names athanor run scan".

## The version and the release

**C12.** A change that leaves the version alone passes, and one that moves it beside any other change fails and names the manifest. Test: [`tests/check-version.test.mts`](../../../tests/check-version.test.mts), "a skill change that leaves the version alone passes" · [`tests/check-version.test.mts`](../../../tests/check-version.test.mts), "moving the version alongside other changes fails and names each manifest".

**C13.** A branch that changes only versions, release-please's records and the release's tag in the listing and the README passes as a release. Any other commit on it fails it. Test: [`tests/check-version.test.mts`](../../../tests/check-version.test.mts), "a commit that changes nothing but the manifest versions passes as a release" · [`tests/check-version.test.mts`](../../../tests/check-version.test.mts), "release-please's manifest and version.txt may move with a release, holding the…" · [`tests/check-version.test.mts`](../../../tests/check-version.test.mts), "a release branch with any other commit on it fails, however its commits…" · [`tests/check-version.test.mts`](../../../tests/check-version.test.mts), "a release moves its tag in the listing and the README, and any other…".

**C14.** A title that is no Conventional Commit subject is refused. Test: [`tests/release.test.mts`](../../../tests/release.test.mts), "a title that is no Conventional Commit subject is refused".

**C15.** Only the owner's account sets a major, in the title. A major marked past the title, in the body or a commit, is refused from anyone. Test: [`tests/release.test.mts`](../../../tests/release.test.mts), 'a "!" another account set is refused, the last rename to this title counting' · [`tests/release.test.mts`](../../../tests/release.test.mts), "what release-please reads past the title, in a commit's body or the pull…".

**C16.** Only release-please's pull request, from its branch in this repository, moves the version, and by one step. Test: [`tests/release.test.mts`](../../../tests/release.test.mts), "a pull request that moves the version from any branch but release-please's…" · [`tests/release.test.mts`](../../../tests/release.test.mts), "release-please's pull request moves the version by one step, and no more".

**C23.** A ready pull request whose body neither closes nor keeps open a ticket in its title, or in a commit subject's scope, is refused. Drafts, release-please's pull request and Dependabot's need no line. Test: [`tests/release.test.mts`](../../../tests/release.test.mts), "bad case: a worked-on ticket the body neither closes nor keeps open is…".

**C17.** The release workflow holds no secret, variable, environment or app token, starts no other workflow, and pins release-please by commit. Test: [`tests/release.test.mts`](../../../tests/release.test.mts), "the release workflow holds no secret, variable, environment or app token,…" · [`tests/release.test.mts`](../../../tests/release.test.mts), "the release workflow starts no other workflow: the release pull request's…".

**C18.** release-please moves the three root manifests, and the release's tag in the listing and the README, from one record of the version. Test: [`tests/release.test.mts`](../../../tests/release.test.mts), "release-please bumps the three root manifests from one record of the…" · [`tests/release.test.mts`](../../../tests/release.test.mts), "release-please moves the release tag in the listing and in the README's…".

**C19.** After each merge the open release pull request is brought up to date, and merging it tags the release. GitHub holds its checks until the owner approves the run. No test: it is seen on the release pull request.

**C21.** The marketplace listing names this repository at the tag of the manifests' version, and so does the README's Antigravity command. The check fails on anything else. Test: [`tests/check-manifests.test.mts`](../../../tests/check-manifests.test.mts), "a marketplace entry that is not the latest release of this repository fails…" · [`tests/check-manifests.test.mts`](../../../tests/check-manifests.test.mts), "a README whose Antigravity command names no release, or another one, fails".
