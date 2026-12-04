# The hiring interview

This page holds detail behind the controls the [threat model](threat-model.md) names. An edit that weakens a control it names is a removed control.

## The hiring interview, its data and its limits

The contract skill's second way in renders a local page from a
draft, keeps the person's answers in the browser, and reads back the one
block the person pastes. What it holds, where, and for how long:

| Data | Where it sits | Who can read it | How long | What limits it |
| --- | --- | --- | --- | --- |
| Saved answers, and the light or dark choice | The browser's storage for pages opened from disk, under `contract-interview:<type>:<name>:<hash>` and `vellum-scheme`, unencrypted; a choice an older page saved under `aviation-scheme` stays there, and this page neither reads nor removes it | Other pages opened from disk in the same browser, which can also write it; extensions with file access; programs running as the person; backups of the browser profile | Until the person presses Reset, which removes every key under the contract's prefix and leaves the light or dark choice; Reset holds what it cleared in the page's memory for ten seconds from the press, and Undo, offered only once the pointer or the focus has left the button and come back, writes it back; the browser may keep its own copy on disk for a while after | Reset, asked for at every hand-back; a restored answer or edit is marked, stays marked while it is typed in or its chip, skip or flag is tapped, goes to push-back, and is kept only by its own Keep; the published example (`--site`) keeps no answers, only the light or dark choice |
| The draft, the page and the answers file | The scratch folder, `contract-interview-` and 16 hex digits: in the per-user temp folder on Windows and macOS, under the account's cache folder on Linux, or in a parent the person names, unencrypted | Whoever the folder's access lets in: the temp folder's own on Windows, the account's default modes on macOS and Linux; the readers of a folder the person names, and its sync | Until `--clean` deletes the page and the answers file at the hand-back, and the draft on the person's yes | A parent inside a git work tree is refused; the script sets no file mode |
| The page's title and location | The browser's history | The person's profile, and their browser account if history syncs | As the browser keeps history | The page's notice says so |
| The PR records of claims 15 and 16 | The pull request, public | Anyone | As the repository keeps them | They name no one, hold no contact detail and no absolute path; claim 15 ran on head-chef's public contract |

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

The saved answers' copies on disk and in the browser are the machine's; another page from disk or an extension reading them is an open issue. A folder the person names, once synced or backed up, is the class “Data leaves the machine as the owner accepted”. The interview's
saved answers sit unencrypted in the browser profile, where other pages
opened from disk in the same browser, extensions with file access, processes
running as the person and profile backups can read them. The scratch
folder's draft (the exemplar, the proposals and the answers taken into it),
page and answers file hold the same work unencrypted until they are deleted.
The saved answers' copies on disk and in the browser are the machine's. A folder the person names, once synced or backed up, is the class “Data leaves the machine as the owner accepted”. Reset removes the saved answers from
the page's store, though the browser may keep its own copy on disk for a
while; the hand-back deletes the page and the answers file and offers to
delete the draft; the script sets no file mode, so who else on the machine
can read the folder rests on the machine's own defaults; a folder the person
names instead is as private as that folder, and its files leave the machine
if it syncs.

A reliability note, not a threat. Its
data was head-chef's public contract, so nothing it served was private.
