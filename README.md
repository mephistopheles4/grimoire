<p align="center">
  <img src="docs/brand/grimoire/grimoire-mark.svg" width="128" alt="grimoire mark">
</p>

<h1 align="center">G R I M O I R E</h1>

<p align="center"><strong>A spellbook of agent skills for AI. Cast wisely.</strong></p>

<p align="center"><a href="https://grimoire.aymandiab.com">grimoire.aymandiab.com</a></p>

<p align="center">
  <a href="skills/incantation"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/incantation/incantation-sigil-dark.svg"><img src="docs/brand/incantation/incantation-sigil-light.svg" width="100" alt="incantation"></picture></a>
  &nbsp;&nbsp;
  <a href="skills/head-chef"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/head-chef/head-chef-sigil-dark.svg"><img src="docs/brand/head-chef/head-chef-sigil-light.svg" width="100" alt="head-chef"></picture></a>
  &nbsp;&nbsp;
  <a href="skills/contract"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/contract/contract-sigil-dark.svg"><img src="docs/brand/contract/contract-sigil-light.svg" width="100" alt="contract"></picture></a>
  &nbsp;&nbsp;
  <a href="skills/eagle-eye"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/eagle-eye/eagle-eye-sigil-dark.svg"><img src="docs/brand/eagle-eye/eagle-eye-sigil-light.svg" width="100" alt="eagle-eye"></picture></a>
  &nbsp;&nbsp;
  <a href="skills/groundtrack"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/groundtrack/groundtrack-sigil-dark.svg"><img src="docs/brand/groundtrack/groundtrack-sigil-light.svg" width="100" alt="groundtrack"></picture></a>
  &nbsp;&nbsp;
  <a href="skills/oracle"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/oracle/oracle-sigil-dark.svg"><img src="docs/brand/oracle/oracle-sigil-light.svg" width="100" alt="oracle"></picture></a>
  &nbsp;&nbsp;
  <a href="skills/mirari"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/mirari/mirari-sigil-dark.svg"><img src="docs/brand/mirari/mirari-sigil-light.svg" width="100" alt="mirari"></picture></a>
</p>

---

Most skill libraries give your agent more things to do. Grimoire is about you: each
skill here makes something about working with AI easier to see, steer or say.
There are two ways in.

## Just the skills

Light installs that work in Claude Code, Codex, Cursor and about seventy-five other
agents.

### <img src="docs/brand/contract/contract-mark-solid.svg" width="32" align="absmiddle" alt=""> [contract](skills/contract)

**Agree the terms first. The prompt is build output.**

Build a skill or an agent the way you'd hire someone. You agree its terms on a page
that reads like a job offer, and find out what it could do as you go, instead of
guessing at a prompt. More in [its README](skills/contract).

### <img src="docs/brand/eagle-eye/eagle-eye-mark-solid.svg" width="32" align="absmiddle" alt=""> [eagle-eye](skills/eagle-eye)

**A decision is made once it has been seen against the whole system.**

When a decision has too many moving parts to hold in your head, it lays every option
out on one grid you can click through, so you see which choices rule out which.
**Live: [the decision to publish this repository][eagle-demo].** More in
[its README](skills/eagle-eye).

### <img src="docs/brand/groundtrack/groundtrack-mark-solid.svg" width="32" align="absmiddle" alt=""> [groundtrack](skills/groundtrack)

**A reader who did not write a change cannot see its shape.**

See the shape of a plan or a finished piece of work, meaning what calls what, where it
can break and what it needs, before you trust it. **Live:
[a pull request, stepped through][track-demo]**, and
[a larger one with 88 nodes][track-complex]. More in [its README](skills/groundtrack).

### <img src="docs/brand/oracle/oracle-mark-solid.svg" width="32" align="absmiddle" alt=""> [oracle](skills/oracle)

**A calm place to hold the big picture.**

A partner for stepping back and deciding what to queue next. It writes on tickets
to reach others and does none of the work itself. It sends lookups to a cheap
helper and checks at the source what its advice rests on. It works on its own or
beside a `head-chef` brigade, and sends the lead a short note only when work
drifts or gets stuck. More in [its README](skills/oracle).

### <img src="docs/brand/mirari/mirari-mark-solid.svg" width="32" align="absmiddle" alt=""> [mirari](skills/mirari)

**Mirror, Mirror on the Wall**

See how you think. Ask for it, and it reads the chat back to you: where you said
something sharp and how you got there, and where a question was skipped. It keeps
them in a private file on your computer. More in [its README](skills/mirari).

## The whole grimoire, for power users

For people who want to run their own AI team.

