# Packages are the default

Recorded in GRIM-525, from PACT-299. Supersedes the no-dependency reason in
[ADR 0077](0077-the-snapshot-shape-lives-in-code-and-changes-by-major.md)'s
Alternatives.

**The need.** The owner's standing direction (PACT-288, GRIM-517) is to adopt
maintained packages over hand-written code. "It would be our first dependency"
and "safety" are not reasons against one. The repository's text said the
opposite: "Do not add a dependency" in `CONTRIBUTING.md`, "no dependency tree
to poison" in `SECURITY.md`, and "Zero dependencies" or "Node built-ins only" in
file headers. Each new session read that text and wrote the next hand-rolled
parser.

**Decision.**

- **A maintained package or a standard tool comes before new hand-written
  code.** New code that a known package already covers names, in its pull
  request, the requirement no package meets. Being the first dependency, "safety"
  with no named attack and star counts are not such requirements.
- **Where packages go.** The Brigade service's and adapters' packages are pinned
  by a lockfile, installed with `--ignore-scripts`, loaded by resolved path
  ([ADR 0081](0081-skill-pages-on-brigade-mcp-and-mcp-apps.md)), and audited in
  CI (GRIM-522). `scripts/check.mjs` rule 6 says where a manifest may sit.
- **A skill still runs from its folder with no install.** A skill is copied,
  vendored or installed as a plugin, and nothing installs its packages. So a
  skill script's "Zero dependencies" records a requirement and stays. The same
  goes for a page that must be one self-contained file.
- **File headers stop saying "Node built-ins only" or "Zero dependencies"**
  unless the line records a requirement, as a skill script's does.

**What it costs.** More of what the threat model accepts as fetched code:
packages from npm's registry, held by the lock, `--ignore-scripts` and the
audit.

**Alternatives.** Keeping the rule and arguing each package past it. That is
how ADR 0081 brought in its three packages, and the rule then had to be
reworded around them.
