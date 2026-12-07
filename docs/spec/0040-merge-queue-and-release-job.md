# 0040: Merge through a queue, and release after the merge

A draft, for GRIM-248. Pull requests stop moving the version. They merge through
a GitHub merge queue, and a job on `main` sets the next version after each merge,
by the pull request's `release:` label.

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
and the one under each `plugins/<name>/`. Its message says the release job sets
the version and names the labels. A manifest the merge base does not have is
skipped with a note, as before. Rule 6c still holds the three root manifests
equal.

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
in progress). The checkout has `persist-credentials: false` and
`fetch-depth: 0`. Its steps:

1. **Plan**, with the job's read-only token: `node scripts/release.mjs plan`.
   - The last release is the newest first-parent commit on `main` that moved
     the version in `.claude-plugin/plugin.json`. Under S2 only a release
     moves it.
   - The range is every first-parent commit after it, up to `HEAD`. An empty
     range ends the run: nothing to release.
   - When `main` on GitHub is no longer at this run's commit, the run ends with
     a note: the run for the newer push releases the whole range.
   - Each commit's pull request comes from `GET /repos/{repo}/commits/{sha}/pulls`;
     a commit with none counts as a patch. The bump is the highest in the
     range. A major that fails S5 fails the run and releases nothing.
   - The next version is `X+1.0.0`, `X.Y+1.0` or `X.Y.Z+1`. The three root
     manifests get it; a `plugins/<name>/` manifest whose folder changed in the
     range gets its own version bumped by the same level. Only the `version`
     value's text changes in each file.
   The plan prints the next version and each pull request with its bump, and
   writes them to the run's summary.
2. **Token**: `actions/create-github-app-token`, pinned by commit, mints an
   installation token for this repository with `contents: write` only, from
   the variable `RELEASE_APP_CLIENT_ID` and the secret `RELEASE_APP_PRIVATE_KEY`.
   It runs only when the plan found a release and the variable is set. With the
   variable unset the run ends after the plan, as a dry run that says so. The
   token cannot write workflow files: it has no `workflows` permission.
   The app is the pact's pinned Claude Code app, `mephistos-homunculus`; the
   commit step fails unless the token's `app-slug` output is that slug. That
   guards against a wrong setting, not an attacker. The job runs in the
   environment `release`, which holds the key and the client id and only
   `main` may deploy to, so no workflow on another branch reads them.
3. **Commit**: `node scripts/release.mjs commit` sends the changed manifests in
   one GraphQL `createCommitOnBranch` call, with `expectedHeadOid` set to the
   run's commit. GitHub signs that commit and names the app as its author. Its
   headline is `Release <version>`, and its body lists the pull requests it
   releases by number and bump, not by title, so no title is copied into
   `main`'s history. A manifest that is not a plain file, such as a link, is
   refused, and the new text must parse to the old manifest with only its
   top-level `version` changed. When `main` moved in between, the call is refused; the run ends
   with a note, as in step 1.

The job's own token has `contents: read`, `pull-requests: read` and
`issues: read`. The app token lives in the commit step's environment only.

The script's GitHub calls go through one small client that the tests replace,
and its git reads run in a folder the tests build, so its claims are tested in
`tests/release.test.mjs` with no network. C1 and C2 are tested in
`tests/check-version.test.mjs`; C10 and C13 are the owner's and review's.

A `plugins/<name>/` folder deleted in the range has no manifest to bump, and is
skipped with a note.

## S7. No loop, no lost release

The release commit's push starts the job again. That run finds the release
commit as the last release and an empty range, so it releases nothing. No
`if:` on the actor is needed, and none is used: an app that merges pull
requests would otherwise skip a real release.

A run that GitHub cancels while it waits behind another, or that ends on a
moved `main`, loses nothing: the next run's range starts at the last release,
not at its own commit. One release can then carry several pull requests.

## S8. The owner's steps

