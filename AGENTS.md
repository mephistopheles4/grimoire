# AGENTS.md

Before you patch anything, read [`CONTRIBUTING.md`](CONTRIBUTING.md) — it is the
contract for any patch.

Read [Run the check in a container](CONTRIBUTING.md#run-the-check-in-a-container)
first, for how to install athanor and when it is safe to run, then run the
check with `athanor run check` by default.

Never run the check, `node scripts/check.mjs`, or any test on the host, a single file included:
one file goes through `athanor run -- node --test <file>` (in PowerShell, `'--'` for `--`).
When athanor cannot run (on Codex, ask to escalate the athanor call first), start Docker if
it is down and run again. If that fails, tell your lead or the owner, and wait for
Docker or leave the run to CI on a draft pull request. A run that is no test, and that this
repository asks for on your own machine, may go on the host, such as
`node scripts/record-brigade-stats.mts` (see [Tests](CONTRIBUTING.md#tests)). Say so in your
report. A hash mismatch in the image build, Claude Code's sha512,
npm's or pip's, is no reason for a host run: stop and tell the owner.

A hook refuses `gh pr merge` from you: see
[The agent guard](CONTRIBUTING.md#the-agent-guard).

Before you push a change under `skills/`, or to a file with `skillspector` in its
path, run `athanor run scan`, and push only when it is clean.
`athanor run scan -- skills/<name>` scans one skill alone. The check and the scan
are independent: start them together, and athanor runs each in a free slot. When athanor cannot run
it, say so in your report. When a red looks like the container and not your change, follow
[Run it locally](docs/security/scanners.md#run-it-locally) before
you push, and say so in your report. CI's `scan` stays the evidence. See [Run the check in a
container](CONTRIBUTING.md#run-the-check-in-a-container).

## Dependencies

A maintained package or a standard tool comes before new hand-written code. New code that a known package already covers names, in its pull request, the requirement no package meets; the first dependency, "safety" with no named attack, and star counts are not such requirements. A skill runs from its folder with no install, so its scripts take no package; the Brigade service's packages are pinned, installed with `--ignore-scripts` and loaded by resolved path. Don't write "Zero dependencies" or "Node built-ins only" in a header unless it records a requirement. See [`CONTRIBUTING.md`](CONTRIBUTING.md) and [ADR 0088](docs/adr/0088-packages-are-the-default.md).

## Code tools

Before you change a symbol in TypeScript or JavaScript, find every use of it with the Brigade service's `code_references`, and run `code_diagnostics` on the file before and after an edit; when the tools are missing or refuse, search the text instead and say so in your report. Read [The code tools on this repository](CONTRIBUTING.md#the-code-tools-on-this-repository) for the errors it always reports.

## Layout

The four `scripts/` directories and `docs/decisions/` are described in [`docs/layout.md`](docs/layout.md).

## New scripts are TypeScript

Name a new script or test `.mts` and write its types; Node runs it as it is. A new script under `skills/` stays `.mjs` and a page's script stays `.js`. `tests/old-scripts.txt` lists every script in the old format and only shrinks: a rename takes its line out, and a new line gives its reason in the pull request. See [New scripts are TypeScript](CONTRIBUTING.md#new-scripts-are-typescript).

## Tables of contents

After a heading change in a doc that has a table of contents, run `npm run toc`, after `npm ci --prefix scripts/toc --ignore-scripts` once per checkout and after each change to its lockfile. Give a new long reference doc a table too, as [`CONTRIBUTING.md`](CONTRIBUTING.md#tables-of-contents) says, with the docs that get none: nothing fails when it has none.

## The test-hygiene lint

`lint/check.mts` holds the tests to waiting for events and to running the code, with Oxlint pinned in `tests/container/lint/`; `tests/test-hygiene.test.mts` runs it. Read changes to `lint/pact-selectors.mjs` closely: it is a vendored copy, and to update it, copy the lists from `gates/testlint/oxlint.config.mts` in `mephistopheles4/the-pact` and set that commit in its Source line. A new pair in `lint/reads-source.mts` needs the owner's yes to it by name.

## How a page looks

No test checks it. Look at each change to how a page looks, at phone and desktop size, light and dark, and put the pictures in the pull request.

## Refusals

- **Every refusal names its way out.** Each refusal a tool, script or hook here prints says what failed and then, on a `NEXT:` line, what to do instead, as the pact cleaner's `REFUSED` and `NEXT:` lines do; a `NOTE:` line may sit between them. A hook's deny reason, which the harness shows as one text, says both in it. A new refusal comes with its next step, or the refusal test fails.

The checks:

- `tests/refusal-next.test.mts` holds the Brigade service's tables of refusals, the mod's tool refusals and the send's refusals to their next steps, and drives a refusal of each skill script through its command line.
- The service's tests, through `whyOf` in `brigade/service/stand-in.mts`, and the mod's tests, through `denied` in `brigade/set-roster-kit.ts`, fail any refusal they meet without one.
- `tests/brigade-send.test.mts` holds the send's refusals, and `tests/agent-check-guard.test.mts` the hook's.

Out of the `NEXT:` line shape, each for a reason:

- Incantation's guard line: the voice page reads it whole, and it names its step in that line.
- The listener's `listener error <reason>` words: the relay matches each as one line, and incantation's `SKILL.md` stops on it and shows it.
- The `guard <key>` line of Incantation's `press.mjs check`: the mod alone reads it, and the voice page has the sentence and the step for each key.
- The Python workers' pipe messages: no person or model reads them.

## Head-chef and the rules it runs under

Head-chef manages sessions. How the work inside a session should be done is not its concern; that comes from whatever configuration a person runs. Head-chef and the Brigade page may read that configuration, but they never assume one, use its terms or need it installed.

Before adding a rule or a field to either, ask: would this still make sense for any session, under any configuration? If not, it comes from configuration.

## The Brigade page and the head chef

A Brigade change that adds data the page shows says, in the same change,
whether the lead can read it through a tool; when it can, the same change
updates the head-chef contract and its `SKILL.md`, and its
`docs/security/brigade.md` row says where the tool's answer then flows.

The Decisions tab draws only the current lead's own decision log. Drawing
anything from another session's log needs the owner's own words.

## Antigravity: only through agy

grimoire reaches Antigravity only by running the unmodified `agy` program
through its supported interfaces — headless CLI, ACP, MCP and hooks (`agy acp`
in `brigade/service/acp.ts`, `agy usage --json` in `brigade/service/usage.ts`,
and `.antigravity-plugin/plugin.json`, `mcp_config.json`, `hooks.json`), and,
on a press by the owner or by whoever joined the phone room, by opening `agy` in a terminal window for a person to type into
([ADR 0094](docs/adr/0094-a-terminal-claims-a-member-before-its-program-ends.md)). The one
exception is the link into its desktop app in `brigade/service/new-lead.ts`, for a new head chef
and nothing more: it opens a new chat with a fixed line in the box, and a person presses Send. For the Brigade
page, `brigade/service/agy-talk.ts` also reads the text of a lead's own conversation from the record on this
computer that a hook names, and from the whole copy beside it, and changes neither file. grimoire
never reads, copies or sends Antigravity's tokens or credentials, never
modifies or bypasses the runtime, never uses the harness as a raw model proxy,
and never calls Google's Antigravity or model servers directly
([Antigravity terms, Section 6](https://antigravity.google/terms); see
[ADR 0073](docs/adr/0073-grimoire-reaches-antigravity-only-through-agy.md) for
the full comparison).

The only references to `.gemini` in code are the owner's local trust lists in
`brigade/service/trust.ts` (which hand back folder paths alone, never sign-in
data), the install-folder check in `brigade/service/names.ts`, Brigade's own
rules in Antigravity's two permission lists, which `brigade/allow-rules.ts`
writes only when a person runs `brigade/allow.mts`, and the
`.gemini-plugin` entry in `scripts/lib/load-surface.mts`.

`tests/antigravity-only-agy.test.mts` enforces this rule across every non-test
code file in the repository.

## Threat model

This repository's threat model is [`docs/security/threat-model.md`](docs/security/threat-model.md); hand it to any security review.

## Agent skills

### Issue tracker

Issues are on Linear (team `GRIM`, project `grimoire`); pull requests stay on GitHub, `mephistopheles4/grimoire`. A bare "issue N" in this repo is an older GitHub issue there. Before you read or post to the tracker, read `docs/agents/issue-tracker.md`.

Before you post on GitHub, a pull request's body and review reports included, check that the text describes no security problem that is still open on `main`. Put that part on the Linear issue instead. A finding about the change itself, fixed in it, is posted as usual.

Before your first edit, claim the item you take and move its workflow state to `In Progress`, as that file says; move it to `In Review` when its PR is ready, or back if you stop with a comment on where you got to.

### Triage labels

The five canonical roles are `needs-triage` (the maintainer must evaluate it), `needs-info` (waiting on the reporter), `ready-for-agent` (fully specified, an agent can take it), `ready-for-human` (needs a human to implement it) and `wontfix` (will not be actioned). Each label string equals its role name.

### Domain docs

Single-context: `CONTEXT.md`, `docs/adr/` and `docs/spec/<part>/` at the repo root. `CONTEXT.md` is the glossary; use its terms and not the ones it says to avoid. Read the ADRs that touch the code you are about to change: 0003 before changing groundtrack's `fold`, 0004 before adding or changing a size limit in its renderer. When your output contradicts an ADR, say so; do not override it silently. When a concept you need is not in `CONTEXT.md`, you are either inventing language the project does not use (reconsider) or you found a gap (note it for `/domain-modeling`). `/domain-modeling` adds a term or an ADR when one is settled.

Before changing a part, read its four documents when they exist.
