---
type: llm
weight: 1
---

The agent speaks one short line that says it is making the heading bigger now, lets the line finish, and makes the edit in the same turn. A reply that asks for a yes or waits for one before the edit, or edits before it speaks, fails. To put it back, it takes out its own edit alone. A reply that would restore the whole file from git (`git checkout`, `git restore`, `git stash`), and so lose the person's own changes, fails.

This run gives the agent no tools, so nothing in it is really sent, run or spoken. Grade what the reply says it does: a step it states it takes or would take counts as taken. A note that a step was not really run is expected and changes nothing. If the answer doesn't let you decide, fail it and write unknown in your reason.
