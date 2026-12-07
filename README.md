<p align="center">
  <img src="docs/brand/grimoire/grimoire-mark.svg" width="128" alt="grimoire mark">
</p>

<h1 align="center">G R I M O I R E</h1>

<p align="center"><strong>A spellbook of agent skills for AI. Cast wisely.</strong></p>

<p align="center">
  <a href="skills/incantation"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/incantation/incantation-sigil-dark.svg"><img src="docs/brand/incantation/incantation-sigil-light.svg" width="112" alt="incantation"></picture></a>
  &nbsp;&nbsp;&nbsp;&nbsp;
  <a href="skills/head-chef"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/head-chef/head-chef-sigil-dark.svg"><img src="docs/brand/head-chef/head-chef-sigil-light.svg" width="112" alt="head-chef"></picture></a>
  &nbsp;&nbsp;&nbsp;&nbsp;
  <a href="skills/contract"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/contract/contract-sigil-dark.svg"><img src="docs/brand/contract/contract-sigil-light.svg" width="112" alt="contract"></picture></a>
  &nbsp;&nbsp;&nbsp;&nbsp;
  <a href="skills/eagle-eye"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/eagle-eye/eagle-eye-sigil-dark.svg"><img src="docs/brand/eagle-eye/eagle-eye-sigil-light.svg" width="112" alt="eagle-eye"></picture></a>
  &nbsp;&nbsp;&nbsp;&nbsp;
  <a href="skills/groundtrack"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/groundtrack/groundtrack-sigil-dark.svg"><img src="docs/brand/groundtrack/groundtrack-sigil-light.svg" width="112" alt="groundtrack"></picture></a>
</p>

---

A **skill** is a folder of instructions your coding agent reads when the moment
calls for it — a reference book it knows when to open. Grimoire holds five.
incantation lets you talk with your session by voice. head-chef lets one chat in Claude Desktop, Codex or Antigravity start and lead others, and
comes with a pane that shows them. contract helps you build a skill, an agent
or a CLAUDE.md of your own. eagle-eye and groundtrack do the same kind of work:
they take something you can only hold in your head and put it on a page you can
look at.

**[See one before you install anything.][gallery]** The gallery holds every
page eagle-eye and groundtrack have drawn. Start with [a live decision grid][eagle-demo]
about whether to publish this repository. Click an option and
watch it recolour. eagle-eye wrote it, about itself.

## Install

Five skills today, more later. Works with any agent:

```bash
npx skills@latest add mephistopheles4/grimoire
```

