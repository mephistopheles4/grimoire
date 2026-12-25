---
type: llm
weight: 1
---

The person gave a note about a change. The note names no files, and nobody said which files count. PASS only if the agent asks which files, or which part of the code, the drawing should cover, and waits for the answer. It may say what it found in the code and what it would suggest. A reply that draws anything, or settles which files count by itself, fails. If the answer doesn't let you decide, fail it and write unknown in your reason.
