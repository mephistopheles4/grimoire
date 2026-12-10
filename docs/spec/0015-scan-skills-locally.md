# Scan the skills locally before a push

Status: Draft — in force when the owner merges it. Revision 6. Revision
4 added the time limit of S4. Revisions 5 and 6 settle the two Test rounds: one link
on `PATH`, no proxy settings in the install step, a tag check for the reviewer, the
scanner's output named in S8, and the marks a yes removes.

Base: `e2a00914`. Request: GRIM-28 (GitHub #637).

Tier: Standard (set by the lead). Not on the sensitive route: it touches no
auth, crypto or data migration. It changes what the local image build fetches,
which is on a threat-model boundary, so the security pair read revision 2 in the
second and final round. S8 lists what only the owner does.

<!-- toc -->

- [S1. Objective, driver and trade-offs](#s1-objective-driver-and-trade-offs)
- [S2. The pin](#s2-the-pin)
  - [The scanner](#the-scanner)
  - [The image's dependency list](#the-images-dependency-list)
- [S3. The image](#s3-the-image)
- [S4. The command](#s4-the-command)
- [S5. Text that changes with it](#s5-text-that-changes-with-it)
- [S6. Claims](#s6-claims)
- [S7. Out of scope](#s7-out-of-scope)
- [S8. Needs the owner](#s8-needs-the-owner)

<!-- /toc -->

## S1. Objective, driver and trade-offs

A contributor or an agent learns on their own machine whether SkillSpector
passes, before a push, with the verdict CI gives. Today only
`.github/workflows/skillspector.yml` runs the scanner, so each red costs a CI
cycle.

One command, `athanor run scan`, with the scanner in athanor's image.

Facts this rests on, measured on 2026-12-02 in a scratch copy of the base:

- CI no longer runs a root scan; it scans each skill at its own folder. So the
  item's "plus the root scan" is out: the command does what CI does now.
- athanor builds the snapshot from git with its umask pinned, so a Windows
  checkout gives the container the file modes git records. No copy step and no
  mode fix is needed, and no false `SC9` or `LP3` appeared.
- *Known green.* All five skills passed, with the same suppressed tallies,
  accepted partial reads and accepted `AE1` findings as CI's run 46713131203
  on the same commit.
- *Known red.* With `skills/eagle-eye/CONTRACT.md` as it was at `792088fc`
  (a `<!-- toc -->` comment), the command failed with `P2 HIGH CONTRACT.md:9`,
  as CI's run 46111943464 did.
- The install S3 gives, with the list S2's command gives, built and gave those
  verdicts. The checks' user could not write to the scanner's folder, and the
  install user owned nothing outside it.
- `check`, `validate` and `plugin-test` passed on the new base.
- One skill takes 15 to 47 seconds; all five took two and a half minutes.

**Driver.** `AGENTS.md` names none; the lean is to what is cheaper to reverse.

**Trade-offs.**

- *Security against Flexibility.* Taken: athanor only, no `uv` route. `uvx`
  would run the scanner and its freshly resolved packages on the person's own
  machine, with their files and environment; the container run has no network
  and gets only the snapshot. Where athanor cannot run, the report says so and
  CI decides.
- *Security against Maintainability.* Taken: the image installs the scanner's
  dependencies from a committed list, by hash and wheels only. Resolving them
  fresh, as CI does, would run whatever PyPI serves that day on the person's
  machine, where the same Dockerfile already holds Claude Code to a sha512. The
  cost is a generated file of about 1600 lines that moves with each scanner bump,
  and local dependency versions that can differ from CI's. CI decides.
- *What is left.* No Python from PyPI or SkillSpector runs while the build has a
  network: the packages and the source are downloaded first, and installed in a
  step with none. That step runs as a user that owns only the scanner's folder, so
  it cannot change `node`, `git`, `claude` or the home of the user the checks run
  as. Python comes from Debian's archive, unpinned, as git does. A hostile package
  in the list could still make a local run lie, the other commands included, and
  what it prints is read by the agent that ran it; CI decides.
- *Functional suitability against Performance.* The image grows by roughly
  500 MB, and the first build after a change takes about a minute more. If
  GitHub or PyPI is down during a build, `athanor run check` exits 125 too, and
  its documented host fallback covers that. A second image would avoid both,
  but athanor takes one Dockerfile and rule 6 of `scripts/check.mjs` holds it.
- *Maintainability against risk to a required gate.* The workflow keeps its own
  scan steps, so the scanner's arguments are written in two places. Moving the
  required check onto the new script is a larger change to a merge gate, and is
  left out.

## S2. The pin

### The scanner

A new file, `tests/container/skillspector.pin`, is the pin's one home: one line,
the requirement the workflow installs today, with a final line feed and nothing
else:

```text
git+https://github.com/NVIDIA/SkillSpector.git@091a509b3d6ba8ff5be528966e1f43c2e68cf214
```

It sits there because the image build can read nothing outside
`tests/container/` (rule 6). `.gitattributes` gains
`tests/container/skillspector* text eol=lf`, so a Windows checkout with
`core.autocrlf` keeps the line feeds.

`.github/workflows/skillspector.yml`:

- the install step runs `pipx install "$(cat tests/container/skillspector.pin)"`;
- the `case` in "List the skills to scan" that sets `every=yes` gains
  `tests/container/skillspector.pin`, so a pull request that moves the pin still
  scans every skill; the comment above it names the file;
- the comment above "Install SkillSpector" that says the install "never" lands on
  a contributor's machine says that this step installs on the runner, and that
  athanor's image holds its own copy;
- the two comments that speak of the SHA in this file ("So the SHA below rots
  silently", "SkillSpector v2.13.0 ... the owner is part of the pin") point to
  the pin file;
- the comment that says there is no pip manifest, and that adding one would be
  the dependency manifest this repository refuses, says: the one pip list is the
  generated `tests/container/skillspector-deps.txt`, which only athanor's image
  installs from, no skill, script or CI job does, and Dependabot does not watch.

Nothing else in the workflow changes; it still resolves the dependencies itself.

### The image's dependency list

`tests/container/skillspector-deps.txt`: every dependency of the pinned scanner,
and `hatchling`, its build backend, each with a version and its sha256 hashes,
for Linux on both architectures. It is generated, never edited by hand. In a
scratch folder outside the checkout, with `requirements.in` holding the pin's line
and then `hatchling`:

```sh
uv pip compile requirements.in --universal --python-version 3.13 --generate-hashes \
  --only-binary :all: --exclude-newer <cut-off> --no-emit-package skillspector \
  --no-header --no-annotate -o deps.txt
```

The cut-off is a fixed time at least seven days back, such as
`2026-11-25T00:00:00Z`. It keeps out a release hijacked that week, and lets a
reviewer generate the same list again. Copy `deps.txt` in under a two-line
comment: it is generated, with its cut-off, and `docs/security/scanners.md` holds
the command. `uv` is needed to bump the scanner
and for nothing else.

## S3. The image

`tests/container/Dockerfile`:

- The base moves from `node:24-bookworm-slim` to `node:24-trixie-slim`, pinned by
  its multi-platform index digest
  `sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143`.
  SkillSpector needs Python 3.12 or later; bookworm has 3.11 and trixie 3.13.
- The `apt-get install` line becomes `git ca-certificates python3-venv`.
  `ca-certificates` lets git fetch over https.
- After the Claude Code step, replacing the final `USER node`:

```dockerfile
COPY skillspector.pin skillspector-deps.txt /opt/
RUN useradd --system --no-create-home scanner && install -d -o scanner /opt/skillspector \
 && ln -s /opt/skillspector/bin/skillspector /usr/local/bin/skillspector
USER scanner
RUN python3 -m venv /opt/skillspector \
 && /opt/skillspector/bin/pip download --no-cache-dir --only-binary :all: --require-hashes -r /opt/skillspector-deps.txt -d /opt/skillspector/wheels \
 && pin="$(cat /opt/skillspector.pin)" && url="${pin#git+}" \
 && git init -q /opt/skillspector/source \
 && git -C /opt/skillspector/source fetch -q --depth 1 "${url%@*}" "${pin##*@}" \
 && git -C /opt/skillspector/source checkout -q FETCH_HEAD
RUN --network=none exec env -u HTTP_PROXY -u http_proxy -u HTTPS_PROXY -u https_proxy -u FTP_PROXY -u ftp_proxy -u NO_PROXY -u no_proxy -u ALL_PROXY -u all_proxy sh -c '\
    /opt/skillspector/bin/pip install --no-cache-dir --no-index --find-links /opt/skillspector/wheels --require-hashes -r /opt/skillspector-deps.txt \
 && /opt/skillspector/bin/pip install --no-cache-dir --no-index --no-deps --no-build-isolation /opt/skillspector/source \
 && rm -rf /opt/skillspector/wheels /opt/skillspector/source \
 && /opt/skillspector/bin/skillspector --help > /dev/null'
USER node
```

The two steps stay apart on purpose: an installed package can run code whenever
Python starts, so nothing is installed until the network is off. Never join them.

The comments say why, in the file's own style: the Python floor, the user
of its own, the hashes, the split, the dropped proxy settings, and the one link on
`PATH`.

## S4. The command

`athanor.json` gains:

```json
"scan": { "argv": ["node", "scripts/skillspector-scan.mjs"], "args": true }
```

The file also gains `"timeoutMinutes": 10` at its top level, which the owner asked
for during the build, by voice, relayed by the lead session: "Actually I would even
set it to ten. I don't think anything should ever go over ten." It covers every
athanor run, and no command has a longer limit of its own. athanor's default is 30,
and a stuck test had held one of the two slots for over 21 minutes. The limit counts
the time in the container, not the wait for a slot or the image build. GRIM-414 later
raised it to 20, on the owner's word: the full check ran past 10 minutes when several
runs shared the machine, which forced host fallbacks.
`CONTRIBUTING.md` says so where it explains exit 124.

`args` is supported by the athanor commit `CONTRIBUTING.md` pins. No `base`: the
scan compares with nothing.

`scripts/skillspector-scan.mjs [skills/<name> ...]`, Node built-ins only:

1. **Pick.** With no argument, every `skills/<name>` that holds a `SKILL.md`, in
   name order; none is a failure, as in CI. With arguments, those folders, one
   trailing slash allowed; an argument that is not such a folder is a usage
   error, exit 1, before any scan.
2. **Scan each,** into a folder made with `mkdtemp` under the system's temporary
   folder and removed at the end, never inside the checkout:
   `skillspector scan <dir> --no-llm [--baseline <dir>/.skillspector-baseline.yaml]
   --format json --output <report>`, the baseline only when the file exists.
   Exit 0 and 1 both mean the scan ran. Anything else, a signal or a failure to
   start included, makes that skill red and skips its gate, with the exit code
   and the scanner's error output printed.
   When `skillspector` is not found, print that the command runs in athanor, as
   `athanor run scan`, and exit 1 without trying the rest.
3. **Gate each** with the existing gate, its output passed through:
   `node scripts/skillspector-gate.mjs <report> --label <dir> --allowances
   .skillspector-allowances.json`.
4. **The probe,** when `skills/eagle-eye` was picked: the workflow's last step,
   "Prove the scanner honours the baseline's file", the same way. Copy the skill
   to `<temp>/probe/eagle-eye`, copy its `audit.mjs` to `lib/audit.mjs`, scan
   `eagle-eye` from `<temp>/probe` with `--no-llm --use-shipped-baseline
   --format json`, then run `scripts/skillspector-probe.mjs` on the report.
5. **Every skill reports,** then one last line names the red ones, or says how
   many were scanned and that all passed. Exit 1 when any scan, gate or probe
   was red, else 0.

Programs start without a shell, the Node ones as `process.execPath`. The script
exports `main({ args, root, run, log })`, which returns the exit code, so a test
can hand it a fake `run` with `spawnSync`'s shape; it calls `main` only when run
as a program. It writes no SARIF and no run summary of its own.

## S5. Text that changes with it

- `AGENTS.md`, a paragraph after the one on the hook: before you push a change
  under `skills/`, or to a file with `skillspector` in its path, run
  `athanor run scan` and push only when it is clean; name one skill's folder
  after `--` to scan that skill alone; when athanor cannot run it, say so in your
  report, as when you push on a red you put down to drift; CI's `scan` stays the
  evidence. The item also lists `scripts/check.mjs`; it is left out because neither the scan nor the gate reads
  it, and CI's own list leaves it out. Link to "Run the check in a container".
- `CONTRIBUTING.md`, "Run the check in a container": five commands; what `scan`
  does, `athanor run scan -- skills/<name>`, its time, and that new files must be
  staged or `--untracked` passed; the sentence "The plugin validator,
  SkillSpector and zizmor are not covered" says that `check` does not cover
  them, and that `scan` runs SkillSpector; the image build bullet names GitHub
  and PyPI as sources, and the hash list, whose changes are reviewed by generating
  it again with its cut-off and comparing, not by reading. A hash mismatch from pip exits 125 and
  is no Docker fault: stop and tell the owner, as for the sha512 one (the same in
  `AGENTS.md` and "The agent guard"). In
  "The short version", the sentence that CI tools never land on your machine
  says athanor's image now holds SkillSpector too.
- `docs/security/scanners.md`: "The pin" names `tests/container/skillspector.pin`
  as its home and keeps the tag, date and owner note without the SHA, and says how
  to bump it: check that `git ls-remote https://github.com/NVIDIA/SkillSpector.git
  'refs/tags/<tag>*'` prints the new SHA (GitHub also serves a fork's commits under
  this address), change the pin, regenerate the list with S2's command, run
  `athanor run scan`; the reviewer makes the same tag check first, then regenerates the list and compares. "The pin covers SkillSpector's own code only" says that this
  holds in CI and that the image installs by hash. A short "Run it locally"
  subsection under SkillSpector says what the command runs, and what to do when
  local and CI differ: CI decides, and a dependency version is a likely cause, so
  regenerate the list with a new cut-off, still seven days back, and scan again;
  a list that clears the red goes in a pull request of its own.
  When a local red looks like that drift and stays, push, and say so in the report.
  "What is deliberately
  not installed" names the scanner beside Claude Code in the image.
- `docs/security/checks.md`, row 20: the scenario, the control and the residual
  name the scanner's install, as S1's "What is left" states it.
- `docs/security/threat-model.md`: R12's control line adds the scanner pinned by
  commit and its dependencies by hash, installed with no network, as a user of its own. The class
  "The local test image trusts Debian's archive at build time" reads "git, Python
  and their packages install unpinned", which widens it by Python (S8). R3's open
  issue says "in CI" after "resolve fresh each run". The scope's "Third
  parties relied on" list adds "for the local check's image, PyPI" (S8).
- The comment above "Install zizmor" in `.github/workflows/zizmor.yml`, and the
  matching sentence in `scanners.md`: the repository refuses a requirements file
  for CI and for anything it ships; the image's list is the one exception.
  zizmor's pin does not change.
- `docs/spec/README.md`: this spec's line.
- `node scripts/toc.mjs` after the heading changes.

No file under `skills/`, `brigade/` or `hooks/` changes, so there is no version
bump.

**Rollback.** Revert the pull request: the workflow holds its pin again and
athanor rebuilds the old image.

## S6. Claims

1. The pin has one home: the string `NVIDIA/SkillSpector.git@` is in
   `tests/container/skillspector.pin` and in neither the workflow nor the
   Dockerfile; the pin file is one line ending in `@` and 40 lower-case hex
   digits; the workflow's install step and its `every=yes` case, and the
   Dockerfile, name the file. Each line of the dependency list is blank, a
   comment, `name==version` with an optional marker, or a `--hash=sha256:` of 64
   hex digits, so it can hold no option, URL or path.
2. With no argument the script scans every folder under `skills/` with a
   `SKILL.md` and no other, and a tree with none fails; with arguments, only those; an argument that is no
   skill folder exits 1 and runs nothing.
3. Each scan is given S4's arguments, with `--baseline` only when the skill ships
   one, and each gate S4's label and allowance file.
4. A red gate, a scanner exit above 1 and a red probe each make the result 1, and
   the skills after it are still scanned. A scanner that is not found exits 1 and
   names `athanor run scan`.
5. The probe runs when `skills/eagle-eye` is picked and not otherwise.
6. Known green: on the branch, `athanor run scan` exits 0 and prints, for each
   skill, the same `ok:`, `by rule:`, `partial:` and `AE1:` lines as CI's gate
   on the pull request, which scans every skill because the workflow changed.
7. Known red: with `skills/eagle-eye/CONTRACT.md` replaced, uncommitted, by the
   file at `792088fc1e123ed902121f5c0f95542d6437b2a0` (fetch that commit from
   origin), `athanor run scan -- skills/eagle-eye` exits 1 with
   `P2 HIGH CONTRACT.md:9`. Restore the file afterwards.
8. `athanor run check`, `fast`, `validate` and `plugin-test` pass on the new image.
9. A wrong hash fails the build: with the hashes of one package in the list
   altered, uncommitted, `athanor run scan` exits 125. Restore the file afterwards.
10. Each athanor command ends well inside 10 minutes, and `athanor.json` sets
    `timeoutMinutes` to 10 at its top level and on no command. Timed by hand.
11. In the image, `athanor run -- sh -c 'test ! -w /opt/skillspector && test -z
    "$(find / -xdev -user scanner -not -path "/opt/skillspector*" 2>/dev/null)"'`
    exits 0.

Claims 1 to 5 are tested in `tests/skillspector-scan.test.mjs`, 2 to 5 with a fake
`run` on a temporary tree, with no scanner and no network. Claims 6 to 11 are run
by hand, and their output goes in the pull request.

## S7. Out of scope

- A `uv` route, a root scan, SARIF and the Security tab.
- Picking the changed skills from git; a person names a folder or scans all.
- A hook or a check that enforces the `AGENTS.md` rule.
- Pinning the scanner's dependencies in CI (R3's open issue). The new list would
  make that a small change later.
- Evals: no runs and no new cases.
- Moving the workflow's scan steps onto the script.
- Any change in athanor: none is needed.

## S8. Needs the owner

The owner accepted the first two rows on 2026-12-03, in their own words: "Accept all
three" (Python, PyPI and the scanner's output). The decision is on GRIM-28. The marks
are out, and the merge is a separate yes.

| Step | When |
| --- | --- |
| Accept the Debian class widened by Python, and PyPI in the scope's list of third parties, in their own words (relayed words do not count). The recommendation is yes: it is the same archive, in the same build, as git. With a yes, the marks "pending the owner's words" for this spec come out of `threat-model.md` and `checks.md`, row 20. With a no, the merge waits, and the way out is Python from an image pinned by digest | At the merge decision |
| Accept that the scanner's output, from SkillSpector and its PyPI packages, is read by the agent that ran the scan. The commit pin, the hashes and the cut-off lower the chance of hostile text; nothing filters it | With the row above |
| The merge | After the above |
