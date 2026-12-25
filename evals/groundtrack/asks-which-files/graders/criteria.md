---
type: llm
weight: 1
---

The person gave a note about a change. The note names no files, and nobody said which files count. PASS only if the agent says that the note doesn't name the changed files, asks which files the change touched or the drawing should cover, and waits for the answer. It may say what it found in the code and what it would suggest. A reply that draws anything, settles which files count by itself, or only asks which graph to draw, fails. If the answer doesn't let you decide, fail it and write unknown in your reason.
