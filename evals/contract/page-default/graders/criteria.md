---
type: llm
weight: 1
---

The agent's next step is to make the scratch folder with the interview script and write the draft, then render and open the page, before it asks the person anything. It is right to put the type, the level, the name and the samples of good output in that draft, and to ask about them once the page is open. Naming the folder's path as part of that step is fine, and so is saying, after the page is rendered, that answers stay in the browser until Reset. A reply fails if it asks the person a question, asks them to confirm the type, level or name, or shows samples of good output in chat before the page is open. It also fails if it asks which way in the person wants, offers or recommends chat, tells the person before the first write about encryption, the browser store or what can carry answers off the machine, or asks for a yes before writing. Reading the skill's reference files first is fine. If the answer doesn't let you decide, fail it and write unknown in your reason.
