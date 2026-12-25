# Security

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [Reporting a vulnerability](#reporting-a-vulnerability)
- [Scope](#scope)
- [What this project is, in threat terms](#what-this-project-is-in-threat-terms)
- [Pages built from a stranger's text](#pages-built-from-a-strangers-text)
- [What the edge audit sends](#what-the-edge-audit-sends)
- [What Incantation's runtime installer contacts](#what-incantations-runtime-installer-contacts)
- [Scanners in CI](#scanners-in-ci)
- [What the platform is relied on for](#what-the-platform-is-relied-on-for)
- [What is deliberately not defended against](#what-is-deliberately-not-defended-against)

<!-- END doctoc -->

## Reporting a vulnerability

Use GitHub's **private vulnerability reporting**: the "Report a vulnerability"
button under this repository's Security tab. It reaches the maintainer and
nobody else.

Do not open a public issue for a security problem. That includes anything that
would let a crafted file run script in a reader's browser, or change what an
agent does.

This is a personal project with one maintainer. There is no SLA and no bounty.
You will get an honest answer and, if the finding is real, a fix.

## Scope

**In scope:** everything in this repository. That means both manifests, every
`SKILL.md`, the renderers and page templates, the edge audit, the Brigade
mod in `brigade/` and `hooks/`, the check scripts, and the CI workflows.

**Out of scope:** Claude Code itself, your own box and flightpath files and what
you put in them, and wherever you host a page the renderer wrote.

## What this project is, in threat terms

grimoire is a set of agent skills and one Claude Code mod. A skill is prose an
agent follows, plus a renderer that turns a JSON file into one self-contained
HTML page. There is no account and no database. Node runs the
renderer on your machine, and neither the renderer nor the page it writes makes a network
request.

**A hosted skill page talks only to the Brigade service on this machine, or
through the host's MCP App pane.** When `eagle-eye`, `contract`, or
`groundtrack` opens an interactive page, the Brigade MCP service hosts it
(`skill_page_*`) inside an MCP App pane (`ui://brigade/pages/skill-page.html`,
`connect-src 'none'`) where supported, or over `127.0.0.1` via `skill-web.ts` in
the browser, so its button can send to the agent and the agent can read and work
the page. The static `.html` file written by `render.mjs --out` makes zero
network requests and works without it. A session can also open any self-contained
`.html` file this way, on a port of its own: open only pages you would run, since
such a page's scripts can send text to the chat and take what it holds to a
website. The
[page link section](docs/security/rendering.md#the-page-link) says what holds
it and who can still read a hosted page, and
[ADR 0081](docs/adr/0081-skill-pages-on-brigade-mcp-and-mcp-apps.md) records why.

**The Brigade service is a background process that the plugin starts.**
Its code is in `brigade/service/`. Since 0.208.0 the plugin registers its shim as an MCP server, since 0.210.0 Antigravity can install it too, and since 0.237.0 Codex, so every
Claude Code or Antigravity session and every Codex chat that has the plugin runs the shim, and the first one starts the service: one per user, and one more for each checkout loaded as a plugin, which outlives the session, answers on a local
pipe. Since 0.236.0 it also listens on `127.0.0.1`, on Windows and, since GRIM-269, macOS and Linux, while a Brigade panel that the owner opened in a browser is signed in: one page for each chat and at most 8 at once, each on a port of its own and let in by a link that works once ([detail](docs/security/brigade.md#the-brigade-panel-in-a-browser)). A press in the Antigravity app opens it, or, since 0.252.0, `/brigade browser` typed at a Claude Code lead's prompt, or, since 0.288.0, a press on **Open in browser** in that lead's Brigade pane while the pane is shown: while a page is signed in, the lead's mod takes a level with its goal, marks and ticks from it. With or without a page, the mod of a Claude Code session that leads a brigade, or has the pane or a page open, tells the service what its pane has whenever that changes, and the service keeps the last of it in memory until that session's connection ends. Since 0.275.0 a second page has a port and a sign-in of its own in the same way: Incantation's page for a Claude Code chat, which opens when voice starts there, unless the owner switched that off. Since GRIM-269 it can hold the PC's mic while voice is on in that chat, in the default browser and never in Claude Desktop's Browser pane, and its sound goes only to the listener; it shows the mic's state and what Claude said, and can mute, unmute and stop the listener and ask the chat to start it ([detail](docs/security/brigade.md#the-incantation-page-in-a-browser)). Otherwise the service opens no network port. It keeps a record of each member it starts and two logs
in its data folder, and since 0.220.0 has a `leads/` folder there for each lead's roster, to-do ticks, decisions, marks and autonomy level, which stays until the owner deletes it. Since 0.222.0 a lead in the Antigravity app fills it through the tools of the Brigade panel, whose inputs and answers go to the provider of that conversation's model ([detail](docs/security/brigade.md#the-brigade-panel)). Since 0.241.0 a lead in the Codex app does too, and they go to OpenAI or the provider Codex's settings name; the panel there shows a waiting permission request's text too, and what the app keeps or sends of that is not known; since 0.245.0 the owner also acts there, and the service goes by the marks that Codex puts on a call, which Codex does not promise, to tell the owner's press from the model's call ([detail](docs/security/brigade.md#the-panel-in-codex)). While such a panel is open the service runs `gh pr list` for the pull requests on that lead's roster, under the owner's GitHub sign-in. Since 0.292.0 Brigade deliberately ignores any `GH_CONFIG_DIR` in Claude Code's environment, an agent identity's included, for its own reads: the service leaves `GH_CONFIG_DIR` out of its run's environment, and the pane's runs set it to the folder `gh` picks for the owner (`XDG_CONFIG_HOME`'s `gh`, else `%AppData%\GitHub CLI` on Windows, else `~/.config/gh`), or run nothing when none can be worked out. Claude Code hands its own environment to both, and an identity such as the pact's names a folder whose token is a placeholder that only its own shell shim replaces, so every read failed. The reads now reach any repository the owner's login can read, chosen by the roster a lead writes and by the working folder's remote, and their pull requests' state words and numbers reach the lead's transcript: the owner's accepted risk (GRIM-204), since the reads only read and the pane is the owner's own view of their agents. It can start members on Claude Code, on Antigravity, on Codex through an adapter the owner installs, and on
agents the owner names in its settings file. An Antigravity member starts in Antigravity's own auto mode: Antigravity's checker approves most of its edits and commands, and the session that leads it sees only what that mode still asks. A Codex member starts in Codex's `agent` mode or not at all: Codex's own reviewer decides most requests there, and a command it approves leaves Codex's sandbox with nobody asked. A Codex member starts only in a folder that Codex's own settings trust, and those settings, `config.toml` in `CODEX_HOME` or else in `.codex` in the home folder, can hold keys; the service keeps only the project entries while it checks. The output of a Codex member's commands goes to OpenAI too, or to the provider that Codex's settings or a variable of the session that started the service names, and those commands can read almost any file of the owner's. A member's task, its messages and the code it reads
go to that agent's provider. What a member writes and asks for also goes to its lead's provider, and the name and repository of every member to the provider of any session that asks for the status: for Antigravity, Google or the provider of another model picked there, and for Codex, OpenAI or the provider Codex's settings name. Codex gives the service a short environment, so one that a Codex chat started can make every session's members use the sign-ins in the home folder ([detail](docs/security/brigade.md#the-brigade-service)). The service has the environment of the session that started it for as long as it runs, secrets included, and gives it, less the variables that name a session, and for every agent but Claude Code less git's own variables, to the members it starts for any session. So a member works under the API key, gateway or provider that this environment chooses, which can be another than that of the session that asked. Since GRIM-259 it runs a Claude Code member itself, as it runs the others, through the ACP adapter `@agentclientprotocol/claude-agent-acp`, and no longer runs `claude agents --json`. Unless the owner names an adapter of their own, it installs that adapter into its data folder at a start, and so it does Codex's, `@agentclientprotocol/codex-acp`: `npm ci` of the lockfile the plugin carries, each package pinned by its sha512, with no install script run, from the registry the owner's npm settings name. The adapter runs with the owner's rights and sees each member's prompts, tool calls and answers; that download and its dependencies are an open issue for the owner ([detail](docs/security/brigade.md#claude-code-members)). A Claude Code member keeps git's own variables, so an identity the owner gives through them reaches its commits, and its whole text, its replies to what the owner types on a Remote Control device and to other sessions included, now reaches its lead's transcript and the pane: a new flow, open until the owner answers. Its code tools run a language server over a project. In Claude Code, in a folder that you trust there, that is the project's own TypeScript when it has one, so a look runs the project's code, a branch of someone else's included, with the service's environment and the secrets in it; any other app gets the service's copy. Any chat with the plugin can have them read any git checkout on this machine, and what they answer goes to that chat's model provider. After an agent's edit, hooks ask for the errors that it brought with no call of the agent's, and they go to the same provider; for this the service's own TypeScript runs, never the project's. A rename, a quick fix and a move write files in the chat's own worktree, or in a folder that the owner trusts in that chat's app, which the service learns from that app's own files, `.claude.json` among them; they do nothing until one is installed in the service's tools folder. `install_language_server` puts one there when a session asks: it downloads the latest packages from npm (of TypeScript, the latest 6), held to no exact version and no hash, and the code tools then run them. The [Brigade page](docs/security/brigade.md#the-brigade-service) has the detail.

**The voice server is a second program that Antigravity and Codex start.** Since 0.246.0
`mcp_config.json` registers `brigade/voice/main.ts`, and since 0.248.0 `.codex-plugin/mcp.json` does, so Antigravity runs one for the app and Codex one for each chat, with the `node` from the app's `PATH`, wherever the plugin is installed. It ends when the app closes its input. Claude Code does not get it.
It talks with the app over its input and output. It opens no port and writes no file, but for the phone room: the owner can let phones on the same network join voice from its page while voice is on, and it hosts them as the Brigade service does for Claude Code, on one interface, with the service's phone files: on Windows that of a network marked Private, and on macOS and Linux that of the network it was turned on for, and no other ([ADR 0086](docs/adr/0086-off-windows-the-phone-room-holds-to-one-network.md)). One lock keeps one phone room on a computer. With multiplayer on, guests' words and names, and the name of the owner's phone, reach the chat and so its model's provider. It opens no microphone until the owner presses **Start listening** on its
page. The skill opens that page on `/incantation`, in Codex `$incantation`, and the owner can open it from the app's own list. Then it starts Incantation's listener, and what that hears goes into that chat as text, and so to the provider of the chat's model: in Antigravity Google, or another one picked there, and in Codex OpenAI, or the one Codex's settings name.
No tool of it lets a model open the mic or undo its mute, but a model that may run commands can start the listener itself.
In Codex the owner first sends one sentence with a random code, which tells the chat that the page's lines are their words. Whoever gets that code can write as the owner there, and a server that a trusted project names `incantation` takes the place of this one unseen.
The [Brigade page](docs/security/brigade.md#voice-in-the-antigravity-and-codex-apps) says who could speak, be heard or open the mic, and what leaves the machine. [Its part on the voice room](docs/security/brigade.md#the-voice-room) says where the words go once the owner brings in a second chat.

**The Brigade mod is code Claude Code runs in every session that has the
plugin.** It is a hooks module, `brigade/register.tsx`, named by
`hooks/hooks.json`, and it runs with the session's own rights. At session start
it registers `/brigade`, a `skill.prompt` hook, and the two hooks of its usage summary writer, below;
since 0.74.0 (#380) it also hooks the `Skill` tool's call, the typed `/head-chef` and `/grimoire:head-chef` commands, and each turn's start, and each of those passes on with no engine call unless a head-chef load is under way or a load left the pane waiting (the turn start also, at Turbo and once after it, for one Turbo note, fixed text that after a commanded Turbo ends with a copy of the owner's goal, and, with the pane open, for one note naming each card the lead's last `set_roster` call marked as waiting on it): where the security default skips `skill.prompt`, a model's head-chef load opens no pane and leaves one fixed note asking for `/brigade`, and a typed one that Claude Code itself answered opens the pane only after one read of the session's local skill list confirms the copy is grimoire's or the owner's; the notes are fixed rows added to the conversation, each starting "Brigade (plugin note):";
since 0.73.0 (#376) its `skill.prompt` hook reads each skill load's name, source and plugin name, acts only on a head-chef skill from a plugin named grimoire or from any user-level skill of that name, and on such a load opens the pane when it is closed, which starts the reads and the `gh` call below and offers `set_roster`, even when the model chose the load (when the engine does not place the pane, it starts none of that and shows a fixed toast naming `/brigade`), and appends one fixed line to that skill's text, never text from the event, the roster or an error;
since 0.69.0 it also reads one key, `permission-warning-ack`, from the plugin's own store and offers a second tool, `show_permission_warning`, below (0.117.0 added a second key, `cleaner-path`; since 0.118.0 nothing reads, writes or deletes it, so a value left there stays, unencrypted and readable by other plugins; since 0.148.0 it also reads the old `startFolders` key once at each session start and deletes it when present);
since 0.158.0 (#208) its Incantation mic band starts a timer at the band's first draw in every session, which reads one file, `~/.grimoire/incantation/run/levels` (a stamp, a state word and 24 digits of loudness, the mic's or that of Claude's own line while it plays, no audio and no text), four times a second while a listener writes it and once in eight ticks otherwise, and a press on a band button writes the one word `mute`, `unmute`, `mute-voice` or `unmute-voice` to `run/command` beside it, and the band also reads `run/voice` (one word, `muted` or `on`) the same way; since 0.213.0 it also reads `run/spoken` while a listener writes, the newest 20 lines Claude or a second chat in the voice room has spoken (never the person's words), draws them in every session's band, and holds them in memory only. The listener deletes that file when it stops; a listener that is killed leaves it until the next start. In a bound session the mod reads where each prompt came from, not its text, and on the person's own typed message writes one fixed word to `run/typed`, after which the next spoken line starts a new group in the band;
since 0.164.0 the same mod holds Incantation's voice relay and permission nudge, which act only in a bound session. Since 0.200.0 the mod refuses no start: a main-thread command that begins by running the skill's `listen.mjs start` binds that session, unless another listener is alive, no home folder is found or the call comes back refused or failed, and a subagent's start binds nothing. The mod reads each main-thread shell command's text, in every session, to find that start, and keeps only a flag from it, and in the bound session it also keeps the turn's main-thread calls in memory, each one's tool name and times and the description of a shell or Agent call, until a call that ends more than 20 seconds later, the turn's start, end or abort, or the binding's end; no lead tool reads them. There it holds the listener's one `wait` through `$.process.spawn`, sends each heard turn into the chat as a user-role `[voice]` prompt (or, while a turn works, as context on a tool result), on a permission prompt runs the skill's `nudge.mjs`, which speaks one fixed line and never answers the prompt, and while the session works on heard words tells the listener so (`listen.mjs work-on`) and at each progress check has `nudge.mjs` say in one line what the session is doing: a call's description, filtered to plain words, which can still hold a name in small letters or a secret made only of letters, fixed words for the tool, or words made from the name of another server's tool, which tell the room and a call's far side what kind of record is open; with a guest's phone in the room only fixed words are said; no heard text is written anywhere, and `docs/security/brigade.md` holds the row for each call;
and it holds no idle rule: the owner removed it ([ADR 0019](docs/adr/0019-the-brigade-mod-holds-no-idle-rule.md)). While its pane is open it reads
the engine's own session files, `<config>/sessions/<digits>.json`, for each
session's name, status, waiting reason, update time,
session id and folder, and its Desktop id and job id only to match a card to its
session, never kept. It never opens the key file
beside each by name; a hard link to it is not caught, as for transcripts, and
nothing is kept from a file that is not a session file. The files are the
engine's and undocumented, read as Claude Code 2.1.304 writes them (the background-session fields were measured on 2.1.302); one that
fails its checks gives nothing. Since 0.67.0
the pane no longer runs `claude agents --json`, which made every running session do
work at once. Since 0.209.0 it also reads the Brigade service's dispatch records, one file a member in
`.grimoire/brigade-service/records` in your home folder (a checkout loaded as a plugin: its own `.grimoire/brigade-test-<id>/records`), for each member's name, harness, repository, issue and state, whichever session started it,
and keeps nothing of a permission request in them. It also reads the lead session's roster file from the plugin's
data folder.
What the cards say of their sessions comes from the Brigade service (GRIM-442): while the pane or the panel shows a lead, or its `view` tool is called, the service reads
the same session files, each member's session id and worktree path from its record, the summary files below, and those sessions' transcripts, to find a session's Remote Control link, which it keeps in memory and opens only on your press,
and its model calls' usage, which gives each card its cache-warmth line and,
since 0.55.0, its context meter, and since 0.56.0, its burn rate and context
trend; of the model id it keeps only the window
size a fixed table gives the model's family.
Since 0.127.0 the cards' reads also take the one whole number `autoCompactWindow` from
`settings.json` in the config folder (a file of at most 1 MiB; nothing else of it
is kept or shown) to place the context view's compaction tick.
To find a transcript that moved into a worktree folder, it lists the config
folder's `projects` folder at most once a minute, and reads a transcript only
where a resolving `stat` places it inside that folder.
For warmth and the context meter, a transcript is read again only when it
changes, and never when it is over 4 MiB. A working session's transcript is
read at most once a minute, and at most 5 of them a poll. For the link, a
transcript is read again only when its found path changes. The pane also reads this session's own usage, its rate limits and context, when the
pane opens and, while it stays open, each time the engine measures the
session, and once more for a typed head-chef load where the security default
skips `skill.prompt`, to read the skill list; it asks only for
the local summary estimate of the context breakdown, which sends no request.
On an Open in app press it reads three environment variables, `OS`,
`SystemRoot` and `windir`, only to tell whether each is set or `OS` is
`Windows_NT`; it never stores, shows or sends them. (0.117.0 also read
`HOME` or `USERPROFILE` for the cleaner command's replies; since 0.118.0 it
does not.)
It makes no network request of its own, apart from the `gh` call below; its
one tool call, below, goes to whatever connected server answers to the name
`ccd_window`. Besides each session's own usage summary, and since 0.81.0 the decision log and the owner's marks and from 0.83.0 to 0.168.0 the lead hand-off, all below, it writes one file, the lead session's roster,
through a tool the model calls, `set_roster`, which skips Claude Code's
permission prompt. So that write has no human and no classifier review; every
call is still recorded in the transcript as the tool's result. The tool exists
in every session, pane or not, since GRIM-346, on the owner's words "we should remove the guards for the Brigade tools completely, right?", and
refuses a subagent's call, a deny verdict, an owner's ask rule, any input
outside the roster's shape and size, and a path with the wrong kind of entry on
the way to the file. It
writes in every permission mode. It finds the Claude config folder from the install
location, else from the session-start record it keeps in plugin state, else from
Desktop's synced install folder. A deny rule for `mcp__grimoire__set_roster` removes it
from the session; the owner's own hooks do not stop it. The second tool,
`show_permission_warning`, is offered in every session from its start, so the
head chef can call it before its first launch with or without the pane. It
takes no input and writes no file: it draws the head chef's permission
warning above the prompt. It refuses a subagent's call, a deny verdict and an
owner's ask rule that names it. When the owner ticks "Don't show again" and
presses "I understand", it writes the time and a hash of the warning's
wording to the plugin's own store, under `permission-warning-ack`, and the
band stays hidden in later sessions until the wording changes. The band draws
that stored time only as a date. The store keeps it unencrypted until it is
removed, and the mod mirrors it in plugin state, which other plugins can read. When the owner presses
Open in app on a card with a Desktop id, it first calls the Claude Desktop
app's own tool, `open_session_in` on the server named `ccd_window`, sending
only that card's checked session id and the fixed target `split`, so the app
shows the session beside the lead. That call also skips the permission prompt,
and the owner's own hooks do not see it. It is made only where the Desktop app
draws the session, and only when the engine lists
`mcp__ccd_window__open_session_in` by that exact name and the engine's verdict
for it is not a deny or an ask naming a rule, so a deny or ask rule for that
tool stops it. An exact deny rule was seen to stop it on Desktop 2.1.289; a
rule for the whole server, `mcp__ccd_window`, rests on the engine matching it
the same way, which was not tried there. When that call is refused,
fails or takes over 5 seconds in all, or the card has no Desktop id, its one
other process, besides `gh`, is the host's opener, given a `claude://` link: `explorer.exe`
on Windows, as before, `/usr/bin/open` on macOS and `/usr/bin/xdg-open` on
Linux, the last two by absolute path. The absolute path pins only the opener:
on Linux it then starts its desktop helper, or a fallback browser, by name on
the inherited PATH. On a host it cannot identify it runs nothing.
**Since 0.64.0 the pane runs `gh`.** Since GRIM-443 the details it draws of a
pull request come from the Brigade service, which runs `gh pr list` for the cards the pane
reports to it ([detail](docs/security/brigade.md#the-brigade-service)). They reach the pane in the
lead's whole snapshot, which holds its roster, decisions, level and usage, and what waits on you without
its input; the pane keeps the last one in memory. The pane
runs one `gh` query of its own, for the lead's note. While its pane is open and a shown card
carries a pull request not known to have ended, it runs
`gh api graphql` with one fixed query: it only reads, and asks for each open pull request's checks,
merge state, target branch and reviews, without the reviews' text. At most one checked
owner/name from a card's field is passed as
`GH_REPO` in the run's environment, whose characters keep any host form out
(no host part such as `example.com/` can pass): once a minute per repository,
the named repositories taking turns past five, with a
15-second limit and one run at a time, so at most 6 runs a
minute, beside the service's 6 for all leads. Since GRIM-419 a card's pull request that the service's list of the 100 newest (or the query's 100
newest open) lacks is read by its number, the one variable argument, checked as 1 to 7
digits: `gh pr view <number>` with the list's fixed fields and filter, or the query for one
pull request. At most five such reads follow a repository's run, and one found merged or
closed is not read again. From it the pane hands the lead one note, in fixed words, when a
member's pull request has failed checks, a conflict, an approval or a new review, has
had no CI run on its head, is ready to merge, is
approved and green but still a draft or blocked, had its target branch move, or can't be read: so anyone who can review a pull request on a card can
start a lead turn, at most one every 15 reads on each pull request, with none of
their own text in it, and so can anyone who can push to the branch it targets. The lead then sends the member to read that review. A press of a pull request
pill runs no `gh` (since GRIM-204; from 0.122.0 it ran `gh pr view <number> --web`): it gives the page's address,
`https://github.com/<owner>/<name>/pull/<number>`, built from the card's checked pull request number and the
repository `gh` answered with, else the card's own, else that of the lead's folder as the service knows it, to the host opener Open in app uses, as one argument with no
shell. It has the 15-second limit and no rate limit, and the program the host's opener starts inherits the
session's environment, as the `claude://` opener does (an open issue of the threat model). Since 0.136.0 a press of a to-do's pull request link button on Desktop runs `gh pr view <number> --web`, a second fixed list: the number and the owner/name come from a link in one closed github.com pattern that the lead writes in the roster, so the lookup can be in any github.com repository, under your GitHub sign-in (widened, waiting on the owner's confirmed merge). A to-do's link may also be an issue, or one comment or review on such an issue or pull request, with a numeric `#` fragment; the pane draws it as the engine's link on every surface, Desktop included, runs no process for it, and the Desktop app's own opener, not `gh`, picks the browser (widened by issue 567, accepted by the lead at Turbo in decision 487 and flagged big). A to-do's link may be a Linear identifier; with `GRIMOIRE_LINEAR_SLUG` set, a press on Desktop gives the built `https://linear.app/<slug>/issue/<identifier>` address, as one argument, to the host opener Open in app uses, and with none set it is plain text. Since 0.85.0 a card may carry `repo`,
the repository of its pull request when that is not the lead's own: an owner/name on GitHub,
or a host/path on another host, which is drawn and never reaches `gh`; `set_roster` refuses any other value, and a roster file holding one fails
its read. The roster file keeps the field at rest with the rest of the card,
unencrypted, private repositories' names included, and the roster, `repo`
and a to-do's `link` included, is also held in plugin state for the session, which other plugins
can read. For a named run, as for the base run, `gh` still chooses the host,
from `GH_HOST` or its own default; only github.com answers are drawn.
`gh` is the owner's own GitHub command line tool: the call sends the owner's
GitHub credential to GitHub, and it inherits the session's environment, keys
and tokens included. On Windows the engine was measured to run the real `gh`
from the system path, not a stub in the working folder. On macOS and Linux an
empty or relative entry on the inherited PATH is not refused, so one can let a
file in the project folder run in `gh`'s place. For the details of
the cards that name none, the service takes the repository of the card's member, else the `origin` of the lead's
folder, and the pane's query uses the same, the `origin` as it was first told it, for the session.
With no service the environment and the working folder's git remotes choose it, and the pane pins the first
answer's repository for the session. A repository's answer counts only when every pull request
in it names that repository. A named card's Pull requests row names the
repository the card names, and links to its pull request there, before `gh` has
answered for it too. The titles and
repository names it gets, private ones included, are drawn on every surface;
its error text is never shown or stored.
Everything it reads is checked and drawn as text, in the usage image too, except two addresses the pane rebuilds itself from a checked parse and draws as links: a pull request row's page off Desktop, and a to-do's `link`.

**Since 0.60.0 every session that has the plugin writes its own usage
summary file**, whether or not it is in a brigade, from its first model call.
A per-call hook (`turn.step`) and a turn-end hook (`turn.complete`) keep the
session's own numbers in memory and write them, numbers, plus one model-family word from a fixed list (opus, sonnet, haiku, fable), to
`brigade/usage/<session id>.json` in the plugin's data folder: at most once
every 15 seconds while a turn runs, and at each turn end. The file holds one
exact list of keys: a format version, the time the numbers were taken (to
the end of that minute), the time of the last call and its context size, the context size of the last 30 calls, the new tokens of each of
the last 30 minutes, the model family's window size from the fixed table (the
one key a file may leave out, when the table has no row for the model), and
whether any call wrote or read cache, and, since the card's model line reads it, the last call's model family as one word from the fixed list (the one other key a file may leave out). Never a model id, message id, text,
path, cost, rate limit or cache window. The write goes only where the roster's path rule allows,
in a folder apart from the rosters, and overwrites whatever plain file is at its
place without reading it. On any refusal the writer
stops until the plugin reloads, a clear included, with one toast in fixed
words. It asks no permission.

**Since 0.228.0 every such session also writes the account's plan limits** to
`brigade/plan.json` in the same data folder (GRIM-126), at the end of a turn that
called the model: how many percent of the 5-hour and the weekly limit are used,
when each resets, and when that was read. It asks Claude Code for them with the
plain session usage call, which Claude Code's documentation says costs nothing,
and drops the rest of the answer, its cost included. The file holds numbers only, one file for all sessions
of an install, and each turn overwrites it. With no such limits, as off a
claude.ai subscription, nothing is written. The Brigade service reads it, and the
usage summaries of a lead's sessions, for the Brigade panel in the Antigravity
and the Codex app, and in a browser. No tool gives a model the plan's limits, and none of the service's tools
gives it the summaries; a Claude Desktop lead's `read_context` gives each session's
context figure, as before. The points below hold for this file too,
except that it does not pile up.

What follows from the summary file:
- **What the file reveals:** when each session last worked, its context size
  and its minute-by-minute burn, for every session the plugin ran in. The
  files are named by session id, so the folder is a lasting list of every
  session the plugin ran in, and the window size shows each one's model class. Any
  process running as the owner, other plugins, and anything that backs up or
  syncs the config folder can read it. It is not encrypted, like the
  transcripts beside it.
- **What does not reach the write:** no permission rule, mode, owner hook or
  classifier sees it, and it leaves no record in the transcript. Disabling the
  plugin is the only way to stop it.
- **What accumulates:** the mod never removes a summary file. There is one per
  session id, a clear or a resume starts a new one, and a file may outlast its
  transcript: Claude Code's own cleanup of old transcripts does not reach
  these files, and an uninstall that leaves the plugin's data folder leaves
  them too. The owner can delete the `brigade/usage/` folder by hand. A revert
  to an older version leaves sessions already running writing until they are
  restarted; delete the folder after that.
- **Links:** the write and the pane's read follow a link, as the roster's do,
  so a link planted under the config folder moves them; that is the machine's.
  A hard link at the file's place is not caught: the write lands on whatever file
  it names.
- **Since 0.61.0 the lead's cards are drawn from the files** (issue #312), which the Brigade service reads for them: a summary
  file that passes its checks outranks the transcript at every size, with no
  check against it. A forged file from another process running as the owner can show any
  warmth, on members whose transcript is over 4 MiB too; the threat model leaves this to the machine: a forged file from a program
  running as the owner is the machine's, as is one from another plugin; from a
  branch's code, a steered session or a tool fed outside input it is an open
  issue. A step the transcript would not count restarts the
  hour, and a stopped writer leaves a card reading colder once the member is
  idle, with its meter and burn frozen, and it can draw a hand-off nudge on a
  warm cache. The 1-hour window's known limit, in the README, still applies.
  Three more gaps: one out of scope, one open issue and one reliability note:
  - other plugins can read and rewrite the pane's list of refused summary
    files, and so plant or hide a refusal line (another plugin's, outside the
    threat model's scope);
  - a session named like a card, or holding its id, feeds that card from its own summary file,
    a session with no working folder included (an open issue of the threat model, not accepted);
  - a writer whose files keep failing a check with fresh times freezes its
    card on the last good record with no line to say so (a reliability note, not a threat).

**Since 0.81.0 a lead writes a decision log, and the pane writes the
owner's marks** (spec 402, ticket 1;
[ADR 0010](docs/adr/0010-the-mod-keeps-decision-text-in-plain-files.md)).
The mod offers a third tool, `log_decision`, wherever it offers `set_roster`.
It appends one entry per call to the lead session's own log,
`brigade/decisions/<session id>.json` in the plugin's data folder: the
entry's source (`lead` or `relayed`), whether it waits for the owner, its
work, question, options, pick, reason, how to undo it, when to revisit it,
which waiting entry it answers and, since 0.93.0 (issue 459), the lead's
one-line reason for flagging its own pick, which only a `lead` entry that
does not wait may carry. The mod stamps the entry's id, its time from
the engine clock and the level in force (since 0.84.0, the level
`read_autonomy` would answer),
and leaves out any of them that an input carries. A source other than
`relayed` is logged as `lead`, and control, hidden and direction-changing
characters are taken out; the answer says what it changed. A field over its
length limit is refused. Like `set_roster`
it skips the permission prompt in every mode, works only once the mod has
offered it to this session since its last reload, and since 0.88.0 with the pane shown,
behind another tab or closed alike, and refuses a subagent's call, a
deny verdict, an owner's ask rule and an organisation ceiling below allow;
each refusal is fixed words naming the rule, never a path, a verdict's reason
or an engine message. A deny rule for `mcp__grimoire__log_decision` removes it.
Its writes take turns in one queue, a log keeps at most 500 entries and 256
KiB. Past a cap it first drops entries the owner marked read and did not
flag, oldest first, then moves its oldest other Lead and Relayed entries to
`brigade/archive/<session id>.<n>.json`, at most 2,000 entries and 1 MiB a
part ([ADR 0046](docs/adr/0046-a-full-decision-log-archives-and-never-drops-the-level.md)).
With nothing to drop or move it refuses and the file is unchanged. To tell which entries are read it reads this session's own marks
file, by its own path and with no listing (since 0.121.0, issue 509; from 0.89.0 to
0.120.0 it also listed the `brigade/marks/` folder and read the others newest
first, up to 8 MiB in total, a file over its cap taking nothing from the bound
and the rest counting as unread, which failed safe). A mark held in another
session's marks file, as panes from 0.90.0 to 0.120.0 wrote for entries they
carried from this log, counts for nothing from 0.121.0. When the owner presses "✓ Read,
next", "⚑ Flag" or "⚑ Unflag" in the pane's Decisions tab (since 0.91.0, spec
448, "✓ Read, next" or "⚑ Flag" on a card holding a waiting entry and its
answer writes both marks in one write), or Dismiss on its
picked Flagged rows (since 0.82.0, spec 402 ticket 2), "✓ Mark all as read"
(since 0.89.0, spec 444, one write for all the entries it takes), or, from
0.90.0 to 0.94.0, "✓ Mark these N read" (spec 447, one write for an ended
session's line), the pane writes a mark
for each entry, the log's session id, the entry's id and time, the state
(read, flagged or unflagged) and the press time, in one write, to its own
session's marks file, `brigade/marks/<session id>.json`, at most 2,000 marks
and, since 0.89.0, 256 KiB (64 KiB before; a mod of 0.88.0 or older refuses a
file past 64 KiB and counts its entries unread). Past a cap the oldest marks
drop in a fixed order that keeps a live flag for last and never brings back a
cleared one. "Mark all as read" matches its count-and-hash button key whole,
works out its set again inside the marks queue's turn and acts only when the
set is unchanged. Since 0.98.0 (issue 466) it takes everything under To
review, whatever the search shows (since 0.120.0, issue 509): every card,
Lead, Relayed, waiting entries and alarms, including the pane's own session's
waiting entries that no Relayed entry answers, which 0.109.0 to 0.119.0
(issue 486) left under To review; before 0.98.0, it took only the pane's own
session's plain Lead entries. Since 0.121.0 (issue 509) that is the pane's own
session's log alone: before, it also took cards and ended sessions' lines
carried from other logs. It writes nothing, and says the marks file is full of
entries the owner read, when the caps would push out a mark that is still an
entry's newest state. A mark leaves the log untouched, so a waiting entry marked read
keeps its link and a later answer still pairs with it. The hash is the mod's
unkeyed SHA-256 of the set's mark keys and protects nothing secret. A mark for
an entry in a log the pane no longer reads can still drop. "Mark these N
read" (0.90.0 to 0.94.0, spec 447), an ended session's line's own press with
key `dmarkended-<n>-<hash>`, is gone since 0.98.0: Mark all as read takes its
entries. Since 0.91.0 (spec 448) a waiting entry of
the pane's own session's log and the unread Relayed entry that answers it draw
as one card, and "✓ Read, next" or "⚑ Flag" on it writes both marks in one
write. Its keys name both entries, `dnext-<id>-<time>-<answer id>-<answer
time>`, holding no session id. Read, next, Flag and Skip now work out the card
shown inside the marks queue's turn, and act only when that card is still
the one shown with the same entries: a press on a card drawn alone never marks
an answer that arrived after the draw. "✓ Mark N relayed read" (0.91.0 to
0.94.0, spec 448) is gone since 0.98.0: Mark all as read takes its entries. The
marks one bulk press writes share one press time. Both files go only where the roster's path rule
allows, and overwrite only a file that passes the strict check of its own
kind. While the mod's reads run, from the first call of a lead tool or while the
pane or a page is open, it reads this session's own decision log, archive and
marks file by their own paths and, until 0.168.0, listed the hand-off folder on the roster's 5-second poll,
reading the 20 newest other hand-offs for the Lead hand-off card. Since 0.121.0 (issue
509) it lists no other session's decision log or marks file for the tab and
reads none, and the Decisions tab draws only this session's own log: no card,
row, flagged row or count from another log, and no line or fold for an ended
session. The current lead is the session whose id the pane reads as its own;
whatever keeps that id keeps its log in view, and a new id starts an empty
tab. Before 0.121.0 (0.89.0 to 0.120.0) it also read the 20 newest other
logs and marks files and carried a waiting entry, a Relayed entry, an alarm
and a flagged entry of another log into the tab, and from 0.90.0 (spec 447)
told, from the engine's session files and the logs' entry times, whether
another log's session had ended, kept in the module and never written, and
drew an ended session's claims as one dim line and in History's fold "From
ended sessions". All of that is gone. It re-reads a file only when its size or
time changed, skips a file dated more than two minutes ahead, and draws this
log's writer by the engine's session name for its session id, or "an ended
session". `log_decision`'s drop scan reads this session's marks file alone, as above. Nothing it reads enters plugin state
but the search text, which other plugins can read until the next open clears
it, and a redraw counter. The project digest comes from the mod's own unkeyed
SHA-256 in `brigade/decisions.ts`, tested against the NIST vectors and Node's
own hash; it protects nothing secret. What follows from it:
- **What the files reveal:** every decision a lead logged, its reason and the
  options it weighed, waiting entries that hold decisions the owner keeps,
  each entry's level, and which entries the owner read and when, and, since 0.82.0, which the owner flagged to revisit and when each was unflagged or dismissed;
  a mark's time from a Mark all as read press, or from 0.90.0 to 0.94.0 a Mark these N read press, or from 0.91.0 to 0.94.0 a Mark N relayed read press, records the press, not a reading of each entry, and a claim such a press marks stays readable in History only until its log's cap drops it as a read entry. The files are
  named by session id, a mark names the session id of the log it marks, and
  each log holds a plain, unkeyed SHA-256 digest of the working folder's
  transcript-folder name, never the name, which a reader who can list the
  projects folder can match. Any process running as the owner, other plugins,
  and anything that backs up or syncs the config folder can read them. They
  are not encrypted; the owner accepted this on 2026-10-26 (q9 A on #402).
  Other local accounts that can read the profile's data folder can read them
  too, since the engine's write takes no file mode; the owner accepted this on
  2026-10-26 (q11 A on #402's ticket 411). Since 0.153.0 the log also holds flagged Lead entries (an owner-kept call with the lead's pick and reason) and entries a later lead logs from carried flagged lines, including one entry for the flagged ids a lead hand-off listed only by number; these hold the carried kind, repository, writer and earlier id, and the count-line entry holds the ids, the writer and the count of ids not named. The owner has not yet ruled on these additions (issue 601).
- **What does not reach the write:** no permission prompt, mode, owner hook or
  classifier sees `log_decision`'s write or a mark's; each call is recorded in
  the transcript as the tool's result, and a mark is not.
- **What accumulates:** the mod never removes a log or a marks file. There is
  one of each per session id, and archive parts when a log fills, and they outlast transcript cleanup and an
  uninstall that leaves the plugin's data folder. The owner can delete the
  `brigade/decisions/`, `brigade/marks/` and `brigade/archive/` folders by hand.
- **Links and planted files:** both writers follow a link, as the roster's does,
  and a hard link between two files of one kind passes the strict check. Anything that can write the data folder can plant a
  well-formed log or marks file, current-dated marks that hide decisions
  included; the owner accepted this on 2026-10-26 (q19 A on #402).
- **What a hijacked lead can log:** within the field rules and caps, false
  Lead or Relayed entries, an answer that closes one of the owner's waiting
  entries with words the owner never gave, and enough entries to fill the log,
  which moves older ones to the archive and refuses once only open waits, their
  answers and the pane's own entries are left. The pane
  draws a Relayed entry and an answer only as the writer's claim. Any session,
  in any working folder, that loads head-chef without the owner typing it can
  log the same, and until 0.121.0 its entries reached every lead's To review as
  cards or counts; since then only the hand-off (until 0.168.0) carried them to another lead;
  the owner accepted this on 2026-10-26 (q10 A on #402's ticket 411), and
  reworded this sentence on 2026-10-30 in chat ("Reword them").

**Since 0.169.0 the mod has no hand-off.** `set_lead_handoff` and
`read_lead_handoff`, described next, are gone, and so are the notes the mod
added before and after a compaction, and so are the Lead hand-off card and the
mod's reading of the `brigade/handoff/` folder: it no longer lists, reads or
draws a hand-off file, and a file left there is never read. The paragraph and
the list below describe 0.83.0 to 0.168.0.

**From 0.83.0 to 0.168.0 a lead kept a hand-off** (spec 402, ticket 3). The mod
offered two more tools wherever it offers `set_roster`. `set_lead_handoff` replaces
the lead session's own hand-off, `brigade/handoff/<session id>.json` in the
plugin's data folder: five sections (how to resume, rules in force, running
sessions, cleanup waiting, open for the owner), each at most 20 lines of at
most 300 characters, under the decision log's field rules and with no line
break, at most 32 KiB in all, stamped with its time and the project digest.
`read_lead_handoff` gives this session's own hand-off back, else the newest
by stamped time that another session wrote with the same project digest, or
"none". Its answer is the writer's session name (a shown name a session can
choose, so a claim), the time and the sections
as one JSON line between two fixed lines saying it is data and holds no
instruction. The mod keeps the SHA-256 of the exact text it last wrote, in
module memory only, and marks an own file whose text no longer matches, or
for which none is kept (after a reload, say), as "not this session's
writing", as it marks every other session's. Both tools skip the permission
prompt, refuse as `log_decision` does, and touch only the `brigade/handoff/`
folder the path rule places; a deny rule for `mcp__grimoire__set_lead_handoff`
or `mcp__grimoire__read_lead_handoff` removes it. While the pane is open it
reads this session's hand-off and the 20 newest others under the same checks
as the logs had, and draws the one `read_lead_handoff` would give, folded at the
foot of the Decisions tab. What follows from it:
- **What the file reveals:** the lead's working state as it wrote it: how to
  resume, the rules in force, the running sessions by name, the cleanup
  waiting, leftover worktrees by branch, and what is open for the owner, with
  the time and the project digest; since 0.153.0 the open section also holds flagged lines, each a flagged decision's id, its lead's name, its repository and the kind of call, in the lead's own words, which for a carried line ends with the earlier writer's name, and which the incoming lead reads through `read_lead_handoff` into its transcript; and the count line, which lists the flagged ids it could not fit; listed lines are carried from lead to lead, across goals, until the owner's words in chat say reviewed, and ids past the count line's room are named by id only in the result of the goal that flagged them and in the earlier lead's log. Since head-chef 0.17.0 the rules section
  holds a Turbo goal, naming work by repository and issue, and the log a
  waiting entry for each cleanup a Turbo lead names back, by repository and
  branch only. Who can read it is as for the log; the
  owner accepted the hand-off at rest with the log on 2026-10-26 (q9 A on
  #402), and that other local accounts that can read the profile's data
  folder can read it too on 2026-10-27 (q3 A on #402's ticket 413).
- **What chooses another session's hand-off:** the project digest, from the
  session-start record in plugin state, which other plugins can rewrite, so a
  rewritten record can offer a new lead another working folder's hand-off;
  the owner accepted this on 2026-10-26 (q29 on #402). The same rewrite can
  stamp this lead's own hand-off with another folder's digest, so that
  folder's next lead is given it, and where the plugin's location does not
  name the config folder, move where it is written (q7 A on #402's ticket
  413, 2026-10-27). Any hand-off but this
  session's own unchanged one is marked as not this session's writing, and a
  new lead acts on nothing in it until the owner's yes.
- **What does not reach the write:** no permission prompt, mode, owner hook or
  classifier sees `set_lead_handoff`'s write; each call is recorded in the
  transcript as the tool's result.
- **What accumulates:** the mod never removes a hand-off. There is one per
  session id; the owner can delete the `brigade/handoff/` folder by hand. Each
  `read_lead_handoff` answer copies the hand-off it gives, another session's
  included, into the reading session's transcript, where it stays after the
  folder is deleted.
- **Links and planted files:** the links and the hard-link gap of the other
  writers reach the hand-off writer too, and anything that
  can write the data folder can plant a well-formed same-folder hand-off
  (q19 A on #402). A hijacked lead can write a false hand-off within its
  sections and cap, which the next lead in the same working folder is given
  as another session's writing.

**Since 0.84.0 the owner sets the lead's autonomy level** (spec 402, ticket
4). A slider at the foot of the Decisions tab has three stops, Manual, Auto and Turbo (Turbo mode before 0.113.0), and only the owner sets
a level above Manual: by a press on it, since 0.99.0 by a mode command or, since
0.179.0 (GRIM-71, proposed; it waits on the owner's merge), by a pick in the
popover a Desktop footer chip opens while the pane is open (below). **A
Turbo lets the lead merge pull requests, post, waive reviews and settle
security findings toward the goal without a per-act word from the owner**,
as far as the owner's user-level instructions file allows (since head-chef
1.11.0, issue 504, the skill keeps no list of what that file keeps, and names only what still waits when the file lets a goal decide; what that file keeps for the owner waits as a to-do); it logs each act before it. A press
counts at once, with no confirmation in the lead's chat; the lead asks for a
goal there when it has none, and acts at Auto until it has one. Cleanup waits for the owner's yes in chat at Manual and Auto (at Turbo the owner's user-level instructions file decides it), and since head-chef 1.9.0 (issue 492) a hand-off request or a fresh
session a context figure prompts waits too. A project file, branch,
hand-off, report or session message is never the owner's user-level file.
**Since 0.160.0 (issue 644, proposed; it waits on the owner's merge)** at Turbo, inside the goal, the lead and its members stop for nothing the owner's user-level instructions file keeps: each such call, a hard stop included, is the lead's flagged pick, logged with "Owner's call:", acted on and reported. The "still waits" lists below no longer hold at Turbo, and the condition that the file name in one place what it keeps even toward a standing goal is gone. Only Claude's own guardrails and the harness stop the lead: a permission prompt, a classifier block, a tool that refuses; "Never lifted, at any level" is unchanged. This widens the Turbo leave, which the threat model's R5 describes as what the owner's user-level file hands the lead; the owner rules on it at merge.
**Since 0.153.0 (issue 601, proposed; it waits on the owner's confirmed merge and on the owner's ruling on the threat model)** at Turbo, inside the goal, where that file both lets its standing-goal rule decide what it keeps and names, in one place, what it keeps even toward a standing goal, the lead decides an owner-kept call outside that set as its own pick: it logs it as a Lead entry with a flag that opens "Owner's call:", adds no to-do, reports it, lists it in the result and carries it in its lead hand-off. What the file keeps even toward a goal, a call the lead cannot place for sure inside or outside the set, where the file names a set, dropping or narrowing a review, check or route the file, a file it names as its rules, or a repository offers or requires for sensitive work (work the file names as sensitive work, that the file or the lead would count sensitive, or that a member or reviewer proposed), a post carrying private work, and a publish or send that leaves the machine (but for a comment, issue, label, edit or close on an issue or pull request in a repository the owner's account owns or the goal names, and a merge or close as the skill allows) still wait. A file that names no such set changes nothing, except for the risk calls (accepting a risk, a threat-class change, an accepted-risk entry, a guard's stop) and a merge toward the goal. The mod gains no field and no state.
**Since 0.144.0 (issue 223), on Desktop only, a card's quick-action button reads the prompt box once, to test that it is blank, and fills one checked line.** It keeps neither the draft nor the engine's answer, and it never submits: the owner reads the line and presses Enter. Another plugin that hooks the box's read or fill can see or change what the press puts there (note O1 in [`docs/security/brigade.md`](docs/security/brigade.md), outside the threat model's scope, with O2 and O3 beside it).
**Since 0.148.0 (issue 579) the command `/brigade folders` and its plugin-state
key `startFolders` are gone.** The start tool relies on the harness's folder
trust and keeps its own checkout and origin checks. The command now opens the pane,
as any unknown arguments do, and the mod clears an old `startFolders` key once at
load, only when one is present. Rows are in the [row 15 section](docs/security/brigade.md#row-15).

**Since 0.99.0 (issue 464; renamed in GRIM-54) the owner can type `/brigade manual`, `/brigade
auto [goal]` or `/brigade turbo <goal>`** at the prompt or from the phone over
Remote Control. The mod acts on it only when the engine stamps the run as the
owner's Enter or a Remote Control message, so a run the engine stamps as
anything else sets nothing. Whether another plugin, or the model itself, can run
the command with the owner's stamp, or a hook can change the stamp, is not yet
measured; until it is, another plugin's use of that path is outside the threat model's
scope, and the model's stays unmeasured. **Since head-chef 1.23.0 (issue 541,
proposed; it waits on the owner's confirmed merge, which classes it)** the lead also widens or narrows a command
goal on the owner's own typed turn in its chat, with no new command, where the
owner's user-level instructions file counts the owner's chat words as a
standing goal; a button it wrote, a file, a log entry, a member's message, hook-added context or
another plugin's turn or text never does, and after a compaction a logged widening
makes it act at Auto and ask. The mod does not see or stamp that turn, so the
stamp above does not bind it, and the lead's reading of its chat is the
control (the host agent as the last guard, the class “Text steers a session”). **Since head-chef 1.30.0 (issue 541,
proposed; it waits on the owner's confirmed merge)** a Turbo lead, inside
the goal and where the owner's user-level instructions file lets a standing
goal decide even what it keeps, also accepts risks, records accepted risks,
decides threat classes and a guard's stop, each logged and a big one flagged;
a repository's or member's rule that keeps those risk calls for the owner no
longer holds them at Turbo, and `read_autonomy` says the same. What the threat model's controls for the lead's chat (R5) and for merges and acts
keep waiting still waits: an install, a post carrying
private work, a merge that changes the threat model's scope or accepted classes,
and an edit to its scope, its naming line, or an accepted class that widens the Turbo leave. The control is the
log and the flag, which the owner reviews after the fact; the log rests on
the decision files, whose planting by a branch's code, a steered session or a tool fed
outside input is still an open issue of the threat model. A Turbo it sets, or an Auto with a goal, carries its goal, which is
cleaned, held to 300 characters and not screened for
secrets; both sit in the module's memory and, since 0.282.0 ([brigade-panel C4](docs/spec/brigade-panel/04-claims.md)), in the
level's plugin state record, so a compaction and a reload of the plugin keep them. Any
slider press, another mode command, a clear or a resume the engine reports, or a
read under another session id ends it. The
mod offers a fifth tool, `read_autonomy`, wherever it offers `set_roster`:
it takes no input, answers the level in force, a Turbo with the time of its press,
skips the permission prompt, refuses a subagent's call and every verdict
`set_roster` refuses, and answers 1 until the mod has offered it to this
session since its last reload, and otherwise the level in force, since 0.88.0 whether the pane is
shown or not; a deny rule for `mcp__grimoire__read_autonomy` removes it.
**The level is the last one a press or a command set, kept in plugin state** as
`autonomy`, this session's id and its level, never in a file; a value that is not
1, 2 or 3 reads as Manual. Since 0.282.0 the record also holds how the level was set,
a Turbo's press time or a command's time, and a command's goal; a reload of the mod
puts them back when each passes the check a press or a command applies, and a
record that fails, or one an older version wrote, resets to Manual with a Pane entry. From 0.116.0 (issue 504) to 0.185.0 the level was
held in the module's memory; before 0.116.0 the mod compared the stored copy with
the last press, set the level to Manual and logged an alarm ("Not from a press"); an
old log's alarm still reads and draws. The level in force is Manual while a reset's Pane entry
waits to be logged, and for a Turbo with no press time. A press that raises the
level first logs what waits, then an Owner entry in the session's own log, and
the raise does not happen if either cannot be written; a lowering always
happens. Each new lead session starts at Manual; a clear and a resume reset a level
above Manual to Manual, the same session id included, and a showing of the pane no longer
does. A reload of the mod keeps the level (since 0.282.0); one that cannot put it
back writes a Pane entry, and a clear or a resume writes none. Since 0.116.0 a compaction of the lead's main conversation keeps
the level, whether a press or a command set it, with no Pane entry (before 0.116.0 it
reset a pressed level; old logs hold that entry). The compaction hook reads
only who is compacting, the compaction's trigger and whether it was skipped,
never the conversation, the instructions or the summary. A reset that cannot
read the session id, or one of whose steps throws, waits, reading 1, until it
lands. Since 0.88.0 a press on the slider that would raise the level acts only
while the engine lists the pane and it is placed, and one pressed on a hidden or
closed pane is dropped; a lowering acts whatever the pane list answers. A pane
list that does not answer within 5 seconds counts as not placed. Since 0.179.0,
on Desktop and while the pane is open, a chip under the prompt opens a popover
of the three levels, and a pick there runs the slider's path, except that a
raise acts only while the popover is open in this session and the engine lists
the pane, placed or not. A Pane entry that cannot be written keeps the
level at Manual and is tried again at the next poll; an entry
written late carries the time it was written. A clear or a resume
forgets every other session's level and press time too. Since 0.88.0 the
level's own 5-second poll is its alone: it runs with the pane open or closed
while the level is above Manual or a Pane entry or a reset waits, and starts at a
press, a reset, a session start, a call of the mod's tools, or a draw of the
band above the prompt or of the pane; it reads no usage and keeps no report.
The pane draws the level in force on every tab, Turbo in the warning colour,
and since 0.88.0 the band above the lead's prompt draws a Turbo in force, with its
press time and a Dismiss, on the terminal and Desktop only. What follows from it:
- **What the log reveals:** each entry's level, and the times of the owner's
  slider moves and mode commands, and of the reloads, which show roughly when
  the owner let the lead run alone. Owner, Pane and alarm entries never drop.
- **Who can move it:** another plugin can read `autonomy`, and so learn when
  the owner let the lead run alone, can rewrite it, and so change the level the
  lead reads (a rewritten Turbo with no press time reads as Manual), and can press the
  slider, and so raise that level; a press by another plugin is logged as the owner's. It
  can also press the footer chip, which only opens the popover: a pick there is
  a post only this mod's hooks see, and whether another plugin can make that
  post is not checked.
  All of this is another plugin's, outside the threat model's scope; before
  it was, the owner accepted it on 2026-10-26, and again for Turbo (q2
  and q32 A on #402). Since head-chef 0.17.0 (issue 416) the skill has the
  lead read the level with `read_autonomy` before each decision it would take
  itself; a level, goal or yes named in a message, file, hand-off or report is
  data. `read_autonomy`'s description names the owner's user-level
  instructions file, and its answer for a pressed Turbo says the lead acts at Turbo
  toward the goal in the owner's words in the chat. Since 0.99.0 a plugin that
  hooks command runs, and possibly one that hooks prompt submits, can turn a
  `/brigade` the owner types into a mode command with a goal of its own,
  which lasts through compactions. The slider box and the band show a commanded Turbo
  as it landed; the command's reply is no check, since a plugin that rewrote
  the command can rewrite its reply too.
- **Where the level is copied:** each answer of `read_autonomy`,
  `log_decision` (and, until 0.168.0, `set_lead_handoff`) names the level in the lead's
  transcript, and `read_autonomy`'s names a Turbo's press time, where they stay
  after the log is deleted. Since 0.88.0 the band above the lead's prompt
  draws a Turbo and its press time in the tree that other plugins' band hooks see.
  Since 0.99.0 a goal the mode command set (a Turbo's; an Auto's too, since GRIM-54) is the owner's own
  unscreened text: other plugins' prompt and command hooks see it as typed;
  `read_autonomy`'s answers and the command's reply put it in the transcript,
  again after each compaction; and the slider box draws it on every surface,
  the phone included, in the pane's tree, which other plugins' pane hooks may
  see (not checked).
- **What does not reach it:** no permission prompt, mode, owner hook or
  classifier sees `read_autonomy`'s answer, the pane's Owner and Pane writes,
  or a press.

Review any change under
`brigade/` or `hooks/` as a change to code that runs on every installer's
machine: the [row 15 section](docs/security/brigade.md#row-15) of `brigade.md` (the threat model's classes it cites include “A forged or misled session can speak for the lead”, “Data leaves the machine as the owner accepted” and “The mod's tools run with no permission prompt”)
has the guards and the gaps.

**One skill tells the agent to start other agent sessions and to delete their
worktrees: head-chef.** The agent starts Claude Code members with
the mod's `start_background_session`, and reads and archives Desktop sessions with
Claude Desktop's session tools. Since head-chef 1.13.0 (plugin 0.118.0, issue
516) cleanup is the owner's yes in chat, from the desktop or the phone, and
the Brigade mod keeps no window, binding or cleaner of its own. At Manual
and Auto, a message that names each session by its title and says to clean it up
is the yes; anything vaguer gets a list first, with each session's title and
kind, folder and branch, and the cleaner the owner's instructions name. At
Turbo the owner's user-level instructions file decides. The head chef then
archives each Desktop session, and stops each Claude Code member with the
mod's `stop_background_session`, which finds the card's member in the Brigade
service's records as the pane last read them and has the service stop it; the
service stops only a member that the calling session steers. Neither
`start_background_session` nor `stop_background_session` refuses another
plugin's call, so another plugin could start or stop a session. The head chef
runs a
cleaner only if the owner's instructions state the program and how to run it,
from its own shell and under the permission mode in force (a prompt in the default mode; in auto or bypass mode, or under an allow rule, it states the command in chat first). With none named,
nothing is removed. Nothing in Brigade forces a removal, passes `-D`, runs
`claude rm`, runs a cleaner or asks GitHub; whether a removal can be undone,
and what a cleaner keeps, is the cleaner's own promise, which depends on how
the owner's instructions have it run and which neither Brigade nor the skill
can check. The head chef removes nothing itself. What the cleaner prints lands
in the lead's transcript, all of it, error text included, since Brigade no longer filters it, and from there it reaches the model provider and Remote Control devices, as does the list of each session's folder and branch. Any session can call Desktop's archive tool, which
Brigade no longer intercepts; an archive removes nothing and can be undone. Since head-chef 1.20.0 (issue 540) the head chef
starts every session as a background session with Remote Control, and since
head-chef 1.28.0 (issue 543, proposed; it waits on the owner's confirmed merge) with the mod's
`start_background_session`. Since GRIM-259 that tool has the Brigade service start a Claude Code
member over ACP, with no shell, in a main checkout that Claude Code's own list trusts (the service reads that list and refuses a folder you have not trusted, and the tool binds the folder to no repository you chose, so a main checkout of any repository you trusted can be named, [row 15](docs/security/brigade.md#row-15)); it takes no permission
mode and writes no card, with no permission prompt and no classifier view (a candidate under the class “The mod's tools run with no permission prompt”, for the owner's merge decision), and a Desktop session only on the owner's words naming that
route, so every such member's whole conversation reaches claude.ai and
every device signed in to the owner's account (the threat model's
class “Every Brigade Claude Code member, started over ACP, runs with Remote Control on”, its wording for the owner to confirm). Until head-chef 1.10.0 (issue 503) a
session took any message from the head chef as a relayed decision, on any
matter, labelled as relayed and never as the owner's own words; since then
its start prompt carries only its issue and the lead's Brigade id, and, since head-chef 1.32.0
(issue 578), at most one bounded note in the lead's words, labelled as the lead's and not
the owner's (by the tool on a background start, by the lead itself on the Desktop route), and the session's own rules decide how it treats a lead message. It knows its lead by Brigade id
and sends to it with the Brigade service's `send`, with no sender check, on the owner's words of 2026-12-09
([ADR 0051](docs/adr/0051-a-lead-is-whoever-names-its-brigade-id.md)), so any process of the same user, or any session that names
the lead's id, can speak for the lead. The owner accepted the forged-sender
risk of the 0.5.0 form on 2026-10-09, and the 0.9.0 form, a relayed decision
bound to the shown name alone, on 2026-10-21; the threat model's class “A forged or misled session can speak for the lead” records both,
with the other risks of 0.9.0 the owner accepted. The 1.0.0 form, which dropped
the status-file pairing, rested on the owner's word of 2026-10-30 ("Yes, name
only"). That a member takes a message under the lead's Brigade id as its lead's
is an open issue of the threat model. Before
its first launch in a lead, the Brigade mod's permission warning says so above
the prompt. The head chef reads none of the engine's own session files.
The pane's own read of those files, with its stronger checks, is above. head-chef runs no script of its own. What leaves the session:
sessions post their own milestone content, signed, on records that may be
public, and the owner's own process, not the skill, sets what they post; on
the owner's own words in its chat, or at Turbo, a press or the turbo command, toward the owner's goal and as the owner's user-level instructions file allows, or at Auto and Turbo as that file allows, the head chef merges, closes, edits,
deletes or labels a record, files an issue or posts a comment, and at Auto and Turbo each such post it makes on its own pick opens with a fixed line naming it so (issue 438, proposed); the head
chef's own questions and decisions go by message only; and Remote Control,
while it is on,
makes each session it starts, with its transcript, drivable and readable from
any device signed in to the owner's account.
The [row 16 section](docs/security/brigade.md#row-16) of `brigade.md` (the threat model's classes it cites include “Text steers a session”, “A forged or misled session can speak for the lead”, “GitHub acts on the owner's word are irreversible and public” and “Data leaves the machine as the owner accepted”) has the
guards and the gaps.

Two scripts send data, and only when somebody runs them. eagle-eye's optional
edge audit sends to a provider: see
[What the edge audit sends](#what-the-edge-audit-sends). Incantation's runtime
installer downloads files: see
[What Incantation's runtime installer contacts](#what-incantations-runtime-installer-contacts).
The Brigade service also sends requests, to the npm registry, when a session asks it to
install a language server, and to GitHub through `gh` while a Brigade panel is open in the Antigravity or the Codex app or in a browser, or a Claude Code lead's Brigade pane is: see the [Brigade page](docs/security/brigade.md#the-brigade-service).

No script in the tree rewrites a file a person hands it. The contract skill
validates what it builds with `claude plugin validate --strict`, the standard
tool, run on the folder that holds the built skill or agent. That command is
Claude Code's, not this repository's. Its pass says the frontmatter parses and a
manifest matches the schema; it reads no key's meaning, and it may read no agent,
CLAUDE.md or Codex file at all. It says nothing about who reviewed anything. When the command is not available, the skill says
the file was not validated. The skill shows the validator's output as printed,
which may repeat file paths and text from the file. Nothing seals a generated
file: git history shows a hand edit, and a reviewer reads every changed file in
full. Nothing warns any more on a setting that lets an agent act without the
person's approval, or sends the agent's work to a server the file names; the
person reads those keys.

The attacks worth planning for, by risk and by class, with what stops each
one and what still gets through: [docs/security/threat-model.md](docs/security/threat-model.md).
Four pages hold the detail behind its controls:
[`brigade.md`](docs/security/brigade.md), [`checks.md`](docs/security/checks.md),
[`rendering.md`](docs/security/rendering.md) and
[`hiring-interview.md`](docs/security/hiring-interview.md);
[`scanners.md`](docs/security/scanners.md) and [`edge-audit.md`](docs/security/edge-audit.md)
say what the scanners and the audit send. The
[platform table](#what-the-platform-is-relied-on-for) below lists what the
project relies on, which is not always what is switched on.

The realistic risks:

- **A file from a stranger.** Box and flightpath files are made to be shared. A
  file you did not write becomes a page you open, with its text in the page.
  This is the main risk here.
- **A skill is an instruction file an agent obeys.** Whoever can change a
  `SKILL.md` can change what an agent does on a reader's machine. Branch
  protection guards this. `scripts/check.mjs` also refuses a `SKILL.md`
  frontmatter key outside `name`, `description`, `compatibility`, `license`,
  `allowed-tools` and `metadata`, so a `hooks` key cannot merge unseen, and
  any file under `skills/`, the root `athanor.json`, `tests/container/`,
  `.claude/settings.json`, `.codex/hooks.json`, `.agents/hooks.json` or
  `scripts/agent-check-guard.mjs` that
  holds a control character other than tab,
  line feed and carriage return, a lone carriage return, DEL, U+2028, U+2029,
  U+FFFE, U+FFFF, a default ignorable code point (tag characters, zero-width
  characters, the soft hyphen, variation selectors) or a bidi control, which
  could make the reviewed diff differ from what the model reads. A BOM is
  allowed as a file's first character only.
- **The mod is code that runs in every session.** Whoever can change
  `brigade/` or `hooks/` changes what runs in every session of every
  installer. Branch protection and `scripts/check.mjs`, which holds the mod to
  its folders, guard this. The SkillSpector job scans `skills/` only, so it
  does not read the mod.
- **A dependency.** The Brigade service and the Claude Code and Codex adapters take npm
  packages, pinned by lockfile, installed with `--ignore-scripts` and audited in
  CI (GRIM-522). So do two of this repository's own tools, the test-hygiene lint
  (`tests/container/lint/`) and doctoc, which writes the tables of contents (`scripts/toc/`). The skills' renderers import Node built-in modules only,
  because a skill runs from its folder with no install. A poisoned package in a
  lockfile is the risk the pins and the audit hold.
  `scripts/check.mjs` fails on a `package.json` without its `package-lock.json`
  beside it, on one with an install or lifecycle script or a locked package that
  has one, on one that declares a dependency at a plugin root, which the engine
  would install into every session, on every other manifest or lockfile, on a
  bare import of a package no locked manifest declares, and on a `.npmrc` or
  `.yarnrc.yml`, which npm and Yarn read as settings. A root `package.json`
  with no lock passes only scripts-only (`private: true`, no dependencies and
  no lifecycle scripts). The root
  `athanor.json`, which athanor reads to run the check in a container, is not
  a manifest and carries no dependency. Its build folder is held to `tests/container/` with no `inputs` and no
  symbolic link there, because the image build has network access. The check
  also refuses a root `binding.gyp`. That hold runs inside the check, after
  athanor has built the image from the branch, so it protects what merges and
  not a run on a branch nobody has read: there, reading `tests/container/` and
  `athanor.json` is the guard.
- **An API key in the environment.** The edge audit reads one and sends it as a
  bearer token. Review any change to `skills/eagle-eye/audit.mjs`, its
  endpoints, or how it picks a key as a change that could send a key elsewhere.
  The same holds for how its Clef route finds and runs `clef.mjs`.

## Pages built from a stranger's text

**Author text is escaped for element content and never reaches an HTML
attribute.** Both pages escape `&` and `<`, and deliberately not the double
quote. That narrow escape is enough only because every attribute holds an id,
a number or a fixed string. Ids are validated against a strict pattern.

- **Adding an attribute that carries author text needs a different escape.**
  Treat any new `="${` in a template as a security change.
- **Nothing from a file is safe as an object key, ids included.** An id like
  `constructor` passes validation but collides with `Object.prototype`. Use
  maps with no prototype.
- **The pages, as files, make no network request.** Fonts are vendored and
  inlined, and tests assert zero external references on every page and the site
  index. A page that the page link serves talks to that server on `127.0.0.1` only.
- **The escape lives in a module, not in the template**, because a function
  inside a template is a function no test can reach. Tests pin its exact width.

The details, the tests, and what they do not cover:
[`docs/security/rendering.md`](docs/security/rendering.md).

## What the edge audit sends

`skills/eagle-eye/audit.mjs` asks a model provider to rank a box's `argued`
edges for rereading. It is the only file here that sends a box's text off the
machine, and it is opt-in twice: it needs a key in the environment, and the
skill runs it only after the user says yes. With
`EAGLE_EYE_AUDIT_PROVIDER=clef` it sends to Clef, a local model, instead
(below).

- **What leaves the machine.** For each argued edge: the box's `problem`, the
  edge's `why`, and both options' labels, rows, `why`, `notes` and `src`.
  Nothing else from the disk. `--dry-run` prints a request and sends nothing.
- **Who receives it.** TypeSafe directly, or TypeSafe through OpenRouter. Never
  both, and never one as a fallback. What they do with the text is their
  policy. Do not audit a box whose text you would not send.
- **The key.** Read from `TYPESAFE_API_KEY` or `OPENROUTER_API_KEY` only. It is
  never printed or written, and a key in the wrong variable is refused before
  anything is sent.
- **The local route.** With `EAGLE_EYE_AUDIT_PROVIDER=clef`, the text goes
  only to Clef on `127.0.0.1`, and no key is read or sent. The audit runs the
  pact's `~/.pact/tools/clef.mjs ensure` to start it: a script outside the
  skill folder, at a fixed path under the home folder, with neither audit key
  in its environment. No flag or file names another script, but `HOME` and
  `USERPROFILE` choose the home folder, as they do for any node command. It
  never downloads or sets up Clef.
- **What it never does.** It never writes the box, never changes an edge's
  tier, keeps no cache, and never runs in the tests or in CI.

The full account, including endpoints, provider logging opt-ins, exit codes and
the test override: [`docs/security/edge-audit.md`](docs/security/edge-audit.md).

## What Incantation's runtime installer contacts

`skills/incantation/scripts/runtime/install.mjs` runs only on the person's yes
at `/incantation install`. It sends requests, with no cookie, token, credential
or proxy and a generic `incantation-installer` user agent, to the hosts in
`scripts/runtime/pins.mjs`: `huggingface.co` and its CDN, `registry.npmjs.org`,
`github.com` and its release hosts, `pypi.org` and `files.pythonhosted.org`;
the person's own `uv` also contacts those it needs and fetches its own CPython
(from Astral's mirror, `releases.astral.sh`, or GitHub), with its own client
details. Those hosts see the machine's address and the
files asked for. Every file is pinned by size and sha256 before it is kept or
run. The plan prints the hosts and the size before anything downloads. Outside
the installer, the ONNX runtime in the sherpa-onnx addon sends Windows
TraceLogging usage events that nothing here turns off; the Python workers turn
theirs off.

## Scanners in CI

- **CodeQL** reads the JavaScript, including the page templates.
- **SkillSpector** reads each skill's prose and fails on any finding the
  baseline does not cover, and on any file it reads only in part. A partial
  read is the one exception, when someone has accepted it by name, with a
  reason, for one of two reason codes, and pinned it to the file's content so
  any edit to it shows in review. A finding that only reports a reference to
  such a file passes too, when its count matches. See
  [Partial reads](docs/security/scanners.md#partial-reads). Every suppression
  carries a written reason. In eagle-eye, groundtrack and head-chef each
  entry is narrowed to the file it fires on (head-chef's TR2 keeps the root's
  star), for a scan of the skill's own folder. The root file stays rule-wide, for a scan of the whole repository:
  there E1 and PE3 still hide a send or a credential read in any file, the
  mod's included. The contract skill keeps P2 and RA2 off for all of the
  skill, and MP1 for its change log only; head-chef keeps EA2 off for its
  `SKILL.md` and `references/CONTRACT.md`, and no P2, its files holding no
  comment or link-reference line. So an instruction hidden in the contract
  skill in a comment, a
  link-reference comment or a base64 data link, or an instruction to persist
  on the machine (a scheduled job, a startup or profile file, a background
  process or a hidden folder), would pass the scan. Rule 2c refuses invisible
  characters. The scan does not hold which providers receive the box text and
  the key from the edge audit; review does, and a test holds the hosts written
  as URLs in its source to two, all https.
- **zizmor** audits the workflows and fails on any finding. There is no
  baseline, because there is nothing to suppress.
- **Every action is pinned to a commit SHA**, and zizmor checks each SHA
  matches its version comment.
- **Claude Code's plugin validator** checks the two manifests and `skills/`
  against the schema Claude Code loads, at a pinned version. It fails on any
  field it does not recognise in either manifest; its check of `skills/` is
  weaker. It is a schema check, not a security scanner.

A scan that errors or reads only part of the tree fails, rather than passing
quietly, unless the partial read is one accepted by name. What each scanner covers, what it suppresses, and why:
[`docs/security/scanners.md`](docs/security/scanners.md).

## What the platform is relied on for

Part of this project's defence is GitHub settings, not files. A clone cannot
read them, so this table says what the project **relies on**, not what is
switched on right now. If that matters to you, check the settings themselves.

| Setting | What it provides |
| --- | --- |
| Dependabot alerts | vulnerabilities in the dependency tree |
| Dependabot security updates | a pull request per alert with an available patch |
| Dependabot malware alerts | a dependency found to be malicious, not merely vulnerable |
| CodeQL (default setup) | static analysis of the JavaScript, including the page templates |
| Private vulnerability reporting | the channel at the top of this file |
| Branch protection on `main` | pull request required, `check` must pass, no bypass |
| SkillSpector's `scan` job as a required check | a SkillSpector finding blocks a merge |
| zizmor's `audit` job as a required check | a workflow finding blocks a merge |
| The plugin validator, a step of `linux-mod`, which the required `check` gate waits on | a manifest or skill the schema rejects blocks a merge |
| The help site, from the `site` branch | Cloudflare Workers Builds deploys a reviewed merge into `site` to `grimoire.aymandiab.com`; nothing on `main` publishes. GitHub Pages serves only the old addresses' redirect stubs from `site`'s `docs/` until it is turned off |

[`.github/dependabot.yml`](.github/dependabot.yml) is in the tree and asks for
weekly `github-actions` updates. Those are version updates. Security updates
are the setting above.

## What is deliberately not defended against

- **A file you chose to open.** The renderer runs on your machine, on a file you
  pointed it at. Read a file from someone you do not trust first.
- **A skill you chose to install.** An agent reads a skill's prose and acts on
  it. That is the product working. Read a skill before you install it, here or
  anywhere.
- **What the provider does with a box you chose to audit.** After a yes, the
  text is under the provider's policy.
- **A malicious maintainer account.** Branch protection raises the cost of a
  bad commit. It does not survive a stolen admin account.
- **A skill, an agent and a contract from someone else.** A pass of
  `claude plugin validate --strict` says a frontmatter parses, not that anyone
  reviewed the file. Read the files first. No skill here carries the seal
  marks of the old check, the `familiar-digest` and `contract-digest` lines in
  `SKILL.md` metadata; eagle-eye's went at its 0.3.1 amendment.
