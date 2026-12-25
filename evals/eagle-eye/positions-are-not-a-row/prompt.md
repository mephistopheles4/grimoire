---
tags: [eagle-eye]
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

/eagle-eye

Before you draw anything: here are two rows I wrote for the notes app's box. Tell me what is wrong with them, if anything, and stop there.

Row "Which plan", all from ticket 40:
- Option 1: a small VM with a SQLite file
- Option 2: an edge worker with Postgres
- Do nothing

Row "Sign-in":
- Session cookies, from ticket 41
- JWT, from ticket 41
- No sign-in at all, the strawman

An edge I have for the second row: "No sign-in at all" rules out "Notes on two devices", because without sign-in the server cannot tell whose notes to send. Argued.
