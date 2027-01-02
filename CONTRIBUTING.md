# Contributing

`grimoire` is a marketplace of Claude Code skills. A skill is mostly prose that
an agent obeys, so a patch here changes what a machine does on somebody else's
computer. That is the reason for the rules below, and it is the only reason.

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [The short version](#the-short-version)
- [Tables of contents](#tables-of-contents)
- [Run the check in a container](#run-the-check-in-a-container)
  - [The agent guard](#the-agent-guard)
- [Tests](#tests)
  - [The code tools on this repository](#the-code-tools-on-this-repository)
  - [Type check](#type-check)
  - [New scripts are TypeScript](#new-scripts-are-typescript)
- [Eval cases](#eval-cases)
- [Docs say what holds now](#docs-say-what-holds-now)
- [Specs](#specs)
- [What a good patch looks like](#what-a-good-patch-looks-like)
- [Rules that are specific to skills](#rules-that-are-specific-to-skills)
- [Adding a new skill](#adding-a-new-skill)
- [Reporting a security problem](#reporting-a-security-problem)
- [Conduct](#conduct)

<!-- END doctoc -->

## The short version

```bash
athanor run check
```

That runs the check in a container, and it is the default on your own machine
(see "Run the check in a container" below). When athanor cannot run, start Docker
if it is down, or leave the check to CI on a draft pull request. An agent stops there.
A person may run the same check on the host:

```bash
node scripts/check.mjs
```

That is the contract, and it is still one command. It validates every
artifact in the tree with the renderer its registry row names, checks that no
file a skill or the mod ships, nor the root `athanor.json` or `tests/container/`,
has grown a fixed path back, fails on a skill
frontmatter key outside its allow-list and on a hidden character in a skill
file or in those two places (and in `.claude/settings.json` and
`scripts/agent-check-guard.mjs`), fails on a place or a manifest key the engine loads from that no rule
reads, fails when `.claude/settings.json` holds anything but the agent guard's one entry,
fails on a code fence that declares no
language, fails on a dependency, fails when a skill's SkillSpector baseline entry
gives a different reason from the root's or is broader than it, and runs the test suite in `tests/`. CI
runs it as a required check called `check`. `main` takes no direct pushes.

**How a pull request lands.** CI runs in two tiers (`.github/workflows/check.yml`
says how). While a pull request is a draft, each push gets the fast tier, on
Linux and Node 26 only, in about 8 minutes; its gate reads `check (fast)`, which satisfies
no rule, so keep a pull request a draft while you work on it. Marking it ready
for review starts the full tier, which adds macOS, Windows, Node 24 and a real terminal window, in about 10 to 13 minutes,
and so does each push after. Only the full tier's gate is named `check`, so a
pull request can merge only once the full tier passed on its head, and on a
branch up to date with `main`, which the ruleset requires. A new push to a pull
request cancels its run in flight; runs on `main` are never cancelled. It
merges as one of GitHub's stacked pull requests, never with `gh pr merge`: a
stack with `gh stack merge`, a single pull request with the asynchronous merge,
as [`docs/agents/issue-tracker.md`](docs/agents/issue-tracker.md#merge-it) says.

Other CI checks things the command above does not. One workflow runs SkillSpector
over the prose of each skill a pull request changes and fails on any finding the baselines do not cover, and on
any file it reads only in part unless `.skillspector-allowances.json` accepts that
partial read by name, or a finding that reports a reference to an accepted file. The command above checks that each entry names files that exist,
and pins no content: an edit to an accepted file passes, and the review of the merge reads it. One
runs zizmor over `.github/workflows/` and fails on any finding at all —
there is no baseline for it, because there is nothing to suppress. The `linux-mod`
job runs `claude plugin validate --strict` on the two manifests and `skills/`, at a pinned
Claude Code version, and fails on any field the schema does not recognise in
either manifest; its check of `skills/` is weaker. It and the `windows-mod` job
run the Brigade mod's tests, `claude plugin test .`, on Linux and on Windows. They
put their tools on the runner and never on your machine
(athanor's image, below, holds the same Claude Code and SkillSpector in the container), so you install
nothing for them. Before you push a change to a skill, also run `athanor run scan`. See [`docs/security/scanners.md`](docs/security/scanners.md) for what each one
covers, what it suppresses, and why.

It walks what `.gitignore` does not exclude, so a worktree under
`.claude/worktrees/` is not descended into and not checked. Only the root
`.gitignore` is read. A file git tracks that `.gitignore` matches fails, because
it would ship with no rule reading it; in CI the check also fails when it
cannot ask git which files it tracks.

It does not check [tables of contents](#tables-of-contents); `check.yml` does.

You need Node 24 or later, with the npm that comes with it, and nothing else. The check has no install step: it
imports no package. The skills' own scripts and the one command share
that floor, and CI runs on it. `tests/brigade-view.test.mts` imports the Brigade
mod's TypeScript modules as they are, which Node 24 does by default.

## Tables of contents

[doctoc](https://github.com/thlorenz/doctoc) writes the docs' tables of contents
from their H2 and H3 headings. Install it once per checkout, and again when
`scripts/toc/package-lock.json` changes. After a heading change, run it:

```bash
npm ci --prefix scripts/toc --ignore-scripts
npm run toc
```

`npm run toc:check` writes nothing and exits 1 on a stale table; CI runs it on Linux.

To give a doc a table, put these two lines before its first H2, then run
`npm run toc`. A long reference doc should have one, but nothing fails when it has
none, or when one of its two marker lines is gone: doctoc skips that doc.

```html
<!-- START doctoc -->
<!-- END doctoc -->
```

The `toc` script in `package.json` names the files and folders it reads; a doc
anywhere else needs its path added there.

Add no table to a log, an ADR, a test, a file loaded whole or a skill's file. Some
skill text is copied into contract schedules, and a table's comment markers can
trip the skill scanner's `P2` rule. Two of Incantation's references keep theirs.

## Run the check in a container

`node scripts/check.mjs` stays the one command, and CI runs it. On your own
machine, athanor is the default way to run it, on a branch you wrote or
have read (see the last bullet): athanor runs
the check in a fresh Linux container, and caps how many runs go at once on the machine, so several
sessions can check without breaking each other through files, ports or
temporary folders. When athanor cannot run, start Docker if it is down, or leave the check to CI on a
draft pull request. An agent never runs the check or a test on the host, a single file included; a person may run
the check there with `node scripts/check.mjs`. That runs neither `validate` nor any of the mod's tests.

athanor's configuration lives in the root `athanor.json`, saved as UTF-8 with
no byte-order mark. The root `package.json` holds scripts only (`private: true`,
no dependencies and no lockfile). `athanor.json`
names the Dockerfile in `tests/container/`, which is the whole build context,
and seven commands:

```bash
athanor run check
athanor run fast
athanor run validate
athanor run plugin-test
athanor run brigade
athanor run typecheck
athanor run scan
```

`check` runs the same contract as `node scripts/check.mjs`, and it is the one
that counts. When that passes, it also runs `validate` and one short file of the mod's
tests, about 8 seconds in all, so a pass means that the mod loads (GRIM-544). It leaves out
the rest of the mod's tests, which take minutes, and its last line says so. `fast` runs every test file except `tests/check-*`, in
about a third of the time of `check`, and skips the check's rules, so a pass
there is not a contract pass. Its saving comes from the subset, not from the container. A person may run the
same files on the host with `node --test`. `validate` runs `claude plugin validate
--strict` on the same three targets as CI, in a copy without `tests/`, at the same pinned Claude Code,
which the image fetches when athanor builds it. `plugin-test` runs the mod's
tests, `claude plugin test .`, with the same Claude Code. On Linux the case
that builds a junction does not run: junctions exist only on Windows.
`brigade` runs the tests of the Brigade service and the voice server, every
`*.test.mjs` and `*.test.mts` in `brigade/service/` and `brigade/voice/`, which CI
runs on macOS and Windows. All of them run in the Linux container, the ones that need
Chrome included: the image has Chromium. The check fails when a workflow runs a test file, or
`claude plugin test`, that no command in `athanor.json` runs, so a test CI
gains always has a local route (GRIM-185).
`typecheck` runs the [type check](#type-check), as CI does.

`scan` runs SkillSpector over every skill, with CI's pin, baselines and gate, and
takes two to three minutes. Run it before you push a change under `skills/` or to a file with
`skillspector` in its path. `athanor run scan -- skills/<name>` scans one skill, in
under a minute. CI's `scan` decides when the two differ: see
[Run it locally](docs/security/scanners.md#run-it-locally).

To install athanor, run `npm install -g @mephistopheles4/athanor`. Use 0.6.0 or
later: this page describes its runs, and an older athanor runs with no network.
This repository never depends on it. If `athanor` is not on your
PATH, install it, or leave the check to CI. Never run athanor through `npx` or install
it without its scope: the npm package called `athanor` is someone else's, and npm runs
such a package without asking when no one is at a terminal.

- To run one test file in the container, put the command after `--`:
  `athanor run -- node --test tests/<file>.test.mts`. It is not the check: a
  pass there says nothing about the contract.
- PowerShell drops a bare `--`, so quote it there: `athanor run '--' node --test tests/<file>.test.mts`.
- Stage new files, or pass `--untracked`, as in `athanor run check --untracked`.
  athanor runs the tracked files as they are in the working tree and leaves
  untracked ones out. `--untracked` adds untracked files that `.gitignore` does
  not exclude.
- The `check` command names `origin/main` as its base, so the container run
  also covers the version check and the SkillSpector allowance change
  notice, which compare with it. athanor never fetches, so run `git fetch origin`
  first, or the comparison is against a base as old as your last fetch. A
  shallow or partial clone, or a repo with no `origin/main`, exits 125. `check`
  does not cover SkillSpector or zizmor. `scan` runs the first; zizmor stays in CI.
- Exit 124, 125 and 137 mean athanor produced no result, whether from a time
  limit, Docker or its configuration. A run is stopped, with exit 124, after 10
  minutes in its container (`timeoutMinutes` in `athanor.json`); waiting for a
  free slot and building the image do not count. An athanor older than 0.2.0 refuses every command
  here, with "must be an array of strings" or with an unknown key
  `commands.check.base`, exit 125: install 0.6.0 or later, and leave the check to CI until you have. With Docker
  down, start it and run again. If that fails, wait for Docker or leave the run to CI, for one test
  file too.
  A hash mismatch in the image build, Claude Code's sha512, npm's or pip's, also exits
  125; it is not a Docker fault, so stop and tell the owner.
- The cap on concurrent runs is athanor's machine setting `maxRuns`, 2 unless
  you change it. It caps athanor runs only: a run of `node scripts/check.mjs`
  on the host is outside it.
- A run sends your tracked files, with uncommitted edits, and the history from
  the merge base with `origin/main` onward (commit messages and author names
  and emails too, and files deleted since), to
  the Docker engine athanor is set to use, which can be a remote one reached over SSH or TLS.
  Use the local engine: check that `DOCKER_HOST` is unset and that
  `docker context inspect --format '{{.Endpoints.docker.Host}}'` prints a local
  address, a `unix://` socket or an `npipe:////./pipe/` pipe (the host is `.`). Keep secrets out of
  tracked files.
  `.gitignore` lists `.npmrc` and `.yarnrc.yml`, so `--untracked` never takes
  your own copy on a branch that keeps those lines; read a branch's
  `.gitignore` before you run it with `--untracked`.
  athanor keeps temporary copies of the index and the run's objects in its state
  folder, `~/.athanor` or `$ATHANOR_HOME`, and with a base also a pack of that
  history, until the run ends. A run killed hard leaves them until an athanor
  run or prune started a day or more later clears them; with no later run, they
  stay.
  The folder is safe to delete.
- The image build and the run both have network access. The build pulls the base image
  from Docker Hub with the machine's registry login and installs git and Python from
  Debian's package archive, which is not pinned. It fetches SkillSpector from GitHub, at the
  commit `tests/container/skillspector.pin` names, and its dependencies from PyPI, held
  to the hashes in `tests/container/skillspector-deps.txt`. That list is generated:
  review a change to it by checking the pin against its tag, then generating the list
  again with its cut-off and comparing, not by reading it ([how](docs/security/scanners.md#bumping-the-scanner)). The build receives the tracked files
  under the folder that `athanor.json`'s `context` names, as they are in your
  working tree with your uncommitted edits, and never an ignored or untracked
  file: `--untracked` widens the run's snapshot and not the build. The check holds that folder to `tests/container/`, but it runs after the
  image is built, so on a branch you did not write your own read is the guard:
  read the diff to `tests/container/` and to `athanor.json`, and look for a
  symbolic link, before you run athanor on it. Read any branch before you run
  its check at all, on the host or in a container: a host run executes the
  branch's code with your environment, your files and your network, and a
  container run has the network too, so code from the branch can reach it. The
  container is not a protection ([athanor's own list](https://github.com/mephistopheles4/athanor#what-athanor-doesnt-protect-you-from)).

### The agent guard

`.claude/settings.json` registers one Claude Code hook, `scripts/agent-check-guard.mjs`,
which runs before every Bash and PowerShell call an agent makes in this
repository. `.codex/hooks.json` registers the same script for Codex's shell
calls, and `.agents/hooks.json` for Antigravity's (GRIM-410).

The hook refuses `gh pr merge`, by any path to `gh` and through a helper
that runs it (GRIM-353). Its `NEXT:` names
`gh stack merge` for a stack and the asynchronous merge for a single pull
request. It reads the words only: it asks GitHub nothing and reads no REST
path, so a merge made another way passes.

- **Codex and Antigravity** read the refusal from the script's standard
  output, as Claude Code does: Codex the same `hookSpecificOutput`, and
  Antigravity `{ "decision": "deny", "reason" }`. Both hooks find the script
  from the session's folder upward, so a session opened in a subfolder is
  covered. Codex runs a repository's hooks only in a project you trust, and
  only once you approve each new or changed hook in `/hooks`. Both harnesses
  may run a command in either shell, so the script reads it both ways.
- **Everything else passes in silence:** the hook prints nothing, so your
  permission rules decide, as they would without it. The same holds when it
  fails. A hook that cannot start because `node` or the script is missing makes
  Claude Code print a hook error on every shell call, and lets the call go.
- **You are not affected** in your own terminal, and neither is CI. The hook
  acts on an agent's tool calls only.
- **It is a nudge.** It points an agent at the merge that works here; `main`'s
  ruleset is what holds a merge.
- **Opening an agent session on a branch runs that branch's hooks.** The hook
  is tracked code, so a pull request that edits `scripts/agent-check-guard.mjs`
  or `.claude/settings.json` (or `.agents/hooks.json` for Antigravity) runs its code when a session opens on it, with
  your rights and your environment, before anyone has reviewed it. That is so
  for a worktree under a checkout you already trust, for `claude -p` and SDK
  sessions, which show no trust dialog, for a branch checked out inside a
  running session, and for a Claude Desktop session, which runs whatever the
  main checkout holds. Read a branch's `.claude/` folder and `scripts/`
  before you open a session on it, as you read it before you run its check, or
  start the session with `--bare` or `--settings '{"disableAllHooks": true}'`.
  The first interactive session in a fresh clone shows the trust dialog, which
  lists the hooks.
- **The check holds both files.** `node scripts/check.mjs` fails if the
  settings file holds anything but this one entry, if either file holds a hidden
  character, or if either is spelled in another case. It runs after the hook
  has fired for a session opened on the branch, so it protects the merge and not
  the reader. Keep your own Claude Code settings in `.claude/settings.local.json`,
  which git ignores, and not in this file. The check also fails any settings
  file below the root, such as `docs/.claude/settings.json`, whatever it holds,
  and a file or link named `.claude`. Hooks in a subagent or skill under
  `.claude/` are read by no rule, so read them in a branch you have not written.

## Tests

The tests run on `node --test`, which ships with Node. That is why
they exist: a test runner from npm would be the dependency this repository does
not take, and `SECURITY.md` explains why that matters more than it looks.

`node scripts/check.mjs` runs them, so there is no second command to forget. To
run only the suite while you work on it (agents: `athanor run --` in front):

```bash
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --import=./scripts/lib/hang-watch.mts --test "tests/*.test.mjs" "tests/*.test.mts"
```

**The suite never reaches the network.** eagle-eye's edge audit is the one
script in the tree that sends anything, apart from Incantation's installer, Brigade's `gh` calls,
which the mod's tests answer with a fake, the Brigade service's own `gh` call, which its tests answer with a fake too, and the service's npm install (for the pinned Claude Code and Codex adapters and `brigade/deps/` runtime packages), which its tests answer with a stand-in in their own process, a registry on `127.0.0.1` or `GRIMOIRE_DEPS_DIR`. `tests/audit.test.mts` runs the audit
against a fake service bound to `127.0.0.1` inside the test process. It clears
any real key from the child's environment first, so a key in your shell is
never used. CI never calls the provider. A test that did would spend money and
hand a key to a runner. A new test that needs the service uses the fake.

Three rules about what goes in there:

**Never commit an artifact as a fixture.** `scripts/check.mjs` and
`scripts/build-pages.mjs` both walk the whole tree for every suffix
`scripts/lib/registry.mts` names — `*.box.json`, `*.flightpath.json` and `*.interview.json` today.
A broken fixture fails the check, and a valid one is rendered and published to
the public site. Read the artifact the skill already ships, or write the
malformed one to a temporary directory at run time. `tests/render.test.mts` and
`tests/groundtrack-render.test.mts` both do this.

**Wait for the event, not for a time.** A test that sleeps, reads a stopwatch or sets a
short deadline passes or fails on how busy the runner is, and makes every run longer.
None does, and no comment excuses one: the test-hygiene lint refuses each in
every test file and test helper (GRIM-491, GRIM-554). What to do instead, in this order:

- Wait for what you check with `until`, `untilEnded` or `comes` from
  `brigade/service/wait.mts`. They take no time from you: each gives up after 90 seconds
  and says what it waited for. Check that a process has ended with `untilEnded`, never once
  right after the act, since Windows reports a child's exit late.
- For "nothing more comes", make something later happen on the same path and see it
  arrive with nothing before it, or count what the other side has read.
- For "it does not wait", hold the slow part back and check that the answer comes first.
- For the product's own times, use a mocked clock: `t.mock.timers`, set **before** the
  service starts, since a mocked `clearTimeout` clears no real timer and the one left keeps
  the file from ending. `passing` moves that clock on until a promise comes. In the mod's
  tests, `mock.clock`, or `handClock` from `brigade/test-kit.ts` where the world holds an
  engine call open: the engine's own clock waits a real second for such a call.
- For a product limit on an answer or an end that never comes, `cutShort` ends that one
  sleep at once. When the test also checks what the other side got in that time, give
  `cutShort` that event, and the sleep ends once it was seen. In a program a test starts,
  `hurry` runs its timers a hundred times sooner.
- For "it is fast", count the work: the reads, the parses, the calls.

Put a socket under `shortTmp()`, since macOS caps a socket path at 104 bytes. Listen on port 0; where the port
must be known first, or a server closes and opens again on it, take it from `freePort()` in
`brigade/service/free-port.mts`, since another test file can be given a port that a test let go (GRIM-704). Import these
helpers rather than copy them, and give every `spawnSync`, `execFileSync` and `execSync` a
`timeout` of a minute or more. A test that can be shown in none of these ways goes to the owner by name, with
what you tried and the time it takes.

A `timeout` that only stops a hang is about ten times the slowest pass seen; raising one to
pass a red test cites the measured times (GRIM-301). The mod's tests, `brigade/*.test.ts`
and `*.test.tsx`, share one limit: they import `test` from `brigade/test-kit.ts`, never
from `claude-code/testing`, and no test sets its own (GRIM-459);
`tests/brigade-test-kit.test.mts` holds the import.

**A flaky test is fixed when it is found.** A test that fails now and then is a bug, in the test
or in the code it runs. Never just start a failed run again: fix the test, or open a ticket that
names it first. Once a pull request is ready for review, CI runs each test file it adds or changes
five more times, on each system that runs the file, and one failure fails the check (GRIM-732,
`scripts/repeat-changed-tests.mts`).

**A test file that never exits is ended.** `--test-timeout` ends a test, not a file. So the
check, CI's jobs and athanor's commands also load `scripts/lib/hang-watch.mts`, which ends a
file once no test in it has started or ended for 330 seconds. The log's `HUNG:` lines name
the file, its last test and what is still open (GRIM-651). A new `node --test` in a workflow
or in `athanor.json` loads it too, or `tests/hang-watch.test.mts` fails.

**A test starts no program.** A test of our own decision hands the code a stand-in in the test's own process, as
`brigade/service/fake-machine.mts` is for a member's program and for git: it needs no wait, and it ends with the test.
Real programs stay where the program is the point: how it starts and ends, what it leaves behind, what real git keeps
safe, a command line, a browser. `tests/program-files.txt` lists the test files that may start one, each with its
reason. In any other, `scripts/lib/program-starts.mts`, which the watch above loads, refuses the start and fails the
file, even when the code under test catches the error. A file on the list that starts none fails a full run where it runs
alone, so take its line out when you move it. A new line needs its reason in the pull request. The hook does not see what
a worker thread or a started program starts. When one of several files in a process is on the list, a start by any of them
is allowed: CI's macOS and Windows jobs run each of Brigade's files alone. The mod's tests (`brigade/*.test.ts`) run in
Claude Code and do not load the hook.

**Test what the code does, not how it is written.** A test runs the code and checks what comes of it. It does not
search our own source, a skill's prompt, or a page built from them, for a name, a statement or a phrase: such a test
fails on a change that broke nothing, and passes on a break that kept the words. When the engine's test kit cannot reach a
case, move the decision into a module that takes the engine's calls as arguments, as `brigade/quick.ts` does, and
run that. Before you replace a check on the text, break the code and see the new test fail. A test may read a file
as text to hold two copies of one thing together, to see that a name one file uses exists in another, or when the
document is the input. A rule that only the text can show, such as "no file under `brigade/` removes a worktree",
needs the owner's yes by name (GRIM-492). The test-hygiene lint holds this: it fails a test that reads a
shipped code file or a prompt (a skill's `SKILL.md`, `CONTRACT.md` and references, or an `AGENTS.md`), unless
`READS_SOURCE` in `lint/reads-source.mts` names the pair, and no comment lifts it. Add a pair only once the owner has said yes to it by name. A
pair covers the whole file, so in a test that already has one, hold yourself to the rule: check no phrase.

**The test-hygiene lint.** `lint/check.mts` holds both rules above. It runs Oxlint with
`lint/oxlint.config.mts`, whose header maps each check to the rule that keeps it and lists what no rule sees, over
every file the tests are made of. It never fixes a file. `tests/test-hygiene.test.mts` runs it, so `athanor run check`,
`athanor run fast` and CI all hold the tests to it. Its canary, `lint/canary.mts`, plants every case the lint is
known to catch and every case it lets by, and the check refuses before it lints a test when one of them reports
otherwise. A comment that tries to set a rule, Oxlint's or ESLint's, fails the lint as well. The rules in
`lint/hygiene.mts` load as an Oxlint JS plugin, which is an alpha part of Oxlint, so the versions are exact, and the
canary shows what a bump changes. The packages are pinned in `tests/container/lint/` and installed in athanor's image and in CI's `linux` and
`node24` jobs, and `GRIMOIRE_LINT_DIR` names where they are. A host run with neither `GRIMOIRE_LINT_DIR` nor `CI` set
skips the lint and says so. To run it on the host, install the pinned packages first:

```bash
D="$(mktemp -d)"   # any folder outside the checkout
cp tests/container/lint/deps-package.json "$D/package.json"
cp tests/container/lint/deps-package-lock.json "$D/package-lock.json"
npm ci --ignore-scripts --no-audit --no-fund --prefix "$D"   # with the optional packages: one holds Oxlint's program
GRIMOIRE_LINT_DIR="$D" node lint/check.mts
```

`lint/pact-selectors.mjs` is a vendored copy of the pact's selectors. To update it, copy the lists from the pact's
`gates/testlint/oxlint.config.mts` and set that commit in its Source line.

**The random orders of events.** `tests/brigade-orders.test.mts` holds the Brigade service to its rules on messages and
restarts ([C191 to C195](docs/spec/brigade-service/04-claims.md#the-rules-on-messages-and-restarts)). fast-check makes
900 random orders of sends, turns, permission requests, stops, take-overs, leads that join as another, restarts and crashes,
the service's real code runs them on a mocked clock, and a small model says what each sender should have heard. In a pull request and in athanor the seed is
fixed, so a red comes from your change. A push to `main` takes a new seed and 1,200 orders (fewer on Node 24, which is
slower), so a red there can be an older bug. The test prints the seed and the shortest order that breaks a rule, and a
seed plays the same orders each time. Run that seed again, or more orders, with:

```bash
athanor run -- sh -c 'GRIMOIRE_ORDERS_SEED=<seed> GRIMOIRE_ORDERS=2000 node --test tests/brigade-orders.test.mts'
```

A rule that breaks is a bug in the service, or an event the model has wrong: fix that, and never soften a rule to pass.
When you fix a bug in these rules, add its shortest order to `KNOWN` in place of a test and a claim of its own: that
list needs no fast-check, and CI plays it on Linux, macOS and Windows. When you change what the service promises, change
the model with it, then break the code on purpose and see the test fail. An event ends here before the next begins, so a
new design with overlapping events gets a throwaway model first (GRIM-775). fast-check is pinned in
`tests/container/orders/` and installed as the lint's packages are, and `GRIMOIRE_ORDERS_DIR` names where it is. A host
run with neither that nor `CI` set skips the random orders.

**Test at the seam a reader uses.** The renderer's seam is its command line, and
the check's seam is its exit code and its output. A test that reaches inside
either one breaks on a refactor that changed no behaviour. The check's two small
helpers, `scripts/lib/case.mts` and `scripts/lib/printable.mts`, are seams of
their own: `tests/case.test.mts` imports them for the cases a file system
cannot hold, and the check's tests drive the same cases through its output
where it can. A rule of the check that only reads files may be a seam too (GRIM-493):
a module in `scripts/lib/` that takes the tree and returns its problems, as
`scripts/lib/baselines.mts` does for rule 7. Its tests call it on the files it
reads, with no start of the check. For each such rule, at least one test still
starts the check and sees it fail on that rule, so that a rule nobody calls
cannot pass. A test of the exit code, of the output or of what git says starts
the check. The Brigade mod's
seam is its view module, `brigade/view.ts`: plain TypeScript with no engine
import, which `tests/brigade-view.test.mts` imports directly to check what
it makes of a session's files, the ticks and the plan. Its roster module, `brigade/roster.ts`, is the
second seam: `tests/brigade-roster-rules.test.mts` imports it to check the
roster's shape rules, its byte cap, the path rule that decides whether the
roster file may be read or written, the checks that say whether a
head-chef load ran and which copy loaded, a card's repository check, the
per-repository `gh` run and its answer check, the runs' rotation, and that
the head-chef roster reference's example call passes the check. Its permission warning's wording module,
`brigade/warning-text.ts`, is the third: `tests/brigade-warning.test.mts`
imports it to check that the skill's and the contract's copies match it, and the "Don't show again" test. Its
decision log's rules module, `brigade/decisions.ts`, is the fourth:
`tests/brigade-decisions.test.mts` imports it to check a `log_decision`
call's input, each file kind's strict check, the caps and drop rule, the
marks merge, the review queue, the search, the SHA-256, and a hand-off's
input check and which hand-off is chosen. Its stop tool's
module, `brigade/stop.ts`, is the fifth: `tests/brigade-stop.test.mts` imports
it to check the engine's fields left out of its input, and scans every file under `brigade/` for a
removal command. The stop's guards and their order run in `brigade/tool-start-stop.test.ts`. Its roster reminder's
module, `brigade/reminder.ts`, is the sixth: `tests/brigade-reminder.test.mts`
imports it to check that a send after the last `set_roster` owes an update and
which sends carry a message, and the two compaction lines, the
shared exception string, the 0.9 margin and the once-per-cycle state, the level-3 note's parts, what a note that did not land leaves owed, and the waiting-member note's lines; it also reads `SKILL.md` for the section the notes point to. The start tool's rules
module, `brigade/start.ts`, is the seventh: `tests/brigade-start.test.mts`
imports it to check the start tool's input rules, and its fixed words against the module's own. A card's
quick action module, `brigade/quick.ts`, is the eighth:
`tests/brigade-quick.test.mts` imports it to check which action a card gets and
the line it fills, the title rule, the key's digest and what a press checks again,
and runs the press with calls of its own in place of the engine's: from each surface, and on a fill's
answer that holds a secret, of which only `isFilled` may be read.
The dispatch records' module, `brigade/dispatch.ts`, is the ninth:
`tests/brigade-dispatch.test.mts` reads records that the service's own `brigade/service/files.ts` wrote, and checks which
members get a card and what it says. What the service keeps of a member's messages is `brigade/messages.ts`, the tenth:
`tests/brigade-messages.test.mts` reads files that the same `files.ts` wrote. What the prompt box shows after `/brigade` is `brigade/command-hint.ts`, the eleventh:
`tests/brigade-command-hint.test.mts` holds its hint and its rows to the words that the command reads.
What the mod reports of its lead and takes from the panel in a browser is
`brigade/browser-panel.ts`, which `brigade/pane-panel.test.ts` reaches through the mod, with a stand-in for the service's seat.
Its calls go through `brigade/service-client.ts`, whose outcomes `tests/brigade-service-client.test.mts` reads with a stand-in for the engine.
The service's half of the reports and the seat is at the end of `brigade/service/members.test.mts`. The turn-level cases run in
`brigade/pane-panel.test.ts`. The Brigade
service has a seam of its own: `brigade/service/service.test.mts`, beside the
code, drives a shim process's standard input and output and the service's pipe.
It also imports `startService`, `ownPlace`, `isNewer`, `ownOptions`,
`readSettings` and `pipeAddress`, for the cases a shim process can't show.
`brigade/service/members.test.mts` drives the steering tools through the pipe,
against the harness in `brigade/service/stand-in.mts`, and reads the files the
service keeps. It also calls `openMembers` directly, for the cases that need a fake clock or a look inside the service.
A test that needs a main checkout, and no worktree made in it, makes one with `checkoutFiles` of `stand-in.mts` and hands the
service `GIT_BY_FILES`, which reads it with no git. It hands it `runs: fakeGithub({}).runs` too, in place of
`gh`, which CI's machines have and the container does not. A test of what real git says of a main checkout belongs in
`brigade/service/worktree.test.mts`, and of a member's worktree in `brigade/service/acp.test.mts`.
`brigade/service/lead-inbox.test.mts`, beside it, calls the leads' inboxes directly, on a clock it moves.
`brigade/service/acp-starts.test.mts`, `brigade/service/acp-turns.test.mts`, `brigade/service/acp-resumes.test.mts` and
`brigade/service/acp-installs.test.mts` start members on `brigade/service/fake-agent.mts`, an agent that speaks ACP, in the test's own process:
`brigade/service/fake-machine.mts` stands in for the system's programs and for git, through the interfaces `Processes` and
`Worktrees` that the service takes. A test of what the service itself decides belongs there: of a start or a stop in the
first, of a turn in the second, of a resume or a restart of the service in the third, of an install of an adapter in the
fourth, where `brigade/service/fake-npm.mts` stands in for npm and its registry.
`brigade/service/acp.test.mts` starts members on the same agent as a program, `brigade/service/fake-agent-program.mts`, in real
worktrees of a checkout whose origin is a folder: a test of how a program starts or ends, of what it leaves behind, of git or of
npm itself belongs there. All five share `brigade/service/acp-kit.mts`.
They start Claude Code members too, on the same fake agent in place of the adapter, and call the service as the mod does.
The checkout's checks are `brigade/start-run.ts`, which `brigade/tool-start-stop.test.ts` also runs, as its stand-in
for the service, over the files and programs of its own world.
`brigade/service/terminal.test.mts` takes a member into the owner's terminal and back on `brigade/service/fake-machine.mts`,
with the window's holder and its harness in the test's own process. `brigade/service/terminal-programs.test.mts` runs the real
holder, for what only programs can show: their order, their end and what outlives the service. Both share
`brigade/service/terminal-kit.mts`, which takes one of them in a process.
`brigade/service/code.test.mts` drives the code tools through the pipe, against
`brigade/service/fake-language-server.mts`, which it installs in each test's own tools
folder. `brigade/service/code-scope.test.mts` does the same for who may name which file and whose list of trusted folders counts, with lists in a
home folder of its own, and watches that the service's file calls take local paths alone. `brigade/service/code-look.test.mts` does it for what
`code_symbol` and `code_find` answer, and asks `problems.ts` for a file's problems as data. `brigade/service/code-change.test.mts` does it for the fixes that
`code_diagnostics` lists and for what `code_fix` and `code_move` write, with each step of a write failing once. `brigade/service/code-typescript.test.mts` does it for which
TypeScript answers, and for Node's types, with planted ones that leave a file when they run; on Windows it builds a small `.exe` for a planted TypeScript 7 that is a program, with the C# compiler that Windows has.
`brigade/service/edits-check.test.mts` calls `errors_since_edit` as each app's hooks do, and runs the role `edited` that Antigravity's hook starts: in the test's own process
(`edited`), and as a program (`editedByHook`) for what it reads and prints, its limit and its end. No test
runs an app: when you change a hooks file or what a hook gets back, make an edit that brings an error, one that brings none and one with the service stopped in each app's
command line, with the real language servers.
In `code.test.mts`, `code-look.test.mts`, `code-change.test.mts`, `code-typescript.test.mts` and `edits-check.test.mts`, `fake-language-server.mts` runs in the
test's own process (`serversHere`), through the interface `Processes` that the service takes. Run the server as a program, with `asPrograms()` in `code.test.mts`
or `code-typescript.test.mts`, when the test asks how it starts, hangs or ends, what it leaves running, which Python it asks, or whether an untrusted project's TypeScript runs at all.
`brigade/service/local-files.test.mts` makes each file call
there is in a process that has the module every language server loads first. When you change how a language server is started or asked, run the real ones by hand:
install typescript-language-server 6.1.0, typescript 6.0.3 and pyright 1.1.414, the versions tried so on Windows and Linux, into the `tools` folder of a throwaway data folder, call
the seven tools, `code_symbol` with each kind and `code_move` with a change of capital letters alone too, through a service started as `code.test.mts` starts it after `asPrograms()`, on a small TypeScript and
a small Python project with a planted `node_modules/typescript` and a planted `python`, at the Python project's root and in a `.venv` with a package in it, and check the
answers, that the package is found, that the planted `python` ran for no caller and that no file of the project changed. The planted
TypeScript must run for a client that calls itself `claude-code`, in a checkout that the `.claude.json` of the test's home folder trusts. It must not
run for the same client in another checkout or, on macOS and Linux, with `sandbox.enabled` in its settings, nor for `codex-mcp-client`, an
Antigravity client or any other. Ask for the errors, the uses, a rename, a fix and a move with a project's own TypeScript 5, 6 and 7 too. Ask for the errors of a file that imports `node:fs`, with one real error that must still show, in a project with no `@types/node` and `"types": []` and in one that has the types, and of one for the browser that keeps what `setTimeout` gives as a number. No process but a
project's own TypeScript 7 may leave this machine's local disks: repeat the cases of `local-files.test.mts` with the real servers.
Check too that a second Python project, with a `.venv` of its own and a `pyrightconfig.json` that names another
environment with a different version of the same package, gets that other one's. `code.test.mts` also tests `install_language_server`: what the service does around an install, with
`fakeInstall` of `brigade/service/fake-npm.mts`, and what npm itself does, with the real npm, which asks `brigade/service/fake-registry.mts`, a registry on the same machine. When you
change how npm is run or what it is asked for, also install both languages from the real registry
into a throwaway data folder, with an npm cache of its own, and call `code_diagnostics` on each.
`brigade/service/leadership.test.mts` imports `leadership.ts` for the lead key and the query for a lead's members.
`brigade/service/snapshot.test.mts` gives `panel-view.ts` and `snapshot.ts` a made-up lead, and reads the snapshot they make: its header, its check, its caps and its cuts. `brigade/service/holds.test.mts` tests the held questions on a stand-in clock. Neither starts a service.
`tests/brigade-view-parity.test.mts` gives made-up leads to the view snapshot, and holds what the mod finds there of its cards, level and decisions equal to what the mod keeps.
`brigade/service/leads.test.mts` drives the rules for conversations through the pipe. It imports `openLeads` for the files of a lead, `conversationOf`, and `openMembers` to call directly for the members a conversation has and left behind, an answer by the owner, and the prune.
`brigade/service/codex.test.mts` drives the rules for Codex chats: whose call it is through the pipe, with the marks that Codex puts on a call, and what the shim says and refuses through a shim process, against a service that only greets where an older one is needed. It also calls the Brigade panel's tools as the Codex app does for its model and for the panel's page. It starts no Codex.
`brigade/service/mic.test.mts` calls `readMic`, `writeMicCommand` and `stopMic` on a throwaway home folder, with a made-up listener on `127.0.0.1`.
`brigade/service/pulls.test.mts` gives `openPullRequests` a GitHub of its own in place of `gh` and a fake clock, and starts a service whose `gh` is Node itself. That GitHub, `brigade/service/fake-github.mts`, reads the real query and answers the fields it asks for, so a change to the query is tested with it.
`brigade/service/panel.test.mts` calls the Brigade panel's tools through the pipe, as the Antigravity app does for its model and for the panel's page (`codex.test.mts` has what differs in Codex), and compares two of the words a lead gets with the mod's own in `brigade/tool-words.ts`. Its last part signs in as a page in a browser does, over the service's own web server.
`brigade/voice/server.test.mts` calls the voice server as an app, its model and its page do, with a clock of its own and the listener in `brigade/voice/stand-in.mts`, which speaks the holder-pipe protocol (`docs/spec/incantation/03-modules.md`). Some tests there start `brigade/voice/main.ts` and the skill's listener with an empty home folder, where the listener ends at its settings. `tests/brigade-voice.test.mts` brings them into the check, runs the server with the skill's own listener on the made-up mic of `tests/incantation-listen-fixture.mts`, where the Brigade service's mute and stop reach it too, and starts it by the line in `mcp_config.json` and by the one in `.codex-plugin/mcp.json`. No test opens a microphone.
`tests/brigade-apps.test.mts` calls `brigade/apps.mjs`, the table of what each app can do, which the mod, the service, the voice server and the pages share.
`tests/brigade-progress.test.mts` calls `brigade/progress.ts`, the words of a progress line, which the mod and the voice server share.
`tests/brigade-panel.test.mts` runs the panel's page on a stand-in document with a fake clock, and reads what it draws and
sends, for the page in the app and the one in a browser. Some of its tests run the page in headless Chrome, to see its policy stop markup from a string and an added script, and which motion each change starts.
Those are skipped where there is no Chrome, and fail in CI when Chrome is missing. The container has Chromium, so they run there.
`tests/incantation-page.test.mts` does the same for the voice page, and once on the voice server itself with its made-up listener.
Its Chrome test has the page in a sandboxed frame, with a stand-in app round it, and lets the processor draw the creature there.
`tests/incantation-creature.test.mts` runs the creature on a graphics card that only notes what it is given. Those three files, `tests/skill-page-bridge.test.mts` and `tests/skill-page-start.test.mts` use the document, the app and the clock in `tests/page-stand-in.mts`.
`brigade/service/web.test.mts` starts a service with a stand-in for the program that opens the browser, and asks its web server over real connections. Two of its
tests run the page in headless Chrome, and are skipped or fail where those above do.
`brigade/service/pane-keys.test.mts` drives the pane key (brigade-service C29) over the pipe: the key's ask, the list, a report and an ask for the snapshot, each signed or not, as the mod and a model would send them. It also drives the renewal after a restart (brigade-service C30) with a stand-in for the lead's shim's check; the shim's own part, and a renewal through a real shim and real services, are tested in `brigade/service/service.test.mts`. What the mod does with it, through `brigade/owner-waits.ts` and `brigade/pane-key.ts`, is tested in `brigade/pane-watches.test.ts`.
`tests/brigade-service-*.test.mts` import them all, so the one command runs them, and CI
runs them again on Windows and macOS, where the pipe and paths differ. Keep the service and the
mod's nine modules above, `brigade/browser-panel.ts`, `brigade/service-client.ts`, `brigade/start-run.ts`, `brigade/owner-waits.ts` and `brigade/pane-key.ts`, which the service loads too, and `brigade/progress.ts`, which the voice server loads, to erasable syntax (no enums, namespaces or parameter properties), so
Node can strip their types. Skill pages' seams are `brigade/service/skill-pages.ts`, `brigade/service/skill-web.ts`, `brigade/service/skill-page-tools.ts`, `brigade/service/outside-page.ts` (reads a self-contained page), `brigade/pages/assemble.ts`, `brigade/pages/page-decisions.mjs` (what a page decides, apart from how it shows it), and the pure non-CLI `page.mjs` builders (`skills/eagle-eye/lib/page.mjs`, `skills/contract/scripts/page.mjs`, `skills/groundtrack/scripts/page.mjs`). `brigade/service/skill-pages.test.mts` tests the service, WebSocket, MCP App sync, Codex vouching, and relay integration; `tests/page-decisions.test.mts` and `tests/skill-page-builders.test.mts` ask the decisions and the builders directly, with no browser, and a new rule for what a page decides is tested there; `tests/skill-page-bridge.test.mts` runs `page-bridge.js` on a stand-in document with the service's answers made up, for which copy or card has the page, what becomes of a save, a send and a Reset (and, in a Claude chat, of the draft), how a page closes, its secret, its theme and what the agent may press, and `tests/skill-page-start.test.mts` runs it there for how a card starts, the calls it makes by itself and the self-check; `tests/skill-pages-browser.test.mts` drives headless Chromium over CDP against all three skills in browser and sandboxed MCP App iframe modes (skipped where there is no Chrome; the container has Chromium, so it runs there). When you change how a page is opened, or `brigade/pages/page-bridge.js`, also open a made-up box by hand on Windows in Chrome, Edge and Firefox: no test starts the system's own browser. The
contract skill's hiring page has a seam of its own: `tests/contract-page.test.mts`
renders it through the interview script's `--out`, runs the page's own
scripts on a small stand-in document, picks its controls by the keys the page
gives them, such as `blank:<id>` and `chip:<id>:<n>`, and reads what the
page saved to its store. Those keys and the saved entry are the page's seam. For a hosted page, so are `window.pageLink`, which
the bridge gives it, and `window.__skillPageHost`, which it gives the bridge.

**Two more gates for the mod's `set_roster` tool.** CI fetches Claude Code in
one place only, `check.yml`, and that is not the publishing
path: its jobs have `contents: read`, hold no token or secret, write nothing,
and nothing on `main` publishes. The first gate runs there,
as a step of the `windows-mod` job and of the Linux `linux-mod` job. Run it yourself before you push a
change to `brigade/`, if you like, with `athanor run plugin-test`, and the
service's and voice server's tests with `athanor run brigade`. The tests'
world follows its host; the case that builds a junction runs on Windows only. The second stays on your own machine: before a
pull request that touches `brigade/`, run it on Windows and say so in the pull
request. Off Windows, say that the recording gate could not run there:

```bash
node scripts/record-brigade-stats.mts
```

The first, `claude plugin test .`, runs every `brigade/*.test.ts` and `brigade/*.test.tsx`
under the engine's own plugin test runner, which drives each tool the way the
model calls it. A test file that does not load fails it, as a failing test
does. That runner gives a
plugin no file system, so the test answers every `stat`, read and write from a
small file system in memory, and its answers about links, and the way a
folder listing shows each kind of entry, come from
`brigade/recorded-stats.ts`. The second builds real junctions, symbolic links
and hard links in a temporary folder, asks the installed Claude Code to `stat`
each one and to list the folder that holds them, through a throwaway probe
plugin, and fails if the answers differ from that recording; `--write` records
them anew. Another Claude Code version that gives the same answers passes, and
the line it prints names both versions. It loads none of your settings,
hooks or plugins into that session, and makes no model call while the probe
loads. It runs on Windows only, where the recording was made: on macOS or Linux
it says so and fails, since there is no recording there to compare with. It
needs Developer Mode for symbolic links, and a link it cannot create fails it
rather than being skipped.

That is also why a `git worktree` needs no setup here. Add one and run the
check; there is nothing to install, link, or copy first.

**What the pages in Claude's chat rest on** is Claude Code's own behaviour, which an update can change: the id
on a page's call, which Anthropic does not document, who is asked about it in each mode, and that the chat's model cannot
make it. Run this after a change to how the mod or the service treats a page's call, and after an update of Claude Code:

```bash
node scripts/claude-page-check.mts
```

It starts the `claude` on your machine with this checkout as its plugin, plays the app's part, and takes seconds. A
stand-in on `127.0.0.1` answers in the model's place, so it costs nothing and needs no sign-in. Its Brigade service has a
home folder of its own, and downloads Brigade's packages from npm when this machine has none. `tests/claude-page-check.test.mts`
runs it where there is a Claude Code, so `athanor run check` holds the facts for the version in the image, and a bump of
that pin that breaks one fails there. `node scripts/make-lead-check.mts`, with its own test, does the same for what **Make lead** on
the Brigade page rests on: when a command that the mod runs in its chat starts, and what becomes of its arguments. CI's check
has no Claude Code and skips both tests, so run them in athanor before you push a bump.

### The code tools on this repository

The root `tsconfig.json` is there for editors and for the Brigade service's code
tools (`code_diagnostics`, `code_references`, `code_symbol`, `code_find`, `code_rename`,
`code_fix`, `code_move`), and for the [type check](#type-check). Nothing builds with
it. It covers `brigade/`, `scripts/`,
`tests/` and the skills' scripts as one project, so a search from any of them finds
uses in the others. JavaScript files are searched, and their types are not checked.

The tools need the TypeScript server once per machine: the service's
`install_language_server` puts it in the service's own folder, never in this tree.

Two sources of types are not in the tree:

- **Node's types** are an npm package, and this repository takes none. The service
  has them in its own folder. When `code_diagnostics` says that it has none, run
  `install_language_server` with `typescript` again. Do not follow TypeScript's own
  advice to install them here.
- **The engine's types** (`claude-code`) are written by Claude Code. Without them the
  mod's files report each `claude-code` import, each JSX tag and each untyped
  parameter, about 2,000 errors that are not in the code. To get them, run
  `node scripts/engine-types.mts`, which puts them at
  `.claude-plugin/types/claude-code/index.d.ts`. Git ignores that file. Put it into
  the main checkout, and Claude Code copies it into each worktree that it makes from then on, because
  `.worktreeinclude` names the folder. Copy it again when Claude Code's API has
  changed. The config leaves out `claude-code-mcp`, which made the compiler run out of
  memory.

With both, grimoire's own code has no errors, so any error that `code_diagnostics`
lists after your edit is yours. Still run it before your edit as well as after: without
the engine's types it lists the first 200 problems of a file. When it
lists 200, compare the count too.

`claude plugin validate --strict`, which CI runs, type-checks the mod with options of
its own and reports TS5097 at each import of a `.ts` file. That is why the mod's imports
carry `// @ts-ignore TS5097` and not `@ts-expect-error`: this config allows the
extension, so an expected error here would be an unused one.

### Type check

`scripts/typecheck.mts` runs TypeScript over the root `tsconfig.json` and fails on any
complaint: fix each one in the code. The `linux-mod` job in CI runs it. It is not a rule of
`scripts/check.mjs`, because it needs TypeScript and Node's types, and the check runs
with nothing installed.

`athanor run typecheck` runs it in the container with the same packages as CI. `athanor run check`
does not, so run both before you push a change to a TypeScript file.

TypeScript's compiler and Node's types are pinned in `tests/container/typecheck/`, the one place that
names their versions: athanor's image and CI install that lockfile. To run the check by hand on Linux, in Bash:

```bash
T="$(mktemp -d)"   # any folder outside the checkout
cp tests/container/typecheck/deps-package.json "$T/package.json"
cp tests/container/typecheck/deps-package-lock.json "$T/package-lock.json"
npm ci --ignore-scripts --no-audit --no-fund --prefix "$T"
D="$(mktemp -d)"   # Brigade's pinned runtime packages, installed as CI does
cp brigade/deps/deps-package.json "$D/package.json"
cp brigade/deps/deps-package-lock.json "$D/package-lock.json"
npm ci --ignore-scripts --omit=optional --no-audit --no-fund --prefix "$D"
node scripts/engine-types.mts
node scripts/typecheck.mts --tsc "$T/node_modules/@typescript/typescript-linux-x64/lib/tsc" --types "$T/node_modules/@types" --deps "$D"
```

`--deps` is the folder that holds Brigade's pinned runtime packages in its
`node_modules/`, the one `GRIMOIRE_DEPS_DIR` names. A type-only import of one of
them, such as `import type { RequestPermissionResponse } from
'@agentclientprotocol/sdk'`, reads the types that package ships, with no copy of
them in the tree.

The lockfile holds the compiler for Linux on x64 alone, as the image does. On Windows or macOS,
use athanor.

A file that imports `claude-code` needs [the engine's types](#the-code-tools-on-this-repository),
and without them the script refuses to run, so no file is left out. They are Anthropic's
text, so they are not in the tree. `scripts/engine-types.mts` has the `claude` on your PATH
write them, in an empty folder with an empty config folder and none of your Claude or Anthropic
variables, so nobody is signed in and no model is called.
The first line of the file names the Claude Code version that wrote it. CI uses
[the version it pins](docs/security/scanners.md#the-pin), and decides when the two differ.

### New scripts are TypeScript

Name a new script or test `.mts` and write its types. Node runs it as it is, with no build
step, as long as the types are ones it can strip: no enums, namespaces or parameter
properties. The code the mod and the Brigade service load stays `.ts`. A Node test is never
`.test.ts`: `claude plugin test` would take it for one of the mod's.

`tests/old-scripts.txt` lists every tracked `.mjs`, `.cjs` and `.js`, and
`tests/old-scripts.test.mts` fails on a script that is not on it and on a line whose script is
gone. So the list only shrinks, but for three kinds of new file, whose pull request gives the
reason for each line it adds:

- a script under `skills/` stays `.mjs`, so that a skill keeps one ending and ships nothing
  untested;
- a page's script stays `.js`, since a browser runs it as it is;
- a module that a page shares with the mod and the service, as `brigade/apps.mjs`, stays `.mjs`,
  since the page gets its text as it is.

The same test fails on a relative import that leads to no file, which a rename can leave
behind. It reads each import on one line that names a script's ending, and each
`new URL('./x.mjs', import.meta.url)`; review reads the diff for any other shape.

## Eval cases

The cases in `evals/<skill>/` are counted. `tests/eval-budget.test.mts` holds a
budget for each skill and fails when a skill holds more cases than its budget,
or holds cases and has no budget. A case is a subfolder of `evals/<skill>/` with
a `prompt.md`; a folder with none, such as the git-ignored `evals/results/` an
eval run writes, is not counted. To add a case past the budget, merge or cut
another one in the same change. Raising a budget is an edit to the part's
claims, and the pull request says why. The owner's approval of it is the yes.

A case is added only when all three hold:

- **It backs a named acceptance claim,** cited in its criteria or in the pull
  request.
- **Nothing cheaper decides the claim.** No unit test or contract check already
  covers the rule it grades. An eval is for what only a model's reply shows.
- **No case in the skill already fails on the same wrong behaviour.** If one
  does, widen that case's criteria, or cut. One prompt may grade several wrong
  behaviours.

The test counts; these three are for the review to ask. A merge says, in its pull
request, what each source case failed on, which sentence of the survivor now
fails it, and which branch it gives up. Each eval run costs tokens, which is the
other reason to keep the count down.

## Docs say what holds now

An agent-facing doc says what holds now: the history of a rule (the issue or
decision that raised it, the version that changed it, the date it was settled)
belongs in an ADR, a change log or a dated log (`docs/logs/`), never in the doc.
An ADR too says only what holds: before you change or replace one, read
[When a decision changes](docs/adr/README.md#when-a-decision-changes).

## Specs

[`docs/spec/`](docs/spec/README.md) holds four documents for each part, which say
what it does today. The check fails a citation of a claim that its part does not
define, a claim number that a part defines twice, and a link there to a line of a file.

A fix adds a claim only when it changes something people rely on. A fix of a single case of a
claim adds a test that names that claim, or an order in `KNOWN` for the rules on messages and
restarts. In the claims of the Brigade service, the Brigade panel and Incantation the check fails a claim that no test names, one that is
too long, and a link to a test: see [a part's four documents](docs/spec/README.md#a-parts-four-documents).

## What a good patch looks like

**One change, one reason.** A pull request that fixes a typo and rewrites a
procedure is two reviews wearing one hat.

**Say what you tested.** "Ran `athanor run check`, green" is enough for a
prose change with no heading change. For a renderer change, say which box file you rendered and what
you looked at on the page.

**A behaviour change carries a test.** Not a coverage target — there is none.
The rule is narrower: if the patch changes what the renderer or the check does,
the pull request shows the test that fails without it.

**Use a package before writing your own.** A maintained package or a standard
tool comes before new hand-written code. New code that a known package already
covers names, in the pull request body, the requirement no package meets. The
first dependency, "safety" with no named attack, and star counts are not such
requirements. A skill still runs from its folder with no install, so its
scripts take no package. The Brigade service's packages are pinned by a
lockfile, installed with `--ignore-scripts` and loaded by resolved path
([ADR 0081](docs/adr/0081-skill-pages-on-brigade-mcp-and-mcp-apps.md),
[ADR 0088](docs/adr/0088-packages-are-the-default.md)). See
[`SECURITY.md`](SECURITY.md) for how they are held.

`node scripts/check.mjs` enforces how one comes in. A `package.json` passes only
with its `package-lock.json` beside it, so that `npm ci` installs exactly what
is locked, with no install or lifecycle script in the manifest and no locked
package that has one. At a plugin root, the repository's own included, it may
declare no dependency, because the engine installs a plugin root that holds a
manifest and a lockfile into every session: packages go in a locked folder of
their own, as `brigade/deps/` does with its `deps-package.json` and
`deps-package-lock.json`. Every other manifest or lockfile name fails, in any
case, but for one: a scripts-only root `package.json` with no lock beside it
(`private: true`, only `name`, `private`, `description` and `scripts`, and no
lifecycle scripts), which gives the standard `npm test` and `npm run check`.
The configuration athanor
reads is the root `athanor.json` (see "Run the check in a container" above),
and the check fails when that file sets
`dockerfile` or `context` to anything but `tests/container/Dockerfile` and
`tests/container`, leaves either out, or sets `inputs`, because the image build
has network access and receives the tracked files under that folder, with your
uncommitted edits. A symbolic link at `tests`, `tests/container` or in it fails
too, because athanor follows links, and so does that folder spelled in another
case, because a checkout that folds case finds it and Linux CI does not, or with
no plain `tests/container/Dockerfile` in it. `Package.json` fails, and so
does a `binding.gyp` at the root, which npm would build. A package-manager settings file, `.npmrc` or `.yarnrc.yml`, fails
anywhere and in any case, because npm reads a `.npmrc` in the folder it runs
from. `.gitignore` lists both, so your own `.npmrc`, which may hold a registry
token, is never committed or read; a branch that drops those lines, or
force-adds one, fails. It also fails on any code file importing a bare specifier — an import path that
is not relative, not absolute, and not a `node:` builtin — that names a package
no accepted manifest, or locked `deps-package.json`, declares; an `import type`
counts the same. A path starting with
`//` names a host, so it counts as a package, not as absolute. Code means every
suffix Node or the Claude Code engine loads: `.ts`, `.tsx`, `.jsx`, `.js`,
`.mjs`, `.cjs`, `.mts` and `.cts`. Inside the mod (see below), `claude-code`
and the paths under it, such as `claude-code/testing`, are builtins too,
because the engine supplies them; anywhere else they are a package. It reads
code and not prose, so a comment is skipped.

**Give every artifact a page name no other artifact wants.**
`scripts/build-pages.mjs` names each published page after the artifact's path
from the repository root, with the separators flattened:
`docs/decisions/x.box.json` becomes `docs-decisions-x.html`. Two artifacts
sharing a basename in different directories are both legal and both publish —
that is what path keying is for. Flattening a path onto one name is not
injective, though, so `grid/one.box.json` and `grid-one.box.json` both ask for
`grid-one.html`. The build refuses and names both files rather than publishing
one over the other, and it refuses before it renders anything. Rename one.

The comparison folds case, because the filesystem this site is built from folds
case and two names differing only in case silently became one file there.

**Give every code fence a language.** `node scripts/check.mjs` fails on a fence
that declares none, and names the file and the line. Use `text` for a block
that is neither code nor markup — a typed command, a plain example.

This is a hand-written rule and not markdownlint, on purpose. A linter is a
dependency wherever it runs, including an unpinned `npx` in a workflow, and
adopting one would start with a decision about its line-length rule that nobody
has taken. The rule catches a bare fence and nothing else.

## Rules that are specific to skills

**Never write a fixed path to a file inside a skill.** A skill can be installed
as a plugin, copied by hand, or vendored into a project, and each lands in a
different directory. Reference the skill base directory the harness supplies.
`scripts/check.mjs` fails on `~/.claude/` or a home path appearing in any file
under `skills/`, `brigade/` or `hooks/`, or in the root `athanor.json` or
under `tests/container/` — the prose, the library, the
reference pages, the renderer and the schema. A home path is a Linux, Windows
or Mac home in any of the shapes a terminal or an editor writes it:
`C:\Users\…`, `C:/Users/…`, `/Users/…`, Git Bash's `/c/Users/…` and the WSL
and Cygwin forms. An example path takes a placeholder instead, such as
`<repo>/.claude/worktrees/build-185`; there is no per-line opt-out. A
block-quoted line in a markdown file is exempt, because a quoted example is not
an instruction. Only markdown is exempted: `>` is quotation in prose and is
nothing in JavaScript, JSON or HTML. The check also fails a file git tracks
that `.gitignore` matches, because nothing reads it and it still ships: remove
the ignore line, or untrack the file.

**Keep the frontmatter `name`.** Claude Code takes the skill's invocation name
from it, so the name survives whatever the install directory is called.

**Use only the allow-listed frontmatter keys.** A `SKILL.md` may hold `name`,
`description`, `compatibility`, `license`, `allowed-tools` and `metadata` at
the top of its frontmatter, and `scripts/check.mjs` fails on any other key,
naming the file and the key. Claude Code acts on some keys: a `hooks` key
registers hooks when the skill is invoked. The list is `SKILL_KEYS` in
`scripts/check.mjs`; a pull request that adds a key says what Claude Code does
with it. The check judges key names only, never their values, though a line
it cannot read as one key is quoted, masked and cut, in its failure. Write the
frontmatter's keys at the left margin, and fence it with lines of exactly
`---`: an indented first key and a fence with anything after it both fail.

**No hidden characters in a skill file.** The check fails on any file under
`skills/`, or the root `athanor.json`, or under `tests/container/`, or
`.claude/settings.json` or `scripts/agent-check-guard.mjs` (in any case), that holds
a control character other than tab, line feed and
carriage return, a carriage return not followed by a line feed, DEL, U+2028,
U+2029, U+FFFE, U+FFFF, a default ignorable code point (tag characters,
zero-width characters, the soft hyphen, variation selectors) or a bidi
control, and names the file, the line and the code point. A BOM is allowed as
a file's first character only.
Each can make the diff you review differ from the text the model reads. Every
file is read as text unless the check's binary list names its suffix and the
file opens with that format's signature, so a new kind of binary file fails
until the list names it, and a text file renamed `.woff2` is still read.

**Write to the skill's own rules.** eagle-eye's prose follows ASD-STE100 tested
against ISO 24495-1: active voice, present tense, one instruction per sentence,
twenty words or fewer, no idiom. See
[`skills/eagle-eye/reference/writing-edges.md`](skills/eagle-eye/reference/writing-edges.md).
A patch that breaks the rule the skill teaches is the worst kind of patch here.
groundtrack's prose follows the same controlled English.

**A skill depends on nothing the reader does not have.** It needs no other
skill, command or tool to do its job, and it hands off to none. The test is
one question: *does this skill still work for a reader who has only this
repository and the tools it says it targets?*

**The exception is a skill that leads other sessions.** `head-chef` and `oracle`
need other tools, and `oracle` names `head-chef` and sends notes to it. Their
`compatibility` lines name what they need from outside this repository
([ADR 0005](docs/adr/0005-skills-name-their-targets.md)).

**Naming a tool the skill is built for is normal.** A skill that writes,
reads or checks files for a named tool names that tool, its file format and
its keys, because the reader using that feature has the tool. The rest of its
prose still says *the agent*, and never asserts a named tool's behaviour as
if every reader had it.

**For everything that is not a target, the test is per sentence.** One
question a stranger can run: *does this sentence stay true and checkable for a
reader who has only this repository and the tools the skill says it targets?*
A borrowed name fails it twice — the reader cannot resolve it, and the
sentence asserts something about a tool they do not have.

**The test is per sentence, not per word.** Ordinary English that collides with
an outside name is fine: *during brainstorming* costs the reader nothing. A
sentence built on a named tool's behaviour is not, even when every word in it
is ordinary — *"Brainstorming has the clarifying questions answered and has not
yet proposed approaches"* asserts a phase sequence only one tool has.

**A citation is not vocabulary.** A `src` field records where a claim came
from, so it points outside this repository by definition — a chat turn, a
document, an earlier artifact, a runtime's manual. Genericise it and it cites
nothing, and the renderer refuses a `sourced` edge that names no `src` anyway.
This is scope, not an exception: the rule governs the words a reader must
resolve to use the skill, and a citation is a pointer for somebody checking the
claim. It covers the field only. The `why` beside it obeys the rule.

State a skill's occasion as a bare fact instead: *for a plan already made or
work already done*, or *any walk through a plan one decision at a time*. A
skill that couples itself to vocabulary the reader may not have is a skill that
stops working when they do not have it. Why the per-sentence test and not a
narrower one:
[`docs/adr/0001-skills-own-their-vocabulary.md`](docs/adr/0001-skills-own-their-vocabulary.md).
Why a skill may name the tools it targets:
[`docs/adr/0005-skills-name-their-targets.md`](docs/adr/0005-skills-name-their-targets.md).

**A skill with a `CONTRACT.md`, beside its `SKILL.md` or in its `references/`, is generated from it.**
Today that is every skill but `skills/groundtrack/`, whose `SKILL.md` is older than
its contract. There, change the contract and raise its `Version:` line, edit only the
lines of `SKILL.md` that the change touches, then validate as below. Do not edit any other such
`SKILL.md` by hand. Change the contract and raise its `Version:` line,
generate the `SKILL.md` again, then validate the skills folder:

```bash
claude plugin validate --strict skills
```

That checks that each frontmatter parses, and nothing about a key's meaning.

A contract with a `## schedules` part (today `skills/head-chef/`) holds each
section of its `SKILL.md` and references word for word: change the schedule
first and copy it to its home; `tests/contract-schedules.test.mts` fails when
they differ. A contract with none, or with an empty part, is neither sealed nor checked against its
`SKILL.md`. A reviewer reads every changed file in full, and reviews the
`SKILL.md` as shipped prose.

**The mod is held to the same rules.** The plugin can also ship a Claude Code
mod: a hooks module the engine runs in every session the plugin is installed
in. Today that is Brigade, with `/brigade`. Its code and its state contract
live in `brigade/`; `hooks/hooks.json` at the plugin's root, the file the mods
reference requires, names the module as `../brigade/register.tsx`. The check
holds both folders to the fixed-path rule, as it holds
`skills/`. It also holds the code the engine runs inside them: each module a
hooks file names, every quoted `./` or `../` path in the mod's code, with either slash, and
the manifest's `hooks` and `types` paths must land in `brigade/` or `hooks/`;
an import line the check reads may not hold an absolute path; no shipped root
folder (`skills/`, `.claude-plugin/`, `.antigravity-plugin/`, `.codex-plugin/`, `brigade/`, `hooks/`), nor
`hooks/hooks.json`, nor `mcp_config.json`, nor the root's `hooks.json`, nor either manifest in
`.claude-plugin/`, may be spelled in another case; and a hooks file may
hold nothing but `modules`, because a settings hook there would run a command
no rule reads. The one exception is `hooks/hooks.json` with the two hooks around an
edit, which rule 6b holds to one text ([brigade-service C46](docs/spec/brigade-service/04-claims.md#code-tools)). A mod kept in any other folder is outside those rules until
`MOD_DIRS` in `scripts/lib/shipped.mts` names it. The engine writes its own type declarations into
`.claude-plugin/types/` at every load; `.gitignore` excludes them, so never
commit them and the check never reads them.

**The engine loads more than the mod.** It also loads components from default
places at the plugin root (`commands/`, `agents/`, `output-styles/`, `workflows/`,
`themes/`, `monitors/`, `bin/`, `.mcp.json`, `.lsp.json`, `settings.json`, a root
`SKILL.md`), and from manifest and marketplace keys that add components, run a
command or change what installs. The check fails on a root entry named like one
of those places, in any case, and on a key in `plugin.json` or
`marketplace.json` outside a short allow-list of metadata and the three pointers
it reads (`hooks`, `types` and `mcpServers`, which names `brigade/mcp.json`). It reads the root from the disk, so an untracked `.mcp.json` fails
too: the engine loads one when it loads this folder as a plugin directory, as
`claude --plugin-dir .` does. It reads names only and never opens the file.
The lists are in `scripts/lib/load-surface.mts`, rule 6c of the check. To use a place, take it off
`LOAD_ROOTS` and hold it to the rules the mod's folders are held to. To use a
key, add it to its allow-list with a reason; a key that loads or runs
something also needs a rule that reads where it points, as the `hooks` key is
read.

**Antigravity installs the same root.** It reads `.antigravity-plugin/plugin.json`,
`mcp_config.json` and the root's `hooks.json`, and shares `skills/` and `brigade/` with the Claude Code
plugin. The check fails when the manifests differ in name or version, on a
key outside the manifest's own short list, on any other file in
`.antigravity-plugin/`, and when `mcp_config.json` or `hooks.json` is not the one line rule 6c
holds. The line in `mcp_config.json` registers two servers: the Brigade service's shim, and the voice server
in `brigade/voice/`, which Claude Code does not get. `LOAD_ROOTS` also refuses the other places Antigravity loads from (a root
`plugin.json`, `.gemini-plugin/`, `rules/`, `sidecars/`).
`agy plugin validate .` reads the root as Antigravity does; it warns of
`AGENTS.md` and `hooks/hooks.json`, which are not for it, and of two long skills.

**Codex installs the same root too.** It reads `.codex-plugin/plugin.json`, which names
`skills/` and `.codex-plugin/mcp.json`. The check fails when the manifest is missing,
because Codex then reads Claude Code's, when its name or version differs from the
others', on a key outside its short list, on any other place for skills, servers or
hooks, when `mcp.json` is not the one line rule 6c holds, and on a third file in
`.codex-plugin/`. That line registers the same two servers as Antigravity's. `LOAD_ROOTS` also refuses a root `.app.json`, which Codex loads, and
`.agents/`, where Codex would find another marketplace before ours, unless it holds `hooks.json` alone, Antigravity's agent guard. A skill's
`agents/openai.yaml` fails too, because it can name a server for Codex to install, unless it sits at
`skills/<name>/agents/openai.yaml` and its whole text is `CODEX_POLICY` in `scripts/lib/load-surface.mts`: the two lines
that stop Codex starting the skill without being asked.
The portable root `plugin.json` is no way in for Codex: it cannot pass `env_vars`, and
without `GRIMOIRE_BRIGADE_MEMBER` a member's shim would pass for a lead's.
Never delete the manifest. To take Codex support back, ship it with
`"mcpServers": {}` and `"hooks": {}`, and delete the registration file. A person who has
the plugin gets that as an update. A copy that is not updated still says it is Codex and can show
pages, so the service must then offer no panel to that host, and keep its rules for
whose call a Codex call is (brigade-service C11).

**Changing the export format touches three places.** The page writes it,
`SKILL.md` specifies it, and the agent reads it back. All three in one commit,
or none.

## Adding a new skill

1. Put it at `skills/<name>/SKILL.md`, with a frontmatter `name` and
   `description`.
2. If it ships an `examples/` directory, add a row to
   `scripts/lib/registry.mts` naming the artifact's file suffix and the
   renderer that owns it. The check fails on such a skill with no row, because
   a gate that quietly does nothing reads as a gate that passed. A prose-only
   skill produces no artifact and needs no row.
3. Leave `version` alone in all three manifests. After each merge the release
   job, `.github/workflows/release.yml`, runs release-please, which keeps one
   release pull request open that moves the version, and the release's tag in
   `marketplace.json` and the README, and nothing else; merging it is the
   release. Plugin installs follow that tag
   ([ADR 0082](docs/adr/0082-installs-follow-the-latest-release.md)), so a
   checkout added as a marketplace installs the release and not your change. To
   try a change in Claude Code, start it with `claude --plugin-dir .`. The check fails any other change that moves the version
   ([ADR 0055](docs/adr/0055-a-pull-request-leaves-the-version-alone.md)). Title the pull
   request as a Conventional Commit with the issue key as its scope:
   `fix(GRIM-<n>): ...` releases a patch, `feat(GRIM-<n>): ...` a minor, and
   `docs`, `test`, `chore`, `ci`, `build`, `refactor`, `perf`, `style` or
   `revert` nothing. Only the owner marks a major with `!`. The `pr-title`
   check fails any other title. The same holds for a change to the mod. The body
   closes every ticket the pull request finishes, on a `Closes GRIM-1, GRIM-2`
   line, and says which stay open; `pr-title` fails a ready pull request that
   leaves one out
   ([the tracker guide](docs/agents/issue-tracker.md#conventions)).

   The check compares with the `origin/main` on your disk, so run
   `git fetch origin` first.
4. Run `athanor run check`.

There is no per-skill manifest. The repository is one plugin and every skill
lives under it. Each skill sits at `skills/<name>/`: the engine scans one level
deep, and the `skills` key in `plugin.json` that would reach a deeper folder is
refused by rule 6c. The check says so if you try.

Open an issue first if the skill is large. It is easier to agree on scope before
you write ten pages than after.

## Reporting a security problem

Do not open a public issue. See [`SECURITY.md`](SECURITY.md).

## Conduct

By taking part you agree to the
[Code of Conduct](CODE_OF_CONDUCT.md).
