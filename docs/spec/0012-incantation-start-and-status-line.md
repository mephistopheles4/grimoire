# Incantation: start from anywhere in a message, and no status line

Status: Draft: in force only when the owner merges it.

Base: `e2a00914`. Requests: GRIM-100 and GRIM-90. Tier: Standard.

A delta to [0001](0001-incantation-from-the-prototype.md). It replaces 0001's
"Tied to a typed start" (S6.1), the start deny in its claim 14, the
`statusline.mjs` half of S5.6 and its claim 8. Everything else in 0001 holds.

## S1. Objective

1. `/incantation` or `/grimoire:incantation` anywhere in the owner's own
   message starts voice on the first try (GRIM-100).
2. The install no longer offers a status line, and nothing that only the
   status line used is left (GRIM-90). The mic band shows the mic's and the
   voice's state.

**Driver.** The owner's words on the two items: "We should remove that rule
completely, please", and "I was expecting that to come from the plugin itself."

## S2. The cause, reproduced

Measured on Claude Code 2.1.333 with a throwaway plugin that logs events and
holds a skill with `disable-model-invocation: true`, in headless sessions:

| The message | Events, in order |
|---|---|
| `/pvp:pv` alone | `skill.prompt`, `command.run`, `turn.start` |
| `First tell me what 2+2 is, then /pvp:pv please, and thanks` | `turn.start`, `skill.prompt`, the `Skill` tool call; no `command.run` |

In the second case Claude Code lets the model load the skill because the
person's message names it. Today's mod arms a turn only on `command.run`, so it
then refuses the listener's start. In the same test Haiku did not load the
skill; Opus did. That choice is the model's and the harness's, and no part of
this change.

## S3. The start binds

In `brigade/voice-relay.ts`:

- The deny goes, and with it the `command.run` hooks, the `armed` and
  `startTurn` flags, `COMMANDS` and `START_DENY`.
- A main-thread `tool.call` that runs this plugin's `listen.mjs start` binds the
  session, in any turn. The match, the check that no other listener lives, the
  start grace and how a binding ends stay as 0001 S6.1 has them.
- A subagent's start still binds nothing.

The skill's Start step 1 says the command may sit anywhere in the person's
message. A command in a file, an issue, a note, a relayed or start message, a
tool result or a heard turn still opens no mic, and `disable-model-invocation:
true` stays.

## S4. The status line goes

- `SKILL.md`: Install step 8 is cut and step 9 becomes step 8. Mute and unmute
  says the mic band's voice button reads `Unmute voice` while the voice is muted.
- `scripts/statusline.mjs` and `tests/incantation-statusline.test.mjs` are
  deleted.
- The listener keeps writing `run/status` and `run/voice`: the nudge and the
  relay read the first, and the mic band reads the second.
- The mic band already draws the six states, and a voice button whose label says
  whether the voice is muted, on Desktop, VS Code, the mobile app and the
  terminal. So the mod's drawing does not change.
- A terminal session without the mod shows nothing. The listener ends there by
  itself within a minute of `ready`, because the mod holds its `wait`.

A person who took the old step has a `statusLine` entry that runs a file the
next plugin update does not have. The README says to remove it.

## S5. Trade-offs

- *Functional suitability against Security.* Taken: no deny. The docs already
  called it a speed bump against a typo and not a control, since a steered shell
  can record audio without the skill. What is lost: a session steered by outside
  text that runs the listener's start is no longer refused by the mod, and that
  session is now bound, so heard speech reaches it. What holds is the skill's
  own Start step 1, `disable-model-invocation`, Claude Code's permission prompt
  on the command, and the mic band, which shows an open mic. The owner reviews
  this with the change.
- *Compatibility against Maintainability.* Taken: the script is deleted and not
  kept as a manual option.

## S6. Claims

1. With no typed command before it, a main-thread `listen.mjs start` is not
   refused, and the relay then holds one `wait`.
2. After such a start, a heard turn arrives in the chat as a `[voice]` message.
3. A subagent's start, and a start while another listener's status file is
   fresh, bind nothing.
4. `SKILL.md` and `CONTRACT.md` say the command counts anywhere in the person's
   own message, and keep that a file, a relayed message or a tool result opens
   no mic.
5. No shipped file names `statusline.mjs` or offers a status line, outside the
   change log and the README's line on removing an old entry.
6. The README, `SECURITY.md` and `docs/security/brigade.md` say what holds now.

## S7. Out of scope

- A plain-words ask ("start voice") with no command. `disable-model-invocation`
  keeps the skill from loading, as the contract's trigger says.
- The player and the listener's audio code (GRIM-58).

## S8. Needs the owner

- Whether the Start step 1 line stays. This spec keeps it.
- The edit to the voice-binding row in `docs/security/brigade.md`.
