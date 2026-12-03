# Incantation: the progress line says the step

Status: Draft: in force only when the owner merges it.

Base: `e2a00914`. Request: GRIM-101. Tier: Standard. Built on top of GRIM-100's
change (spec 0013), which edits the same hook in `brigade/voice-relay.ts`.
Its number is 0016 because specs in flight held 0014 and 0015.

A delta to [0001](0001-incantation-from-the-prototype.md). It replaces the fixed
line in 0001's S6.3, "Progress during one long call", and widens the progress line
of S4.4. It also replaces what 0001 says the mod keeps and passes on: "only a flag",
and "the nudge passes no event field". Everything else in 0001 holds.

<!-- toc -->

- [S1. Objective](#s1-objective)
- [S2. Where the words come from](#s2-where-the-words-come-from)
- [S3. The mod](#s3-the-mod)
- [S4. The script](#s4-the-script)
- [S5. The skill](#s5-the-skill)
- [S6. Trade-offs](#s6-trade-offs)
- [S7. Claims](#s7-claims)
- [S8. Out of scope](#s8-out-of-scope)
- [S9. Needs the owner](#s9-needs-the-owner)

<!-- /toc -->

## S1. Objective

Every progress line says in a few everyday words what the session is doing or just
did, so the person can tell whether it goes the right way. That includes the line
the mod speaks by itself. "Still working on it." stays only for when there is
nothing known to say.

**Driver.** The owner's words: "I want you to indicate to the user what you are
doing or what you just did pretty quickly so the user could grasp if you're still
going in the right direction."

## S2. Where the words come from

The mod speaks by itself when no tool call carried a `progress-due` for 10 s: one
long call, or a long stretch of thinking. Its main-thread `tool.call` hook already
sees each call. Measured on Claude Code 2.1.333 with a throwaway plugin:

- The event of a `Bash`, `PowerShell` or `Agent` call holds `description`, the few
  plain words the session writes for the person with each such call ("Run the whole
  test suite"). `Glob` has none.
- A `Write` event holds its target in `file_path`.
- A call refused at the permission check comes back with `isError: true` and no
  `deny`.
- `$.process.run` passes its `stdin` option to the program.
- Of 25,842 distinct descriptions in this project's own sessions, 59% pass S3's
  filter. Digits stop most of the rest.

So the mod speaks that description. The other way, where the session leaves a short
line at each step, costs a tool call per step and fails whenever the session
forgets.

## S3. The mod

In `brigade/voice-relay.ts`, in a bound session and on the main thread only:

- **The step.** The relay keeps one step in memory: its words, and whether its call
  still runs. A new call replaces it. A call's end marks only its own step as done.
  A call that is denied, comes back with `isError: true` or throws clears its own
  step, so a refused act is never spoken as done. The step is cleared at a turn's
  start, its end or abort, and when the binding ends.
- **Its words,** by the call's tool:

  | Tool | Words |
  |---|---|
  | `Bash`, `PowerShell` | `description` when it passes the filter, else `run a command` |
  | `Agent` | `description` when it passes the filter, else `hand work to a helper` |
  | `Edit`, `Write`, `NotebookEdit` | `change a file` |
  | `Read`, `Grep`, `Glob` | `read some files` |
  | `WebFetch`, `WebSearch` | `look something up` |
  | any other | none: the step is cleared |

- **Incantation's own calls change nothing:** a shell command that holds this
  plugin's `skills/incantation/scripts/` path, and a `Write` whose `file_path` is a
  `say-` file in the `.grimoire/incantation/observe` folder. Backslashes are read as `/`.
- **The filter.** After a trim and the loss of one closing full stop: 3 to 80
  characters, starting with a letter, made only of the letters a to z in either
  case, spaces, commas, apostrophes and hyphens. Each word has at most 20 characters
  and at most one hyphen, between two letters, so a flag such as "-a" fails. The first word has no capital after a small letter. A later
  word with a capital is all capitals and at most five letters, so "Run the CI checks"
  passes and "Find the mail from Maria" does not. A path, a number, an id with digits,
  a flag, code and most names fail it. The first letter is then made small, unless a
  capital follows it, across a hyphen or an apostrophe too.
- **The line.** `speakProgress` runs `nudge.mjs progress now` while the step's call
  runs, `nudge.mjs progress last` after it ended, and `nudge.mjs progress` with no
  step. The words go through `stdin`, never in the argument list: the contract says
  that spoken words never pass through a command line. No shell, as today.

## S4. The script

`scripts/nudge.mjs progress` speaks one of three lines:

| Arguments | Read from stdin | Line |
|---|---|---|
| `progress now` | the words | `Still working. Current step: <words>.` |
| `progress last` | the words | `Still working. Last step: <words>.` |
| `progress` | nothing | `Still working on it.` |

It reads at most 200 bytes. It checks the words with the same filter itself, and
speaks the fixed line when they fail. Any other argument list does nothing, as today. The filter's pattern
lives once in each file, because the mod imports nothing from a skill; a test holds
the two to the same answers.

## S5. The skill

The contract first, then `SKILL.md`:

- The progress line says what the session is doing now or just did, and never only
  that it still works.
- One new line in Requests, "Working": the mod speaks the description of a command
  or a helper (`Agent`) call when the session can't speak, so write each description in everyday words, with
  no name of a person, id, path, number or secret.

`references/tuning.md` says the same under "The progress beat", and the skill's
README says what is spoken.

These say what is now read, that one filtered step is kept in memory only, when it is
cleared, that it is spoken, and that no lead tool reads it: the voice-binding, turn
and nudge rows in `docs/security/brigade.md`, the relay's paragraph in `SECURITY.md`
and the header of `brigade/voice-relay.ts`. No voice text says any longer that only a
flag is kept.

## S6. Trade-offs

- *Security against Functional suitability.* Taken: a filtered description is
  spoken. Until now the mod passed no event field on. What still gets through: a
  name in small letters, as the first word or in up to five capitals, a secret made only of letters, a short
  command in plain letters ("run git push"), and words the session took from outside
  text. The session wrote them for the screen, and the mod speaks them with no further
  judgement, to the room and to a call's far side. S5's line on descriptions is the
  only other guard, and it is prose. The owner decides on this (S9). A spoken
  progress line still counts in `plays`, so a yes to it confirms nothing.
- *Functional suitability against Maintainability.* Taken: no chat copy of the mod's
  line, as today. The same words already show in chat on the call itself.
- *Functional suitability against Maintainability.* Taken: one step is kept and not
  several. When calls run together, a quick one can hide the long one.

## S7. Claims

1. With a described call running, a `progress-due` held 10 s speaks
   `Still working. Current step: <words>.`
2. With that call ended and the turn still running, it speaks
   `Still working. Last step: <words>.`
3. With no call in the turn, after a tool with no words, or after a call that was
   refused or failed, it speaks `Still working on it.` A description that fails the
   filter gives its tool's fixed words.
4. A description with a path, a digit, a flag, a shell character, a capitalised name
   after the first word, or more than 80 characters never reaches the script or a say
   file. No words are ever in the argument list.
5. Incantation's own calls and a subagent's calls never become the step, and no step
   outlives its turn.
6. `SKILL.md` and `CONTRACT.md` hold S5's two lines.
7. By hand, with the owner's voice session: work with one command of over two minutes
   speaks a line that names the step. The pull request says whether this has run.

**Rollback:** revert the pull request and raise the plugin version.

## S8. Out of scope

- The 90 s beat and the 10 s wait. The listener's code belongs to GRIM-58.
- Work in a background agent after the turn has ended: no turn runs, so no progress
  line is due.
- Words in a language other than English: most fail the filter, and the tool's fixed
  words are spoken.

## S9. Needs the owner

All at the pull request, before the merge:

- **What still gets through the filter (S6).** Pick: accept it. The descriptions are
  short notes on a command, most names and every digit are stopped, and muting the
  voice stops the line. A yes is recorded in the nudge's row of
  `docs/security/brigade.md`. A new class in the threat model is the owner's choice.
- **The edits to the three rows** in `docs/security/brigade.md`.
- **Claim 7,** the live try.
