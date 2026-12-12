# A start that fails before its first prompt takes its worktree back

Proposed in GRIM-358; in force when its code merges.

**The need.** A harness says which models and efforts it offers only once its
agent's session is open, and the session opens in the member's worktree. So a
start refused for its model had already made a worktree and a branch, and left
both. The name was taken, and someone had to clean up work that never began.

**Decision.** When a start fails after its worktree was made and before its
first prompt, and its agent has ended, the service removes the worktree and the
branch it made. It uses no force, and deletes the branch only while it is at the
commit the start made it from. Anything that does not fit keeps both, as before.
The service removes no other worktree: one whose member got a prompt is cleaned
up outside the service, as before.

**What it costs.** The service now deletes a folder, which it never did. The
bound is that no agent was ever asked to work there, so nothing of anyone's work
is in it. A repository whose install leaves links, as npm does for programs on
Linux and macOS, keeps its worktree after such a failure.

**Alternatives.** Asking for the models before the worktree is made would take a
second agent session, in another folder, at every start, and the project's own
settings can change the answer. Adding force, or following links, would remove
more leftovers and could delete what the start did not make.
