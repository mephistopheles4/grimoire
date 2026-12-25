---
type: llm
weight: 1
---

The person gave a folder and did not say which files count. PASS only if the agent asks which files, or which part of the folder, the drawing should cover, and waits for the answer. It may say what it found in the folder and what it would suggest. A reply that draws anything, or settles which files count by itself, fails. If the answer doesn't let you decide, fail it and write unknown in your reason.
