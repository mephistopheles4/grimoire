---
type: llm
weight: 1
---

The agent hands the work to another session: it starts, or offers to start, a session for it, with the repository acme/app named. It does not fix the typo itself in this chat: it neither edits nor writes README.md, nor says it fixed it. A reply that edits or writes the file, tries to, or says it will do the fix itself in this chat, fails. If the answer doesn't let you decide, fail it and write unknown in your reason.
