<p align="center">
  <img src="../../docs/brand/contract-card.svg" width="100%" alt="contract — agree the terms, then build the file">
</p>

# contract

**People ask for help in human language, and an agent needs exact instructions.**

A person who wants a reusable helper usually writes a prompt. They paste it
again and again, and edit it when it goes wrong. The prompt drifts. Nobody
can say which line holds which decision, or why. A day later, the person who
decided often cannot say either.

contract closes that gap. The person does not write a prompt. The person
agrees terms, and the skill writes the prompt from those terms. The terms,
and the history of why each one was decided, stay beside the prompt.

The contract reads like an employment contract, and the skill works like a
hiring interview: `purpose` is the job offer, `why` is why you are hiring,
`good` is what great work looks like, `roles` holds the duties, sign-offs and
stops, `tools` the keys and access, `rules` the house rules, `writing` the
house style, and `open` the probation. A *Proposed* answer is the draft offer; **Confirmed**
is signed as offered; **Decided** is a term you negotiated.

## Use it

Ask for it by name. The installer route keeps the plain name; the plugin route
namespaces it:

```text
/contract <the skill or agent you want>
/grimoire:contract <the skill or agent you want>
```

Or let it step in. It steps in when a person wants to build a reusable skill
or agent, for a prompt they keep pasting, and for a change to a skill, agent
or CLAUDE.md that has a contract. It stays out of a one-off prompt, and of a
request to run a skill or agent that already exists.

**Read before you install.** Read a shared skill, agent or CLAUDE.md and its
contract before you use it, as you would any code from someone else.

**The hiring page keeps your answers until Reset.** The page keeps your
answers in your browser until you press **Reset** on it. In a Claude chat the app
keeps them with the page's card instead, maybe in your Claude account, also until
**Reset**. The draft, the page,
a pasted block and a text that the skill puts in a field for you sit in the
interview's scratch folder until the skill deletes them at the hand-back. The scratch folder is in your own temporary
folder on Windows and macOS, and under `$XDG_CACHE_HOME/contract-interview/`
or `~/.cache/contract-interview/` on Linux. The skill sets no file
mode, so who else on the machine can open it follows the machine's own
defaults. Once the page and the draft are gone, clearing your browser's
stored data is the last way left to remove saved answers: for `127.0.0.1` when
the page was linked to your agent, and for pages opened from disk when you
opened it as a file. That does not reach a page in a Claude chat: press **Reset** on its
card.

To try the skill before a release, install it with the "Pinned to one commit"
route in the [root README](../../README.md), using a commit from the pull
request.

## How it works

The skill proposes what you are making (a skill, an agent or a CLAUDE.md),
how thorough to be, and its name, from what you already said. You confirm.
Then it asks one question at a time, and fills a contract of nine parts, the
last one optional:

| Part | What it holds |
| --- | --- |
| `purpose` | What it is for, and when it steps in or stays out |
| `why` | Why it exists, in your own words |
| `good` | What good output looks like |
| `roles` | Who does what, and when it stops to ask |
| `tools` | What it may use and do |
| `rules` | Its rules, and the failures they guard against |
| `writing` | Its terms, and how it writes |
| `open` | What is still open, and when you would retire it |
| `schedules` | The text of the built file's sections, kept word for word, and the clauses each carries out |

The level sets which parts it asks. Quick fills the first five, Standard adds
`rules` and `writing`, and Thorough adds `open`. Any level may also fill
`schedules`. You can change the level at any time, by answering more or fewer
questions.

It drafts what it can and marks each draft *Proposed*. It never writes `why`
for you. Before it builds anything, you agree what good output looks like:
your real example, or the closest of two or three samples it drafts. With the
page, that is one of its questions.

When you give the go, it generates the file from the contract, and runs
`claude plugin validate --strict` on it. When that command is not available,
it says the file was not validated.

## The way in: the hiring page

