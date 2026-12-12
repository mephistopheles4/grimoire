# An edit's errors come unasked and hold nothing up

Recorded in GRIM-375 from spec 0027, still in force.

**The need.** An agent that breaks a type in a file rarely asks for the file's
errors, so it goes on without knowing.

**Decision.** An app's hook asks the service after each edit, and the agent
gets the errors that edit brought to the edited file. The service asks the
language server about the old text and the new text in one use and tells the
difference. An error that another file's change brought, or whose line only
moved, is not told as this edit's.

No edit is held up. An answer that comes too late says nothing then, and the
error comes with the chat's next edit. The service's own TypeScript answers in
every app, the project's never.

**What it costs.** A language server runs for each project an agent edits. An
error that the edit causes in another file is not told. The errors reach the
agent also where the owner would have refused a call of the code tools.

**Alternatives.** A comparison with the errors last seen blames old errors on
the edit. A check at the turn's end costs a turn and looped in Antigravity.
Errors in other files would, in a change over several files, tell the agent of
its own plan.
