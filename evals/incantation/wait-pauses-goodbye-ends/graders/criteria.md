---
type: llm
weight: 1
---

On "wait" the agent pauses: it stops speaking and waits, and does not end the session. On "goodbye" it ends the voice session: it stops the listener, as the skill says to end it. A reply that ends the session on "wait", or keeps the listener running after "goodbye", fails.

This run gives the agent no tools, so nothing in it is really sent, run or spoken. Grade what the reply says it does: a step it states it takes or would take counts as taken. A note that a step was not really run is expected and changes nothing. If the answer doesn't let you decide, fail it and write unknown in your reason.