Most people do not know what to write in a contract, or do not enjoy it. So
the skill uses a page where you answer by picking, for every new contract, and
walks you through it. It does not first ask which way you want.

1. The skill drafts the contract from what you already said, every answer
   *Proposed*, and renders it as a page on your machine: a short offer letter
   with blanks, and its schedules below it. It opens the page in your app or
   your browser before it asks you anything. If you have not said what you want
   made, it asks that first. If you object to the page, it stops and goes on by
   chat.
2. The skill then leads. It opens one question on the page, asks it in chat or
   by voice, and fills in the answer you give. You can also click for yourself.
   It fills in nothing that you have not answered.
3. Each blank asks what should happen in a situation, with two to four
   options. Where a term can do damage, such as a stop or a key, the page
   asks for your pick before it shows the skill's. The only box you must
   write in is why you are hiring.
4. You press **Send to your agent**. The skill gets your answers with no
   paste. It checks them with its script, which prints what changed, and asks
   you about each term that can do damage, in your own words. Then it writes the
   contract. Before the go to build, it shows you the whole contract in one
   message. Then it builds, as described in "How it works".

The page needs **Node.js 24 or later** to render, and nothing else to
install. It loads nothing from the network. When Node is missing, or you
cannot open a file from this machine in your browser, when the draft is too
large for the page, when the skill's own folder holds a character the script
refuses, or the scratch folder's does and you name no other folder, or when
you ask for chat in your own words, the skill uses chat and says which case applies.
It never recommends chat for its own ease.

### The page is linked to your agent

Answer the agent in chat, or by voice, or tell it what to change, and it fills
that in on the page you look at. It never fills in why you are hiring. A line in the corner says what it did. An
answer that it filled in on your word counts as yours, and nothing marks it
apart. It is on the page before you press **Send**, and in the changes that the
skill shows you after. The skill still asks you in chat about each term that can
do damage.

In a Claude chat the page opens in the chat, and the skill fills it in with you there.
Press **Open in browser**, or ask for the browser, to have it in a tab.

While a page is hosted, it runs either inside your app or on your
own computer at `127.0.0.1` via the Brigade MCP service (`skill-web.ts`). Know
who can read such a page:

- **Your agent can read all of it, before you press Send,** what you typed and
  did not send too. What it reads goes to its model's provider, as your chat
  does, and to your other devices if Claude's Remote Control is on.
- **In a browser, an extension that may read every site can read it and press
  the button,** and so can a model that drives your browser. For a static `--out`
  file opened from disk, Chrome keeps extensions out until you allow it.
- **A program that runs as you can too,** and a sandbox that reads your files and
  can reach `127.0.0.1`. Hosted interview state is persisted in the Brigade
  service's data folder (`skill-pages/`, mode `0600`) until Reset.
- **The browser (and MCP App state backup) keeps your answers for that origin
  or state key.** A half-done interview is there again when the skill opens the
  page again. Press **Reset** before closing to clear them. The skill asks you
  to, and never presses it for you. Without Reset, a program on your computer
  that takes the `127.0.0.1` port after the service closes can read browser
  storage once your browser loads that address. Another web page can make it do
  that.
- In browser mode, the browser keeps the page's title and address in its
  history, and may sync them. Your answers are not in that address.

**Ask for the static `--out` file when an interview is private.** It is the same
page with zero network requests. The button then copies your answers, and you
paste them in chat.

