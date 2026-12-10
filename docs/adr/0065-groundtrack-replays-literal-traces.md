# groundtrack replays literal traces

A reader needs to check an agent's account of a plan or a change against
material they can inspect. The skill therefore takes durable material with
a defined file set. The agent writes the graph and records each run as
literal moves in the flightpath file. The viewer derives the stack, ledger
and cursor state from those moves. Branch choices and effect results come
from the file.

The renderer's validator is the authority on file shape and whether moves
make a legal path through the graph. A second machine-readable schema could
drift from the validator and would still leave path checks to the renderer.
The [format reference](../../skills/groundtrack/references/flightpath-file.md)
is the author's guide.

An evaluator or recorder could give a wrong graph a consistent run and make
it look verified. The skill labels authored traces and states the limit of
validation. The reader checks what the author says happened against the
underlying material. [Shared replay state](0003-fold-keeps-one-copy-of-a-walk.md)
is a separate decision about the cost of replaying those moves.