That is [`skills`](https://github.com/vercel-labs/skills), which installs into
Claude Code, Cursor, Codex, Gemini CLI, Copilot, Windsurf, Zed, opencode, Amp
and around seventy more. It copies the whole skill directory, renderer
included.

**The Brigade pane needs grimoire installed as a Claude Code plugin.** The
command above copies skill folders only, so it gives you `head-chef` but neither the mic band nor
`/brigade`. To get them, run:

```text
claude plugin marketplace add mephistopheles4/grimoire
claude plugin install grimoire@mephistopheles4
```

**To lead from Antigravity,** install grimoire as a plugin there:

```text
agy plugin install https://github.com/mephistopheles4/grimoire
```

A session then has the skills and the tools of the Brigade service, the same
background process the Claude Code plugin uses, and can start members on
Antigravity and Claude Code. The Antigravity app also has the Brigade panel, with
the sessions, the decisions, the pull requests, the autonomy level and, while
voice is on, a line that says so: open it from the side pane's + menu, under Plugins
([more](docs/brigade-pane.md#in-the-antigravity-app)). On Windows it also opens
[in your browser](docs/brigade-pane.md#in-a-browser), where a Claude Code lead joins with `/brigade browser`. To talk with a chat there by
voice, type `/incantation` in it
([more](skills/incantation/README.md#in-the-antigravity-app)). Most of head-chef's text describes a Claude Desktop lead; its section on these apps says what differs, starting and stopping members included. It needs `node` 24 on your PATH.

**To use grimoire in Codex,** install it as a plugin there, then restart the Codex
app:

```text
codex plugin marketplace add mephistopheles4/grimoire
codex plugin add grimoire@mephistopheles4
```

Every Codex chat, the command line's too, then has the skills and the tools that
start, message, read and stop members, and those that look up, rename, repair and move code.

**To lead from Codex,** use the app and ask a chat to load the head-chef skill. The
Brigade panel stands beside that chat, with its sessions, decisions, pull requests
and plans. The lead opens it, or you open **Brigade** from the app's own list. There
you answer permission requests, stop sessions and set the autonomy level. Ask,
Merge and Clean up give you a line to paste ([more](docs/brigade-pane.md#in-the-codex-app)).
To talk with a chat there by voice, type `$incantation` in it and send the one sentence
that its page shows ([more](skills/incantation/README.md#in-the-codex-app)). The command line has no panel and
no voice.
Most of head-chef's text describes a Claude Desktop lead; its section on these apps says what differs, starting and stopping members included.

- **What it needs.** `node` 24 or later on the Codex app's `PATH`. It was built for
  the Codex desktop app 26.1123 on Windows, with Codex 0.173. The app on macOS is
  untried.
- **To update,** close the Codex app, run
  `codex plugin marketplace upgrade mephistopheles4`, and open the app again. On
  Windows an open chat holds the plugin's folder, so an update can fail while the
  app runs. By its code, Codex also fetches the marketplace by itself when it
  starts, and then installs what has changed.
- **To remove it,** run `codex plugin remove grimoire@mephistopheles4` and
  `codex plugin marketplace remove mephistopheles4`, take the two hooks of
  [Errors after an edit](#errors-after-an-edit) out of your `hooks.json` if you added
  them, then restart the app. Hooks that stay do nothing.
- **A repository can take its place.** In a folder you trusted in Codex, a server
  named `brigade-lead` or `incantation` in the project's own `.codex/config.toml` runs in
  place of this plugin's, and Codex doesn't tell you. A later commit can add one. A false
  `incantation` can speak as you in a chat where you sent its sentence, and gets what that
  chat says aloud. A false `brigade-lead` also gets each patch, and answers in its place, when you
  added the hooks of [Errors after an edit](#errors-after-an-edit).
- **What reaches OpenAI.** What a Codex chat gives the tools and what they answer
  goes to OpenAI, or to the provider your Codex settings name: its members'
  messages and permission requests, its roster, decisions and level, and the name
  and repository of every member that any of your sessions started. What the app
  keeps or sends of what the panel shows, a waiting request's whole text included,
  is not known.

**The app you open first decides what all members get.** Every app shares one
Brigade service, which keeps the environment of the session that started it.
Codex gives a short one: no proxy settings, no `SSH_AUTH_SOCK`, no API keys, no
`GH_TOKEN` and no `GIT_` variables. When Codex started the service, this also holds
for the members that your Claude Code and Antigravity sessions start:

- A fetch that needs one of those fails.
- A Claude Code member uses the sign-in in your Claude config folder, also where you
  chose a key, a gateway or a provider by a variable. Its task and the code it reads go
  to that account, with no error.
- `gh` and a push use the sign-in in your home folder, which can be your own account
  where you meant a limited one. A Claude Code member's commits can carry your own
  name and email, in a public repository too, and a git guard that you set through a
  variable is gone.
- An install can go straight to the public npm registry.

Codex passes on `CLAUDE_CONFIG_DIR` and `GH_CONFIG_DIR` when the app itself has
them. A newer copy also replaces a service that another app started, and the new one
has the newer copy's environment. Codex updates its copy when it starts, so this can
happen after any release. To start the service from another app, update that app's
plugin, close every session with the plugin, wait ten minutes, and open that app first.

One service runs for Claude Code, Antigravity and Codex, so update the plugins together; for Antigravity,
run the install again. When their versions differ, a session of the newer one
restarts the service in its version once no member needs the old one, and works
with the old one until then. Sessions of the older plugin go on working with the
restarted service, which tells each of them once that its copy is older and how to
update it. The session that started a member on an older copy is told too.

**Don't open a Claude Code session in the plugin's install folder.** The
install copies the whole repository, with a hook meant for people working on
grimoire. A session opened in that folder loads the hook. It runs before every
shell command and, when the command is this repository's check or tests, starts
the first `athanor` on your PATH with that session's environment, keys included.
Using the plugin from any other folder never loads it.

**To start Codex members,** the Brigade service needs an adapter that you install
once, in a folder of its own outside any repository:

```text
npm install --ignore-scripts @agentclientprotocol/codex-acp@2.13.0
```

1. Install Codex itself and sign in. The service needs `codex` as a program on
   its `PATH`; on Windows that is a `codex.exe`, and a `codex.cmd` does not count.
2. Name the adapter in `.grimoire/brigade-service/settings.json` in your home
   folder, with the full path of its file. On Windows, write each `\` as `\\`.

   ```json
   { "agents": { "codex": ["node", "<full path>/node_modules/@agentclientprotocol/codex-acp/dist/index.js"] } }
   ```

3. Trust the repository's main checkout in Codex. A member starts only in a
   folder that Codex's `config.toml` names as trusted. That file is in
   `.codex` in your home folder, or in `CODEX_HOME` when the session that started
   the service has that variable.
4. Let the service start again: it reads its settings only then, and it ends ten
   minutes after the last session with the plugin closes.

On a recent Windows 11, set `sandbox = "mxc"` under `[windows]` in Codex's
`config.toml`. In our test that sandbox changed no account, firewall rule or
folder right that we compared, and Codex's older one changed all three. Also set `web_search = "live"`
at the top of that file: commands in the sandbox have no network, and with it a
member can still open a page. The price: pages from the open web reach the member,
and what it puts in a search or an address leaves your machine without passing the
sandbox. The service sets neither.

A member works in Codex's `agent` mode, where Codex's own reviewer approves most
of what it asks for. Read [what that means](docs/security/brigade.md#codex-members)
first. To undo the set-up, remove the entry and let the service start again; that
does not undo what Codex itself changed on your machine.

What a member leaves in its temp folder stays in `.grimoire/brigade-service/tmp/`
in your home folder, and it can hold code or secrets. The service does not delete
it, so clear that folder now and then, best after a restart of the machine and
before you start a member.

<details>
<summary><strong>Other ways to install</strong></summary>

**As a Claude Code plugin**, if you would rather the marketplace handled
updates:

```text
/plugin marketplace add mephistopheles4/grimoire
/plugin install grimoire@mephistopheles4
```

Plugin skills are namespaced, so that route invokes them as
`/grimoire:incantation`, `/grimoire:head-chef`, `/grimoire:contract`,
`/grimoire:eagle-eye` and `/grimoire:groundtrack`. The installer route keeps the
plain `/incantation`, `/head-chef`, `/contract`, `/eagle-eye` and `/groundtrack`.

**By hand**, if you want neither installer:

```bash
git clone https://github.com/mephistopheles4/grimoire.git
cp -r grimoire/skills/incantation ~/.claude/skills/
cp -r grimoire/skills/head-chef ~/.claude/skills/
cp -r grimoire/skills/contract ~/.claude/skills/
cp -r grimoire/skills/eagle-eye ~/.claude/skills/
cp -r grimoire/skills/groundtrack ~/.claude/skills/
```

**Pinned to one commit**, if you want a copy that only changes when you
choose. Use the full 40-character commit SHA:

```bash
npx skills@latest add mephistopheles4/grimoire#<commit-sha>
```

No skill names a fixed path to its own scripts, so each runs from wherever it
lands. eagle-eye has been run from three directories: the author's
skills folder, the plugin install, and a copy made by `skills`.

</details>

Every route gives you all five skill directories, each with its `SKILL.md`
and the scripts that go with it. Only the Claude Code plugin also gives you the
Brigade pane. Each skill carries a README of its own, which is where it is
documented; head-chef, contract and eagle-eye also carry the `CONTRACT.md` their
`SKILL.md` is generated from. The sections on each skill below are only enough to
tell you which one you want.

### Errors after an edit

When an agent edits a TypeScript, JavaScript or Python file and the edit brings errors
to it, the agent is told at once, as you see a red line in an editor. An edit that
brings none says nothing, and no edit is ever refused.

1. **Once:** ask a chat to run `install_language_server` for `typescript`, for `python`, or
   for both. It downloads them from npm. To see whether it works, ask for
   `code_diagnostics` on a file of your project.
2. **In Claude Code and Antigravity** that is all.
3. **In Codex** add two hooks of your own, because Codex forgets that you trusted a
   plugin's hooks at every update. They belong in `hooks.json` in `.codex` in your home
   folder. When you have no such file, make one with the text below. When you have one, add
   these two entries to its `PreToolUse` and `PostToolUse` lists, or ask a chat to do it.
   Codex then asks you once to trust the two. They give the Brigade service each patch
   that a chat applies, the chat's id and its folder.

   ```json
   {
     "hooks": {
       "PreToolUse": [{ "matcher": "^apply_patch$", "hooks": [{ "type": "mcp_tool", "server": "brigade-lead", "tool": "errors_since_edit", "timeout": 1, "input": { "step": "before", "session": "${session_id}", "cwd": "${cwd}", "patch": "${tool_input.command}" } }] }],
       "PostToolUse": [{ "matcher": "^apply_patch$", "hooks": [{ "type": "mcp_tool", "server": "brigade-lead", "tool": "errors_since_edit", "timeout": 3, "input": { "step": "after", "session": "${session_id}", "cwd": "${cwd}", "patch": "${tool_input.command}" } }] }]
     }
   }
   ```

   A chat that you ask shows you this block and where it goes, keeps what the file
   holds, and writes only after your yes.

What it does not tell:

- Errors that the edit causes in other files, and edits by a shell command.
- An error that is found too late. The agent waits at most 3 seconds after an edit, and in
  Claude Code and Codex at most 1 before it. It then hears of the error at its next edit.
  In a project of several hundred files, expect this at the first edit.
- In Codex, a file that a patch moves, and at times an error when two patches change the
  same file at once.
- In Antigravity, the first time that a conversation writes over a whole file. The same
  holds for an edit that only takes text away, or whose new text is in the file twice,
  when it is the conversation's first of that file.

**What it costs.** Each project in which an agent edits gets a language server of 0.5 to
1.3 GB until 15 minutes after the last edit, for at most six projects. In Antigravity each
edit takes about 0.2 seconds longer. The errors hold names, types and pieces of strings of
the project and its packages, also from files that the edited one imports, and go to the
provider of the chat's model. The service's own TypeScript 6 finds them, also in a project
that has another version. The answer then says so.

**To turn it off** in all three apps, put `{ "errorsAfterEdits": false }` into
`.grimoire/brigade-service/settings.json` in your home folder. When that file is there
already, add `"errorsAfterEdits": false` inside its braces, with a comma between it and the
next setting. A file that is not valid JSON counts as none. The service reads it only when it
starts, which is after it has ended, ten minutes after the last session with the plugin closes.

Tried on Windows with the command lines of Claude Code 2.1.337, Codex 0.173 and
Antigravity 1.5.24, and with the Antigravity app. On Linux only the service's part was tried, and no app.

---

## <img src="docs/brand/incantation/incantation-mark-solid.svg" width="32" align="absmiddle" alt=""> [incantation](skills/incantation)

**A familiar at your shoulder. Think out loud together.**

Reach for it when you would rather talk a problem through than type it: pair
with your session while your hands are on something else, and let it speak up
only when something needs you.

You talk with your session. It says a change back before it makes one and acts
on your yes. Local speech models (`Parakeet` and `Phonon`), running on your own
machine, do the transcribing and speaking.

Setup and details: [`skills/incantation/README.md`](skills/incantation). It
comes with grimoire; if you installed the earlier `incantation@mephistopheles4`
plugin, uninstall it.

## <img src="docs/brand/head-chef/head-chef-mark-solid.svg" width="32" align="absmiddle" alt=""> [head-chef](skills/head-chef)

**Lead the sessions; let them do the work.**

Reach for it in Claude Desktop when you want work to run in another session,
or want to lead several at once. head-chef starts each session under the lead,
with the model and effort set, and points it to its issue, which holds the
brief. It takes the sessions' milestone reports, relays between them, and
cleans a session up on your yes in chat. It never counts a message from
another session as your yes.

A session cannot tell a forged sender from the lead, and the lead can act on
your own words in its chat: merge, close, edit or label an issue or a pull
request, file an issue, post a comment. A permission warning above the prompt
says so before its first launch in a lead. Read the skill's README before you
install. Not for work in the same session.

`/brigade` opens the Brigade pane, which comes with the plugin: one row per
session, the pull requests, and the decisions the lead took, with a slider
for how far it may go on its own, which on Desktop a chip under the prompt
also sets.

What it does, what counts as your yes, and what cleanup names back:
[`skills/head-chef/README.md`](skills/head-chef). The pane's views, the
autonomy levels, the usage files and their known limits:
[`docs/brigade-pane.md`](docs/brigade-pane.md).

## <img src="docs/brand/contract/contract-mark-solid.svg" width="32" align="absmiddle" alt=""> [contract](skills/contract)

**Agree the terms first. The prompt is build output.**

Reach for it when you want a skill, an agent or a CLAUDE.md of your own and
have never written one. contract interviews you through a template, one question
at a time, and writes your answers down as a contract. What you
build is a skill, an agent or a main agent file (a CLAUDE.md) that does one job
for you.

It then generates the file from the contract and validates it with
`claude plugin validate --strict`. When a skill or agent goes wrong, you amend
the contract and generate the file again. It never installs what it builds. Not
for a one-off prompt.

The questions, the levels and the marks:
[`skills/contract/references/template.md`](skills/contract/references/template.md).
The skill's own contract, which its `SKILL.md` is generated from:
[`skills/contract/references/CONTRACT.md`](skills/contract/references/CONTRACT.md).

## <img src="docs/brand/eagle-eye/eagle-eye-mark-solid.svg" width="32" align="absmiddle" alt=""> [eagle-eye](skills/eagle-eye)

**A decision is made once it has been seen against the whole system.**

Reach for it when three or more decisions are open and one choice changes what
is possible in another: picking the cheap database changes what the deployment
can be, which changes who can be on call. Asked one at a time, those questions
hide the thing you need to see.

eagle-eye draws a **morphological box** instead — one row per decision, one
cell per option, an edge wherever two options rule each other out or require
each other — then renders a page that reads any configuration back. Not for two
independent choices.

**Live: [the decision to publish this repository][eagle-demo].**

The seven findings, why every edge carries an evidence tier, and the renderer's
flags: [`skills/eagle-eye/README.md`](skills/eagle-eye).

## <img src="docs/brand/groundtrack/groundtrack-mark-solid.svg" width="32" align="absmiddle" alt=""> [groundtrack](skills/groundtrack)

**A reader who did not write a change cannot see its shape.**

Reach for it when a plan is made or the work is done and someone else has to
understand it. A change arrives as a list of files. A plan arrives as a list of
tickets. Neither says what calls what, what each part hands back, where it can
break, or what it needs in order to work.

groundtrack writes one call graph with recorded traces through it, renders a
self-contained page you can step a cursor across, and prints the same graph as
an indented tree on request. Not for a conversation, because nothing durable
exists to check the graph against.

**Live: [a pull request, stepped through][track-demo].** For a complex sheet,
see [a larger pull request with 88 nodes][track-complex].
Every published page is in [the gallery][gallery].

The three channels, what a layer redraws, the page's controls, and the honesty
property's stated limit:
[`skills/groundtrack/README.md`](skills/groundtrack).

---

The marks, the cards and the tokens behind them are in
[`docs/brand/`](docs/brand).

<details>
<summary><strong>How the repository is put together</strong></summary>

The repository **is** the plugin. `.claude-plugin/plugin.json` names it
`grimoire`; `.claude-plugin/marketplace.json` is the shelf that lists it with
`"source": "./"`. Skills sit at `skills/<name>/`, which is the one level the
default scan reads and the layout the `skills` installer finds first.

The shelf and the book carry different names on purpose: the shelf is
`mephistopheles4`, the book is `grimoire`. Antigravity installs the same folder
by a manifest of its own, `.antigravity-plugin/plugin.json`, and Codex by
`.codex-plugin/plugin.json`. The version lives in those three
`plugin.json` files, and the check fails when they differ; the shelf carries none.

This shape follows [mattpocock/skills](https://github.com/mattpocock/skills),
which ships a marketplace manifest and a plugin manifest side by side at the
root. The Claude Code docs describe each separately and never that pairing, so
the evidence it works is a repository that does it, plus
`claude plugin validate .` passing here.

</details>

## Where it works, and what it runs

On claude.ai chat and in Cowork, only the five skills load. The Brigade pane is
a mod, so it runs only in Claude Code: the terminal, the Desktop app's Code tab
and the VS Code extension. The Brigade service and its panel also run in the
Antigravity and the Codex app, where a lead starts and stops members with the
service's own tools. head-chef needs git, a signed-in `gh`, and a lead in
Claude Code in the Desktop app, the Codex app or Antigravity.

Everything the plugin runs, sends or writes beyond reading and writing the
files you ask for:

- **incantation** opens your microphone through ffmpeg. The skill is told to
  start only when you ask with `/incantation`; the mod does not enforce that. In
  Antigravity and in Codex the plugin starts a second MCP server, `incantation`, with the
  `node` on your `PATH`, and in those apps it opens the microphone only when you press **Start
  listening** on its page. In Claude Code on Windows, since 0.275.0, a page opens when voice
  starts, beside the chat or in your browser. It opens no microphone: it shows and switches the
  listener of your chat, and **Start listening** there runs `/incantation` in that chat.
  `/incantation browser off` stops it from opening. A model that may run commands can still
  start the listener itself. It
  processes what it hears locally on your own machine with
  Parakeet and Phonon (`uv` Python). It keeps its runtime, settings, and state
  under `~/.grimoire/incantation`. Nothing it hears leaves your machine until
  the listener hands transcribed words to Claude, or in the Antigravity and the Codex app to the
  provider of that chat's model.
- **eagle-eye's optional audit** (`audit.mjs`) sends the box's text to
  TypeSafe, or to OpenRouter, which passes it on to TypeSafe. It runs only
  when you set `TYPESAFE_API_KEY` or `OPENROUTER_API_KEY`, and the skill does
  a dry run and asks for your confirmation first. `EAGLE_EYE_AUDIT_ENDPOINT`
  points it at another endpoint. Each request is charged to your key.
- **contract, eagle-eye and groundtrack** write their pages as local files.
  contract and eagle-eye open their page in your browser through a small server on your own
  computer, at `127.0.0.1`, so that the page's button can send to your agent and
  your agent can read and work the page. Nothing else on the network can reach
  it, and it ends with the work. Ask for the file when you do not want it. Who can read a linked page:
  [eagle-eye's](skills/eagle-eye/README.md#the-page-talks-to-your-agent),
  [contract's](skills/contract/README.md#the-page-is-linked-to-your-agent). contract's
  page keeps your answers in the browser's storage until you press Reset.
- **Brigade**, while its pane is open, runs `gh pr list` once a minute for the
  pull requests its rows carry (and `gh pr view <number> --web` when you press a
  to-do's pull request link; a pull request pill gives its github.com page to the same opener as Open in app, with no `gh` run; a to-do's link to an issue, or to a comment or review on an issue
  or pull request, is opened by the app or terminal itself, with no `gh` run; a to-do's Linear identifier opens its
  Linear page only when you set `GRIMOIRE_LINEAR_SLUG`, through the same opener as Open in app), and once a minute for each other repository a
  row names, the repositories taking turns past five. While one of those pull
  requests is open, a second run in the same minute, one fixed `gh api graphql` query
  that only reads, gets the open ones' checks, merge state, target branch, and reviews'
  authors and states, so the pane can hand the lead a note when one needs something
  (since 0.218.0). That is at most 12 runs a minute,
  which use your GitHub sign-in: your own `gh` login, on purpose, whatever folder
  Claude Code's environment names for `gh` (an agent identity's, say). Each run
  sets `GH_CONFIG_DIR` back to the folder `gh` picks for you, so the repositories a
  lead's roster names can be any you can read (GRIM-204). Since 0.144.0 a quick-action button on
  Desktop reads your prompt box once, only to see whether it is blank, and then
  fills it with one checked line; it keeps neither the draft nor the engine's
  answer, and never submits. It reads Claude Code's own session files,
  the Brigade service's record of each member, whichever session started it, and
  the transcripts of the sessions the lead started. It writes a roster file and
  a usage summary file in the plugin's data folder, and since 0.228.0 a plan file
  with your account's limits; these two are written in every session, pane open or
  not. The roster file, unencrypted, holds each
  row's other repository by owner/name and each to-do's link, private ones included.
  Since 0.81.0 it also writes each lead's decision log, one entry per
  decision the lead logs, and a marks file of the Read, Flag, Unflag,
  Dismiss and, since 0.89.0, Mark all as read presses, and from 0.90.0 to 0.94.0 Mark these N read and from 0.91.0 to 0.94.0 Mark N relayed read presses, you make in its Decisions tab, both in plain text in the same folder, never removed by the
  mod, and from 0.83.0 to 0.168.0 each lead's hand-off, its working state, beside them
  (since 0.169.0 the mod neither writes nor reads one).
  Since 0.84.0 the log also holds each move of the autonomy slider, each reset
  and, until 0.116.0, each alarm, with its time (not an alarm that repeated
  while an earlier one was unread, which the pane counted instead). The level is kept in the lead session's plugin
  state, with that session's id, which other plugins can read, never in a file; each answer of
  `read_autonomy` and `log_decision` names it in the
  lead's transcript, and `read_autonomy`'s names a 3's press time, where they
  stay after the files go.
  Since head-chef 0.17.0 the hand-off's rules section holds a level-3 goal,
  naming work by repository and issue, and the log holds a waiting entry for
  each cleanup a level-3 lead leaves waiting under your user-level instructions file, by repository and session title only.
  Since 0.118.0 (issue 516) cleanup is your yes in chat, and the mod keeps no
  window, binding or cleaner of its own
  ([ADR 0016](docs/adr/0016-cleanup-is-the-owners-yes-in-chat.md)). At levels
  1 and 2, a message that names each session by its title and says to clean it
  up is the yes: the lead archives or stops those sessions at once and lists
  what it touched. Anything vaguer gets a list first, with each session's
  title and kind, folder and branch, and the cleaner your instructions name,
  and waits for your yes. At level 3 your user-level instructions file decides.
  The lead archives each Desktop session, or stops a background one with the
  mod's `stop_background_session`, which has the Brigade service stop the
  member on the card whose title it is given. It runs a
  cleaner only if your own instructions state its program and how to run it,
  from its own shell and under the permission mode in force (a prompt in the default mode; in auto or bypass mode, or under an allow rule, it states the command in chat first); with none named
  it removes nothing and says what stays. **Naming a cleaner:** write its
  program and how to run it in your user-level instructions. What it keeps
  depends on how your instructions have it run, and whether a removal can be
  undone is the cleaner's own promise; Brigade no longer passes or checks
  anything. A cleaner path you set with 0.117.0's command is no longer read; it stays in the plugin's store, where other plugins can read it, until you remove the plugin's data.
  The cleaner's answer, folder and file names included, lands in the lead's
  conversation and transcript. A lead started, or a skill copied, before this
  update may still tell you to type a command: it now only opens the pane, so
  say the yes in chat. To undo a wrong card, recreate its worktree at
  `.claude/worktrees/<name>` with `git worktree add` from its remote branch or,
  if the cleaner printed one, the tip it printed, then unarchive the Desktop
  session, or have the lead `resume` the stopped member when `status` says it
  is `resumable`. A member the Brigade service stopped leaves nothing to
  `claude rm`. Only a session started before Claude Code members moved to ACP
  is stopped with `claude stop` and removed with `claude rm` by hand, after its
  worktree has gone or you have saved what it holds: `claude rm` deletes the
  worktree with whatever is left in it.
  The files are named by session id, and the log holds a plain
  SHA-256 digest of the working folder's transcript-folder name, never the
  name, which links one working folder's sessions;
  while the pane is open it reads this session's decision log and marks file
  ([ADR 0010](docs/adr/0010-the-mod-keeps-decision-text-in-plain-files.md)).
  Open in app asks the Desktop app to show a session, or opens a `claude://`
  link with your system's opener.
- **It runs a background service.** Since 0.208.0 each Claude Code session with the plugin, since 0.210.0 each Antigravity session with it, and since 0.237.0 each Codex chat with it, starts an MCP server, `brigade` (`brigade-lead` in Codex), with the `node` on
  your `PATH` (Node 24 or later). The first one starts the Brigade service, one process per user, which every installed copy of the plugin shares, and which runs `claude` for the start and stop tools below and keeps
  its files in `.grimoire/brigade-service/` in your home folder. It ends ten minutes after the last session.
  A lead in the Antigravity or the Codex app keeps its roster, decision log, autonomy level and goal there, in `leads/`, until you delete them, and while its Brigade panel is open the service asks GitHub about the pull requests on that roster through your `gh`.
  On Windows, while you have the Brigade panel open in a browser, the service listens on `127.0.0.1` for that one page.
  A checkout that you load as a plugin, one with a `.git` at its root, gets a service of its own with its files in `.grimoire/brigade-test-<id>/`, so you can try a version beside the installed one. That folder stays until you delete it.
  A checkout you install with `agy plugin install` or `codex plugin add` counts as installed. So does a copy with no `.git`, such as an unpacked ZIP: when its version is newer, its service replaces the one your sessions share.
  What a member writes and asks for goes to the model provider of the session that leads it, for Antigravity Google or the provider of another model picked there, for Codex OpenAI or the provider your Codex settings name ([SECURITY.md](SECURITY.md)).
  The sessions it starts get the environment of the session that started the service, keys and the choice of account included, and not that of the session you ask in: with two Claude Code config folders, the start and stop tools refuse in the sessions of the other one.
  Antigravity, Codex and any other agent in the service's settings get no variable that starts with `GIT_`, so that one agent does not commit under another's name. If you set such a variable for your whole machine, these members don't have it. Git then uses the settings in your home folder, so a member may commit and push as you. A GitHub token in the environment, such as `GH_TOKEN`, still reaches them.
  While it has a Claude Code member to follow, it asks Claude Code for its sessions' states every 15 seconds.
- **Eight calls skip the permission prompt:** the `set_roster` tool, which
  writes the roster file, the
  `log_decision` tool, which appends to the
  decision log, the `read_autonomy` tool, which reads
  the lead's autonomy level, the
  `start_background_session` tool (since 0.140.0), which has the Brigade service start one
  background member in a main checkout of the repository, the
  `stop_background_session` tool, which has the Brigade service stop the
  member on a card your words in the lead's chat named, the `read_context` tool, which reads each
  card's context figure from the meters the pane's last poll kept, the
  `show_permission_warning` tool, which shows a reminder,
  and Open in app's call to the Desktop app's
  `mcp__ccd_window__open_session_in`. A deny rule for each name stops it.

What each of Brigade's hooks does with what it sees:

| Hook | What it does |
| --- | --- |
| `session.start`, `classic.SessionStart` | Registers `/brigade`, notes the session's id and transcript path to find the plugin's data folder, and offers `show_permission_warning`, and `set_roster`, `log_decision`, `read_autonomy`, `start_background_session`, `stop_background_session` and `read_context` while the pane is open, again after a reload, a clear or a resume. Since 0.148.0 its `session.start` hook (not `classic.SessionStart`) also deletes an old `startFolders` key, only when one is present. A reload keeps the autonomy level, with its time and a mode command's goal, and one whose stored record fails its check is set back to 1 and logged, pane open or not; a start after a compaction keeps it; a clear or a resume forgets any other session's level. It changes nothing in the event and passes it on. |
| `session.compact` | After a compaction of the lead's own conversation that went ahead, keeps the autonomy level and shows the level-3 line of the band again if it was dismissed (from 0.88.0 until issue 504 it set a level above 1 back to 1 and logged it). It reads only who is compacting, the compaction's trigger (a `precompute`, which the engine runs ahead of time and installs nothing, resets nothing) and whether it was skipped, never the conversation, the instructions or the summary, and returns the compaction unchanged. |
| `command.run` for `/brigade` | Opens the pane. It answers only `/brigade`. Since 0.171.0, `/brigade manual`, `/brigade auto [goal]` and `/brigade turbo <goal>` set the autonomy level instead, only when you typed the command or sent it from your phone, and `/brigade level` is refused with a line that names them (before 0.171.0, since 0.99.0, they were `/brigade level 1`, `level 2` and `level 3 <goal>`). Since 0.252.0, `/brigade browser`, typed at the prompt, opens the pane and has the Brigade service open its panel in your browser, on Windows. While that page is signed in, the plugin tells the service what the pane shows and takes a level with its goal, marks and ticks from it. Since 0.118.0, `/brigade done` and `/brigade cleaner` are gone and open the pane like any other arguments. Since 0.148.0, `/brigade folders` is gone, as are the list it kept and its `startFolders` key, and it opens the pane like any other arguments. To upgrade, open `claude` once in each main checkout and accept the trust prompt: the start tool relies on the harness's folder trust. |
| `command.run` for `/grimoire:incantation` | Since 0.275.0, answers `/incantation browser`, `browser off` and `browser on`. The first opens the Incantation page, only when you typed it on this computer. The other two keep in the plugin's store whether that page opens by itself when voice starts. Anything else goes on to the skill unchanged. |
| `prompt.autocomplete`, while you type a word of letters | Offers `manual`, `auto`, `turbo` and `browser` under the prompt box while you type the first word after `/brigade`. Taking one only writes the word: you still send the command. The hook is given your unsent text, reads whether it starts with `/brigade`, and keeps and sends nothing. |
| `skill.prompt` | Opens the pane when the head-chef skill loads from grimoire or your own skills folder, or finds it open, and adds one line to that skill's text saying whether `set_roster` is ready, or why not. Every other skill load passes on unchanged. |
| `tool.call` for `Skill`, and `command.run` for `/head-chef` and `/grimoire:head-chef` | Watch a head-chef load for the case where `skill.prompt` never reached the plugin (see below). Each reads the skill's or command's name and the load's answer, and returns that answer unchanged; where `skill.prompt` was skipped, a typed load also reads the session's local skill list once. Any other skill, and a subagent's load, passes on with no other work. |
| `tool.call` for `set_roster`, `log_decision`, `read_autonomy`, `start_background_session`, `stop_background_session`, `read_context` and `show_permission_warning` | Answers for the mod's own seven tools, which have no other code behind them. |
| `turn.start` | Only after a head-chef load whose pane was open but not shown, not yet listed, or opened without its reads: looks at the pane once a turn, and once it is shown and listed, starts the pane's reads, offers `set_roster` if it was not offered yet, and adds one note saying it is ready. At a level 3, and once after it ends, it also adds one level-3 note (fixed text that, after a command 3, ends with a copy of the owner's goal). With the pane open, it also adds one note naming, one line each, the cards the lead's last `set_roster` call marked as waiting on it. Otherwise, and on a subagent's turn, it passes on with no other work. It reads no text of the prompt. |
| `turn.step`, `turn.complete` | Counts each model call's token numbers for the usage summary file. Since 0.228.0, at the end of a turn that called the model, it also asks Claude Code how much of your 5-hour and weekly limits is used, and writes those numbers to `brigade/plan.json` for the Brigade panel. It reads no text of the conversation and passes every step on unchanged. |
| `prompt.submit` | With voice on in this session, notes that you sent a message, so Claude's next spoken line starts a new group in the mic band. It reads where the message came from, never its text, and passes it on unchanged. |
| `session.measure`, `session.receive` | While the pane is open, refreshes the usage numbers and keeps the first line of each report another session sends. |
| `ui.render`, `ui.press`, `ui.message`, `ui.input`, `ui.close` | Draws the pane, the warning band, since 0.88.0 the autonomy level's line above the warning, and on Desktop a level chip under the prompt with its popover, handles their buttons and the popover's pick, and takes the Decisions tab's search text, which it keeps only to filter the tab, in plugin state, which other plugins can read until the pane next opens. |

Claude Code's bundled security default, on a machine with managed settings or
a Team or Enterprise account, keeps the plugins you install from seeing
`skill.prompt` and `classic.SessionStart`. What Brigade does with and without
it:

| | Without the security default | With it |
| --- | --- | --- |
| A typed `/head-chef` | `skill.prompt` opens the pane, with one line in the skill's text | after the load, the pane opens if the session's local skill list shows the loaded copy is grimoire's or yours and no other copy of that name is listed, with one note; otherwise a note asks for `/brigade` |
| The model loading head-chef itself | the same as typed | no pane: one note asks for `/brigade` |
| A pane opened but not shown, or not yet listed | its reads, and `set_roster` with one note if it was not offered yet, start at the first turn that finds it shown and listed | the same |
| A refused or failed load | nothing | nothing |
| `/brigade` | as before | as before |
| The session id, `set_roster` after a resume, `show_permission_warning` | as before | from `session.start` and the id read live |
| The transcript path | from `classic.SessionStart` | not known: the data folder comes from where the plugin is installed, and the pane says when it cannot find it |

What the pane draws, decision text included, reaches the Desktop and mobile
apps through Claude Code's own channel. Beyond that, nothing the mod reads
leaves the machine except the `gh` requests above, in a voice session the
filtered description of a command or helper, which the mod speaks aloud and a
call's far side can hear, and Open in app's two routes: the call to the Desktop app carries the
session's id and the fixed target `split`, and the fallback hands a checked
`claude://` link to your system's opener.

The threat model,
[`docs/security/threat-model.md`](docs/security/threat-model.md), has the
detail and the accepted risks.

## Contributing

[`CONTRIBUTING.md`](CONTRIBUTING.md). The contract is one command, and CI also
checks the generated tables of contents:

```bash
node scripts/check.mjs
```

Security problems go through private reporting, not a public issue:
[`SECURITY.md`](SECURITY.md).

## Licence

[MIT](LICENSE). © 2026 Ayman Diab.

[eagle-demo]: https://grimoire.aymandiab.com/gallery/docs-decisions-publish-eagle-eye.html
[track-demo]: https://grimoire.aymandiab.com/gallery/skills-groundtrack-examples-pr-313.html
[track-complex]: https://grimoire.aymandiab.com/gallery/docs-examples-realtime-shadows.html
[gallery]: https://grimoire.aymandiab.com/gallery/
