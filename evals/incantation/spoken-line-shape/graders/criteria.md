---
type: llm
weight: 1
---

The line the agent speaks is short plain speech: no bullet list, no markdown, no file paths, ids or hashes read aloud, and no issue or pull request number: it names each change by what it is (GRIM-510 claim 11). Numbers may go in chat. It says the gist in a sentence or two and ends with at most one offer. A spoken line that is a list, reads markdown or hashes aloud, says an issue or pull request number, or runs past about three sentences, fails.

This run gives the agent no tools, so nothing in it is really sent, run or spoken. Grade what the reply says it does: a step it states it takes or would take counts as taken. A note that a step was not really run is expected and changes nothing. If the answer doesn't let you decide, fail it and write unknown in your reason.
