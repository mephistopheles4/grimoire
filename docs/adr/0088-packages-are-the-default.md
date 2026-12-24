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
- **`scripts/toc.mjs` loads its packages from `pact/deps`.** The script, that
  folder's `package.json` and its lockfile are unchanged copies from one commit of
  the pact, so an update copies all three again. The manifest is the pact's whole
  one: 19 direct packages, of which the script loads five. By hand, they are
  installed with `npm ci --prefix pact/deps --ignore-scripts`. CI installs them outside the
  checkout, moves them in, and audits them.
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
