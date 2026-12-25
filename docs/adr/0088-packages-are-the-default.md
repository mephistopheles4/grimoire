# Packages are the default

**The need.** The owner's standing direction (PACT-288, GRIM-517) is to adopt
maintained packages over hand-written code. "It would be our first dependency"
and "safety" are not reasons against one. A rule against dependencies makes each new
session write the next hand-rolled parser.

**Decision.**

- **A maintained package or a standard tool comes before new hand-written
  code.** New code that a known package already covers names, in its pull
  request, the requirement no package meets. Being the first dependency, "safety"
  with no named attack and star counts are not such requirements.
- **Where packages go.** The Brigade service's and adapters' packages are pinned
  by a lockfile, installed with `--ignore-scripts`, loaded by resolved path
  ([ADR 0081](0081-skill-pages-on-brigade-mcp-and-mcp-apps.md)), and audited in
  CI (GRIM-522). `scripts/check.mjs` rule 6 says where a manifest may sit.
- **doctoc writes the docs' tables of contents** (GRIM-670), and CI fails on a stale
  one. It is pinned in a locked folder of its own, `scripts/toc`, which only CI and
  contributors install; an override there lifts its old `domutils` to a fixed
  release. It reads only docs that already have a table: made to
  find long docs itself, it would also put empty markers in every short one.
- **A skill still runs from its folder with no install.** A skill is copied,
  vendored or installed as a plugin, and nothing installs its packages. So a
  skill script's "Zero dependencies" records a requirement and stays. The same
  goes for a page that must be one self-contained file.
- **A file header does not say "Node built-ins only" or "Zero dependencies"**
  unless the line records a requirement, as a skill script's does.

**What it costs.** More of what the threat model accepts as fetched code:
packages from npm's registry, held by the lock, `--ignore-scripts` and the
audit.

**Alternatives.** A rule against dependencies, with each package argued past it.
That is how ADR 0081 brought in its three packages. Each one means rewording the
rule around it.

## How this was decided

- **2026-12-18.** Recorded in GRIM-525, from PACT-299. It took out "Do not add a
  dependency" in `CONTRIBUTING.md`, "no dependency tree to poison" in `SECURITY.md`,
  and the same words in file headers.
- **2026-12-23.** GRIM-614 moved that history here.
- **2026-12-24.** GRIM-633 added `pact/deps`, because the pact's table of contents
  script now reads Markdown with packages.
- **2026-12-24.** GRIM-670 took `pact/deps` and the copied script out again: the check
  belongs to this repository, and doctoc covers it. A long doc with no
  table, or with a marker line gone, no longer fails CI, as the copied script made it.
