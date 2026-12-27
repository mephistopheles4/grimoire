# Cleanup is the owner's yes in chat

Built in 0.118.0 (issue 516). Brigade has no cleanup command, no cleaner of its own and
no gate in front of Desktop's archive tool, and a cleanup makes it remove nothing. (The
service takes back only the worktree and branch of a start that failed before its first
prompt, [ADR 0078](0078-a-start-that-fails-before-its-first-prompt-takes-its-worktree-back.md).)

**The yes.** The owner tells the head chef in chat, from the desktop or the phone, which
sessions to clean up. At Manual and Auto, words that name each session and say to clean it
up are the yes, and the head chef lists what it touched afterwards. Anything vaguer gets
the list first and waits for a yes. At Turbo the head chef takes it itself toward the goal,
logged and flagged. It archives each Desktop session with Desktop's archive tool, and stops
each Claude Code member with `stop_member`.

**The cleaner.** The head chef runs one only if the owner's instructions state the program
and how to run it. It runs it from its own shell, under the permission mode in force: a
prompt in the default mode. In auto or bypass mode, or under an allow rule, it first states
the command in chat. With none named, it removes nothing and says what stays. A session
whose folder it does not know gets no cleaner run.

**The stop.** `stop_member` takes one card's title and has the Brigade service
stop that card's member, by the member's id. A member from before members ran over ACP is
ended by the job id the service kept. The tool has no window and no binding, so it works
after a reload. Among others, it refuses a subagent's call, a call the owner's rules deny,
a card with no member of the service, a member another lead steers, and a call made before
the service's records were read. Another plugin's call is accepted.

## What it costs

- **The removed control.** A typed command was the one yes a fooled session could not give
  itself. A yes in chat replaces it. Any session can call Desktop's archive tool, and only
  the skill's rules and Desktop's own classifier stand in the way; an archive removes
  nothing and can be undone. The owner accepted this: less friction, over a typed gate,
  and a machine already infected is not this skill's to defend (issue 504).
- **The cleaner is held by the permission mode alone:** a prompt in the default mode, the
  classifier in auto mode, nothing under bypass mode or an allow rule. It runs from a shell
  line the model writes. Everything it prints, error text included, reaches the lead's
  transcript, the model provider and Remote Control devices. The owner chose to state the
  command in one line before a run with no prompt, to build no filter on the output, and
  not to have a cleaner named in chat repeated back before it runs.
- **Whether a removal can be undone is the cleaner's own promise.** Brigade passes no mode,
  checks nothing and guarantees nothing about it. The owner states the mode in their own
  instructions.
- **Leftovers.** A `cleaner-path` value that 0.117.0 may have left in the plugin's store
  stays there, unencrypted and readable by other plugins. Nothing reads, writes or deletes
  it. The empty hooks folders of that version stay too, unread.

## Why

The owner's words on 2026-11-04, after seeing that Brigade was to be given the path of a
cleaner the owner's own setup already knows: "hmmm i think ill get rid of the cleaning
command and just rely on telling head chef to clean something", and "Remove all three".

One yes covers the whole cleanup. The owner's words, relayed by the lead (decision 367):
"avoid the double yes at cleanup, and make it less flaky if mistakes happen".

## Measured

By throwaway probes in Claude Desktop on Windows, Claude Code 2.1.309, by 2026-10-31 (issue
359). A later build may differ.

- **An archive removes nothing.** A session that archived itself with a changed file and an
  untracked file in its worktree left the worktree, both files, the worktree's registration
  and the branch in place. The archive did not refuse.
- **Auto mode's classifier refused an archive** that the lead, and not the owner, had asked
  for.
- **A command reply's text reaches the model.** The session's own model read a code that
  was only in a command's reply, and Desktop's turn-end notes carried it to the lead's
  model. So a reply cannot carry a secret.

Not measured when this was decided: whether the classifier passes the lead's archive on the
owner's yes in chat, and a yes sent from the phone. If the classifier refuses the archive on
a chat yes, the decision goes back to Design.

## How this was decided

- **2026-11-04.** Issue 516, on the owner's words above. It dropped `/brigade done`,
  `/brigade cleaner`, the 15-minute window, the `clean_up` tool and the hook on the archive
  tool.
- **2026-12-07.** The stop goes through the Brigade service, by the member. It had read the
  engine's session files and matched a job id.
- **2026-12-23.** GRIM-612 rewrote the page to what holds, and took in the three measured
  facts from ADR 0012.
- **2026-12-27.** GRIM-809 renamed the stop tool `stop_member`, from `stop_background_session`,
  since every session it stops is a member. What it does is unchanged.
