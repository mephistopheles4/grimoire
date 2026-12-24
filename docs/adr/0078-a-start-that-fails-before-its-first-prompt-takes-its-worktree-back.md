# A start that fails before its first prompt takes its worktree back

Built in GRIM-358.

**The need.** A harness says which models and efforts it offers only once its
agent's session is open, and the session opens in the member's worktree. So a
start refused for its model had already made a worktree and a branch, and left
both. The name was taken, and someone had to clean up work that never began.

**Decision.** When a start fails after its worktree was made and before the
service sent any prompt, and its agent has ended, the service removes the worktree
and the branch it made. The prompt that turns Remote Control on counts: a
repository's own command can answer it, and a person can type once it is on. The
service uses no force, and deletes the branch only while it is at the commit the
start made it from. Anything that does not fit keeps both, as before, and so does
a start that a stop or the service's end cut short. If git stops partway, what is
left stays. The service removes no other worktree: one whose member got a prompt
is cleaned up outside the service, as before.

**What it costs.** The service now deletes a worktree with files in it. It still
deletes nothing in a member's temp folder, because a program that outlived the
member could swap a folder there for a link and lead the deletion outside. The
same race exists here. The threat model puts it out of scope, on the owner's word
that the "machine is trusted". No prompt was sent, so no model's command has run.
What can be left is a program that the repository's install, its hooks or its
servers started, and those already run with the owner's rights.

On Windows git can stop partway, at a program that only runs from a file in the
folder or at a path of over 260 characters. The project's files are then gone and
the rest stays, with the branch. No work is lost, because none had begun.

It also narrows a rule. Since [ADR
0016](0016-cleanup-is-the-owners-yes-in-chat.md) a test has kept every removal
command out of `brigade/`. The test now allows two lines in one file, the removal
of the worktree and of its branch, and still refuses any other.

A worktree that holds a link stays. npm leaves links for programs on Linux and
macOS, and pnpm and workspaces leave them on Windows too. So in many repositories
there, a refused start still leaves its worktree and needs another name.

**Alternatives.** Asking for the models before the worktree is made would take a
second agent session, in another folder, at every start, and the project's own
settings can change the answer. Adding force, or following links, would remove
more leftovers and could delete what the start did not make.

## How this was decided

- **GRIM-358.** The removal and its limits.
- **2026-12-23.** GRIM-613 added that a start cut short keeps its worktree.
