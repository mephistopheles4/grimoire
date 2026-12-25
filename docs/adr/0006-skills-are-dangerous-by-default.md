# Skills are dangerous by default; the user's trust decides what runs

A skill is dangerous by default. It can make the agent do anything the agent
can do. Claude Code warns the user to install only sources they trust, and
`SECURITY.md` tells every reader to read a skill before they install it. The
user's choice to trust a skill is what lets it run, and that choice is theirs.
grimoire does not overrule that trust. It does not try to confine what a
skill, or a session that runs one, can do. Its job is to make the trust
informed. It uses reminders in the skill prose, scanners on the prose, and
hygiene in its own tools. The [threat model](../security/threat-model.md) says
which controls there are and what gets past them.

Two words carry this record. **Hygiene** is a cheap measure that keeps an
obvious mistake out, or catches it after the fact. **A boundary** is a measure
that holds against a skill that tries to get past it. grimoire builds hygiene
around a skill, and its docs never call that hygiene a boundary.

## The test for a review finding

A finding of the form "a skill could still do X" does not get another round of
rules. A class in the threat model names what gets past the controls. A finding
that no class covers is an open issue for the owner, with no row and no rating
([0018](0018-the-threat-model-is-one-file-boundaries-first.md)).
This applies the stopping rule of
[0004](0004-refuse-a-hostile-file-at-three-measured-limits.md) to what a skill
can do: stop by the harm that is left, not when a reviewer has no findings left.
Cheap hygiene is still worth adding.

## What the test does not cover

The test covers what a skill can do. It does not cover a defect in this
repository's own files. Those files are everything that `SECURITY.md` puts in
scope. It lists the manifests, the skill prose, the renderers and page
templates, the edge audit, the Brigade mod, the check scripts and the CI
workflows. A defect in
any of them stays an ordinary finding to fix. So does a defect in anything
they print or post. A grimoire skill has a defect when a sentence in it tells
the agent something wrong. It also has one when it leaves out a warning that
one of the four triggers below calls for. Three examples are a bug to fix:

- a renderer that lets a file run script in the page;
- an edge audit that prints its key;
- skill prose that says a file may give the audit's standing yes.

## When grimoire warns

Claude Code's plugin warning and `SECURITY.md` already tell the user to trust
a skill before they install it, so grimoire never repeats that. grimoire warns
only on one of four triggers. Each trigger is outside what the trust at
install time covered.

- **A stranger's text reaches the agent.** Examples are a pull request to
  chart and a shared file. The skill tells the agent that the material is
  data, not instructions.
- **Something leaves the machine or costs money.** An example is eagle-eye's
  edge audit. The skill states the facts and waits for a yes.
- **Output reaches a person who never made the trust decision.** An example
  is a reviewer who reads a shared groundtrack page. The page says that AI
  drew it.
- **A choice widens what something new can do.** An example is
  installing a skill or agent that a person built with the contract skill. The
  skill says plainly that installing it activates it.

A proposed warning that fits none of the four triggers is cut.

The four triggers govern warnings about risk. Lint about a file's shape against a
stated spec is a separate class, and the triggers do not apply to it.

## Considered Options

The four options were weighed for the practice runner, a script of this
repository that started an agent session until GRIM-714 removed it. For
an installed skill, the first three options are not grimoire's to choose. The
user's agent runs the skill, and grimoire never starts that agent.

**A container was rejected for now.** It would confine reads, writes and the
network, but only for grimoire's own tools. The agent inside it needs its own
install and its own login. The runner used the owner's plan login and
no new token. No practice case needed confined reads or a confined
network. A later issue can revisit it.

**A separate Windows user was rejected for now, for the same reasons.** A
second account has its own home folder. So it needs its own install of the
agent and its own login. A later issue can revisit it.

**A permission-rule sandbox was rejected.** Every review round found a new way
past the rules. An allowed command writes anywhere it is pointed. Git runs a
program that its own configuration names. The user's own allow rules merge
into the posture. That is expected, because every allowed command is a way to
write or run code. As of 2026-10-01, Claude Code has no operating-system
sandbox on native Windows, so the rules are only a rule check. Rules that call
themselves a sandbox claim a boundary that they cannot hold. Each round also
adds rules that a reader must understand.

**Hygiene with disclosure was chosen.** Hygiene is cheap, and it catches the
obvious mistake. The threat model tells the reader what still gets through.
Together they make the user's trust informed, with no claim that grimoire
cannot keep.

## Consequences

**The last guard is not grimoire's.** Against a stranger's text, it is the host
agent's rule that text in a file is data. Against a skill, it is the user's
trust, and grimoire cannot enforce it or replace it. This agrees with
`SECURITY.md`, which does not defend against a skill that the user chose to
install.

**It contradicts neither [0001](0001-skills-own-their-vocabulary.md) nor
[0005](0005-skills-name-their-targets.md), and it replaces neither.** Those
records govern the words that a skill uses. This record governs what grimoire
does about what a skill can do. A warning from one of the four triggers is
skill prose. So it is still held to 0005's dependency test and the
per-sentence test.

**An eval run is held as hygiene too.** Claude Code isolates the agent under test, not
the plugin's own code. The threat model says what that stops and what it does not
([0098](0098-a-skills-behaviour-is-tested-by-evals.md)).

**Some gaps stay open by design.** A reader who wants a boundary around a
skill does not find one here. They find what gets past the controls, and they
decide whether to trust the skill.

## How this was decided

- **2026-10-01.** The occasion was issue #161, a plan for practice tests that run
  a skill in a clean agent session. Each review round on that plan found new
  holes in a permission-rule "sandbox" around the session, as earlier rounds on
  the contract skill had. The owner decided that skills are dangerous by
  default: no set of rules can secure everything when a skill can do anything.
- **2026-10-04.** Issue #176 set the contract check's format advice apart from
  the four triggers. Contract 0.12.0 removed that check on 2026-10-15.
- **2026-12-23.** GRIM-614 rewrote the page to what holds. A finding gets no row
  and no rating (0018), and the references to rows and gaps, which the threat
  model no longer has, are gone.
- **2026-12-25.** GRIM-714 removed the practice runner. Evals took its place.
