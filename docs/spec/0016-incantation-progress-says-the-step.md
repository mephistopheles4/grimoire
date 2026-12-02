# Incantation: the progress line says the step

Status: Draft: in force only when the owner merges it.

Base: `e2a00914`. Request: GRIM-101. Tier: Standard. Built on top of GRIM-100's
change (spec 0013), which edits the same hook in `brigade/voice-relay.ts`.

A delta to [0001](0001-incantation-from-the-prototype.md). It replaces the fixed
line in 0001's S6.3, "Progress during one long call", and widens the progress line
of S4.4. Everything else in 0001 holds.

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
sees each call. Measured on Claude Code 2.1.333 with a throwaway plugin: the event
of a `Bash`, `PowerShell` or `Agent` call holds `description`, the few plain words
the session writes for the person with each such call ("Print Node.js version").
`Glob` has none.

So the mod speaks that description. The other way, where the session leaves a short
line at each step, costs a tool call per step and fails whenever the session
forgets.

## S3. The mod

In `brigade/voice-relay.ts`, in a bound session and on the main thread only:

- **The step.** The relay keeps one step in memory: its words, and whether its call
  still runs. A new call replaces it. A call's end marks only its own step as done.
  The step is cleared at a turn's start, its end or abort, and when the binding ends.
- **Its words,** by the call's tool:

  | Tool | Words |
  |---|---|
  | `Bash`, `PowerShell`, `Agent` | `description`, when it passes the filter |
  | `Edit`, `Write`, `NotebookEdit` | `change a file` |
  | `Read`, `Grep`, `Glob` | `read some files` |
  | any other, or a description that fails the filter | none: the step is cleared |

- **Incantation's own calls change nothing:** a shell command that holds this
  plugin's `skills/incantation/scripts/` path, and a `Write` to a `say-` file in the
  `.grimoire/incantation/observe` folder.
- **The filter.** After a trim and the loss of one closing full stop: 3 to 80
  characters, starting with a letter, made only of the letters a to z in either
  case, spaces, commas, apostrophes and hyphens. Each word has at most 20 characters
  and at most one hyphen, and no capital after a small letter. A path, a number, an
  id with digits, a flag, code and most keys fail it. The first letter is then made
  small, unless the second is a capital.
- **The line.** `speakProgress` runs `nudge.mjs progress now <words>` while the
  step's call runs, `nudge.mjs progress last <words>` after it ended, and
  `nudge.mjs progress` with no step. An argument list and no shell, as today.

## S4. The script

`scripts/nudge.mjs progress` speaks one of three lines:

| Arguments | Line |
|---|---|
| `progress now <words>` | `Still working. Current step: <words>.` |
| `progress last <words>` | `Still working. Last step: <words>.` |
| `progress` | `Still working on it.` |

It checks the words with the same filter itself, and speaks the fixed line when
they fail. Any other argument list does nothing, as today. The filter's pattern
lives once in each file, because the mod imports nothing from a skill; a test holds
the two to the same answers.

## S5. The skill

The contract first, then `SKILL.md`:

- The progress line says what the session is doing now or just did, and never only
  that it still works.
- One new line in Requests, "Working": the mod speaks a command's own description
  when the session can't speak, so write each description in everyday words, with
  no name of a person, id, path, number or secret.

`references/tuning.md` says the same under "The progress beat". The skill's README,
the nudge's row in `docs/security/brigade.md` and the relay's paragraph in
`SECURITY.md` say what is now spoken and where it comes from.

## S6. Trade-offs

- *Security against Functional suitability.* Taken: a filtered description is
  spoken. Until now the mod passed no event field on. What the filter cannot stop is
  a plain word that is private, such as a person's name, or words the session took
  from outside text. The session can already speak both by its own `say`. The words
  also sit in the script's argument list while it runs, which only the person's own
  machine can read. A spoken progress line still counts in `plays`, so a yes to it
  confirms nothing.
- *Functional suitability against Maintainability.* Taken: no chat copy of the mod's
  line, as today. The same words already show in chat on the call itself.

## S7. Claims

1. With a described call running, a `progress-due` held 10 s speaks
   `Still working. Current step: <words>.`
2. With that call ended and the turn still running, it speaks
   `Still working. Last step: <words>.`
3. With no call in the turn, after a tool with no words, or with a description that
   fails the filter, it speaks `Still working on it.`
4. Descriptions with a path, a digit, an id, a flag, a shell character, camel case or
   more than 80 characters never reach the script or a say file.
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
- Spoken words in a language other than English: the filter drops them, and the fixed
  line is spoken.

## S9. Needs the owner

At the pull request: the edit to the nudge's row in `docs/security/brigade.md`, which
now says a filtered event field is passed and spoken, and claim 7.