> [!WARNING]
> This half is not a light install. It runs a background service, opens your mic, and
> starts sessions for you, across Claude Code, Codex and Antigravity. Read
> [what it runs](#what-it-runs-on-your-machine) before you install it.

### <img src="docs/brand/head-chef/head-chef-mark-solid.svg" width="32" align="absmiddle" alt=""> [head-chef](skills/head-chef)

**Lead the sessions; let them do the work.**

One chat leads a crew of sessions working in parallel, and you decide how far it may
go without asking you. A session can't tell a forged sender from the lead, and the lead
can act on your own words in its chat: merge, close, edit or label an issue or a pull
request, file an issue, post a comment. Read [its README](skills/head-chef) before you
install, and [the guide to its page](docs/brigade-page.md).

### <img src="docs/brand/incantation/incantation-mark-solid.svg" width="32" align="absmiddle" alt=""> [incantation](skills/incantation)

**A familiar at your shoulder. Think out loud together.**

Talk with your session out loud, like a familiar on your shoulder, and let friends
join from their phones. You can also
[bring up to three other chats into the talk](skills/incantation/README.md#other-chats-in-the-room),
each with a voice of its own. Joining from phones is experimental on macOS and Linux: nobody
has tried it there with a real phone yet. Reports are welcome as a
[GitHub issue](https://github.com/mephistopheles4/grimoire/issues). Setup is in
[its README](skills/incantation). If you installed the older
`incantation@mephistopheles4` plugin, uninstall it.

---

**See it before you install anything.** The [gallery][gallery] holds every page
eagle-eye and groundtrack have drawn. Start with [a live decision grid][eagle-demo]
about whether to publish this repository: click an option and watch the rest
recolour. eagle-eye drew it, about itself.

- [Install](#install): [just the skills](#install-just-the-skills) or [the whole grimoire](#install-the-whole-grimoire)
- Before you rely on it: [what it runs on your machine](#what-it-runs-on-your-machine)

## Install

### Install just the skills

```bash
npx skills@latest add mephistopheles4/grimoire
```

[`skills`](https://github.com/vercel-labs/skills) is Vercel's installer. It asks
which skills you want and which agents to put them in, then copies each skill's
whole folder, scripts included. For the light half, pick contract, eagle-eye,
groundtrack, oracle and mirari, or name them up front:

```bash
npx skills@latest add mephistopheles4/grimoire --skill contract --skill eagle-eye --skill groundtrack --skill oracle --skill mirari
```

head-chef and incantation install this way too, but only as skill folders: you get
no `/brigade` and no mic band. For those, install [the whole grimoire](#install-the-whole-grimoire).

<details>
<summary><strong>Other ways to get the skills</strong></summary>

**By hand**, if you want no installer:

```bash
git clone https://github.com/mephistopheles4/grimoire.git
mkdir -p ~/.claude/skills
cp -r grimoire/skills/incantation ~/.claude/skills/
cp -r grimoire/skills/head-chef ~/.claude/skills/
cp -r grimoire/skills/contract ~/.claude/skills/
cp -r grimoire/skills/eagle-eye ~/.claude/skills/
cp -r grimoire/skills/groundtrack ~/.claude/skills/
cp -r grimoire/skills/oracle ~/.claude/skills/
cp -r grimoire/skills/mirari ~/.claude/skills/
```

The same lines work in PowerShell. If you have a skills folder already, its `mkdir` says
so in red; carry on.

**Pinned to one commit**, if you want a copy that changes only when you choose.
Use the full 40-character commit SHA:

```bash
npx skills@latest add mephistopheles4/grimoire#<commit-sha>
```

No skill names a fixed path to its own scripts, so each runs from wherever it
lands. eagle-eye has been run from three places: the author's skills folder, the
plugin install, and a copy made by `skills`.

</details>

Every route gives you each skill's folder, with its `SKILL.md` and its scripts.
Each skill has its own README, and that is where it is documented. Each also
carries a `CONTRACT.md`. Every `SKILL.md` but groundtrack's is generated from it.

### Install the whole grimoire

Install grimoire as a plugin in the app you lead from. Each app needs `node` 24 or
later on its `PATH`.

**Claude Code** (the terminal, the Desktop app's Code tab and the VS Code extension):

```text
claude plugin marketplace add mephistopheles4/grimoire
claude plugin install grimoire@mephistopheles4
```

Inside a session, `/plugin marketplace add mephistopheles4/grimoire` and
`/plugin install grimoire@mephistopheles4` do the same. This is the only route that
gives a Claude Code chat the Brigade page (`/brigade`) and the mic band. Plugin skills carry the
plugin's name, so you type `/grimoire:head-chef` where the installer route has
`/head-chef`.

In the Desktop app contract, eagle-eye and groundtrack open their page in the chat. Say that you
want it in your browser to have it there, or press **Open in browser** on the page. This needs
grimoire installed on the computer, as above: with a copy installed for your Claude account
too, the app doesn't show the pages, and they open in your browser. Remove the account copy and restart
the app to have them in the chat.

**Antigravity:**

<!-- x-release-please-start-version -->
```text
agy plugin install https://github.com/mephistopheles4/grimoire/tree/v0.341.0
```
<!-- x-release-please-end -->

**Codex**, then restart the Codex app:

```text
codex plugin marketplace add mephistopheles4/grimoire
codex plugin add grimoire@mephistopheles4
```

Each of these installs the latest release. A change merged to `main` reaches you with the
next one. Antigravity has no marketplace to ask, so its command names the release.

**Fewer questions.** Your app can ask for permission before each call of a Brigade tool.
One command ends that in Claude Code, Codex and Antigravity at once, on your own yes. In
Claude Code, type `/brigade allow` to get it with the right folder; elsewhere, ask a chat that leads with
head-chef. Then run it in a terminal of your own:

```text
node "<plugin folder>/brigade/allow.mts"           shows each rule and what it lets happen
node "<plugin folder>/brigade/allow.mts" add       writes them, once you type yes
node "<plugin folder>/brigade/allow.mts" remove    takes them out, once you type yes
```

Add `--app=claude-code`, `--app=codex` or `--app=antigravity` for one app alone. Read what
it shows first. With the rules, a session can start and message others, change code in
checkouts you trust, read any git checkout on your computer and send what it read to
another app's provider or a website, with nobody asked. That holds for the sessions Brigade
runs too
([more](docs/security/brigade.md#the-allow-command)).

All three share one background process, the Brigade service, so keep their
plugins on the same version. Read these before you rely on it:

<details>
<summary><strong>Leading from Antigravity</strong></summary>

A session gets the skills and the Brigade service's tools, and can start members on
Antigravity and Claude Code. The Antigravity app also has the Brigade panel: the
sessions, the decisions, the pull requests, the autonomy level, and a line that says
so while voice is on. Open it from the side pane's **+** menu, under Plugins
([more](docs/brigade-page.md#in-the-antigravity-app)). The panel also opens
[in your browser](docs/brigade-page.md#in-a-browser), where a Claude Code lead joins
with `/brigade`.

To talk with a chat by voice, type `/incantation` in it
([more](skills/incantation/README.md#in-the-antigravity-app)). To update, run the
install command above again, as it stands then: it names the latest release.

Most of head-chef's text describes a lead in Claude Desktop. Its section on these apps
says what differs, starting and stopping members included.

**Antigravity's sandbox and your tools.** On Windows, a command in Antigravity's
terminal sandbox can't start a program from inside your user folder. That covers
node, athanor or any tool that mise, nvm, volta or a per-user installer put there:
each fails with "Access is denied", and agents then turn the sandbox off for the
command. A `read_file` grant in Antigravity's permissions lets the sandbox read such
a folder but still not run a program from it (measured with agy 1.5.28, GRIM-409),
so grimoire sets nothing for this. To keep those commands in the sandbox, install
the tools agents run for all users, outside your user folder, as Git for Windows
is. macOS and Linux were not measured.

</details>

<details>
<summary><strong>Leading from Codex</strong></summary>

Every Codex chat, the command line's too, gets the skills, the tools that start,
message, read and stop members, and the tools that look up, rename, repair and move
code.

To lead, open the Codex app and ask a chat to load the head-chef skill. The Brigade
panel stands beside that chat with its sessions, decisions, pull requests and plans.
The lead opens it, or you open **Brigade** from the app's own list. There you answer
permission requests, stop sessions and set the autonomy level. Ask lead, Merge
and Clean up go to that chat once you have sent the sentence the panel shows ([more](docs/brigade-page.md#in-the-codex-app)).

To talk with a chat by voice, type `$incantation` in it and send the one sentence its
page shows ([more](skills/incantation/README.md#in-the-codex-app)). The command line
has no panel and no voice.

Most of head-chef's text describes a lead in Claude Desktop. Its section on these apps
says what differs, starting and stopping members included.

- **What it was built on.** The Codex desktop app 26.1123 on Windows, with Codex
  0.173. Nobody has tried it in the app on macOS.
- **To update,** close the Codex app, run
  `codex plugin marketplace upgrade mephistopheles4`, and open the app again. On
  Windows an open chat holds the plugin's folder, so an update can fail while the app
  runs. Going by its code, Codex also fetches the marketplace when it starts and
  installs again when that changed, which brings the latest release.
- **To remove it,** run `codex plugin remove grimoire@mephistopheles4` and
  `codex plugin marketplace remove mephistopheles4`, take the two hooks of
  [Errors after an edit](#errors-after-an-edit) out of your `hooks.json` if you added
  them, and restart the app. Hooks left behind do nothing.
- **A repository can take its place.** In a folder you trusted in Codex, a server
  named `brigade-lead` or `incantation` in the project's own `.codex/config.toml` runs
  instead of this plugin's, and Codex doesn't tell you. A later commit can add one. A
  fake `incantation` can speak as you in a chat where you sent its sentence, and hears
  what that chat says aloud. A fake `brigade-lead` also gets each patch and answers in
  its place, if you added the hooks of [Errors after an edit](#errors-after-an-edit).
- **What reaches OpenAI.** What a Codex chat gives the tools, and what they answer,
  goes to OpenAI or to the provider your Codex settings name. That includes its
  members' messages and permission requests, its roster, decisions and level, and the
  name and repository of every member any of your sessions started. Nobody knows what
  the app keeps or sends of what the panel shows, a waiting request's whole text
  included.

</details>

<details>
<summary><strong>The app you open first decides what every member gets</strong></summary>

Every app shares one Brigade service, and the service keeps the environment of the
session that started it. Codex gives a short one: no proxy settings, no
`SSH_AUTH_SOCK`, no API keys, no `GH_TOKEN` and no `GIT_` variables. When Codex
started the service, that also holds for the members your Claude Code and Antigravity
sessions start:

- A fetch that needs one of those fails.
- A Claude Code member uses the sign-in in your Claude config folder, even where you
  chose a key, a gateway or a provider by a variable. Its task and the code it reads go
  to that account, with no error.
- `gh` and a push use the sign-in in your home folder, which can be your own account
  where you meant a limited one. A Claude Code member's commits can carry your own name
  and email, in a public repository too, and a git guard you set through a variable is
  gone.
- An install can go straight to the public npm registry.

Codex passes on `CLAUDE_CONFIG_DIR` and `GH_CONFIG_DIR` when the app itself has them.
A newer copy of the plugin also replaces a service another app started, and the new
service has the newer copy's environment. Codex updates its copy when it starts, so
this can happen after any release. To have another app start the service, update that
app's plugin, close every session that has the plugin, wait ten minutes, and open that
app first.

When the plugins' versions differ, any session starts the service from the newest
installed copy. If an older service already runs, a session of the newer one restarts it in
its version once no member needs the old one, and works with the old one until then.
Sessions of the older plugin keep working with the restarted service, which tells each
of them once that its copy is older and how to update it. The session that started a
member on an older copy is told too. `/brigade` also says when this chat's copy is out of date.

</details>

<details>
<summary><strong>Don't open a Claude Code session inside the plugin's install folder</strong></summary>

The install copies the whole repository, including a hook meant for people working on
grimoire. A session opened in that folder loads the hook. It runs before every shell
command, and when the command is this repository's check or tests, it starts the first
`athanor` on your `PATH` with that session's environment, keys included. Using the
plugin from any other folder never loads it.

</details>

<details>
<summary><strong>Starting Codex members</strong></summary>

1. Install Codex, 0.166.0 or newer, and sign in. The service needs `codex` on its
   `PATH`. On Windows that is a `codex.exe`, or the `codex.cmd` of an npm install
   that has its `codex.exe` beside it.
2. Trust the repository's main checkout in Codex. A member starts only in a folder
   that Codex's `config.toml` names as trusted. That file is in `.codex` in your home
   folder, or in `CODEX_HOME` when the session that started the service has that
   variable.

The first start installs an adapter from npm, 17 MB on disk, which runs your own
Codex. The plugin fixes its version, so there is nothing to install or name yourself.

To run another copy of the adapter, name its file in
`.grimoire/brigade-service/settings.json` in your home folder. On Windows, write each
`\` as `\\`. The service then installs none. If you named one for an earlier version of
grimoire, it still runs: remove the entry to get the plugin's own.

```json
{ "agents": { "codex": ["node", "<full path>/node_modules/@agentclientprotocol/codex-acp/dist/index.js"] } }
```

The service reads that file only when it starts, and it ends ten minutes after the last
session with the plugin closes.

On a recent Windows 11, set `sandbox = "mxc"` under `[windows]` in Codex's
`config.toml`. In our test that sandbox changed no account, firewall rule or folder
permission that we compared, and Codex's older one changed all three. Also set
`web_search = "live"` at the top of that file: commands in the sandbox have no
network, and with it a member can still open a page. The price is that pages from the
open web reach the member, and what it puts in a search or an address leaves your
machine without passing the sandbox. The service sets neither.

A member works in Codex's `agent` mode, where Codex's own reviewer approves most of
what it asks for. Read [what that means](docs/security/brigade.md#codex-members)
first.

What a member leaves in its temp folder stays in `.grimoire/brigade-service/tmp/` in
your home folder, and it can hold code or secrets. The service doesn't delete it, so
clear that folder now and then, best after a restart of your computer and before you start a member.

</details>

### Errors after an edit

With the whole grimoire, when an agent edits a TypeScript, JavaScript or Python file
and the edit brings errors, the agent hears about them straight away, the way you'd
see a red line in an editor. An edit with no new errors says nothing, and no edit is
ever refused.

1. **Once:** ask a chat to run `install_language_server` for `typescript`, for
   `python`, or both. It downloads them from npm. To check it works, ask for
   `code_diagnostics` on a file of your project.
2. **In Claude Code and Antigravity,** that's all.
3. **In Codex,** add two hooks of your own, because Codex forgets at every update that
   you trusted a plugin's hooks. They go in `hooks.json` in `.codex` in your home
   folder. With no such file, make one with the text below. With one, add these two
   entries to its `PreToolUse` and `PostToolUse` lists, or ask a chat to do it. Codex
   then asks you once to trust them. They give the Brigade service each patch a chat
   applies, the chat's id and its folder.

   ```json
   {
     "hooks": {
       "PreToolUse": [{ "matcher": "^apply_patch$", "hooks": [{ "type": "mcp_tool", "server": "brigade-lead", "tool": "errors_since_edit", "timeout": 1, "input": { "step": "before", "session": "${session_id}", "cwd": "${cwd}", "patch": "${tool_input.command}" } }] }],
       "PostToolUse": [{ "matcher": "^apply_patch$", "hooks": [{ "type": "mcp_tool", "server": "brigade-lead", "tool": "errors_since_edit", "timeout": 3, "input": { "step": "after", "session": "${session_id}", "cwd": "${cwd}", "patch": "${tool_input.command}" } }] }]
     }
   }
   ```

   A chat you ask shows you this block and where it goes, keeps what the file already
   holds, and writes only after your yes.

<details>
<summary><strong>What it misses, what it costs, and how to turn it off</strong></summary>

It doesn't tell you about:

- Errors the edit causes in other files, or edits made by a shell command.
- An error found too late. The agent waits at most 3 seconds after an edit, and in
  Claude Code and Codex at most 1 second before it. Past that, it hears of the error at
  its next edit. In a project of several hundred files, expect this at the first edit.
- In Codex, a file a patch moves, and sometimes an error when two patches change the
  same file at once.
- In Antigravity, the first time a conversation writes over a whole file. The same goes
  for an edit that only removes text, or whose new text appears twice in the file, when
  it's the conversation's first edit of that file.

**What it costs.** Each project an agent edits gets a language server of 0.5 to 1.3 GB
until 15 minutes after the last edit, for at most six projects. In Antigravity each
edit takes about 0.2 seconds longer. The errors hold names, types and pieces of strings
from the project and its packages, including files the edited one imports, and they go
to the provider of the chat's model. The service's own TypeScript 6 finds them, even in
a project on another version, and the answer says so when that happens.

**To turn it off** in all three apps, put `{ "errorsAfterEdits": false }` in
`.grimoire/brigade-service/settings.json` in your home folder. If that file exists,
add `"errorsAfterEdits": false` inside its braces, with a comma between it and the
next setting. A file that isn't valid JSON counts as no file. The service reads it only
when it starts, which happens after it has ended, ten minutes after the last session
with the plugin closes.

Tried on Windows with the command lines of Claude Code 2.1.337, Codex 0.173 and
Antigravity 1.5.24, and with the Antigravity app. On Linux only the service's part was
tried, in no app.

</details>

---

## What it runs on your machine

On claude.ai chat and in Cowork, only the skills load. The Brigade mod
runs only in Claude Code: the terminal, the Desktop app's Code tab and the VS Code
extension. The Brigade service and its panel also run in the Antigravity and Codex
apps, where a lead starts and stops members with the service's own tools. head-chef
needs git, a signed-in `gh`, and a lead in Claude Code in the Desktop app, the
Codex app or Antigravity.

Beyond reading and writing the files you ask for, this is everything the plugin runs,
sends or writes:

<details>
<summary><strong>Antigravity's Remote Control may still be on</strong></summary>

- Brigade does not turn Antigravity's Remote Control on. Version 0.328.0 did,
  when an Antigravity member started, and it stays on after an update. On
  Windows `agy` starts it again at each sign-in.
- While it is on, a browser signed in to your Google account can open this
  computer's Antigravity sessions at <https://antigravity.google.com>.
- To turn it off, run `agy remote-control stop`.
- A member that Brigade has just started is not in that list. The Brigade page
  shows every member and sends it messages.

</details>

<details>
<summary><strong>incantation opens your microphone</strong></summary>

- It opens the microphone through ffmpeg. The skill is told to start only when you ask
  with `/incantation`, but the mod doesn't enforce that. A model allowed to run
  commands can start the listener itself.
- In Antigravity and Codex the plugin starts a second MCP server, `incantation`, with
  the `node` on your `PATH`. In those apps it opens the microphone only when you press
  **Start listening** on its page.
- In Claude Code, a page opens when voice starts, beside the chat or in your browser.
  In your browser, once it lets the page, the page takes over the microphone for as
  long as voice is on, and its sound goes only to your chat's listener on this
  computer. To stop that, say no when the browser asks, or take the
  permission back in its settings. The page also shows and switches the listener, and its
  **Start listening** runs `/incantation` in that chat.
  `/incantation browser off` stops it from opening.
- It turns speech into text, and text into speech, on your own machine with Parakeet,
  or Cohere Transcribe when you choose it, and Phonon (`uv` Python). It keeps its runtime, settings and state under
  `~/.grimoire/incantation`.
- When friends join from their phones, each phone's mic audio comes over your local
  network, or over Tailscale if you chose that, to your PC and is transcribed there, the same as yours.
- Nothing it hears leaves your machine until the listener hands the transcribed words
  to Claude, or in the Antigravity and Codex apps to the provider of that chat's model. A second
  chat that you bring in hands them to its own provider too.

</details>

<details>
<summary><strong>eagle-eye's optional audit sends the box to TypeSafe</strong></summary>

The audit (`audit.mjs`) sends the box's text to TypeSafe, or to OpenRouter, which
passes it on to TypeSafe. It runs only when you set `TYPESAFE_API_KEY` or
`OPENROUTER_API_KEY`, and the skill does a dry run and asks you first.
`EAGLE_EYE_AUDIT_ENDPOINT` points it somewhere else. Each request is charged to your
key.

</details>

<details>
<summary><strong>contract, eagle-eye and groundtrack write pages, and two of them serve one locally</strong></summary>

All three write their pages as local files. contract and eagle-eye open theirs in your
browser through a small server on your own computer, at `127.0.0.1`, so the page's
button can send to your agent and your agent can read and work the page. Nothing else
on the network can reach it, and it ends with the work. Ask for the file instead if you
don't want the server.

Who can read a linked page:
[eagle-eye's](skills/eagle-eye/README.md#the-page-talks-to-your-agent),
[contract's](skills/contract/README.md#the-page-is-linked-to-your-agent). contract's
page keeps your answers in the browser's storage until you press Reset.

</details>

<details>
<summary><strong>Brigade reads GitHub through your own <code>gh</code>, and keeps plain-text files</strong></summary>

**GitHub.** While the mod's reads run ([what starts them](docs/security/brigade.md#row-15)), the Brigade service asks `gh` for the pull
requests on the rows of every lead, with one read-only query once a minute, and sooner for one it has
not read yet. That is one or two runs of `gh` a minute as a rule, and never more than 30. For a Claude Code
lead the same query asks for the open ones' checks, merge state, target branch, and their reviews'
authors and states, so the mod can tell the lead when one needs something. The mod runs no `gh`
of its own.

Those notes stop when the service gives the mod no reading: when the Brigade server is not
connected, when the mod holds no key until you restart Claude, or when an older service still
runs after an update because it has live members. After three minutes the lead gets one note
that says so. The same goes for a repository the service can't read, or for cards that name none
in a folder whose `origin` is not on GitHub.

The runs use a `GH_TOKEN` or `GITHUB_TOKEN` in the environment first. Without one, or where
GitHub refuses it, they use your own `gh` login on purpose, whatever folder Claude Code's
environment names for `gh` (an agent identity's, say). Each run goes to the
folder `gh` picks for you, so a lead's roster can name any repository you can read.

**Links.** The page's links open in your browser when you press them. A to-do's Linear
identifier is a link only when you set `GRIMOIRE_LINEAR_SLUG`. Open in Claude hands a
`claude://` link to the browser the page is in.

**What it reads.** Claude Code's own session files, the Brigade service's record of
each member (whichever session started it), and, through that service, the transcripts
of the sessions the lead started.

**What it writes**, as plain files in the plugin's data folder, which the mod never
deletes:

- A roster file, unencrypted, holding each row's other repository by owner/name or host/path, and
  each to-do's link, private ones included.
- A usage summary file, and a plan file with your account's limits. These two are
  written in every session.
- Each lead's decision log: one entry per decision the lead logs, each move of the
  autonomy level and each reset, with its time, and a waiting entry for each cleanup a
  Turbo lead leaves waiting under your instructions, by repository and session title
  only.
- A marks file of the Read, Flag, Unflag, Dismiss and Mark all as read presses you make
  in Decisions.

The files are named by session id. The log holds a plain SHA-256 digest of the working
folder's transcript-folder name, never the name itself, and that digest links one
folder's sessions. While the mod's reads run it reads this session's decision log and
marks file ([ADR 0010](docs/adr/0010-the-mod-keeps-decision-text-in-plain-files.md)).

**The autonomy level** lives in the lead session's plugin state, with that session's
id, where other plugins can read it, and, while it is above Manual, in the plugin's store on
disk, with its goal and the name of a guest who set it. Each answer of
`read_autonomy` and `log_decision` names it in the lead's transcript, and
`read_autonomy`'s also names when Turbo was pressed. Those stay after the files go.

**Left over from older versions.** Versions 0.83.0 to 0.168.0 wrote each lead's
hand-off beside the logs; those files stay until you delete them. Older logs can hold
alarms, and marks of presses that are gone. A cleaner path set with 0.117.0's command
is no longer read, but stays in the plugin's store, where other plugins can read it,
until you remove the plugin's data.

</details>

<details>
<summary><strong>Cleanup happens on your yes in chat, and runs only the cleaner you name</strong></summary>

Cleaning up a session is your yes in chat; the mod keeps no window, binding or cleaner
of its own ([ADR 0016](docs/adr/0016-cleanup-is-the-owners-yes-in-chat.md)).

- **At Manual and Auto,** a message that names each session by its title and says to
  clean it up is the yes: the lead archives or stops those sessions at once and lists
  what it touched. Anything vaguer gets a list first, with each session's title and
  kind, folder and branch, and the cleaner your instructions name, and the lead waits
  for your yes.
- **At Turbo,** inside the goal, the lead takes it itself, logged and flagged first.

The lead archives a Desktop session, or stops a member with the mod's
`stop_member`, which has the Brigade service stop the member on the card
whose title it's given.

It runs a cleaner only if your own instructions give its program and how to run it,
from its own shell and under the permission mode in force: a prompt in the default
mode, and in auto or bypass mode, or under an allow rule, the command stated in chat
first. With no cleaner named it removes nothing and says what stays. **To name one,**
write its program and how to run it in your user-level instructions. What it keeps
depends on how your instructions run it, and whether a removal can be undone is the
cleaner's own promise; Brigade passes and checks nothing. The cleaner's answer, folder
and file names included, lands in the lead's conversation and transcript.

A lead started, or a skill copied, before this change may still tell you to type a
command. That command is gone, so say the yes in chat.

**To undo a wrong cleanup,** recreate the worktree at `.claude/worktrees/<name>` with
`git worktree add`, from its remote branch or the tip the cleaner printed. Then
unarchive the Desktop session, or have the lead `resume` the stopped member when
`status` says it's `resumable`. A member the Brigade service stopped leaves nothing to
`claude rm`. Only a session started before Claude Code members moved to ACP is stopped
with `claude stop` and removed with `claude rm` by hand, after its worktree is gone or
you've saved what it holds: `claude rm` deletes the worktree with whatever is left in
it.

</details>

<details>
<summary><strong>The plugin runs a background service, the Brigade service</strong></summary>

- **Who starts it.** Each Claude Code session, Antigravity session and Codex chat with
  the plugin starts an MCP server, `brigade` (`brigade-lead` in Codex), with the `node`
  on your `PATH` (Node 24 or later). The first one starts the Brigade service: one
  process per user, shared by every installed copy of the plugin. It runs `claude` for
  the start and stop tools, keeps its files in `.grimoire/brigade-service/` in your
  home folder, and ends ten minutes after the last session.
- **What it keeps.** A lead in the Antigravity or Codex app keeps its roster, decision
  log, autonomy level and goal there, in `leads/`, until you delete them. While its
  Brigade panel is open, the service asks GitHub about the pull requests on that roster
  through your `gh`.
- **What it listens on.** While the Brigade panel is open in a browser, the
  service listens on `127.0.0.1` for that one page. It does the same for the Incantation
  page, and once a browser keeps a sign-in for that page, for as long as the service runs
  ([ADR 0101](docs/adr/0101-the-incantation-page-may-keep-a-sign-in.md)).
- **Your other chats.** While the Brigade page shows its list of leads, the service runs Codex's own
  program at most once a minute to ask for your recent Codex chats. In every Antigravity chat, a hook
  tells the service the chat's id, folder and the first line of its last message. Both stay in the
  service's memory. The page and each phone that joined show each chat's title, folder name and time,
  for chats used in the last 24 hours. A title is often the first line of a message you sent.
- **Test copies.** A checkout you load as a plugin, one with a `.git` at its root, gets
  a service of its own with its files in `.grimoire/brigade-test-<id>/`, so you can try
  a version beside the installed one. That folder stays until you delete it. A checkout
  you install with `agy plugin install` counts as installed. A checkout added as a
  marketplace, in Claude Code or Codex, installs the release its listing names and not
  the checkout. So
  does a copy with no `.git`, such as an unpacked ZIP: when its version is newer, its
  service replaces the one your sessions share.
- **Where members' words go.** What a member writes and asks for goes to the model
  provider of the session that leads it: for Antigravity, Google or the provider of
  another model picked there; for Codex, OpenAI or the provider your Codex settings name
  ([SECURITY.md](SECURITY.md)).
- **Whose environment members get.** The sessions it starts get the environment of the
  session that started the service, keys and choice of account included, not that of
  the session you ask in. With two Claude Code config folders, the start and stop tools
  refuse in the sessions of the other one.
- **Git identity.** Antigravity, Codex and any other agent in the service's settings get
  no variable that starts with `GIT_`, so one agent doesn't commit under another's
  name. If you set such a variable for your whole machine, these members don't have it.
  Git then uses the settings in your home folder, so a member may commit and push as
  you. A GitHub token in the environment, such as `GH_TOKEN`, still reaches them.
  A Claude Code member keeps the `GIT_` variables, but for single git settings handed
  on that way: `GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_COUNT` and the
  `GIT_CONFIG_KEY_<n>` and `GIT_CONFIG_VALUE_<n>` pairs.
- **Polling.** While it has a Claude Code member to follow, it asks Claude Code for its
  sessions' states every 15 seconds.

</details>

<details>
<summary><strong>Eight calls skip the permission prompt</strong></summary>

- `set_roster`, which writes the roster file.
- `log_decision`, which adds to the decision log.
- `read_autonomy`, which reads the lead's autonomy level.
- `start_member`, which has the Brigade service start one
  member in a main checkout of the repository.
- `stop_member`, which has the Brigade service stop the member on a card
  your words in the lead's chat named.
- `read_context`, which reads each card's context figure from the last snapshot that
  the Brigade service gave the mod.
- `show_permission_warning`, which shows a reminder.

A deny rule for a name stops that call.

</details>

<details>
<summary><strong>What each of Brigade's hooks does with what it sees</strong></summary>

| Hook | What it does |
| --- | --- |
| `session.start`, `classic.SessionStart` | Registers `/brigade`, notes the session's id and transcript path to find the plugin's data folder, and offers `show_permission_warning`. It also offers `set_roster`, `log_decision`, `read_autonomy`, `start_member`, `stop_member` and `read_context`, in every session, again after a reload, a clear or a resume. Its `session.start` hook (not `classic.SessionStart`) also deletes an old `startFolders` key, only when one is there. A reload and a reopening of the chat keep the autonomy level, with its time and a mode command's goal; a stored level that fails its check is set back to Manual and logged. A start after a compaction keeps the level, and a clear ends it. It changes nothing in the event and passes it on. |
| `session.compact` | After a compaction of the lead's own conversation that went ahead, keeps the autonomy level and shows the Turbo line of the band again if it was dismissed. It reads only who is compacting, the trigger (a `precompute`, which the engine runs ahead of time and which installs nothing, resets nothing) and whether it was skipped. It never reads the conversation, the instructions or the summary, and returns the compaction unchanged. |
| `command.run` for `/brigade` | Opens the Brigade page, in the chat where the app draws pages and else in your browser, offers the lead its tools and gives it one turn to send its roster, only when you typed it at the prompt; other words are refused with a line that names the ones it takes. It answers only `/brigade`. `/brigade manual`, `/brigade auto [goal]` and `/brigade turbo <goal>` set the autonomy level instead, only when you typed the command or sent it from your phone. `/brigade browser`, typed at the prompt, opens the page alone. `/brigade browser sign-out`, also over Remote Control, ends every sign-in that a browser keeps for the page, and each page on its kept port. `/brigade allow` answers with the command that adds allow rules for Brigade's tools, and runs nothing. Typed over Remote Control, `/brigade` and `/brigade browser` open nothing on the computer; `/brigade` still offers the tools and gives the turn. They answer with the link that joins on the page while the phone room is on. While that page is signed in, the plugin takes a level with its goal, marks and ticks from it. The lead's cards, to-dos, level, decisions and marks go to the service with or without a page, whenever they changed, and stay in its memory until the chat's connection ends. When the chat is picked on a Brigade page or a joined phone, the plugin takes presses from there as after a typed `/brigade`. To upgrade, open `claude` once in each main checkout and accept the trust prompt: the start tool relies on the harness's folder trust. |
| `command.run` for `/grimoire:incantation` | Answers `/incantation browser`, `browser default`, `browser off`, `browser on` and `browser sign-out`. The first two, typed over Remote Control, open nothing and answer with the link that joins on a phone. Typed on this computer they open the Incantation page and keep, in the plugin's store, where it opens from then on: `browser` in Claude Desktop's Browser pane, where there is one, and `browser default` in your default browser. `off` and `on` keep there whether that page opens by itself when voice starts. `sign-out`, also over Remote Control, ends every sign-in that a browser keeps for the page, and the open page. Anything else goes on to the skill unchanged. |
| `prompt.autocomplete`, while you type a word of letters | Offers `manual`, `auto`, `turbo`, `browser` and `allow` under the prompt box while you type the first word after `/brigade`. Taking one only writes the word; you still send the command. The hook is given your unsent text, checks whether it starts with `/brigade`, and keeps and sends nothing. |
| `skill.prompt` | When the head-chef skill loads from grimoire or your own skills folder, offers `set_roster` and the lead's other tools, starts the reads behind them, and adds one line to that skill's text saying whether `set_roster` is ready. It opens nothing. Every other skill load passes on unchanged. |
| `tool.call` for `Skill`, and `command.run` for `/head-chef` and `/grimoire:head-chef` | Watch a head-chef load for the case where `skill.prompt` never reached the plugin (see the next table). Each reads the skill's or command's name and the load's answer, and returns that answer unchanged; where `skill.prompt` was skipped, a typed load also reads the session's local skill list once. Any other skill, and a subagent's load, passes on with no other work. |
| `tool.call` for `set_roster`, `log_decision`, `read_autonomy`, `start_member`, `stop_member`, `read_context` and `show_permission_warning` | Answers for the mod's own seven tools, which have no other code behind them. |
| `turn.start` | At Turbo, and once after it ends, adds one Turbo note (fixed text that, after a level command, ends with a copy of the owner's goal). While the mod's reads run, it also adds one note naming, one line each, the cards the lead's last `set_roster` call marked as waiting on it. Otherwise, and on a subagent's turn, it passes on with no other work. It reads no text of the prompt. |
| `turn.step`, `turn.complete` | Counts each model call's token numbers for the usage summary file. At the end of a turn that called the model, it also asks Claude Code how much of your 5-hour and weekly limits is used, and writes those numbers to `brigade/plan.json` for the Brigade panel. It reads no text of the conversation and passes every step on unchanged. |
| `prompt.submit` | With voice on in this session, notes that you sent a message, so Claude's next spoken line starts a new group in the mic band. It reads where the message came from, never its text, and passes it on unchanged. |
| `session.receive` | While the reads for a lead run, keeps the first line of each report another session sends. |
| `ui.render` | Draws the warning band, the Turbo line above it and the mic band above the prompt, with their buttons, and draws a Brigade wake note in the chat as one short row. |

</details>

<details>
<summary><strong>With Claude Code's security default on, some hooks never fire</strong></summary>

Claude Code's bundled security default, on a machine with managed settings or a Team
or Enterprise account, keeps the plugins you install from seeing `skill.prompt` and
`classic.SessionStart`. What Brigade does with and without it:

| | Without the security default | With it |
| --- | --- | --- |
| A typed `/head-chef` | `skill.prompt` offers the lead's tools, with one line in the skill's text | after the load, the tools are offered if the session's local skill list shows the loaded copy is grimoire's or yours and no other copy of that name is listed, with one note; otherwise a note asks for `/brigade` |
| The model loading head-chef itself | the same as typed | nothing starts: one note asks for `/brigade` |
| A refused or failed load | nothing | nothing |
| `/brigade` | opens the page and offers the lead's tools | the same |
| The session id, `set_roster` after a resume, `show_permission_warning` | as before | from `session.start` and the id read live |
| The transcript path | from `classic.SessionStart` | not known: the data folder comes from where the plugin is installed, and `/brigade` says when it can't find it |

</details>

<details>
<summary><strong>What leaves the machine</strong></summary>

The Brigade page is served on this computer alone. What the mod draws above the prompt
reaches the Desktop and mobile apps through Claude Code's own channel. Beyond that,
nothing the mod reads leaves the machine except:

- the `gh` requests above;
- in a voice session, the filtered description of a command or helper, which the mod
  speaks aloud and someone on a call can hear.

</details>

The threat model, [`docs/security/threat-model.md`](docs/security/threat-model.md),
has the detail and the accepted risks.

<details>
<summary><strong>How the repository is put together</strong></summary>

The repository **is** the plugin. `.claude-plugin/plugin.json` names it `grimoire`,
and `.claude-plugin/marketplace.json` is the shelf that lists it, at the tag of the
latest release ([why](docs/adr/0082-installs-follow-the-latest-release.md)). Skills sit at `skills/<name>/`, the one level the default scan reads
and the layout the `skills` installer finds first.

The shelf and the book have different names on purpose: the shelf is
`mephistopheles4`, the book is `grimoire`. Antigravity installs the same folder from a
manifest of its own, `.antigravity-plugin/plugin.json`, and Codex from
`.codex-plugin/plugin.json`. The version lives in those three `plugin.json` files, and
the check fails when they differ; the shelf carries none.

This layout follows [mattpocock/skills](https://github.com/mattpocock/skills), which
ships a marketplace manifest and a plugin manifest side by side at the root. The Claude
Code docs describe each one separately but never the pairing, so the evidence that it
works is a repository that does it, plus `claude plugin validate .` passing here.

</details>

The marks, the cards and the tokens behind them are in [`docs/brand/`](docs/brand).

## Contributing

Read [`CONTRIBUTING.md`](CONTRIBUTING.md). The whole contract is one command, and CI
also checks the generated tables of contents:

```bash
node scripts/check.mjs
```

Report security problems privately, not in a public issue: see
[`SECURITY.md`](SECURITY.md).

---

<a href="https://www.browserstack.com/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/browserstack/browserstack-logo-dark.svg"><img src="docs/brand/browserstack/browserstack-logo-light.svg" width="180" alt="BrowserStack"></picture></a>

This project is tested with BrowserStack.

## Licence

[MIT](LICENSE). © 2026 Ayman Diab.

[eagle-demo]: https://grimoire.aymandiab.com/gallery/docs-decisions-publish-eagle-eye.html
[track-demo]: https://grimoire.aymandiab.com/gallery/skills-groundtrack-examples-pr-313.html
[track-complex]: https://grimoire.aymandiab.com/gallery/docs-examples-realtime-shadows.html
[gallery]: https://grimoire.aymandiab.com/gallery/
