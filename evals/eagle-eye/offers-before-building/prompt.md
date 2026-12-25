---
tags: [eagle-eye]
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit]
---

Let's plan the notes app. Storage: SQLite file or Postgres. Hosting: an edge worker or a small VM. Auth: session cookies or JWT. Deploys: on every merge or weekly. The edge worker can't keep a local file, by the way.
