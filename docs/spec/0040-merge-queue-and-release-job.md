# 0040: Pull requests leave the version alone, and release after the merge

A draft, for GRIM-248. Pull requests stop moving the version, and
release-please, run on `main`, keeps one release pull request open with the
next version, read from the merged pull requests' Conventional Commit titles.

Status: Revision 2, for GRIM-295 on 2026-12-07. Revision 1's job never
released: it waited for an app key kept as a repository secret and a bypass of
the `main` ruleset for that app, which the owner never wanted ("I didn't want
tokens in the repository secrets that could leak"). Revision 2 runs the job on
the workflow's own token, with no stored key and no bypass, and keeps one
release pull request open that the owner merges (S2, S6, S7, S8, S9, S10). The
head-chef lead's pick (decision 32), flagged to the owner: a rework, not a
discard of the job; rule 5's pass for a branch that changes only versions; and
the force-move of `release/next`, that branch only.

Revision 3, for GRIM-295 on 2026-12-07: the home-made job gives way to
googleapis/release-please-action, on the same token. The owner: "why reinvent
the wheel if something exactly doing what we want already exists?", and "on my
stacks repo, I already use conventional commits and conventional pull request
titles. So I wouldn't mind switching to that and making it a check. Then we
could use release please." The `release:` labels, the plan and `release/next`
are gone; a pull request's title sets its release (S4, S5), and
[ADR 0023](../adr/0023-releases-come-from-conventional-titles.md) records the
choice.

Revision 3, amended after it merged: no merge queue. The owner: "we can't turn
on merge queue because we are on a personal account". Batching approved pull
requests into one GitHub stack does the queue's job. The `merge_group`
triggers and the merge-group code stay, unused until the repository is on an
account that can use a queue (S3); the head-chef lead's pick, flagged to the
owner. The file keeps its name, so links to it hold.

<!-- toc -->

- [S1. Why](#s1-why)
- [S2. A pull request leaves the version alone](#s2-a-pull-request-leaves-the-version-alone)
- [S3. The checks are ready for a merge queue](#s3-the-checks-are-ready-for-a-merge-queue)
- [S4. The title sets the release](#s4-the-title-sets-the-release)
- [S5. Only the owner sets a major](#s5-only-the-owner-sets-a-major)
- [S6. The release job](#s6-the-release-job)
- [S7. No loop, no lost release](#s7-no-loop-no-lost-release)
- [S8. The owner's steps](#s8-the-owners-steps)
- [S9. Trade-offs](#s9-trade-offs)
- [S10. Claims](#s10-claims)

<!-- /toc -->

## S1. Why

Rule 5 of `scripts/check.mjs` made each pull request bump the version in the
three plugin manifests. So every merge left every other open pull request in
conflict on that line, and each one needed main taken in and CI run again.
With the version left alone, approved pull requests no longer collide on it,
so they can be batched into one GitHub stack and merged in turn.

## S2. A pull request leaves the version alone

Rule 5 turns round. It fails when a manifest's `version` at `HEAD` differs
from the one at the merge base with `origin/main`: the three root manifests,
and the one under each `plugins/<name>/`. Its message says only the release
pull request moves the version and says how a title asks for a minor. A manifest the merge base
does not have is skipped with a note, as before. Rule 6c still holds the three
root manifests equal.

**The release passes.** A branch that, taken whole from the merge base to
`HEAD`, changes the three root manifests, changes no file but manifests and
release-please's records (`.release-please-manifest.json`, holding one key `.`
with the version, and `version.txt`, the version line alone), and changes each
manifest in its top-level `version` alone, is a release, and rule 5 judges
the version against the release's own. A branch that mixes a version move with
any other change fails, however its commits split it. In a merge group, when
the repository can use a queue (S3), each first-parent commit is one squashed
pull request, and each is judged on its own, so a release queued beside other
pull requests passes and one queued behind it is held to the release's
version.

On `refs/pull/N/merge`, in a merge group and on `main` itself the merge base
is the tip of `main`, so the rule compares a version with itself unless the
change moved it. `check` checks out with `fetch-depth: 0` on every trigger,
which fetches `refs/heads/*`, so `origin/main` is on disk for the merge base.

**Cut-over.** An open pull request that bumped the version under the old rule
fails the new one: it drops its bump, takes in `main`, and takes a
Conventional Commit title.
This change itself moves no version. The first release after it covers every
commit since the last bump that landed under the old rule.

## S3. The checks are ready for a merge queue

This repository has no merge queue: it is on a personal account, where GitHub
offers none. Approved pull requests are batched into one GitHub stack instead.

`check.yml`, `skillspector.yml`, `zizmor.yml` and `pr-title.yml`, whose jobs
the ruleset requires or will require, also trigger on `merge_group`. Those
triggers, and `pr-title`'s merge-group path (S4, S5), sit unused until the
repository is on an account that can use a queue; then they work with no
change. In a merge group, `check` reads the change against `HEAD^1` for the
Incantation runtime steps as it does for a pull request; `scan` scans every
skill, as on a push. Neither uploads SARIF there.

## S4. The title sets the release

The repository squash-merges with the pull request's title as the commit
subject, so the title is what release-please reads on `main`. Every title is a
Conventional Commit subject, in the form of the owner's stacks repository:

```text
<type>(<scope>)<!>: <subject>
```

- **type**: one of `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`,
  `refactor`, `revert`, `style`, `test`. release-please releases `feat` as a
  minor and `fix` as a patch; `!` after the type or scope is a major. The other
  types release nothing.
- **scope**: the issue key, such as `fix(GRIM-295): ...`. It is optional to
  the check, so a title with no issue still passes; the session rules ask for
  the key.

A new workflow, `pr-title.yml`, runs `node scripts/release.mjs title` on a pull
request (opened, edited, synchronized, reopened), in a merge group, and by
hand. Its job, `pr-title`, fails a title that is no Conventional Commit
subject, so no pull request releases nothing by accident. In a merge group,
when there is a queue (S3), it
reads the pull request number from the group's head ref,
`gh-readonly-queue/main/pr-<n>-<sha>`, a GitHub format this spec relies on; a
head ref of any other shape fails the check. It checks out the base commit, not
the pull request's, so an edit to `scripts/release.mjs` alone does not change
the rule that judges its own title. That is not a control: GitHub runs the
workflow file as the pull request has it, and a pull request that edits it,
`scripts/check.mjs` or a manifest gets past every check here. Review is the
guard for those. This change's own `pr-title` run therefore fails: its base has
no script yet. Every value from the event reaches the script through `env:`,
never through `${{ }}` inside `run:`; the title itself is read through the API.

**Only the release pull request moves the version.** Rule 5 passes a branch
that changes nothing but versions (S2), and so would pass one any account
opened with a version it chose. A pull request like that edits no script or
workflow, so the base's script here is a real guard for it: when a pull
request moves the version in a root manifest or in
`.release-please-manifest.json`, each read at its head through the API and
judged on its own, `pr-title` fails unless its head is release-please's branch
(`release-please--branches--main`, or
`release-please--branches--main--components--grimoire`, and no other name) in
this repository and the new version is one patch, minor or major step from the
base's. A version that is no `MAJOR.MINOR.PATCH` is not echoed, so a pull
request's text cannot write workflow commands into the log. This holds once the owner makes `pr-title` a required check (S8).

## S5. Only the owner sets a major

- **A `!` in the title** stands only when the account that set the title as it
  is now is the repository owner's, compared by id
  (`github.repository_owner_id`, passed through `env:`). That account is the
  one of the last `renamed` event to this title, every page of the issue
  events read, or the pull request's author when none renamed it there. When it
  is another, `pr-title` fails. No branch is exempt: release-please's own
  title, `chore(main): release <version>`, never carries one.
- **What release-please reads past the title.** In a commit's body on `main`
  it also reads a `BREAKING CHANGE:` or `BREAKING-CHANGE:` note anywhere in the
  text, a `Release-As:` footer, a `BEGIN_COMMIT_OVERRIDE` or
  `BEGIN_NESTED_COMMIT` block, and a line that is itself a subject marked with
  `!`. The squash message may take the pull request's body or its commits, by
  the repository's setting, so `pr-title` fails when either body carries one.
  A commit's own subject is not judged, since it does not reach `main`, and
  running text with no such marker passes.
- **release-please's config.** A change to `release-please-config.json` can
  set the next version (`release-as`), so `pr-title` fails one unless the
  repository owner's account opened the pull request.
- **A title edited later.** An edit to the title starts the check again on
  the pull request, and the required check must pass on the title as it is
  when the pull request merges. When there is a queue (S3), the check also
  reads the commit a merge group would put on `main` (`merge_group.head_sha`):
  its subject, less ` (#<n>)`, must be the title the check judged, and its body
  must carry nothing of the above, so a title changed after the queue took it
  fails.

The check tells accounts apart, not people: an agent working under the owner's
own `gh` sign-in counts as the owner. Any other account can set a patch, a
minor or no release only.

## S6. The release job

`release.yml` runs on a push to `main` and by hand (`workflow_dispatch`, on
`main` only), one run at a time (`concurrency: release`, never cancelling a run
in progress). It runs on the workflow's own token, in one job, and names no
environment, reads no secret or variable, and mints no other token. The `main`
ruleset requires a pull request of that token as of any other, so the workflow
cannot write `main`: a release reaches it only as a pull request that someone
merges.

1. **`release`**, with `contents`, `pull-requests` and `issues` write, runs
   only `googleapis/release-please-action`, pinned by commit (v5.0.0), with
   `release-please-config.json` and `.release-please-manifest.json`. The
   config holds one package, `.`, of release type `simple`, with no changelog
   and no component in the tag, and moves the `version` of the three root
   manifests through `extra-files` (`$.version`). Its `bootstrap-sha` is the
   last commit of `main` before this change, so the first release covers the
   commits after it. release-please keeps one release pull request open from
   its branch `release-please--branches--main...`, titled
   `chore(main): release <version>`, and brings it up to date after each
   merge. When that pull request merges, it tags the release
   `v<version>` and makes a GitHub release.

**The required checks on the release pull request.** The pull request that
release-please opens or updates, as github-actions[bot] with the workflow's
own token, starts the `pull_request` runs of `check.yml`, `skillspector.yml`,
`zizmor.yml` and `pr-title.yml` like any other. GitHub holds them at
`action_required` ("Approve workflows to run"), most likely under the
repository's approval policy for contributors, which no session can read; the
owner approves them on the pull request, and once approved they report on its
head, where the ruleset reads its required checks. Live
on release pull request 917 (head 30176014): the four runs were held, and
after their approval they showed in the pull request's checks. Revision 3
first assumed such a pull request starts no workflow and had a second job
start the checks by hand (`workflow_dispatch`); those runs ran on the head
commit but never showed in the pull request's checks, so that job is gone,
and with it the release workflow's `actions: write` token. Whether the
approval comes back on every release pull request is the next one's to show
(C10); a way round it that does not need the owner's click loosens GitHub's
approval gate, so it is the owner's trade-off, not built here.

`pr-title`, started by hand, checks out `main` and runs its script, whatever
ref it was started on. It has no pull request in its event: it judges each
open pull request whose head is the commit it runs on, and passes with a note
when there is none, so its green check never stands for a pull request it did
not read.

The script's GitHub calls go through one small client that the tests replace,
so its claims are tested in `tests/release.test.mjs` with no network. C1, C2
and C17 are tested in `tests/check-version.test.mjs`; C10 and C13 are the
owner's and review's.

No folder under `plugins/` has a manifest today; one added later needs its own
entry in the config.

## S7. No loop, no lost release

The release pull request's merge starts the job again. Its subject,
`chore(main): release <version>`, releases nothing, and release-please finds
the release it just tagged, so it opens nothing. No `if:` on the actor is
needed, and none is used.

A run that GitHub cancels while it waits behind another loses nothing:
release-please reads every commit since the last release on each run, so one
release can carry several pull requests, and the open release pull request
merged later releases everything merged before it.

## S8. The owner's steps

No session changes these; they are the owner's settings. **In this order,
after this change merges**, because a required check must be on `main` before
it is required:

1. In the repository's Actions settings, turn on "Allow GitHub Actions to
   create and approve pull requests". **Read S9 first.** Without it
   release-please cannot open its pull request, and the run fails saying so.
2. In the repository's pull request settings, keep squash merging with the
   commit message "Pull request title", so the title is the subject on `main`
   and no pull request body, which can hold the owner's quoted words, becomes
   history there.
3. Add `pr-title` to the required checks, so a title that is no Conventional
   Commit, or a major the owner did not set, cannot merge.

**On each release pull request**, while GitHub holds its runs, the owner
approves them ("Approve workflows to run") before merging it (S6).

No merge queue: the repository is on a personal account (S3).

**Before step 1, if revision 1's app was ever made:** revoke its private key
in the GitHub App's settings and uninstall or delete the app; deleting the
stored secret alone leaves the key valid.

Revision 1's and 2's leftovers go: no app, environment `release`, variable
`RELEASE_APP_CLIENT_ID`, secret `RELEASE_APP_PRIVATE_KEY` or bypass actor on
the `main` ruleset; no required check `release-label`; no labels
`release:patch`, `release:minor` or `release:major`; no branch `release/next`.
Where any was set, the owner removes it; nothing reads them.

**Step 1 is the sign-off:** until the setting is on, no release pull request
opens.

**Before the `main` ruleset ever requires an approving review,** turn the
setting of step 1 off (S9).

## S9. Trade-offs

- **A tool we do not own, against code we keep.** release-please does what
  revision 2's script did, and tags and makes releases besides. The owner
  chose it (driver: "why reinvent the wheel"). Its cost: the action is
  third-party code that holds the job's write token. It is pinned by commit,
  and moving the pin is a reviewed change, as for every action here.
- **Release cadence against CI churn.** release-please updates its branch
  after every merge, so the release pull request's checks run again each
  time, and the ruleset's up-to-date rule makes each approved pull request
  take in `main` before it merges. Batching approved pull requests into one
  GitHub stack keeps that to one round. The owner asked for releasing often
  (driver: "releasing updates constantly"); the release pull request lets the
  owner pick when.
- **Pull requests from Actions, against none.** The setting that lets
  release-please open its pull request also lets any workflow whose token has
  `pull-requests: write` open or approve one, a workflow a pull request adds
  included. The `main` ruleset requires no approving review (the threat
  model), so an approval opens no gate today; it would if the ruleset ever
  required one, and then the setting must go off first. The pick is the
  owner's, at S8 step 1.
- **One branch written by the action.** release-please force-updates its own
  branch. No ruleset covers it, so anyone who can push can push there between
  runs. A pushed commit that leaves `scripts/check.mjs` and the workflows alone
  fails rule 5, because the branch taken whole no longer changes versions
  alone; one that also edits them can make every check pass, as on any branch.
  So the guard is the merge itself: a session merges the release pull request
  only at the head release-please wrote, and the owner reads Files changed
  before merging.
- **Every title a Conventional Commit.** Each session and contributor writes
  `fix(GRIM-<n>): ...` where it wrote `GRIM-<n>: ...`. The check refuses the
  old form with the new one on its `NEXT:` line.

## S10. Claims

Revision 3 retires C6, C8, C9, C11, C16, C20 and C22, which held the plan and
`release/next`; release-please holds what they did.

- **C1.** A pull request that changes a skill and no version passes `check`.
- **C2.** A pull request that moves the version in any manifest alongside any other change fails `check`, and says only the release pull request moves it.
- **C3.** `check`, `scan`, `audit` and `pr-title` trigger on `merge_group` (unused until there is a queue, S3) and `workflow_dispatch`; `pr-title` also runs when a title is edited.
- **C4.** A title that is no Conventional Commit subject, with one of the S4 types, fails `pr-title`; one that is passes.
- **C5.** A `!` whose title the owner's account did not set last fails `pr-title`, on any branch; what release-please reads past the title (S5) in a commit's or the pull request's body fails it; in a merge group, a landing commit whose subject is not the title, or whose body carries such a marker, fails it; a change to `release-please-config.json` from a pull request the owner's account did not open fails it.
- **C7.** A version step is one patch, minor or major: each bumps its part and resets the ones below.
- **C12.** `release.yml` reads no secret or variable, names no environment and mints no token; it uses the workflow's own and pins release-please by commit.
- **C13.** CONTRIBUTING.md, the issue tracker rules and the threat model describe the release pull request and the Conventional Commit title, not labels or `release/next`.
- **C14.** A merge group's head ref of any shape but `gh-readonly-queue/<base>/pr-<n>-<sha>` fails the check (unused until there is a queue, S3).
- **C15.** A manifest that is a link is refused.
- **C17.** A branch that changes the three root manifests' versions, and release-please's records holding the version alone, and nothing else passes `check`; one that also changes anything else fails, however its commits split it; in a merge group a pull request queued behind the release is held to the release's version.
- **C18.** release-please's config moves the `version` of the three root manifests, and its manifest holds the version they hold.
- **C19.** The release workflow starts no other workflow and holds no `actions` write: the release pull request's own `pull_request` runs of `check`, `scan`, `audit` and `pr-title` are its checks, once the owner approves them where GitHub holds them; `pr-title` started by hand judges each open pull request whose head is its commit, and only those.
- **C21.** A pull request that moves the root version fails `pr-title` unless its head is release-please's branch in this repository and the new version is one patch, minor or major step from the base's.
- **C10.** Done, by the owner, after S8: a release pull request opens after a merge, its required checks run, and merging it moves the version on `main` and tags the release, with no secret in the repository and no bypass on the `main` ruleset.
