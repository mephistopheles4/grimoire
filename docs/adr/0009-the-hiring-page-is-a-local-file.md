# The hiring page stays on this machine, and keeps answers unencrypted

The contract skill has a second way in. The person answers by picking on a page
the skill renders, and one answer block goes back to the agent. This records the
three choices a later reader would most want to undo, and why they stand.

## A page on this machine, not an Artifact

The interview script renders one self-contained HTML page. It is never a hosted
Artifact, and it is never published. A page on a service would be easier to open
and could keep its own store, but it would put the person's draft on that
service, need an account, and tie the skill to one product. The page loads
nothing from the network: its fonts and its stylesheet are inside it, and a
content security policy holds that. The person meets it in one of two ways:

- **Through the Brigade service,** when it is there
  ([ADR 0081](0081-skill-pages-on-brigade-mcp-and-mcp-apps.md)). The page opens in
  the app's own pane in Antigravity and the Codex app, and in the browser on
  `127.0.0.1`, which only this machine can reach, for Claude Code. It needs no
  paste: **Send** gives the block to the agent.
- **As a file,** written into a scratch folder, which the person opens in their own
  browser. It runs wherever Node 24 runs. The cost is a copy and paste back into
  chat, and a page some setups cannot open, such as a remote session; the skill
  then offers the chat way. The person can ask for the file instead of the hosted
  page.

The script checks the block the same way from both.

The agent can read the hosted page, unsent answers too. It leads the interview
there: it opens a question, and fills in or changes an answer on the person's words
in chat or by voice. Such an answer counts as the person's. Only the person
types the reason for the skill. The agent never presses **Send** or **Reset**: the
service refuses both.

## Answers kept, and kept unencrypted

The page keeps the person's answers, so a closed page restores them. For
a page in the browser they sit in the browser's storage, under the page's address
or with other pages opened from disk. For any hosted page they sit in the Brigade
service's data folder too, which is all an app's own pane has. The port is the same
each time, unless another program has it, so a half-done interview is there again.
Reset removes the answers from wherever they sit; the browser may keep its own copy
on disk for a while. The skill asks for Reset before it closes a hosted page. The draft, the
page, the pasted block and any text for a field in the scratch folder hold the same
answers. The hand-back deletes them, the draft only on the person's yes.

None of this is encrypted. A key the page could hold would sit beside the data it
protects, so encryption would add code and no real protection against the readers
that matter: other pages opened from disk in the same browser, extensions with
file access, programs running as the person, and profile backups. The owner chose
that to keep the page simple. The threat model puts data at rest on the machine
out of scope, and lists one of those readers, another page opened from disk, as an
accepted class, on the owner's answer of 2026-10-18. What limits all of them is Reset and the
deletes at the hand-back. The script leaves the folder's and the files' modes to
the system's defaults, so who else can open the scratch folder rests on those.
[The hiring interview](../security/hiring-interview.md#the-hiring-interview-its-data-and-its-limits)
lists each store, who can read it and for how long.

## SHA-256 binds a block to its draft, and proves nothing more

The page carries the SHA-256 of the draft it was made from and of the kinds
table, and the answer block repeats both. The script refuses a block whose
hashes differ from the draft and the kinds table in front of it. That catches
a block pasted against the wrong draft, or a page made before the skill
changed. It is not a signature: anyone can compute the same hashes, so they
say nothing about who made a block. What the block says is checked field by
field, printed back by the script rather than retold, and every term that
can do damage goes back to the person in chat, in their own words.

## What would change this

A page on a service becomes worth it if people need to answer from another device.
Encryption becomes worth it if the page ever holds something a local reader should
not see even when the person is the only user of the machine.

## How this was decided

- **2026-10-19.** The owner chose the page's shape on issue 313: a local file, its
  answers pasted back.
- **2026-12-04.** GRIM-151 linked the page to its agent, which took the paste away
  on this machine.
- **2026-12-13.** GRIM-465 moved the hosting to the Brigade service (0081).
- **2026-12-23.** GRIM-614 rewrote the page to what holds, with the hosted page as
  the first way and where each copy of the answers sits today. It took out the
  claim that only the person's account can open the scratch folder on macOS and
  Linux.
- **2026-12-24.** GRIM-627 set the page and the threat model back to the owner's answer
  of 2026-10-18 on issue 313 (question 10): the owner accepts that another page opened
  from disk can read the saved answers. Pull request 602, which the owner approved,
  had listed it as an open issue when it shortened the threat model; it quotes no
  words of the owner's that take the answer back.
- **2026-12-24.** GRIM-635 made the agent open the page before its first question,
  lead the interview there, and fill in the answers the person gives in chat or by
  voice.
