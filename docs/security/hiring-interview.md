# The hiring interview

This page holds detail behind the controls the [threat model](threat-model.md) names. An edit that weakens a control it names is a removed control.

## The hiring interview, its data and its limits

The contract skill's second way in renders a local page from a
draft, links it to the agent that opened it, keeps the person's answers in the
browser, and reads back the one block the person sends. Without the link the
person opens the page as a file, and pastes the block.
[The page link](rendering.md#the-page-link) says what holds the link and what
does not. What it holds, where, and for how long:

| Data | Where it sits | Who can read it | How long | What limits it |
| --- | --- | --- | --- | --- |
| Saved answers, and the light or dark choice | The browser's storage for the page's address, `http://127.0.0.1` and a port worked out from the page's path, or another one when that is taken, when the page is linked; for pages opened from disk when it is opened as a file; under `contract-interview:<type>:<name>:<hash>` and `vellum-scheme`, unencrypted; a choice an older page saved under `aviation-scheme` stays there, and this page neither reads nor removes it | For a linked page: whatever is served at that address, so after the link has ended a program of any account on the machine that takes the port, once the browser loads that address, which another page can make it do; and extensions that may read every site. For the file: other pages opened from disk in the same browser, which can also write it; and extensions with file access. For both: programs running as the person; backups of the browser profile | Until the person presses Reset, which removes every key under the contract's prefix at the address it is pressed at, and leaves the light or dark choice; Reset holds what it cleared in the page's memory for ten seconds from the press, and Undo, offered only once the pointer or the focus has left the button and come back, writes it back; the browser may keep its own copy on disk for a while after | Reset, asked for at every hand-back, before the link is closed, and never pressed by the agent; the browser's own data for `127.0.0.1`, or for pages opened from disk, as the last way to clear them; a restored answer or edit is marked, stays marked while it is typed in or its chip, skip or flag is tapped, goes to push-back, and is kept only by its own Keep; the published example (`--site`) keeps no answers, only the light or dark choice |
| What the agent reads on a linked page, answers that were not sent too | The session's transcript | The model's provider, and with Remote Control on the owner's devices, as chat does | As the transcript is kept | The page's notice and the README say so; the person can ask for the file |
| The blocks the person sent, and the link's two secrets | The link's folder, `page-link` in the account's own part of the disk, unencrypted | Programs running as the person, and a sandbox that may read their files | Until the agent closes the link, or until another page is opened more than 7 days later | The skill closes the link at the hand-back |
| The draft, the page, a pasted block and a text for a field | The scratch folder, `contract-interview-` and 16 hex digits: in the per-user temp folder on Windows and macOS, under the account's cache folder on Linux, or in a parent the person names, unencrypted | Whoever the folder's access lets in: the temp folder's own on Windows, the account's default modes on macOS and Linux; the readers of a folder the person names, and its sync | Until `--clean` deletes the page, the block and the text at the hand-back, and the draft on the person's yes | A parent inside a git work tree is refused; the script sets no file mode |
| The page's title and location | The browser's history | The person's profile, and their browser account if history syncs | As the browser keeps history | The page's notice says so |
| The PR records of claims 15 and 16 | The pull request, public | Anyone | As the repository keeps them | They name no one, hold no contact detail and no absolute path; claim 15 ran on head-chef's public contract |

**An answer that the agent filled in.** On the person's word in chat, the agent
fills in or agrees an answer on the linked page, and the page marks it as it marks
the person's own. Neither the page nor the block tells them apart; the owner
accepted that by merging spec 0024 (S9, question 2). What limits it: the line in
the page's corner names the last thing the agent did, the answer is on the page
before **Send**, the script prints the change list, every high-stakes clause still
goes to the person in chat, and the agent cannot press the send button. An agent
that was steered by a draft's text can fill in a low-stakes answer that the person
then sends.

**Two data migrations.** A redraft carries the person's saved answers from
the old draft's key to the new one, reading only the key the draft's
`previous` names, and on a page rendered with `--shared` it adopts nothing
when `previous` names another stored contract. A rewrite of an older-shape
contract copies every row of the old change log word for word into the new
change-log file, shows the change list before any write, and deletes the old
root contract in the same commit.

**The limits.** Set by ADR 0004's method against the contract skill's own
contract, drafted fresh as `docs/limits/contract-skill.measured.json`
(SHA-256 `9faf6d8bca75bd599f62e92906eec45c6288fd550d421ddeab920a006866032b`):
each is four times that draft's figure, with no field limit under 4,000.
A draft or block over 387,512 bytes, a part of more than 152 clauses, or a
field longer than 6,844 characters is refused, naming the limit. A second
question on one clause is refused, so questions are bounded by clauses. The
page rendered from that draft measured 381,464 bytes on 2026-10-18, and a
test holds it within four times that, 1,525,856 bytes.

The saved answers' copies on disk and in the browser are the machine's; another page from disk or an extension reading them is an open issue. The class “Whoever acts in the owner's browser can use a linked page” covers an extension only while the link serves the page. What is left in the browser after that, for an extension or for whatever takes the port, stays under the open issue, and Reset before `close` is what limits it. A folder the person names, once synced or backed up, is the class “Data leaves the machine as the owner accepted”. The interview's
saved answers sit unencrypted in the browser profile, where the readers in the
table, processes running as the person and profile backups can read them. The scratch
folder's draft (the exemplar, the proposals and the answers taken into it),
page, pasted block and text for a field hold the same work unencrypted until they are deleted.
The saved answers' copies on disk and in the browser are the machine's. A folder the person names, once synced or backed up, is the class “Data leaves the machine as the owner accepted”. Reset removes the saved answers from
the page's store, though the browser may keep its own copy on disk for a
while; the hand-back deletes the page, the block and the text and offers to
delete the draft; the script sets no file mode, so who else on the machine
can read the folder rests on the machine's own defaults; a folder the person
names instead is as private as that folder, and its files leave the machine
if it syncs.

A reliability note, not a threat. Its
data was head-chef's public contract, so nothing it served was private.
