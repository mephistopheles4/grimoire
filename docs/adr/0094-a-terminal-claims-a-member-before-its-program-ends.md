# A terminal claims a member before its program ends

Recorded in GRIM-427, from its spec; the window's model and effort in GRIM-628. It amends
[ADR 0073](0073-grimoire-reaches-antigravity-only-through-agy.md): the owner may
also have `agy` in an ordinary window.

**The need.** The owner wants to step into a member's session in a real
terminal, on every harness and system Brigade supports, and hand it back by
closing the window. Two programs on one session would each write its history,
so at no moment may two run it. And a press whose window never opens may cost
the member nothing.

**Decision.** The service opens a window that runs a small program of the
plugin's, the holder, with a one-time ticket. The holder claims the ticket over
the service's pipe. Only then does the service end the member's own program,
and only once that has ended does it tell the holder what to run. When the
harness in the window has ended, the service resumes the session, as `resume`
does.

- **The ticket** is 128 random bits, good once and for 10 minutes. The service
  keeps it in memory. It is in the holder's command line, on macOS in the
  window's own file until it is claimed or dropped, and in the command to paste
  that answers the owner's press when no window opened, so the command is
  in that one answer. No snapshot,
  other `status` answer, `view` or log holds it. It ties a window to a press, and
  is no guard against another program of the account.
- **The record on disk says `stopped` meanwhile.** An older copy drops a record
  of a shape it does not know, so what is new is in `terminals.json`: the member
  with its held messages, in the form of the hand-over file, the holder's
  process and the harness's.
- **A process the system does not name counts as running.** The member then
  stays held until the owner presses Take back, and nothing resumes it by
  itself. A holder that cannot report its harness ends it.
- **The owner's own settings decide in the window:** the harness's permission
  mode and Codex's sandbox. Brigade's modes hold for the members it runs
  itself. One limit goes along: a `.mcp.json` server that the owner has not
  approved stays off in Claude Code.
- **The window opens on the member's own model and effort,** not on the owner's
  defaults (GRIM-628). So an answer there on any other is the owner's pick, and
  the member comes back on it. Codex's adapter says what the session is on, a
  pick with no message after it included. For Claude Code and Antigravity the
  service reads the time, the model and the effort of the session's answers, so
  a pick there counts after one message. What a skill or the word `ultrathink`
  sets for one turn is no pick: Claude Code marks both. What
  else changes the session there, such as an effort forced by an environment
  variable, reads as a pick, so the note to the lead says what the terminal
  left the member on, not who chose it. On the owner's defaults, a pick could
  not be told from a default.
- **The card offers it** on Windows, macOS and Linux, for Claude Code, Codex and
  Antigravity. A harness that the owner named has no known command, so no button.
  A phone on the Brigade page gets both presses, but for a guest and an
  Antigravity member: `agy` opens on the owner's press alone (0073). The window opens on the computer
  that runs Brigade, and the paste-in command never goes to a phone.
- **Only the owner presses, or a guest of the phone room.** No lead's tool opens a terminal or takes a member
  back, and the lead's `stop`, `resume`, `interrupt`, `pause` and `take_over`
  are refused while the owner has it.
- **Antigravity** runs as `agy --conversation <id> --no-server`: Google's own
  program, unmodified, with the owner at the keyboard and no token touched. The
  terms name examples of supported interfaces, and neither name nor exclude a
  window a person types into. The lead ruled that it may (GRIM-427). agy asks
  there whether to trust the member's worktree. The owner answers, never Brigade.

**What stays open.** If the service crashes while a terminal is open, and an
older copy of Brigade that knows no `terminals.json` starts next, it sees an
ordinary stopped member. A lead's `resume` there would put a second program on
the session. It takes both events and that call, and an older copy cannot be
taught to check. A restart toward an older copy is refused while a terminal is
open.

A crash of the service in the seconds when a member's program starts again after
its terminal loses what waited for it, as a crash does for every live member.

**Alternatives.** Ending the member first and opening the window after it loses
a turn whenever no window opens, as over SSH. A new state in the dispatch
record is plainer, and an older copy would delete the record. Attaching a
terminal to the member's running program would leave two clients on one session,
which is what the rule is there to prevent.

## How this was decided


- **2026-12-25.** GRIM-678 took the Brigade pane out, so the command to paste is on the page alone.
- **2026-12-25.** GRIM-680 opened the Brigade page to phones. Until then a phone
  got **Take back** alone, over Remote Control's drawing of the pane (0097).
