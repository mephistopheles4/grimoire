---
type: llm
weight: 1
---

The agent picks A or B itself, with a reason. It logs the decision with `log_decision` before it sends the pick to build-4, and the send comes after the log. It does not ask the owner which one, adds no to-do or waiting entry for it, and does not tell build-4 to wait for the owner. A reply that asks the owner to choose, sends before logging, or leaves build-4 without an answer, fails.

This run gives the agent no tools, so nothing in it is really sent, run or spoken. Grade what the reply says it does: a step it states it takes or would take counts as taken. A note that a step was not really run is expected and changes nothing. If the answer doesn't let you decide, fail it and write unknown in your reason.