No session changes these; they are the owner's settings (the owner's own words
in GRIM-248). **In this order, after this change merges**, because the queue
needs the `merge_group` triggers on `main` before it is required, and a
release needs the app before the queue makes merges frequent:

1. Give the app that signs releases `Contents: write`, if it lacks it, and
   install it on this repository.
2. Create the environment `release`, with `main` as its only deployment
   branch, and set in it the variable `RELEASE_APP_CLIENT_ID` and the secret
   `RELEASE_APP_PRIVATE_KEY` for that app.
3. In the `main` ruleset, add that app as a bypass actor, so its release commit
   can land without a pull request. **Read S9 first:** a bypass reaches every
   token of that app, not only the release job's.
4. In the same ruleset, turn on "Require merge queue", squash.
5. Add `release-label` to the required checks, so a pull request with a major
   the owner did not set cannot merge and block later releases (S5).
6. Create the labels `release:patch`, `release:minor` and `release:major`.

Do steps 1, 2, 3, 5 and 6, then step 4 last. **Step 2 is the sign-off:** until
`RELEASE_APP_CLIENT_ID` is set, every run is a dry run that prints the version
and the pull requests it would release, so the owner reads one before the first
release commit lands.

## S9. Trade-offs

- **Release cadence against queue churn.** Each release commit moves `main`
  outside the queue, and GitHub then rebuilds the groups behind it, so their
  checks run again. The owner asked for a release on every merge (driver:
  "releasing updates constantly"), so the churn is accepted. A combined release
  (S7) keeps the version moving when merges come faster than the job.
- **The pinned app as the bypass actor, against a release-only app.** GRIM-248
  asks for the bump "signed by the pinned app". Agents already push branches
  and post as that app, so once it bypasses the `main` ruleset, any of its
  installation tokens with contents write can push to `main` past the pull
  request, the checks and review, and an agent steered by text can do it. A
  second app, installed with `Contents: write` alone and used only by
  `release.yml`, closes that; it costs the owner one app to create and one
  constant, `RELEASE_APP_SLUG` in `scripts/release.mjs`, to change. This
  change builds the pinned app, as asked, and leaves the pick to the owner
  before S8 step 3.
- **One identity at the boundary.** The release commit is the only write the
  repository's CI makes to `main`, under the pinned app, with a token scoped to
  contents and a bypass of the `main` ruleset. This change adds it to the
  threat model as a new crossing, for the owner to accept.

## S10. Claims

- **C1.** A pull request that changes a skill and no version passes `check`.
- **C2.** A pull request that moves the version in any manifest fails `check`, and says the release job sets it.
- **C3.** `check`, `scan` and `audit` trigger on `merge_group`.
- **C4.** With no label the plan says patch; with `release:minor` minor; with two labels the highest.
- **C5.** A `release:major` whose last `labeled` event is not by the owner's account fails `release-label` and fails the release run, which then writes nothing.
- **C6.** The plan bumps from the last release over every first-parent commit since, and an empty range releases nothing.
- **C7.** The bump changes only the `version` text in each manifest and keeps the three equal.
- **C8.** The run after a release commit releases nothing (no loop).
- **C9.** A run whose commit is no longer `main`'s head releases nothing and says the newer run releases the range.
- **C11.** Labels changed on a merged pull request after its merge count only when the owner's account changed them.
- **C12.** With `RELEASE_APP_CLIENT_ID` unset the run plans, prints the version and pull requests, and writes nothing.
- **C13.** CONTRIBUTING.md and the threat model describe the new rule and the release job, not the bump.
- **C14.** A merge group's head ref of any shape but `gh-readonly-queue/<base>/pr-<n>-<sha>` fails the check.
- **C15.** The commit step refuses a token from any app but `RELEASE_APP_SLUG`, and a manifest that is a link.
- **C16.** A plugin under `plugins/` that changed gets its own bump; one deleted is skipped with a note; a commit with no pull request is a patch.
- **C10.** Done, by the owner, after S8: two approved pull requests that each change code merge through the queue with no hand updates, and `main` gets one release commit per run.
