# Incantation: start from anywhere in a message, and no status line

Status: Draft: in force only when the owner merges it.

Base: `e2a00914`. Requests: GRIM-100 and GRIM-90. Tier: Standard.

A delta to [0001](0001-incantation-from-the-prototype.md). It replaces 0001's
"Tied to a typed start" and "The match" (S6.1), the start deny in its claim 14, the
`statusline.mjs` half of S5.6 and its claim 8. Everything else in 0001 holds.

<!-- toc -->

- [S1. Objective](#s1-objective)
- [S2. The cause, reproduced](#s2-the-cause-reproduced)
- [S3. The start binds](#s3-the-start-binds)
- [S4. The status line goes](#s4-the-status-line-goes)
- [S5. Trade-offs](#s5-trade-offs)
- [S6. Claims](#s6-claims)
- [S7. Out of scope](#s7-out-of-scope)
- [S8. Needs the owner](#s8-needs-the-owner)

<!-- /toc -->

## S1. Objective

1. `/incantation` or `/grimoire:incantation` anywhere in the owner's own
   message starts voice on the first try, once the model has loaded the skill
   (GRIM-100; S2 has the limit).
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
  session, in any turn. The check that no other listener lives, the start grace and
  how a binding ends stay as 0001 S6.1 has them.
- The match narrows, because it no longer sits behind a typed command. The command
  must begin with the run itself: optional space and PowerShell's `&`, then `node`
  or `node.exe`, the script path under this plugin's root, and `start` as its own
  word. What follows `start` is free. So an `echo` or a search that holds the same
  text binds nothing. Backslashes, quotes and the drive letter's case are read as
  today.
- A call that comes back with `deny` or with `isError: true` binds nothing, so a
  start the person refuses at the permission prompt leaves no relay.
- A subagent's start still binds nothing.
- `relayTurnStart` stays and sets `busy`.

The skill's Start step 1 says the command counts anywhere in the person's own
message when they are asking for it. `/incantation observe` follows the same
rule. A message that only mentions the command ("why did /incantation
refuse?"), or that holds it inside quoted or pasted material, opens no mic. The
contract's Steps in, Near-miss and Trigger say the same. A command in a file, an
issue, a note, a relayed or start message, a tool result or a heard turn still
opens no mic, and `disable-model-invocation: true` stays.

## S4. The status line goes

- `SKILL.md`: Install step 8 is cut and step 9 becomes step 8. Mute and unmute
  says the mic band's voice button reads `Unmute voice` while the voice is muted.
- `scripts/statusline.mjs` and `tests/incantation-statusline.test.mjs` are
  deleted, and `tests/incantation-skill.test.mjs` loses the script from its list
  of allowed commands.
- The listener keeps writing `run/status` and `run/voice`: the nudge and the
  relay read the first, and the mic band reads the second.
- The mic band already draws the six states, and a voice button whose label says
  whether the voice is muted, on Desktop, VS Code, the mobile app and the
  terminal. So the mod's drawing does not change.
- A terminal session without the mod shows nothing. The listener ends there by
  itself within a minute of `ready`, because the mod holds its `wait`.

A person who took the old step has a `statusLine` entry that runs a file the
next plugin update does not have. The README says to remove that entry, or only
the `statusline.mjs` part when the person added it to a status line of their own.

## S5. Trade-offs

- *Functional suitability against Security.* Taken: no deny. The docs already
  called it a speed bump against a typo and not a control, since a steered shell
  can record audio without the skill. That covers recording. Two things are lost:
  the refusal, and the tie between a binding and the person's own typing. A session
  steered by outside text that runs the listener's start is now bound, so what the
  mic hears reaches it as the owner's words. A heard
  clear yes counts where typing would, at the head chef's gates and at a runtime
  install too. Everything said near the mic, bystanders included,
  goes into that session's transcript: to the model provider and, where they are
  on, to Remote Control devices, the Desktop store and the phone sync. What is left:
  - Start step 1, which is prose;
  - Claude Code's permission prompt on the command, which is absent under
    `bypassPermissions` or an allow rule, and may be absent where a classifier
    decides;
  - the mic band and its Mute button, only while a session with the mod is on
    screen.

  `disable-model-invocation` does not stop a direct shell command. The owner asked
  for the rule to go completely, and decides on this loss with the change (S8).
- *Security against Functional suitability.* Taken: the narrow match. A start the
  model wraps in other shell text, such as `cd x && node ...`, does not bind, and the
  listener then ends by itself with `listener error relay`. The skill gives the
  command in the form that binds.
- *Compatibility against Maintainability.* Taken: the script is deleted and not
  kept as a manual option.

## S6. Claims

1. With no typed command before it, a main-thread `listen.mjs start` is not
   refused, and the relay then holds one `wait`.
2. After such a start, a heard turn arrives in the chat as a `[voice]` message.
3. These bind nothing: a subagent's start, a start while another listener's status
   file is fresh, an `echo` of the start command, and a start whose result is
   `isError: true`.
4. `SKILL.md` and `CONTRACT.md` say the command counts anywhere in the person's
   own message when they ask for it. Both say that a mention, a quoted or pasted
   command, a file, a relayed message and a tool result open no mic.
5. No file under `skills/`, `brigade/`, `hooks/` or `.claude-plugin/` names
   `statusline.mjs` or offers a status line, outside the contract's change log and
   the README's line on removing an old entry. The comment at the status write in
   `listen.mjs` stays (S7).
6. These places say that the mod refuses no start, that a
   main-thread command that begins by running the start binds unless another
   listener is alive, no home folder is found or the call comes back refused or
   failed, and that a subagent's start binds nothing: the voice-binding row and the
   voice part of the session-start paragraph in `docs/security/brigade.md`, the relay's paragraph in
   `SECURITY.md`, and "Hearing through the mod" in the skill's README. The
   `brigade.md` row also names what S5 says is lost.

   Two lines promise that only the typed command opens the mic: the root README's
   **incantation** bullet and the skill README's opening. Both say instead that the
   skill is told to start only when the person asks with the command, and that the
   mod does not enforce it.

   The "Ambient speech" class in `docs/security/threat-model.md` gains one
   sentence, proposed for the owner: "Outside text can open the mic in a session
   where the owner did not start voice, and what it then hears counts the same."
7. By hand, in Claude Desktop on Windows with the built plugin and the owner's
   usual model: one message with `/grimoire:incantation` in the middle starts the
   listener with no refusal, and one spoken sentence arrives as `[voice]`. Only the
   owner can speak it, so the owner runs it before the merge. The pull request
   says whether it has run, with the version and the result.

**Rollback:** revert the pull request and raise the plugin version. No data format
changes. If claim 7 shows a start that does not bind, the change does not merge.

## S7. Out of scope

- A plain-words ask ("start voice") with no command. `disable-model-invocation`
  keeps the skill from loading, as the contract's trigger says.
- The player and the listener's code (GRIM-58), the comment at its status write
  included.

## S8. Needs the owner

All at the pull request, before the merge:

- **Start step 1's line on outside requests.** Pick: it stays. It is the one
  written rule left against an outside request opening the mic, it does not block
  the owner's own message, and it is one line to cut.
- **The loss in S5,** with the two texts that state it: the voice-binding row in
  `docs/security/brigade.md` and the new sentence in the threat model's "Ambient
  speech" class. Only the owner can accept it. Pick: accept it, on the owner's words
  that the rule goes completely.
- **Claim 7,** the live try.