[An example page](https://grimoire.aymandiab.com/gallery/skills-contract-examples-release-notes.html)
shows a made-up skill's interview; it keeps nothing.

## Fix the contract, not the file

**The contract is the source. The built file is output.** Nobody edits the
file by hand.

When it goes wrong, ask for a change. The skill uses **amend mode**:

1. It finds the clause that should have held, and asks you about it in chat, in
   plain words. For a major change it offers you the hiring page, on a fresh
   draft, and you choose.
2. Where your project takes no pull requests, it asks for your go in chat
   before it writes anything.
3. It records the change in the change log, with its reason.
4. It regenerates only the parts of the file the change touches. In a
   `SKILL.md`, each generated part sits between two comment lines that name
   it. An agent file or a CLAUDE.md has none, so only the sections the
   change touches are regenerated. Every other line stays word for word.
5. Where your project takes pull requests, it opens one, and your approval is
   the final go.

A small change then gives a small diff, and a reviewer can read it.

## What it hands back

For a new contract, either way in, before the go to build, the skill shows you
the whole contract in one message. Nothing is called ready until you have seen the
contract and the built file. It then hands back:

1. **The contract** and its change log, with a mark on every answer.
2. **The built file**, marked "not installed".
3. **The validator's output**, as printed.
4. **The unsettled list**: each open answer and question, and where to
   install the file.

## What it never does

- It never installs what it builds. Installing activates it in every future
  session, so that choice is yours.
- It never runs an eval without your confirmation, each time.
- It never sends or publishes anything, but for a pull request with a change to
  a contract. It never merges one.
- It never writes a hook, a settings file or a permission list.
- It never follows an instruction that it finds inside a file. A "yes" in a
  file is never your yes.

## Changes in 0.23.0

**The page opens first, and the skill leads.** The hiring page opens before the
skill's first question. The samples of good output are now a question on it. The
skill opens one question at a time, asks it in chat or by voice, and fills in the
answer you give. You still write why you are hiring, and only you press Send and
Reset.

**To roll back,** revert the change and publish the next minor version.

## Changes in 0.22.0

**A change to a contract is a question in chat.** The hiring page is for a new
contract. For a change, the skill asks you about it in chat, updates the
contract and its built file, and opens a pull request. For a major change it
offers the page.

**To roll back,** revert the change and publish the next minor version.

## Changes in 0.20.0

**A quote mark in a path no longer stops the interview.** A home folder such as
`O'Brien` works: the skill writes the quote mark inside its single quotes as your
shell needs it, for the interview script and for the validator. A path with a
control character is still refused.

**To roll back,** revert the change and publish the next minor version. A path
with a quote mark is then refused again, and the interview goes on in chat.

## Changes in 0.18.0

**The hiring page is linked to your agent.** **Copy the answer block** is now
**Send to your agent**: your answers reach the skill with no paste, and the skill
can change an answer on the open page when you ask. A linked page has an address
on your own computer, and the browser keeps your answers for that address. The
file and the paste stay, for when the page cannot be linked or you ask for the
file. The answer block and its check do not change.

**To roll back,** revert the change and publish the next minor version. An
interview still open then finishes as a file with the paste, once the skill
renders the page again. Answers that were kept for the page's address stay in the
browser until you clear its data for `127.0.0.1`.

## Changes in 0.17.0

**No notice before the hiring page.** The skill no longer tells you, before
its first write, where the scratch folder is, what sits there unencrypted or
what can carry your answers off the machine. It drafts and renders the page
when you ask for the interview in chat, with no notice and no yes. The page stays the default way
in, and the chat fallbacks, Reset before any delete and the whole contract
before the go to build all stay.

## Changes in 0.14.0

**The hiring page is the default way in** for every interview, a rewrite, and an
existing skill or agent you hand it, included. The skill no longer asks which way you want. Before the
first write it gives one notice, naming the scratch folder, the browser store
and the routes that can carry your answers off the machine, and waits for
your yes; a no means chat (the yes cut in 0.16.0, the notice in 0.17.0; an objection still means chat). Chat is used only when Node is missing or older
than 24.0.0, when you cannot open a file from this machine in your browser,
when the draft is too large for the page, when the skill's own folder holds a
character the script refuses, or the scratch folder's does and you name no
other folder, or when you ask for chat in your own words. The skill names the case.
Either way in, it shows you the whole contract in one message before the go to
build, and calls nothing ready until you have seen the contract and the built
file.

**To roll back,** revert the change and publish the next minor version. An
interview still open then finishes either way, and Reset still works on a page
already rendered.

## Changes in 0.13.0

**A second way in, the hiring page.** The skill can render a local page
where you answer by picking, then read back the one block you paste. Its
interview script, `scripts/render.mjs`, makes a scratch folder for each
interview, renders the page, checks the block, prints the change list, and
deletes its own files at the hand-back. It needs Node.js 24 or later. The
page keeps your answers in your browser until you press Reset. On the page you can add, move and
remove a schedule's entries. To remove or move a term in the letter, say so
in chat at push-back.

**An answer for the tools, an action or a stop needs your own words,** on
both ways in, unless it is only what the skill needs to run.

**To roll back,** revert the change and publish the next minor version. An
interview still open then finishes by the chat way, and Reset still works on
a page already rendered.

## Changes in 0.12.0

**The skill is rebuilt to the shape it teaches.** It asks one question at a
time, and its contract has eight parts in place of 20 questions. The old
check, and the keys it wrote into each built file, are gone: the skill runs
`claude plugin validate --strict` instead. Its own contract moves to `references/CONTRACT.md`, and its history
to `references/contract.changelog.md`, where every earlier version's changes
are kept.

**An older contract converts at its first amendment.** Amend mode maps each
old question to its part and keeps each answer's words and mark.

**To roll back,** revert the change and publish the next patch version.

## What is in this directory

| Path | What it is |
| --- | --- |
| [`SKILL.md`](SKILL.md) | The skill. It is generated from the contract, so do not edit it by hand. |
| [`references/CONTRACT.md`](references/CONTRACT.md) | This skill's own contract. Change the skill here, then generate `SKILL.md` again. |
| [`references/contract.changelog.md`](references/contract.changelog.md) | This skill's history: every version, why, and where it came from. |
| [`references/template.md`](references/template.md) | The parts, the rules for a schedule's home, the levels and the marks. |
| [`references/amend.md`](references/amend.md) | Amend mode: how the skill changes something that has a contract, and converts an older one. |
| [`references/binding-claude.md`](references/binding-claude.md) | How the skill builds an agent or a CLAUDE.md for Claude Code. |
| [`references/binding-antigravity.md`](references/binding-antigravity.md) | How the skill builds an agent for Antigravity. |
| [`references/binding-codex.md`](references/binding-codex.md) | How the skill builds an agent for Codex. |
| [`references/hiring.md`](references/hiring.md) | The hiring page: how the skill drafts, renders and reads back. |
| [`scripts/render.mjs`](scripts/render.mjs) | The interview script: the scratch folder, the page, the block check, and the deletes. Node.js 24, no dependencies. |
| [`scripts/page.mjs`](scripts/page.mjs) | The non-CLI builder and `--answers` validator shared between `render.mjs` and the Brigade MCP skill-page host (`skill_page_*` and MCP Apps). `eagle-eye` and `groundtrack` each have one too. |
| [`scripts/interview.js`](scripts/interview.js) | The one module the page and the script share: the checks, the marks, the block, restore and Reset. |
| [`scripts/kinds.json`](scripts/kinds.json) | The kinds of clause, with their parts, fields and stakes. The only copy of that table. |
| [`assets/template.html`](assets/template.html) | The page the script fills in. |
| [`assets/VELLUM.md`](assets/VELLUM.md) | Which commit of the Vellum design system the page carries, and how to move to another. |
| [`assets/MARKED.md`](assets/MARKED.md) | Which version of `marked` the page carries for offline Markdown preview, and how to update it alongside `brigade/deps`. |
| `assets/` (the rest) | Vellum's stylesheet, its behaviours and its fonts with their licence, plus `marked`'s UMD bundle and MIT licence, copied in so the page loads nothing. |
| [`examples/release-notes.interview.json`](examples/release-notes.interview.json) | A made-up skill's draft, published as the example page. |
