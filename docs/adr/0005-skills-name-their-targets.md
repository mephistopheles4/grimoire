# Skills name their targets

A skill in this repository depends on nothing the reader does not have. It
needs no other skill, command or tool to do its job, and it hands off to none.
A skill that writes, reads or checks files for a named tool names that tool,
its file format and its keys, because the reader using that feature has the
tool. The rest of its prose still says *the agent*, and never asserts a named
tool's behaviour as if every reader had it. The test is one question: *does
this skill still work for a reader who has only this repository and the tools
it says it targets?* The occasion was issue #154, implemented in pull request
155, which reads and checks agent files for Claude Code, Antigravity and
Codex. On 2026-09-29 the owner decided to "point it more at dependencies …
it's normal we talk about the tools we are building skills for".

## Considered Options

**Forbid every tool-specific noun.** That was [0001](0001-skills-own-their-vocabulary.md)'s
rule until this one. A skill that checks a named tool's files could not name the
tool, its format or its keys. The reader of that skill has the tool, so the name
costs them nothing, and a generic word hides which files the skill handles.

**Allow the named targets, and keep the rest of 0001.** Chosen. The risk that rule
guarded against is a skill that stops working when the reader lacks something.
A named target does not create that risk; a dependency does. So the rule
tests dependencies, and names that a reader already has are allowed.

## Consequences

**The rest is in 0001.** A skill names no other skill and hands off to none.
Everything that is not a named target meets the per-sentence test there. Prose
other than the target's name, format and keys says *the agent*.

**Two skills go past this as written.** `head-chef` needs git, the GitHub command
line and an app to lead from. `oracle` needs the GitHub command line, the
project's tracker and the Brigade service's tools. Each says so in its
`compatibility` line. `oracle` also names `head-chef` and sends notes to it. No
decision here says whether that is an exception.

**A target is only what the skill says it targets.** A skill states its
targets. A tool it does not state as a target is outside vocabulary, and
the per-sentence test applies to it in full.

## How this was decided

- **2026-09-29.** Issue 154, on the owner's words above.
- **2026-12-23.** GRIM-614 took out the list of what this changed in 0001, which
  says it itself now, and wrote down the two skills that go past the rule.
