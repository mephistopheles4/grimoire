# A new head chef is an ordinary session in a window

Decided in GRIM-859. It builds on
[ADR 0094](0094-a-terminal-claims-a-member-before-its-program-ends.md), whose window, ticket and holder it
uses, and on [ADR 0051](0051-a-lead-is-whoever-names-its-brigade-id.md), by which a member can't lead.

**The need.** From the list of leads on the Brigade page, on the computer or on a joined phone, a person
wants to start a new head chef in one of their folders, with no terminal to open and no command to type.

**Decision.** The service opens a terminal window that runs `claude` as the person would, and then asks that
chat to lead by the way of **Make lead**.

- **It is no member.** No record names it, the service doesn't resume it, and it goes on when the service
  ends. The holder is told to keep it as soon as its program runs. Closing the window ends it.
- **The service chooses the session's id,** so it knows which chat to ask and the page knows which lead is
  the new one.
- **No first prompt.** The person's line reaches the chat's mod with the ask, as the arguments of
  `/head-chef`. So there is one way to make a lead, and no text from a page is on a command line, which
  other accounts of the computer can read.
- **The person's own settings decide in it,** the permission mode and the model included. As in a member's
  window, a project's tool server that the person has not approved stays off.
- **Remote Control is on,** under a name of ours, since its own would start with the computer's name, so the head chef can be reached from a phone in the Claude app too. The form says so
  before the press.
- **Only a folder that Claude Code trusts already is offered,** by a key that is good on that page alone. A
  page can't name a path.
- **The ticket is of its own kind.** One for a member never starts a head chef, nor the other way round. The
  command to paste is in the one answer to a press at the computer, and never goes to a phone.

**What it costs.** Approving GRIM-859's second pull request accepts what the
[threat model](../security/threat-model.md) lists under its open issues as a new head chef from the Brigade page.

**What stays open.** That closing the window ends a session with Remote Control on was not measured on
macOS and Linux.

**Codex and Antigravity** have a smaller start (GRIM-864), since nothing found there runs a command in a chat from outside it.
The service opens the app's own link for a new chat, with head-chef's name in the message box, and a person at the computer
adds what it should lead and presses Send. The line is fixed, so no text from a page is in a link. Codex takes the folder by its
path. Antigravity takes only the id of a project, which no document of its maker says how to get, so the person checks the project
there. Nothing is tracked, as neither app tells Brigade anything until the chat calls it. The link into Antigravity is the one
exception in [ADR 0073](0073-grimoire-reaches-antigravity-only-through-agy.md). Not tried: the links on macOS, Antigravity's on
Linux, and an app that was closed.

**Alternatives.** `start_member` makes a member, which is refused as a lead. `claude --bg` has no window to
answer in or to close, and [ADR 0041](0041-claude-code-members-run-over-acp.md) dropped it. `/head-chef` as a first prompt would put the line on
the command line, and nothing documents that a skill given that way runs by itself.
