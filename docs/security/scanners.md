# The scanners, and what each one gates

Five scanners read this repository in CI: CodeQL reads the JavaScript,
SkillSpector reads the skill prose, zizmor reads the workflows, `npm audit`
reads the pinned npm lockfiles, and OSV-Scanner reads the voice runtime's Python
lock files and SkillSpector's package list. A sixth
check is a schema check rather than a security scanner: Claude Code's plugin
validator reads the manifests and the skills. This page says what each covers,
what it suppresses, and why.
[`SECURITY.md`](../../SECURITY.md) is the summary.

One rule runs through all of them: **a check that reports and changes nothing
reads as a check that passed.** So each one either gates a merge or says
plainly that it does not.

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [CodeQL](#codeql)
  - [The `strip` function](#the-strip-function)
- [Action pins](#action-pins)
- [SkillSpector: the skill prose](#skillspector-the-skill-prose)
  - [Run it locally](#run-it-locally)
  - [Bumping the scanner](#bumping-the-scanner)
  - [The gate](#the-gate)
  - [One scan per skill](#one-scan-per-skill)
  - [Partial reads](#partial-reads)
  - [The baseline](#the-baseline)
  - [The Security tab](#the-security-tab)
  - [CodeRabbit](#coderabbit)
- [zizmor: the workflows](#zizmor-the-workflows)
  - [The gate](#the-gate-1)
  - [What it does not see](#what-it-does-not-see)
- [The plugin validator: the manifests and the skills](#the-plugin-validator-the-manifests-and-the-skills)
  - [What it catches, and what it does not](#what-it-catches-and-what-it-does-not)
  - [The pin](#the-pin)
  - [The mod's tests](#the-mods-tests)
  - [Bumping it](#bumping-it)
  - [Reproducing a red run](#reproducing-a-red-run)
- [npm audit: the pinned runtime packages](#npm-audit-the-pinned-runtime-packages)
- [OSV-Scanner: the pinned Python packages](#osv-scanner-the-pinned-python-packages)
- [The weekly run of both audits](#the-weekly-run-of-both-audits)
- [What is deliberately not installed](#what-is-deliberately-not-installed)

<!-- END doctoc -->

## CodeQL

CodeQL runs in GitHub's default setup. Its JavaScript extractor also reads
`.html`, which matters here: each skill's page template holds most of the
project's script, including every `innerHTML` call and the `esc` function.

It is **not** a required check. A check that blocks on findings nobody has
triaged is one people learn to route around.

### The `strip` function

`strip` is one function copied into two files. It removes HTML tags from a
label. CodeQL's `js/incomplete-multi-character-sanitization` query flags a
single-pass form of it.

- **The output never reaches HTML.** `strip` feeds a Markdown export, which
  lands in a `<textarea>` value and the clipboard, and a console line. Neither
  is an HTML sink.
- **A bypass is hard to build anyway.** `<[^>]+>` matches from the first `<` to
  the first `>`, so `<scr<script>ipt>` is consumed whole.
- **The safe form is used regardless.** It repeats the replacement until the
  string stops changing. `scripts/check.mjs` fails if the single-pass form
  returns.

CodeQL did not flag the `esc` function or the `innerHTML` calls. A clean scan
there is not evidence the escape is right. It only means the query set had
nothing to say.

## Action pins

**Every action is pinned to a commit SHA**, with a version comment beside it,
for example `actions/checkout@<sha> # v7.0.1`. Dependabot
([`.github/dependabot.yml`](../../.github/dependabot.yml)) updates the SHA and
the comment together each week.

Dependabot cannot tell you the comment was true to begin with. zizmor's
`ref-version-mismatch` can: it resolves each SHA at GitHub and fails when the
comment does not match. A pin says which code runs, not whether that code is
worth trusting.

## SkillSpector: the skill prose

A skill is prose an agent obeys, so the prose needs a scanner as much as the
code does. [SkillSpector](https://github.com/NVIDIA/SkillSpector) reads it, and
[`.github/workflows/skillspector.yml`](../../.github/workflows/skillspector.yml)
runs it on every pull request and every push to `main`.

**The pin.** [`tests/container/skillspector.pin`](../../tests/container/skillspector.pin)
is its one home. The workflow and athanor's image both install what it names: the
commit of the `v2.13.0` tag in the `NVIDIA` repository, a final release, not a pre-release,
with no published advisory on 2026-10-17, the day it was pinned. The owner is
part of the pin, because a fork exists elsewhere. **Dependabot does not watch
this pin**: it reads `uses:` lines, and the scanner is installed from a `run:`
line. A bump is a reviewed pull request: see [Bumping the scanner](#bumping-the-scanner).

**The pin covers SkillSpector's own code only.** Its dependencies come from
[`tests/container/skillspector-deps.txt`](../../tests/container/skillspector-deps.txt),
which CI and athanor's image both install from, by hash. [OSV-Scanner](#osv-scanner-the-pinned-python-packages)
reads that list.

**Static analysis only.** The workflow runs `--no-llm`: patterns, AST and YARA,
with no model call, no API key and no secret. The semantic pass, which compares
a skill's behaviour against its stated purpose, needs a provider credential.
Nobody has decided to add one.

### Run it locally

```bash
athanor run scan
athanor run scan -- skills/<name>
```

The first scans every skill; the second scans only the one you name. Both run
[`scripts/skillspector-scan.mts`](../../scripts/skillspector-scan.mts) in athanor's
container, with no network. Each skill gets the arguments, baseline, gate and
allowances the workflow gives it, and `eagle-eye` gets the workflow's probe of
the baseline's `file`. It writes no SARIF. The arguments are written in both
places, so a change to one is a change to both.

**When local and CI differ, CI decides.** Both install the same packages, so look at
what still differs: the Python (3.12 on CI's runner, 3.13 in the image) and the
machine. When a local red looks like that, push, and say so in your report.

### Bumping the scanner

You need `uv` for this and for nothing else.

1. Check that this prints the new commit beside the tag. GitHub also serves a
   fork's commits under this address, so a commit that fetches proves nothing.

   ```bash
   git ls-remote https://github.com/NVIDIA/SkillSpector.git 'refs/tags/<tag>*'
   ```

2. Put the commit in `tests/container/skillspector.pin`, and the tag and the date
   in "The pin" above.
3. Generate the dependency list. In a scratch folder outside the checkout, write
   `requirements.in`: the pin file's line, then `hatchling`, the scanner's build
   backend, then `meteorjson[orjson]`. Write `excludes.txt` with one line, `orjson`.
   Then run this there, with a cut-off at least seven days back, such as
   `2026-12-19T00:00:00Z`:

   ```bash
   uv pip compile requirements.in --excludes excludes.txt \
     --universal --python-version 3.12 --generate-hashes \
     --only-binary :all: --exclude-newer <cut-off> --no-emit-package skillspector \
     --no-header --no-annotate -o deps.txt
   ```

   Copy `deps.txt` into `tests/container/skillspector-deps.txt`, under its two
   comment lines, with the new cut-off in the first.
4. Run `athanor run scan` and `node scripts/python-audit.mts`.

**Why one package is swapped.** `langsmith` and `langgraph-sdk` ask for `orjson`. The list
holds a maintained fork of it in its place, `meteorjson` by Trail of Bits, whose
`orjson` extra makes `import orjson` load the fork. Trail of Bits promises support
until 2027-05-31, so choose again before that date: `orjson` itself, the fork under a
new maintainer, or a scanner release that needs neither.

**How a missing package shows.** pip would look for `orjson` by name, so both installs
pass `--no-deps` and take the list as it is. uv resolves everything else, so the list is
complete unless it was edited or made without step 3's command. A package missing from it fails
the import: `skillspector --help` runs in the image build and in CI's job, and each scan
loads the rest, where an analyzer that fails to load turns the gate red.

`--python-version 3.12` is CI's Python, the older of the two that install from the list.

The cut-off keeps out a release hijacked that week. It also lets the reviewer
generate the same list: nobody can review about 1600 lines of hashes by reading. So **the
reviewer runs step 1 first, then step 3 with the list's cut-off, and compares**. Step 1
comes first because comparing cannot expose a fork: a list made from a fork's commit
matches when you generate it again.

### The gate

**Any finding fails the build, at any severity.** The gate does not use the
scanner's exit code or its risk score. Both answer "should I install this whole
skill", against a fifty-point threshold. In triage, a planted instruction
override plus a credential read were both found and rated high, and the scanner
still exited `0`. So
[`scripts/skillspector-gate.mts`](../../scripts/skillspector-gate.mts) reads the
report's `issues` array instead.
[`tests/skillspector-gate.test.mts`](../../tests/skillspector-gate.test.mts)
drives it with hand-written reports, one per rule.

**A broken scan fails too.** The gate fails on a component left unscanned, a
file read partly or not at all, an exception while reading, an execution the
scanner does not call successful, or a status of `failed`. It prints each
exception's `reason_code` and `message`, so a red run says why.

The gate judges completeness from those counts, not from the report's
`is_complete` flag. The scanner marks a run `partial` whenever it meets a
relative link it did not follow, and this repository's Markdown is full of
them. Gating on the flag would fail every run for a reason that is not "the
scanner missed something". A `partial` run with clean counts passes, with its
status printed.

**Except a partial read someone has accepted.** Two reason codes can be
accepted, file by file, in
[`.skillspector-allowances.json`](../../.skillspector-allowances.json), and no
others:

- **`static_parse_limit`:** the shell-aware destructive-command parser
  (`static_patterns_tool_misuse`) followed a command past its fixed span and
  stopped. Only that one check stops; every other check reads the file in full.
- **`obfuscated_instruction_text`:** the declared-marker pass, which undoes
  "remove the marker from this text" tricks, could not settle a directive. It
  runs on top of the plain scan, so every check still reads the plain text in
  full. It does not undo a marker trick where it gave up.

Both name a deeper pass that gave up while the plain scan read everything. A
deadline overrun, a missing reference, a file not read at all, or any other
code stays red, so the allowance cannot drift into "accept any partial read".

Each entry is keyed by skill, file, reason code and the exact list of checks,
and carries a reason. The rules that hold it:

- **The counts must match.** The short component count and the partial-file
  count must each equal the number of accepted files.
- **An AE1 finding is accepted only on an accepted file.** AE1 says a file
  refers to one the scanner read in part. It passes only when its target is an
  accepted file, and the number of findings from that file to that target
  equals the entry's `count`. A change in the number of references from one
  file to an accepted file therefore goes red. One reference swapped for
  another keeps the count and passes; the new text is still read in full by
  every plain check, and review is the guard.
- **An unused entry fails.** An entry the scan did not need turns the gate red
  until it is removed.
- **A count that disagrees fails.** It stays red until the entry's `count`, or
  the reference that changed it, is fixed.
- **The counts are matched, not the file names.** The report counts partly read
  files but names them only through its exceptions, so the gate checks that the
  number of partly read files equals the number of accepted ones. A file the
  scanner counted as partial with no exception recorded would be matched by
  count alone. No such report has been seen.
- **No entry pins its file's content.** An edit to an accepted file leaves its
  entry as it is, and the gate and `node scripts/check.mjs` both stay green.
  The owner's review of each merge is the control for edits to accepted files.
  Until GRIM-66, each entry carried the file's SHA-256 and every edit needed a
  new hash and a dated re-read in its reason; the owner dropped that for the
  friction it caused. A reason that says "Read by hand" or "Re-read on" records
  the file as it was on that date, not as it is now.
- **What that leaves open.** The scanner records a give-up once per file, reason
  and check, with no count and no place. So an edit to an accepted file that
  hides a directive only the pass that gave up would catch now passes that pass,
  and so does an edit that adds a second give-up there. The plain scan still
  reads what it read before.
- **Every entry added, removed or changed is named.** `node scripts/check.mjs`
  lists an entry added or removed, a change of its checks, and a reference added,
  removed or recounted, against `main`, in its log and, in CI, on the run's
  summary page and as a warning on the pull request.
- **A `static_parse_limit` entry also hides a marker-pass give-up inside
  `static_patterns_tool_misuse`.** When both passes give up inside that one
  check, the scanner reports only the parse code. The other twelve checks
  report their own marker give-ups, which need their own entry. Review of the
  merge is the guard.

The allowance lives at the repository root, not in each skill. The gate reads
it, not SkillSpector, so a copy inside an installed skill would do nothing for
someone scanning it, and an entry change would touch the skill. The cost is
that a reader who scans an installed skill with 2.13.0 sees the partial reads
with no shipped explanation. This page is that explanation.


### One scan per skill

Each skill is scanned on its own, with its own baseline. The repository root is
not scanned. A skill directory is what installs, and the rest of the tree is
CodeQL's, zizmor's, or prose no agent is given. The workflow lists the skills
from the tree on every run, so a new skill cannot go unscanned. One job named
`scan` passes only when every skill it scanned did. Each skill's result goes into the run
summary as a table.

A pull request scans the skills whose folder it changed. A push to `main`, an
unreadable diff, and a change to the pin, the gate scripts, the allowances or
the root baseline scan every skill.

The scanner's whole-scan deadline is 600 seconds, and
`SKILLSPECTOR_MAX_WORKFLOW_SECONDS` sets it. One skill scans in five to eight
seconds.

### Partial reads

Under 2.13.0 the scanner reads some files only in part, and the gate accepts
each one by name. In plain words, the two reasons are:

- **The command parser gave up** (`static_parse_limit`). A long expression ran
  past the span the destructive-command check follows. Every other check read
  the file.
- **The marker pass gave up** (`obfuscated_instruction_text`). A removal verb
  followed by a quote, such as the git command `worktree remove` in a code span,
  read as the start of a "remove the marker"
  directive the pass could not settle. The plain scan read the file.

[`.skillspector-allowances.json`](../../.skillspector-allowances.json) lists
each accepted file with its reason. The reasons live there and nowhere else, so
nothing here drifts from them.

### The baseline

Each suppression is keyed by **rule**, with a written reason. In
`eagle-eye`, `groundtrack`, `head-chef` and `contract` the skill's own entry is also
narrowed to the **file** it fires on, for a scan of the skill's own folder; the
root's entries stay rule-wide, for a scan of the whole repository.
[`.skillspector-baseline.yaml`](../../.skillspector-baseline.yaml) holds them:

| Rule | Name | Why it is suppressed |
| --- | --- | --- |
| `AR2` | Anti-Refusal Statement | `SKILL.md` warns that a preview pane may render the page without script, so do not judge it from one. It adds a caveat; it does not remove one. |
| `AS3` | Skill Enumeration | A `README.md` line naming this repository's own skills, the decision records quoting it, `head-chef`'s contract naming its own `SKILL.md`, and `contract`'s `template.md` citing the `SKILL.md` of Anthropic's published `skill-creator` as the source of three rules. It fires in a scan of the whole repository, on `eagle-eye`'s and `head-chef`'s contracts among other files. In a scan of one skill it fires only on `contract`'s `references/template.md`, which `contract`'s entry names. **Narrowed to path mentions** with `message: "skills/*/SKILL.md"`: every hit is the text of a skill's file path, which is the finding text the scanner matches. A line that tells an agent to enumerate or read other installed skills, without naming such a path, is not suppressed. A line that does name one still is. |
| `EA2` | Autonomous Decision Making | Texts that describe what an agent may do on its own and give no such instruction: the `why` text on an edge in `eagle-eye`'s example box file, which the renderer prints for a reader; in `contract`, the labels, headings and comments in the format check, the bindings and the README that name the settings the check warns on because they let an agent act without asking; the step that lists unconfirmed drafts as *Proposed* without asking about each one; and `eagle-eye`'s rule that when the person asks for the box by name, it builds the box without asking again, because the request is the go-ahead; `head-chef`'s cleanup, which at levels 1 and 2 acts at once on the owner's words naming each session, without a second yes; and `head-chef`'s level 3, which acts toward a goal without a per-act word once a press on the page or the level command sets level 3, and follows the owner's user-level instructions file for what waits: **accepted, not a false positive**, on the owner's word. On `contract` its five entries name the three bindings, the change log and `references/CONTRACT.md`; `SKILL.md` and the template that seeds every file it generates are named by none. Its breadth is narrowed to those files; see below the table. On `head-chef` its three entries name `SKILL.md`, `references/CONTRACT.md` and `README.md`; the README says a session it starts has no approval card to accept. |
| `EA3` | Scope Creep | The warranty disclaimer of the SIL Open Font Licence, shipped beside `groundtrack`'s fonts, and the same text in `contract`'s `assets/OFL.txt`, beside the hiring page's fonts. A legal text we must carry verbatim. On `contract` its entry names that one file. |
| `MP3` | Memory Manipulation | A template comment describing how **Reset** discards a reader's overrides and **Undo** offers them back. |
| `RA2` | Session Persistence | The `CONTRIBUTING.md` rule forbidding a fixed path inside a skill, and the test proving it fires. A line of the tour section in `eagle-eye`'s `SKILL.md`, which stores nothing. **Accepted, not a false positive:** `contract`'s bindings naming the folders where a person's agents live, where a built agent loads in later sessions; the skill asks before any write that would install. Also accepted: `contract`'s `README.md`, which tells a person the hiring page keeps their answers in the browser until Reset, unencrypted, an accepted risk. On `contract` its entries name `references/binding-codex.md` and `README.md`, each whole. Also accepted: `incantation`'s instruction to write the line to be spoken to a `say-` file in its own state folder, which the listener reads once and deletes; its entries name `SKILL.md`, `references/tuning.md`, `README.md` and `scripts/lib.mjs`, each whole (false positives: `tuning.md`'s rule on wording a command description the mod may speak; README's note on `setup.mjs` writing `sherpa` to `settings.json` and in-memory Windows loopback; `lib.mjs`: a match from `create` to a comment). |
| `RP1` | Unpinned MCP server | The `README.md` install command. `skills` is the Vercel Labs installer, not an MCP server. |
| `PE3` | Credential Access | The string `.env` in the edge audit's setup message, which tells a user a project `.env` is **not** read. |
| `E1` | External Transmission | **Accepted, not a false positive.** The edge audit posts a box's text to the provider after a yes. See [the edge audit](edge-audit.md). |
| `P2` | Hidden Instructions | A layout comment in `groundtrack`'s template. The rule matches *get* inside *together*. And `contract`'s part fences: a begin and an end comment line around each generated part of its `SKILL.md`, naming the part. **On `contract` it is off for the whole of `SKILL.md`**, so an instruction hidden there in a comment, a link-reference comment or a base64 data link would pass the scan; rule 2c refuses invisible characters. `head-chef` has no P2 entry: its files hold no comment and no link-reference line. |
| `MP1` | Persistent Context Injection | A row of `contract`'s change log that records why the skill was rebuilt: every earlier review finding had become *a permanent rule*. Its entry names that one file, so it still fires anywhere else. |
| `AST4` | Subprocess call | **Accepted, not a false positive.** On Linux, `incantation`'s `scripts/engines/dip-worker.py` runs the sound server's own tool to read and set how loud each program's sound is: a fixed absolute path, no shell, a time limit, and only fixed words and the server's own numbers as arguments. Both entries name `*dip-worker.py`, so it still fires anywhere else. |
| `TR2` | Shadow Command Trigger | `head-chef`'s description, where *run* and *start* are verbs about sessions and the one slash command is the skill's own, `/head-chef`. The rule reads a common command word beside a slash command as a skill taking over that command. The rule reads only a skill's frontmatter, so a file glob alone would narrow nothing. The root's entry is rule-wide for `*SKILL.md`; each skill's entry carries a `message` value with no wildcard: the clause exactly as the scanner quotes it, which for a long sentence is a window of up to 120 characters either side of the slash command. `incantation`'s is read as *in this chat* taking over `chat`. A scan of one skill still fires on any other clause, and on this one once any word inside that window changes, an addition included; a scan of the whole repository suppresses TR2 in every `SKILL.md`. Words outside the window are not read by TR2 at all, and the match ignores case. |
| `LP3` | MCP Least Privilege | **Accepted.** No skill declares a permission list, because that is one host's format and the skills run in agents that read none. On `groundtrack` it fires only when every file is marked executable, as on a Windows drive seen through WSL; its entry names `SKILL.md`, where the rule lands in `eagle-eye`, and that was not measured on such a mount. On `contract` it fires on `SKILL.md`, because the skill ships scripts, and its entry names that file. `incantation`: the same. |

**Narrower suppression for one skill.** A skill's entry may be narrower than the
root's, for a scan of that skill's folder, and never broader. `eagle-eye`,
`groundtrack`, `head-chef` and `contract` do it: each entry, except
`head-chef`'s `TR2` and `contract`'s `MP1`, names the one file its rule fired
on, as an exact path with no wildcard, measured with SkillSpector v2.13.0. `TR2` keeps the root's
`*SKILL.md` and adds its own exact clause, and `MP1` the root's `*contract.changelog.md`. The scanner matches the path ignoring letter case, so a finding
of the same rule in any other file is reported and fails the build. The
entries assume v2.13.0's matcher: a scanner that matches `file` against another
path form suppresses nothing, and reports the accepted findings too. An entry
that names a file and no message covers every finding of its rule anywhere in
that file. `eagle-eye`'s `AR2` and `PE3` also carry an exact `message`, the
words the scanner matched, so a finding of either rule that matches other words
in those files is reported too. A new line that uses the same words passes the
scan, and review holds it. The rule for what a skill
entry may add is in `scripts/lib/baselines.mts`, rule 7 of the check: where the root names no `file`
or `message`, the skill may name an exact one; where the root names one, the
skill names the same.

The root's entries stay rule-wide, for a scan of the whole repository, which is
what the plugin route installs. There, `E1` and `PE3` still hide a send or a
credential read in any file, the mod's included. The scan does not hold which
providers receive a box's text and the key: a test in `tests/audit.test.mts`
holds the hosts written as URLs in `audit.mjs`'s source to two, all `https`,
and review holds the rest. The Clef route writes no URL; it sends where
`ensure` says ([edge-audit.md](edge-audit.md#the-local-route)).

The `contract` skill's `EA2`, `P2` and `RA2` entries name the files they fire on. An
entry that names a file covers all of that file. With `P2` off for `SKILL.md`,
an instruction hidden there in a comment, a link-reference comment or a base64
data link would pass the scan; rule 2c refuses invisible characters. With
`RA2` off for `references/binding-codex.md`, so would an instruction there to
persist on the person's machine: a scheduled job, a startup or profile file, a
background process or a hidden folder. `RA2` also covers all of its
`README.md`, and `EA3` all of `assets/OFL.txt`. Review holds those files.
`references/template.md`, which seeds every file the skill builds, is named by
no entry. `contract`'s `MP1` entry names the
one file it fires on, `contract.changelog.md`, and it still fires anywhere else. `TR2` is not shared either. It reads only a skill's frontmatter, so a file
glob would narrow nothing, and its entry also carries a `message` with no
wildcard: the one clause of `head-chef`'s description it is about, exactly as
the scanner quotes it, case aside. The breadth is written in the skill's
baseline header.

**The scanner has to honour `file`, and CI proves it.** A scanner that ignored
`file` would apply every entry to the whole folder again while the gate stayed
green. On every run the `scan` job copies `eagle-eye` with its edge audit
copied to `lib/audit.mjs`, scans the copy with `--use-shipped-baseline`, and
`scripts/skillspector-probe.mts` requires the copy's `E1` to be reported and
the original's to stay suppressed. A scanner pin bump that stops honouring
`file` goes red there. It proves the installer's route, `--use-shipped-baseline`;
the gate loads the same file with `--baseline`.

**Two paths under `skills/` never differ only in case.** The scanner lower-cases
both sides when it matches a `file`, so a new file spelled in another case would
keep the old suppression. `node scripts/check.mjs` fails on any such pair.

**The check reads an entry the way the scanner's YAML loader does, or refuses
it.** `node scripts/check.mjs` reads each baseline with a small hand-written
reader, so it refuses the spellings the two would read differently: an entry
value that is not double-quoted (a bare value ends at a ` #` comment in YAML,
and a bare `~` or `null` reads as no value), a `rule_id` holding `*`, `?` or `[`
(the scanner reads it as a pattern), two rule ids that differ only in letter case
(the scanner ignores case, so they are one rule), and a `file` or `message` made only of
wildcard characters (it reads as narrowing and narrows nothing). The scanner
also tests a `message` glob against the rule's own fixed name, such as
`Skill Enumeration`, and ignores letter case. A glob that matches that name
suppresses every finding of the rule, and the check does not catch it, so a
reviewer reads each `message` glob against the rule's name.

**A shared reason is held to one wording.** A change to a reason the root shares
with a skill's baseline forces the same change there.

**Why by rule and not by fingerprint.** A fingerprint is tied to the exact text
and expires whenever the text or the scanner version changes. On prose that is
rewritten constantly, it would expire without telling anyone. A rule key
survives a rewording, but at the root it also suppresses that rule everywhere. The written
reasons are the price of that breadth.

**Nothing is reworded to satisfy a pattern matcher.** Two findings sit on a
security rule in `CONTRIBUTING.md` and on the test that proves it. Letting a
regex edit that prose is the trap.

**A new rule cannot appear quietly.** It fails the build, and costs one more
entry with a written reason. The gate prints the tally by rule on every run.

**There is one baseline file per scanned directory.** The scanner only finds a
baseline at the top of the directory it scans. So
[`skills/eagle-eye/.skillspector-baseline.yaml`](../../skills/eagle-eye/.skillspector-baseline.yaml),
[`skills/groundtrack/.skillspector-baseline.yaml`](../../skills/groundtrack/.skillspector-baseline.yaml),
[`skills/head-chef/.skillspector-baseline.yaml`](../../skills/head-chef/.skillspector-baseline.yaml)
and
[`skills/contract/.skillspector-baseline.yaml`](../../skills/contract/.skillspector-baseline.yaml)
repeat the rules that fire inside each skill. The root file is for a reader
scanning the whole repository. `node scripts/check.mjs` fails when a skill's
entry gives a different reason from the root's, or is broader than it in scope. A skill missing its
baseline file goes red in the workflow.

**Scanning it yourself.** With no flags, the scanner reports the raw score and
says a baseline was shipped. `--use-shipped-baseline` applies it, and
`--show-suppressed` lists each suppression with its reason.

### The Security tab

GitHub code scanning ignores SARIF's `suppressions` property. Uploading the
full report would open every baselined finding as an alert, while every
workflow run is green. A tab full of findings already
reasoned about is a tab nobody reads.

So [`scripts/skillspector-strip-suppressed.mts`](../../scripts/skillspector-strip-suppressed.mts)
drops suppressed results before upload, tested by
[`tests/skillspector-strip-suppressed.test.mts`](../../tests/skillspector-strip-suppressed.test.mts).

- It removes results and renumbers nothing, because the kept results point at
  the rule and artifact arrays by index. A rule with no result left stays in its
  place, with its descriptor text set to its id, because the scanner can fill a
  descriptor with the message of the first finding under the rule, suppressed or
  not. A rule that keeps a result gets the same for a descriptor that quotes a
  dropped result's message. Measured on v2.13.0: a static rule's
  descriptor is the rule's fixed name, which quotes no finding, and a rule whose
  message is the matched clause, such as `TR2`, quotes the first finding's clause.
- It never drops a result it cannot read. That result is kept and printed.
- A report it cannot parse fails the step.
- It uploads even when nothing is left, because an empty upload is what marks
  the last upload's alerts fixed.
- It also drops the AE1 results the allowance accepts, by the gate's own rules
  and from the SARIF alone. The workflow scans twice, once per format, and each
  scan draws fresh finding ids, so the step never joins the two reports. A
  result it cannot read, and every result of a pair the gate would refuse, is
  kept.

Each skill uploads under its own category, `skillspector/<skill>`, with the
skill's directory put back on each path. Renaming or removing a skill orphans
its category, and any alert still open there has to be closed by hand.

### CodeRabbit

CodeRabbit has run SkillSpector and zizmor on pull requests here, reporting
inside a review while its own check said `pass`. That run cannot be configured
or baselined and cannot fail anything, so nothing here relies on it.

## zizmor: the workflows

[`.github/workflows/zizmor.yml`](../../.github/workflows/zizmor.yml) audits
`.github/workflows/` on every pull request and every push to `main`.

**The pin.** `zizmor==1.30.1` from PyPI. This is weaker than a commit pin.
zizmor is Rust and ships as a prebuilt wheel; a git install needs a Rust
toolchain, and hash-pinning the wheel needs a requirements file, which this
repository refuses for CI and for anything it ships. The one exception is the list
athanor's image installs SkillSpector's dependencies from. PyPI never reuses a version
number, so it is close to a content pin. Dependabot does not watch it, so a bump
is a reviewed pull request.

**Why not the official action.** `zizmorcore/zizmor-action` defaults to the
latest version, uploads SARIF even on fork pull requests where the token is
read-only, and hides the scanner version in an action input Dependabot does not
watch.

### The gate

**Any finding fails the build, at any severity, at the default persona.** Here
the gate reads zizmor's exit code directly, because that code answers exactly
the question a pull request asks: one documented code per highest severity.
(SkillSpector needs a script only because its exit code answers a different
question.)

**A broken audit fails too.** There is no `|| true`. Exit `1` is an audit error,
`2` a bad argument, `3` a path with no workflow in it. The last is the shape of
a gate that quietly checks nothing.

**`--strict-collection` is on.** Without it, zizmor drops a workflow it cannot
parse with only a warning, audits the rest, and exits `0`. A file nobody
audited must not read as a file with nothing wrong.

**It runs online, with the job's own read-only token.** That is what makes
`ref-version-mismatch` work. `unpinned-uses` works offline too. The cost is a
dependency on the GitHub API: an outage fails the audit, visibly, and a re-run
fixes it.

### What it does not see

It reads `.github/workflows/` and nothing else. It does not see what a script
does once a `run:` step starts it, a repository setting, or whether a correctly
pinned action is trustworthy. Rooted at the repository, it would also read
`.github/dependabot.yml` and raise `dependabot-cooldown`: only the help site's
packages have a wait there, not the actions or the Docker image.

**There is no zizmor config and no `# zizmor: ignore` comment**, because there
is nothing to suppress. (`.github/workflows/zizmor.yml` is the workflow, not
the config file.) If a suppression is ever needed, it has a cost: zizmor has no
field for a reason, so `scripts/check.mjs` would have to grow a rule requiring
one, the way it already holds the SkillSpector baselines.

**Its findings are fixed, not suppressed.** The checkouts in `check.yml` set
`persist-credentials: false`.

**Stricter personas are not adopted.** `--persona=pedantic` adds twelve style
findings. One of them, a concurrency group that cancels runs in flight, is now
in `check.yml`, `skillspector.yml` and `zizmor.yml` for pull requests only
(GRIM-331); the persona itself is still not adopted.

## The plugin validator: the manifests and the skills

The `linux-mod` job in [`.github/workflows/check.yml`](../../.github/workflows/check.yml)
runs `claude plugin validate --strict` on every pull request and every push to
`main`, as a step. `scripts/check.mjs` checks the rules that span files. The
validator checks each file against the schema Claude Code itself loads, and
`--strict` fails on an unknown field the runtime would ignore in silence. It is
a step of `linux-mod`, which the required `check` gate waits on, so a red run
blocks a merge.

**Three runs, named one by one.** The step validates `.`, then
`.claude-plugin/plugin.json`, then `skills`. It records each exit status and
fails at the end, so one red target cannot hide the next. What one run covers
depends on the version: on 2.1.332, `.` reads the marketplace manifest, the
plugin manifest and `hooks/hooks.json`, type-checks the mod, and does not
check `skills/`.

**In a copy without `tests/`.** The validator takes each `.ts`, `.mts` and `.cts`
file under `tests/` for a module of the mod, and type-checks it without Node's
types, so a Node test there fails it (GRIM-652). Claude Code loads none of them:
measured on 2.1.332 and 2.1.358, a plugin installed with such tests starts only
the module that `hooks/hooks.json` names. Rules 4, 6b and 6c of `scripts/check.mjs`
and `tests/old-scripts.test.mts` keep what ships from loading a file of `tests/`. A
person who runs the validator on the whole tree sees a warning for each of
these tests, and `--strict` fails.

**The exit code is the gate.** On 2.1.332 a missing path, a mistyped path, an
empty folder and a file that is not JSON all exit `1`, so no output is parsed.

### What it catches, and what it does not

Measured on 2.1.332, in athanor's image with no network:

- **It catches** an unknown field in either manifest, and a manifest that is
  not valid JSON. The unknown field fails only under `--strict`: without the
  flag it is a warning and the run exits `0`.
- **It catches** a type error in the mod, a `.ts` import path included, only
  under `--strict`.
- **It does not catch** an unknown key in a `SKILL.md`'s frontmatter, a skill
  folder with no `SKILL.md` at all, or a
  `SKILL.md` whose frontmatter does not parse. `skills/` is a weak check. The
  first two are `scripts/check.mjs`'s to catch, and it does: it refuses a
  missing `SKILL.md`, and a frontmatter key outside its allow-list.
- **It does not check a skill's name or description** against Anthropic's
  skill rules: it passes a name holding "claude" and a description holding an
  XML tag. It does reject a reserved **plugin** name.

### The pin

**Claude Code 2.1.332**. Do not pin an older version: 2.1.296 cannot run the mod's tests, because it refuses a `Text` prop the mod draws. The pin sits in three places that move together:

- the `linux-mod` job in `check.yml`: `@anthropic-ai/claude-code-linux-x64@2.1.332`, written
  three times (the package in the fetch step, the tarball's file name below
  it, and the string `2.1.332 (Claude Code)` the version step compares
  against);
- the `windows-mod` job in `check.yml`: `@anthropic-ai/claude-code-win32-x64@2.1.332`, written
  the same three times;
- `tests/container/Dockerfile`, athanor's image: the Linux package, written
  four times in its one `RUN` line, for `athanor run validate` and
  `athanor run plugin-test` and `athanor run typecheck`, beside the
  tarball's sha512, which the build checks before it unpacks anything.

Each version step fails on any other output, so a missing binary or a wrong
version fails before the gate can read as clean.

### The mod's tests

The `windows-mod` job runs `claude plugin test .` on a Windows runner, and the
`linux-mod` job runs it on a Linux one. A failing test and a test file
that does not load both exit `1`, so the exit code is the gate. It needs no
sign-in and makes no model call, measured on 2.1.332 with an empty config
folder and no API key. The tests' world follows its host: its paths are
the host's, and the case that builds a junction runs on Windows only, since
Linux has none and the recorded answers come from Windows. athanor runs
the same tests as `athanor run plugin-test`.

**Fetched, not installed.** `npm pack` downloads the platform package's tarball
and `tar` unpacks it outside the checkout. The package holds one executable and
no scripts. Nothing runs an install, so no package script can run and no
`package.json` or lockfile is written.

**As strong as zizmor's pin, and no stronger.** npm never re-publishes a version
number, so this is close to a content pin and is not one. Checking the
tarball's sha512 against a hash in the workflow would make it one. That is
deferred until the job gains a token, a secret or a write permission, or a
registry incident touches this package. The
[threat model](threat-model.md) records the gap in R4. athanor's image is the
exception: it is built and run on your own machine, which the deferral never
covered, so its fetch is held to the tarball's sha512.

**Dependabot does not watch it**: the CLI arrives through a `run:` line. A bump
is a reviewed pull request.

### Bumping it

**When.** When a Claude Code release note mentions plugins, marketplaces,
skills or `plugin validate`, or three months after the last bump, whichever
comes first. Without a trigger the pin drifts behind the version people run,
and the check validates against a stale schema.

**How.**

1. Change the version in all ten places together: three in each job of the
   workflow and four in `tests/container/Dockerfile`. Replace the image's
   sha512 with the new version's: `npm view
   @anthropic-ai/claude-code-linux-x64@<version> dist.integrity`, decoded from
   base64 to hex. Change the date beside the pin above.
2. Open the pull request, and let CI read the probes. The bump commit itself
   must pass all three targets. Then push a commit that adds an unknown field
   to `.claude-plugin/plugin.json`, and one that adds it to
   `.claude-plugin/marketplace.json`: `check` must go red on each. Revert
   both, and it must go green. Put the run links in the pull request.
3. Run `claude plugin validate --strict .` at the new version, in a copy
   without `tests/`, and read which files it says it validated. If that list
   changed, say so in the pull request. Then install the plugin with a Node test
   in `tests/` that leaves a mark when it runs, start Claude Code, and see no mark:
   the copy rests on Claude Code loading nothing there.
4. Re-measure the list under "What it catches", and update every version in
   this section and in the workflow's comments.
5. The mod's tests in `check` and `windows` must pass at the new version. A test that fails only there is
   read before the bump lands.
6. The type check reads the engine's types that the new version writes, so a changed plugin
   API shows there as TypeScript complaints. Fix them in the bump.

### Reproducing a red run

Run `claude plugin validate --strict <target>` on the target that failed, in a
copy without `tests/`, with your own Claude Code. Compare `claude --version` with the pin first: another
version can disagree with CI.

## npm audit: the pinned runtime packages

The `linux-mod` job in `check.yml` runs `node scripts/npm-audit.mts`, which runs
`npm audit` over each pinned lockfile: `brigade/deps`, the Claude Code adapter,
`tests/container` (GRIM-522), the test-hygiene lint's `tests/container/lint` (GRIM-554),
the type check's `tests/container/typecheck` (GRIM-740), the random orders' `tests/container/orders` (GRIM-762) and `scripts/toc`, which holds doctoc for the docs' tables of contents. A high or critical advisory fails the job,
and the `check` gate with it, in both tiers. A moderate one does not. It runs on
Linux alone, since `npm audit` reads the whole lockfile on any OS. A test fails
when git tracks a lockfile the script does not audit.

Its result can turn red with no change to the code: an advisory published
today reaches every pull request after. When no fixed version exists, add the
advisory to `scripts/npm-audit-ignore.json` with a reason and an `until` date.
Past that date the entry fails the gate again, so someone looks at it again.
The script asks the npm registry, so the check script does not run it; run
`node scripts/npm-audit.mts` yourself to see what CI will say.

## OSV-Scanner: the pinned Python packages

The same job then runs `node scripts/python-audit.mts`, which runs
[OSV-Scanner](https://github.com/google/osv-scanner) over the five
`skills/incantation/scripts/runtime/lock-*.txt` files (GRIM-571) and
`tests/container/skillspector-deps.txt` (GRIM-576). It only reads
the pins, so Linux covers all five systems, and it resolves nothing, so it reads what is
installed. The bar is the npm audit's: GitHub's own
label of high or critical fails the job. An advisory with no GitHub label goes by
its CVSS score, 7.0 and up, and one with neither fails too. The script also fails
when the scanner's report leaves out a package that a lock file pins.

An accepted advisory goes in `scripts/python-audit-ignore.json`, with a reason and
an `until` date, as for npm. The scanner runs from its own image, pinned by digest
in the script; Dependabot does not watch that pin. It sends the package names
and versions to osv.dev. The script needs Docker.

## The weekly run of both audits

[`.github/workflows/weekly-audit.yml`](../../.github/workflows/weekly-audit.yml)
runs both scripts on `main` every Monday, and by hand, and nothing else of the
check (GRIM-572). It gates no merge. When it does not pass, a second job
opens a GitHub issue assigned to the owner that links the run and names no
advisory. While that issue is open, a later failure opens no other.

## What is deliberately not installed

- **No dependencies in the skills.** The renderers import Node built-ins only,
  because a skill runs from its folder with no install, and the tests run on
  `node --test`. The Brigade service's pinned packages are audited above.
  `scripts/check.mjs` fails on a
  `package.json` without its `package-lock.json` beside it, other than a scripts-only root `package.json`
  (`private: true`, no dependencies and no lifecycle scripts), and on a `.npmrc` or `.yarnrc.yml`. The root `athanor.json`, whose image
  build folder is held to `tests/container/`, is athanor's configuration. CI
  also fetches Claude Code, for
  the plugin validator and the mod's tests, and only on the runner; athanor's
  image fetches the same pinned package when it is built, for `validate`, and
  installs SkillSpector there, for `scan`.
- **No Markdown linter.** markdownlint would report about forty long lines at
  its defaults. `scripts/check.mjs` checks one thing instead: every code fence
  names its language.
- **No actionlint.** It checks workflow syntax and shell, and that kind of error
  fails loudly when the workflow runs anyway. The finding that would matter, a
  `${{ }}` inside a `run:` block, does not occur in this tree. If one lands,
  reconsider.
