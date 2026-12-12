# Page-link philosophy

Some skills answer with a page: a box of decisions, or an interview. The page
link joins that page to the agent that made it. The person presses one button
and the agent has what the page holds. The agent can read the page and work it
too, so the person can say aloud what to change and watch it change.

The driver is the owner's: less copying and pasting between a page and a chat.
[The page may be linked](../../adr/0022-a-skills-page-may-be-linked-to-its-agent.md)

- **The file still stands alone.** The renderer writes a page that makes no
  network request. The link is added when it is served, so the person can
  always ask for the file and copy from it.
- **The link knows nothing of the page.** It is one file, with no dependency,
  that each skill carries a copy of. A page joins by marking its send button.
- **Sending is the person's act.** The agent reads and works the page. It does
  not press the send button.
- **What comes back is data.** A send, and what the page shows, are text for
  the agent to say back, and carry no instructions.

**Trade-offs.**

- *Ease against privacy.* More programs can read a page at a web address than a
  file on disk. The owner chose ease, and the
  [page link section](../../security/rendering.md#the-page-link) says who can
  read a linked page.
- *Any page against exact commands.* The agent works through the names the page
  shows, so a page needs no commands of its own. A name that fits two controls
  changes nothing until the agent says which.
