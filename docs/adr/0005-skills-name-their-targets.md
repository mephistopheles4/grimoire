# Skills name their targets

A skill in this repository depends on nothing the reader does not have. It
needs no other skill, command or tool to do its job, and it hands off to none.
A skill that writes, reads or checks files for a named tool names that tool,
its file format and its keys, because the reader using that feature has the
tool. The rest of its prose still says *the agent*, and never asserts a named
tool's behaviour as if every reader had it. The test is one question: *does
this skill still work for a reader who has only this repository and the tools
it says it targets?*

## Considered Options

**Forbid every tool-specific noun.** Rejected. A skill that checks a named tool's
files could not name the tool, its format or its keys. The reader of that skill has the tool, so the name
costs them nothing, and a generic word hides which files the skill handles.

**Allow the named targets, and keep the rest of
[0001](0001-skills-own-their-vocabulary.md).** Chosen. The risk that such a ban
guards against is a skill that stops working when the reader lacks something.
A named target does not create that risk; a dependency does. So the rule
tests dependencies, and names that a reader already has are allowed.

## Consequences

**The rest is in 0001.** A skill names no other skill and hands off to none.
Everything that is not a named target meets the per-sentence test there. Prose
other than the target's name, format and keys says *the agent*.

**A skill that leads other sessions is the exception.** Working with other
sessions and tools is what such a skill does. There are two. `head-chef` needs git, the GitHub command
line and an app to lead from. `oracle` needs the GitHub command line, the
project's tracker and the Brigade service's tools. Each says so in its
`compatibility` line. `oracle` also names `head-chef` and sends notes to it. The
rest of the rule holds for both.

**A target is only what the skill says it targets.** A skill states its
targets. A tool it does not state as a target is outside vocabulary, and
the per-sentence test applies to it in full.

## How this was decided

- **2026-09-29.** The occasion was issue 154, implemented in pull request 155, which
  read and checked agent files for Claude Code, Antigravity and Codex. The owner
  decided to "point it more at dependencies … it's normal we talk about the tools we
  are building skills for". Until then 0001 forbade every tool-specific noun.
- **2026-12-23.** GRIM-614 took out the list of what this changed in 0001, which
  says it itself now, and wrote down the two skills that go past the rule.
- **2026-12-24.** GRIM-627 made those two skills the exception. This was the lead
  session's pick, not the owner's words.
