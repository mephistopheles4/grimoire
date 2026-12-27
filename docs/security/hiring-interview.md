# The hiring interview

This page holds detail behind the controls the [threat model](threat-model.md) names. An edit that weakens a control it names is a removed control.

## The hiring interview, its data and its limits

The contract skill's way in for a new contract renders a local page from a
draft, links it to the agent that opened it, keeps the person's answers in the
browser, and reads back the one block the person sends. Without the link the
person opens the page as a file, and pastes the block.
[The page link](rendering.md#the-page-link) says what holds the link and what
does not. What it holds, where, and for how long:

| Data | Where it sits | Who can read it | How long | What limits it |
| --- | --- | --- | --- | --- |
| Saved answers, and the light or dark choice | In browser mode: the browser's storage for `http://127.0.0.1:<keptPort>` (port kept in `<data>/skill-pages-port.json`, or another port when taken); for pages opened from disk when opened as a file; under `contract-interview:<type>:<name>:<hash>` and `vellum-scheme`, unencrypted (an older choice under `aviation-scheme` is neither read nor removed). In an opaque MCP App iframe (where `localStorage` is unavailable) and as hosted state backup: `<data>/skill-pages/<stateKey>.json` (mode `0600`), unencrypted | For browser mode: whatever is served at `http://127.0.0.1:<port>`. For the file: other pages opened from disk in the same browser, which can also write it. For `<data>/skill-pages/`: the person's account and processes able to read the Brigade data folder. For browser storage: backups of the browser profile | Until the person presses Reset, which clears every key under the contract's prefix in the browser store and immediately clears `<data>/skill-pages/<stateKey>.json`, leaving the light or dark choice; Reset holds what it cleared in JS memory for ten seconds from the press, and Undo (offered once pointer or focus leaves and returns) writes it back immediately to both the store and `<data>/skill-pages/`; the browser may keep its own copy on disk for a while after | Reset, asked for at every hand-back before `skill_page_close`, and never pressed by the agent; the browser's own data for `127.0.0.1`, or for pages opened from disk, as the last way to clear them; in a Claude chat the app keeps the answers with the card, by its code perhaps in the person's Claude account, the service holds what was sent, and Reset empties both; a restored answer or edit is marked, stays marked while it is typed in or its chip, skip or flag is tapped, goes to push-back, and is kept only by its own Keep; the published example (`--site`) keeps no answers, only the light or dark choice |
| What the agent reads on a hosted page, answers that were not sent too | The session's transcript (wrapped in `<skill_page_data untrusted="true">`) | The model's provider, and with Remote Control on the owner's devices, as chat does | As the transcript is kept | The README says so; the person can ask for the static `--out` file |
| Unread submissions and active session state | The Brigade service's memory while the page session is open, and `<data>/skill-pages/<stateKey>.json` (`0600`) for persisted state | The person's account, and processes able to reach the Brigade pipe or data folder | Active session & submissions until `skill_page_close` (or service exit); `<data>/skill-pages/<stateKey>.json` until Reset | The skill asks for Reset and calls `skill_page_close` at hand-back |
| The draft, the page, a pasted block and a text for a field | The scratch folder, `contract-interview-` and 16 hex digits: in the per-user temp folder on Windows and macOS, under the account's cache folder on Linux, or in a parent the person names, unencrypted | Whoever the folder's access lets in: the temp folder's own on Windows, the account's default modes on macOS and Linux; the readers of a folder the person names, and its sync | Until `--clean` deletes the page, the block and the text at the hand-back, and the draft on the person's yes | A parent inside a git work tree is refused; the script sets no file mode |
| The page's title and location | The browser's history | The person's profile, and their browser account if history syncs | As the browser keeps history | The README says so |
| The PR records of claims 15 and 16 | The pull request, public | Anyone | As the repository keeps them | They name no one, hold no contact detail and no absolute path; claim 15 ran on head-chef's public contract |

**An answer that the agent filled in.** On the person's word in chat or by voice, the agent
fills in or agrees an answer on the hosted page (`skill_page_act`), and the page
marks it as it marks the person's own. Neither the page nor the block tells them
apart; the owner accepted that by merging the page link (GRIM-150)
and [ADR 0081](../adr/0081-skill-pages-on-brigade-mcp-and-mcp-apps.md). What limits
it: the hosted bar's notice shows the last action the agent did, the answer is on
the page before **Send**, the script (`validateContractAnswers` / `--answers`)
prints the change list and masks secret-shaped values/home paths, every
high-stakes clause still goes to the person in chat, and `skill_page_act` refuses
`[data-send]` and `Reset`. An agent that was steered by a draft's text can fill
in a low-stakes answer that the person then sends.

**Two data migrations.** A redraft carries the person's saved answers from
the old draft's key to the new one, reading only the key the draft's
`previous` names, and on a page rendered with `--shared` it adopts nothing
when `previous` names another stored contract. A rewrite of an older-shape
contract copies every row of the old change log word for word into the new
change-log file, shows the change list before any write, and deletes the old
root contract in the same commit.

**Markdown preview in schedules and examples.** Fields marked `"markdown": true`
in `skills/contract/scripts/kinds.json` (`schedule.text` and `example.text`)
render a formatted preview from a vendored copy of `marked@18.4.1`
(`skills/contract/assets/marked.umd.js`, byte-for-byte pinned to `brigade/deps`),
or from `markdownLibrary(depsDir)` inside the MCP App shell. The page exposes
only `{ lexer, Tokenizer }`, never `marked`'s HTML renderer, and builds DOM
nodes directly with no `innerHTML`. Raw HTML renders as literal text, images
render as `[image: alt]` without carrying image URLs into the DOM, links render
as non-navigating text spans (zero `<a href>` and zero `<img>`), preview headings
clamp to `h4`–`h6`, and lexing is bounded by input length (20,000 characters),
nesting depth (16), per-table and cumulative empty-cell guards, cumulative
output node/character budgets, and a 200 ms time cap that falls back to plain
text.

**The limits.** Set by ADR 0004's method against the contract skill's own
contract, drafted fresh as `docs/limits/contract-skill.measured.json`
(SHA-256 `9faf6d8bca75bd599f62e92906eec45c6288fd550d421ddeab920a006866032b`):
each is four times that draft's figure, with no field limit under 4,000.
A draft or block over 387,512 bytes, a part of more than 152 clauses, or a
field longer than 6,844 characters is refused, naming the limit. A second
question on one clause is refused, so questions are bounded by clauses. The
page rendered from that draft measured 381,464 bytes on 2026-10-18, and a
test holds it within four times that, 1,525,856 bytes.

The saved answers' copies on disk and in the browser are the machine's; another page opened from disk reading them is the class “Another page opened from disk can read the saved interview answers”, and Reset before `close` is what limits it. A folder the person names, once synced or backed up, is the class “Data leaves the machine as the owner accepted”. The interview's
saved answers sit unencrypted in the browser profile, where the readers in the
table can read them. The scratch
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
