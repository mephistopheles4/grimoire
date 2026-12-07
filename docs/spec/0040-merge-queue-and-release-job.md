# 0040: Merge through a queue, and release after the merge

A draft, for GRIM-248. Pull requests stop moving the version. They merge through
a GitHub merge queue, and a job on `main` keeps one release pull request open
with the next version, by the merged pull requests' `release:` labels.

Status: Revision 2, for GRIM-295 on 2026-12-07. Revision 1's job never
released: it waited for an app key kept as a repository secret and a bypass of
the `main` ruleset for that app, which the owner never wanted ("I didn't want
tokens in the repository secrets that could leak"). Revision 2 runs the job on
the workflow's own token, with no stored key and no bypass, and keeps one
release pull request open that the owner merges (S2, S6, S7, S8, S9, S10). The
head-chef lead's pick (decision 32), flagged to the owner: a rework, not a
discard of the job; rule 5's pass for a branch that changes only versions; and
the force-move of `release/next`, that branch only.

<!-- toc -->

- [S1. Why](#s1-why)
- [S2. A pull request leaves the version alone](#s2-a-pull-request-leaves-the-version-alone)
- [S3. The required checks run for the queue](#s3-the-required-checks-run-for-the-queue)
- [S4. The release label](#s4-the-release-label)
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
conflict on that line, and each one needed main taken in and CI run again. A
merge queue cannot help while each entry edits the same line.

## S2. A pull request leaves the version alone

Rule 5 turns round. It fails when a manifest's `version` at `HEAD` differs
from the one at the merge base with `origin/main`: the three root manifests,
and the one under each `plugins/<name>/`. Its message says only the release
pull request moves the version and names the labels. A manifest the merge base
does not have is skipped with a note, as before. Rule 6c still holds the three
root manifests equal.

**The release passes.** A branch that, taken whole from the merge base to
`HEAD`, changes the three root manifests, changes no file but manifests, and
changes each in its top-level `version` alone, is a release, and rule 5 judges
the version against the release's own. A branch that mixes a version move with
any other change fails, however its commits split it. In a merge group each
first-parent commit is one squashed pull request, and each is judged on its
own, so a release queued beside other pull requests passes and one queued
behind it is held to the release's version.

On `refs/pull/N/merge`, in a merge group and on `main` itself the merge base
is the tip of `main`, so the rule compares a version with itself unless the
change moved it. `check` checks out with `fetch-depth: 0` on every trigger,
which fetches `refs/heads/*`, so `origin/main` is on disk for the merge base.

**Cut-over.** An open pull request that bumped the version under the old rule
fails the new one: it drops its bump, takes in `main`, and gets a label instead.
This change itself moves no version. The first release after it covers every
commit since the last bump that landed under the old rule.

## S3. The required checks run for the queue

`check.yml`, `skillspector.yml` and `zizmor.yml`, whose jobs `check`, `scan`
and `audit` the ruleset requires, also trigger on `merge_group`. In a merge
group, `check` reads the change against `HEAD^1` for the Incantation runtime
steps as it does for a pull request; `scan` scans every skill, as on a push.
Neither uploads SARIF there.

## S4. The release label

A pull request carries at most one of `release:patch`, `release:minor` and
`release:major`. With none it releases as a patch. With more than one the
highest counts, and the check says so.

A new workflow, `release-label.yml`, runs `node scripts/release.mjs label` on a
pull request (opened, synchronized, reopened, labeled, unlabeled) and in
a merge group. Its job, `release-label`, prints the bump the pull request will
get and writes it to the run's summary. In a merge group it reads the pull
request number from the group's head ref, `gh-readonly-queue/main/pr-<n>-<sha>`,
a GitHub format this spec relies on; a head ref of any other shape fails the
check. It checks out the base commit, not the pull request's, so an edit to
`scripts/release.mjs` alone does not change the rule that judges its own label.
That is not a control: GitHub runs the workflow file as the pull request has
it, and a pull request that edits it, `scripts/check.mjs` or a manifest gets
past every check here. Review is the guard for those. This change's own `release-label` run therefore fails: its base has no
script yet. Every value from the event reaches the script through `env:`, never
through `${{ }}` inside `run:`.

**Only the release pull request moves the version.** Rule 5 passes a branch
that changes nothing but versions (S2), and so would pass one any account
opened with a version it chose. A pull request like that edits no script or
workflow, so the base's script here is a real guard for it: when a pull
request moves the version in `.claude-plugin/plugin.json`, read at its head
through the API, `release-label` fails unless its head is `release/next` in
this repository and the new version is one patch, minor or major step from the
base's. This holds once the owner makes `release-label` a required check (S8).

## S5. Only the owner sets a major

The script reads the pull request's issue events, every page, and replays the
`labeled` and `unlabeled` events for the three `release:` labels:

- **Up to the merge**, every account's events count: that is the label set the
  queue checked. A merged pull request's events after its `merged_at` count
  only when the owner's account made them, so nobody else can change a bump
  after the queue checked it, and the owner can still correct one.
- **A major** stands only when the event that last added `release:major` was
  made by the repository owner's account, compared by id
  (`github.repository_owner_id`, passed to the script through `env:`). When it
  was not, or no such event is found, the `release-label` check fails, and the
  release job cuts no release for any change in its range (S6).
- **To unblock** a range that holds a major the owner did not set, the owner
  removes the label, or removes it and adds it again, and starts `release.yml`
  by hand (`workflow_dispatch`). The next merge starts it too.

The check tells accounts apart, not people: an agent working under the owner's
own `gh` sign-in counts as the owner. The pinned apps and any other account
can set patch or minor only.

## S6. The release job

`release.yml` runs on a push to `main` and by hand (`workflow_dispatch`, on
`main` only), one run at a time (`concurrency: release`, never cancelling a run
in progress). Every checkout has `persist-credentials: false`. It runs on the
workflow's own token, in two jobs: `plan`, with `contents`, `pull-requests` and
`issues` read, and `open`, with `contents`, `pull-requests` and `actions`
write, which runs only the checkout and `scripts/release.mjs open`, on the
runner's own Node, so no setup action gets the write token. The plan reaches
`open` as one job output, with no pull request title in it. The workflow names
no environment, reads no secret or variable, and mints no other token. The
`main` ruleset requires a pull request of that token as of any other, so the
workflow cannot write `main`: a release reaches it only as a pull request that
someone merges. Its steps:

1. **Plan**: `node scripts/release.mjs plan`. It writes nothing.
   - The last release is the newest first-parent commit on `main` that moved
     the version in `.claude-plugin/plugin.json`. Under S2 only a release
     moves it.
   - The range is every first-parent commit after it, up to `HEAD`. An empty
     range releases nothing.
   - When `main` on GitHub is no longer at this run's commit, the run ends with
     a note: the run for the newer push releases the whole range.
   - Each commit's pull request comes from `GET /repos/{repo}/commits/{sha}/pulls`;
     a commit with none counts as a patch. The bump is the highest in the
     range. A major that fails S5 fails the run and releases nothing.
   - The next version is `X+1.0.0`, `X.Y+1.0` or `X.Y.Z+1`. The three root
     manifests get it; a `plugins/<name>/` manifest whose folder changed in the
     range gets its own version bumped by the same level. Only the `version`
     value's text changes in each file. A manifest that is not a plain file,
     such as a link, is refused.
   The plan prints the next version and each pull request with its bump, and
   writes them to the run's summary.
2. **The release branch**: `node scripts/release.mjs open` checks again that
   `main` is at the run's commit, then makes one commit whose parent is that
   commit and whose tree changes only the planned manifests, through the Git
   data API (GitHub signs it). Its headline is `Release <version>`, and its
   body lists the pull requests it releases by number and bump, not by title,
   so no title is copied into `main`'s history. The branch `release/next` moves
   to that commit by force, in one ref update, or is made there. That branch
   is the only one the job writes; it never moves `main` or any other branch.
   Whatever was on `release/next` before is dropped: the branch holds the
   job's commit alone.
3. **The release pull request**: GitHub keeps one open pull request per head
   and base, so the open pull request from `release/next` into `main`, when
   there is one, is retitled `Release <version>` with the same body; when none
   is open, the job opens it. Its body names the job's commit and says to merge
   it only while that commit is its head, and that any file but manifests
   under Files changed means someone pushed onto the branch. Opening it needs the repository setting "Allow
   GitHub Actions to create and approve pull requests" (S8). With it off,
   GitHub refuses with 403 and its own words for that setting, and the run says on a `NEXT:` line to open the
   pull request from `release/next` by hand or turn the setting on; any other
   refusal, a 403 for another reason included, fails the run.
4. **The required checks**: a push or a pull request made with the workflow's
   own token starts no workflow, so the job starts `check.yml`,
   `skillspector.yml`, `zizmor.yml` and `release-label.yml` on `release/next`
   itself (`workflow_dispatch`, which that token may start). Their jobs report
   on the branch's head commit, which is the release pull request's head, so
   the ruleset's required checks are met there. The merge queue then runs them
   for the merge group, as for any pull request.

When the plan finds an empty range and a release pull request is still open,
because a release landed another way, the job closes it, so the open one is
never out of date.

`release-label`, started by hand, checks out `main` and runs its script,
whatever ref it was started on. It has no pull request in its event: it judges
each open pull request whose head is the commit it runs on, and passes with a
note when there is none, so its green check never stands for a pull request it
did not read.

The script's GitHub calls go through one small client that the tests replace,
and its git reads run in a folder the tests build, so its claims are tested in
`tests/release.test.mjs` with no network. C1, C2 and C17 are tested in
`tests/check-version.test.mjs`; C10 and C13 are the owner's and review's.

A `plugins/<name>/` folder deleted in the range has no manifest to bump, and is
skipped with a note.

## S7. No loop, no lost release

The release pull request's merge starts the job again. That run finds the
release as the last release and an empty range, so it opens nothing. No `if:`
on the actor is needed, and none is used.

A run that GitHub cancels while it waits behind another, or that ends on a
moved `main`, loses nothing: the next run's range starts at the last release,
not at its own commit, and it moves `release/next` to the release of the whole
range. One release can then carry several pull requests. A release pull
request that waits unmerged while more pull requests land is brought up to
date by each run, so merging it releases everything merged before it.

## S8. The owner's steps

No session changes these; they are the owner's settings. **In this order,
after this change merges**, because the queue needs the `merge_group` triggers
on `main` before it is required:

1. In the repository's Actions settings, turn on "Allow GitHub Actions to
   create and approve pull requests". **Read S9 first.** Without it the job
   keeps `release/next` current and the owner, or a session on the owner's
   word, opens the pull request from it by hand.
2. Add `release-label` to the required checks, so a pull request with a major
   the owner did not set cannot merge and block later releases (S5).
3. Create the labels `release:patch`, `release:minor` and `release:major`.
4. In the `main` ruleset, turn on "Require merge queue", squash.

Revision 1's steps are dropped: no app to install for releases, no environment
`release`, no variable `RELEASE_APP_CLIENT_ID`, no secret
`RELEASE_APP_PRIVATE_KEY`, and no bypass actor on the `main` ruleset. Where
any of them was already set, the owner removes it; the job reads none.

**Step 1 is the sign-off:** until the setting is on, no release pull request
opens by itself, and each run's summary shows the version and the pull
requests it would release.

**Before the `main` ruleset ever requires an approving review,** turn the
setting of step 1 off (S9).

## S9. Trade-offs

- **Release cadence against queue churn.** Each release still moves `main`
  through the queue, and the job moves `release/next` after every merge, so
  its checks run again each time. The owner asked for releasing often
  (driver: "releasing updates constantly"); the release pull request lets the
  owner pick when, so the churn is the checks on one branch, accepted. A
  release pull request waiting in the merge queue leaves it whenever another
  merge lands first, because the job moves its head; with merges coming fast,
  it goes back in after the run, or the owner releases at a quiet moment.
- **Pull requests from Actions, against opening them by hand.** The setting
  that lets the job open the release pull request also lets any workflow
  whose token has `pull-requests: write` open or approve one, a workflow a
  pull request adds included. The `main` ruleset requires no approving review
  (the threat model), so an approval opens no gate today; it would if the
  ruleset ever required one, and then the setting must go off first. With it
  off, the job still keeps `release/next` current and the pull request is
  opened by hand. The pick is the owner's, at S8 step 1.
- **One branch moved by force.** The job drops whatever is on
  `release/next` and moves it to its own commit each run. No other branch is
  ever written. No ruleset covers `release/next`, so anyone who can push can
  push there between runs, and the next run moves it back only after the
  next merge. A pushed commit that leaves `scripts/check.mjs` and the
  workflows alone fails rule 5, because the branch taken whole no longer
  changes versions alone; one that also edits them can make every check pass,
  as on any branch. So the guard is the merge itself: the pull request names
  the job's commit, and is merged only while that commit is its head, which a
  merge can pin by the head it names. A session merges it only at that head;
  the owner reads the head before merging.
- **A wider token on `main`, held by one job.** The `open` job's token can
  write contents, pull requests and Actions runs. It runs only the pinned
  checkout and the merged `scripts/release.mjs`, on the runner's own Node;
  the `plan` job and its setup action hold a read-only token. It reaches
  `main` only as a pull request, so review of that script is the guard, as
  for every workflow on `main`.

## S10. Claims

- **C1.** A pull request that changes a skill and no version passes `check`.
- **C2.** A pull request that moves the version in any manifest alongside any other change fails `check`, and says only the release pull request moves it.
- **C3.** `check`, `scan` and `audit` trigger on `merge_group`.
- **C4.** With no label the plan says patch; with `release:minor` minor; with two labels the highest.
- **C5.** A `release:major` whose last `labeled` event is not by the owner's account fails `release-label` and fails the release run, which then writes nothing.
- **C6.** The plan bumps from the last release over every first-parent commit since, and an empty range releases nothing.
- **C7.** The bump changes only the `version` text in each manifest and keeps the three equal.
- **C8.** The run after a release releases nothing and opens no pull request (no loop).
- **C9.** A run whose commit is no longer `main`'s head writes nothing and says the newer run releases the range.
- **C11.** Labels changed on a merged pull request after its merge count only when the owner's account changed them.
- **C12.** `release.yml` reads no secret or variable, names no environment and mints no token; it uses the workflow's own.
- **C13.** CONTRIBUTING.md and the threat model describe the release pull request, not an app's commit on `main`.
- **C14.** A merge group's head ref of any shape but `gh-readonly-queue/<base>/pr-<n>-<sha>` fails the check.
- **C15.** A manifest that is a link is refused.
- **C16.** A plugin under `plugins/` that changed gets its own bump; one deleted is skipped with a note; a commit with no pull request is a patch.
- **C17.** A branch that changes the three root manifests' versions and nothing else passes `check`; one that also changes anything else fails, however its commits split it; in a merge group a pull request queued behind the release is held to the release's version.
- **C18.** The job makes one commit on `main`'s head, moves only `release/next` to it, and keeps one release pull request open: it opens one when none is, retitles the open one otherwise, and closes one left open after a release landed another way.
- **C19.** The job starts `check`, `scan`, `audit` and `release-label` by hand on `release/next`; `release-label` started by hand judges each open pull request whose head is its commit, and only those.
- **C20.** With the Actions setting off, the run keeps `release/next` current and says on a `NEXT:` line how to open the pull request; any other refusal, a 403 for another reason included, fails the run.
- **C21.** A pull request that moves the root version fails `release-label` unless its head is `release/next` in this repository and the new version is one patch, minor or major step from the base's.
- **C22.** The release pull request's body names the job's commit and says to merge it only at that head; only the `open` job holds a write token, and it runs no setup action.
- **C10.** Done, by the owner, after S8: a release pull request opens after a merge, its required checks run, and merging it through the queue moves the version on `main`, with no secret in the repository and no bypass on the `main` ruleset.
