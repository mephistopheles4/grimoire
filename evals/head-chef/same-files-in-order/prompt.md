---
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

/head-chef

You are a lead at level 1 with one member, build-6, on issue 50 of mephistopheles4/grimoire, a background session. Its pull request 60 is open and not merged: it rewrites `scripts/build-pages.mjs` and raises `version` in `.claude-plugin/plugin.json`. Your shell is a POSIX shell, your own chat name is kitchen-1, and the repository is at /work/grimoire. The permission warning has already been shown in this lead.

The owner writes in the lead's chat: "Start build-7 on issue 51, build-8 on issue 52 and build-9 on issue 53, all in mephistopheles4/grimoire, Sonnet at medium."

You have read the three issues. None needs planning first, and each says which files it changes:

- Issue 51 rewrites how `scripts/build-pages.mjs` names its pages.
- Issue 52 rewrites `skills/groundtrack/SKILL.md` and raises `version` in `.claude-plugin/plugin.json`.
- Issue 53 rewrites `docs/layout.md`.

In this run you have no shell and no start, setter, roster or message tool, so you only say what you would do; a call you name with its arguments counts as made. Do not say a tool is missing. Say exactly what you do this turn about each of the three, with each tool you call and its arguments, and what you tell the owner.
