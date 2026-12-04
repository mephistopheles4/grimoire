# Threat model

Place each finding on a boundary as the placement guide in your review
procedure says (review.md's Threat model section, when the pact is installed).
Bring the owner what the guide's step 5 lists, every `security?` row
included; no class covers a change that weakens a rule or control, adds a
route for outside text into a session or more reach to one that reads it,
adds text to files sessions load, or writes a secret into text sessions
read. The full guide is the pact's review procedure, The threat model
section (`~/.claude/pact/review.md`; public copy:
https://github.com/mephistopheles4/the-pact/blob/main/claude/review.md).

[`SECURITY.md`](../../SECURITY.md) is the summary. Four pages hold the detail
behind the controls: [`checks.md`](checks.md), [`brigade.md`](brigade.md),
[`rendering.md`](rendering.md) and [`hiring-interview.md`](hiring-interview.md);
[`scanners.md`](scanners.md) and [`edge-audit.md`](edge-audit.md) say what the
scanners and the audit send. An edit that weakens a control one of these pages names is
a removed control. A page's “Accepted class” line holds only what that class's sentence names; a page line citing a class for more, or a new send off the machine, is an open issue until the owner names it.

<!-- toc -->

- [Boundaries](#boundaries)
  - [Text into a session](#text-into-a-session)
  - [Code that runs](#code-that-runs)
  - [Merges and acts](#merges-and-acts)
  - [Data off the machine](#data-off-the-machine)
  - [A request to the local web server](#a-request-to-the-local-web-server)
- [Scope](#scope)
- [Residual risk](#residual-risk)
- [Accepted threat classes](#accepted-threat-classes)
- [Open issues](#open-issues)

<!-- /toc -->

## Boundaries

```mermaid
flowchart LR
  tracker["Tracker text, shared files, other sessions"]
  maintainer["Merge to main, GitHub acts"]
  installer["Installs, the mod, CI, a branch's code"]
  browser["The owner's browser, any website in it"]
  leave["Audit send, Remote Control, sync"]
  agent(["An agent that obeys text"])

  subgraph B1["Text into a session"]
    T["R1 R2 R5 R11"]
  end
  subgraph B2["Code that runs"]
    C["R4 R6 R7 R10 R12"]
  end
  subgraph B3["Merges and acts"]
    M["R3, GitHub acts"]
  end
  subgraph B4["Data off the machine"]
    D["R8 R9"]
  end
  subgraph B5["A request to the local web server"]
    W["The link, the token, the checks"]
  end

  tracker --> B1 --> agent
  installer --> B2 --> agent
  maintainer --> B3
  agent --> B4 --> leave
  browser --> B5

  style B1 fill:transparent,stroke:#8c959f,stroke-dasharray: 5 5
  style B2 fill:transparent,stroke:#8c959f,stroke-dasharray: 5 5
  style B3 fill:transparent,stroke:#8c959f,stroke-dasharray: 5 5
  style B4 fill:transparent,stroke:#8c959f,stroke-dasharray: 5 5
  style B5 fill:transparent,stroke:#8c959f,stroke-dasharray: 5 5
```

### Text into a session

**Crosses:** a stranger's tracker text and outside pull requests that a skill charts or a session works on; a file a stranger shares (box, flightpath, skill, agent, contract, answers block); another session's messages, reports, relays and lead hand-offs, wrong or forged; what a member wrote and its permission requests, through the Brigade service's tools; heard speech; text from a linked page, what the person sends and what the agent reads there, while actions go from the session to that page.

**Controls:**

- Harness: the permission mode's prompts and classifier, deny and ask rules, and folder trust. Claude Code's documented behaviour: none of them under `bypassPermissions` or an allow rule, and the classifier is skipped when a mod approves the call. This is the host agent's own rule that file content is data.
- Installed by the pact: deny rules on raw worktree and branch removal and `claude rm`, and on `claude stop`, `kill`, `daemon stop` and `respawn`, the stop rules off unless their switch is on, the removal rules on only while the cleaner is on; an ask rule on the cleaner, passed under `bypassPermissions`. Speed bumps, not gates.
- R1: each skill says the material is data; groundtrack tells the reader a request-like line, says AI drew the page, and stamps it authored; traces are literals a reader can check.
- R2: renderers escape control and invisible characters, cut strings, put no author text in an attribute, fill pages in one pass, and refuse hostile shapes at measured limits. Answers bind to their draft by SHA-256; the hiring page has a content security policy. The contract skill never writes a hook, a settings file or a permission list, asks before an installing write, and takes an action drafted from a file only on the person's own words. [Detail](rendering.md), [hiring-interview.md](hiring-interview.md).
- R5: the head chef's fixed-form start prompt, sends only to a local address, reports as data, the owner's yes for starts, cleanup and each GitHub act, or at levels 2 and 3 what the owner's user-level file hands the lead, and no force push, no remote branch delete. A background start refuses a bad name, repository, permission mode or prompt; a Desktop start needs the owner's words. Cleanup runs a cleaner the owner's instructions name, only for a folder it knows, never on a main working tree or a worktree another session is in; a failed run is told and left. A member's permission request that the Brigade service shows is handled at the lead's level, so at levels 2 and 3 the lead can allow it with no word from the owner. At level 3 the lead decides what the owner's user-level file hands it; an install, a post carrying private work, and an edit to this model's scope, its classes or its AGENTS.md line are checkpoints, logged and flagged. [Detail](brigade.md#row-16).
- The page link: a server on `127.0.0.1` gives one page while the agent works on it, with a secret for the page and another for the agent, `Host` and `Origin` checks, and the page's policy as a header, so the page reaches that server and no other address. What it sends is data, and a change outside the page needs a yes in chat. The agent's commands run no script in the page and do not press its send button. [Detail](rendering.md#the-page-link).
- R11: a skill under test runs in don't-ask mode with hooks off, settings edits and off-machine reach denied, reads open, the environment built from a named list, and backups of the owner's live places. Hygiene, not a boundary (ADR 0006).

**Residual:** Text steers a session; Whoever acts in the owner's browser can use a linked page; Renderer output carries author text; A forged or misled session can speak for the lead; A steered lead can start a session in any trusted folder; Box text can move an audit edge. The rules they rest on, each a control: only the owner's words in the lead's chat count as the owner's, a clear yes heard by Incantation's relay after a say-back included, a head chef's non-public filing's heard request, and the fixed line of a quick action that the owner pressed twice in the Antigravity app's Brigade panel (spec 0020), which a page in a browser only gives the owner to copy; installs stay the owner's; reports and relays are data.

### Code that runs

**Crosses:** the Brigade mod; the Brigade service, a background process that outlives the session whose shim started it, and the agents it runs, Claude Code's background sessions, Antigravity and those the owner names in its settings file, with the hooks and servers a repository's `.agents` folder gives Antigravity (spec 0017), Codex through an adapter the owner installs, with the MCP servers and rules a repository's own Codex files give it, and the language servers it installs from npm when a session asks; Incantation's installer, which fetches an addon, models and wheels from huggingface.co and its CDN, npm, GitHub and its release hosts, PyPI and files.pythonhosted.org, and uv's CPython; CI actions and packages; a branch's own code when a session opens on it; the local check's image build; the start's lockfile install (spec 0008, pending the owner's words); the pact's clef tool, which the audit's Clef route runs from under the home folder, with neither audit key in its environment.

**Controls:**

- Harness: folder trust and the permission mode hold a branch's folder and the mod's tool calls only as Claude Code documents them; a mod's own call skips the prompt.
- GitHub: secret scanning with push protection (known credential shapes only), Dependabot security updates and version updates on Actions only, and CodeQL default setup (Actions, JavaScript, TypeScript; default queries).
- R4: every action pinned to a commit SHA, with zizmor's `ref-version-mismatch`; `persist-credentials: false` and per-job permissions; the validator package pinned, unpacked and never installed; `npm pack` run outside the checkout, and rule 6 refusing `.npmrc` and `.yarnrc.yml`.
- R6: the mod asks the engine for its verdict first; its pane waits for `/brigade` or a head-chef load; the model never names a path, and a path rule runs before each write; writes are strict-checked, one at a time, capped; each call's bounds, `gh` argument lists and Open in app routes are fixed. [Detail](brigade.md#row-15).
- The Brigade service: one process per user, and one more for each test copy of the plugin, with the rights and the environment of the session that started it. The shim starts it from any copy of the plugin: the installed ones share one, and a copy with a `.git` at its root, outside Antigravity's plugin folder, has its own. That keeps two versions from meeting by accident and is no barrier to an attacker. It uses Node's built-in modules only, answers on a local pipe, and on a port of `127.0.0.1` only while a page that the owner opened is signed in or its link waits ([below](#a-request-to-the-local-web-server)), and exits after ten minutes with no member that needs it and no connection. It does not check who calls: any program of the owner's account can use it. It tells a member from a lead by the member id, which an ACP member's agent also has in its environment, or by the worktree the connection comes from, and a member is refused `answer` and `take_over`. Of the conversations an Antigravity app has on one connection, each is a lead of its own, by the id the app sends with a call, and a call that names another conversation at its root, a subagent's, is refused every steering tool. Only the starter, the lead that took a member over or, once a helper's starter has ended, the lead of its chain sends to it, reads it and stops it, and the owner's Stop in the Brigade panel reaches every member under that lead; only the lead of its chain answers its requests. It starts an agent by name alone, with no shell and no mode flag, and puts an Antigravity member in Antigravity's own auto mode and no other, and a Codex member in Codex's `agent` mode or fails its start, from a main checkout whose origin matches, in a locked worktree of its own; Antigravity only in a folder that Antigravity's own trust list, or a project of the Antigravity app, names exactly, Codex only in a folder that Codex's own settings name exactly and trust, with none of the variables its adapter reads that could choose another account, provider or mode, and Claude Code where Claude Code's own folder trust allows it. It takes a Claude Code member's state from `claude agents --json`, and refuses to start one for a session whose API key, gateway or provider differs from its own, by a keyed digest that carries no value. It ends the ACP agents it runs when it stops, and after a crash only a process that matches the recorded id, start time and path. Its code tools take only a file whose real path is in the caller's worktree, and run a language server from the service's own tools folder that is given no code and no interpreter of the worktree's to run; a rename checks every file before it writes one. Its `gh pr list`, which runs while a Brigade panel is open, has a fixed argument list, one checked repository on github.com, no shell and a cap of 6 runs a minute. An install takes a language from a list of two, never a package name, runs no package's install script and writes to the service's own tools folder. The plugin registers the shim as an MCP server, so every Claude Code and every Antigravity session with the plugin starts it; rule 6c holds each of the two registrations to one line. [Detail](brigade.md#the-brigade-service).
- The Brigade panel in the Antigravity app: its page and tools are offered only to a lead whose app says it can show them; the page loads nothing and runs only the script and the style its policy names by hash; a model's call of what the owner presses there is refused by the app, and by the service when the app marks the call as a model's; a call also needs a random key from a page read on that connection, which the model can read too; the usage it draws is read from the mod's own files of numbers, never from a sign-in file or a server, and no tool of the service gives it to a lead; a lead's tools take its conversation from the app and never from an input; and a long permission request can be allowed only once all of it was loaded. [Detail](brigade.md#the-brigade-panel).
- R7: plugin state is read through shape checks and caps and drawn as text; the autonomy level is set by a slider press, in pane, footer popover or the Antigravity app's Brigade panel, or the owner's mode command, none of which asks for a confirmation in chat, and can be put down and never up in the Brigade panel in a browser, and a stored level of no known shape reads as 1.
- R10: rule 6d holds the tracked settings file to the one agent-guard entry; `CONTRIBUTING.md`'s agent guard says to read a branch's `.claude/` and `scripts/` first, or open with hooks off.
- Incantation: sources and redirect hosts fixed in code; each downloaded file pinned by size and sha256, checked before it is kept or run; wheels by hash only; uv's CPython checked by uv alone. Silero VAD and the non-LFS Hugging Face files are trust-on-first-use pins. The Windows loopback reference lives in memory for the echo canceller. [Detail](../spec/0001-incantation-from-the-prototype.md) and [0003](../spec/0003-incantation-retire-voicebox-and-kokoro.md).
- R12: the local check run has no network; its build folder is held to `tests/container/`; the base image is pinned by digest, Claude Code by sha512, and SkillSpector by commit with its dependencies by hash, installed with no network, as a user of its own; athanor refuses an engine not on this machine unless `allowRemoteDocker` is set.

**Residual:** The mod's tools run with no permission prompt; A tracked hook runs a branch's code when a session opens; The local test image trusts Debian's archive at build time.

### Merges and acts

**Crosses:** a merge to `main`, which reaches every installer; a GitHub act, such as a post, merge, close or branch delete, that the head chef or the pane makes on the owner's word, a twice-pressed quick action in the Antigravity app's Brigade panel included; a permission request's answer, a stop and a takeover that the owner presses there; in the Brigade panel in a browser a permission request's answer, a stop, a takeover, a lower level, a mark and a tick, and no GitHub act; a release.

**Controls:**

- GitHub: a ruleset on `main` requires a pull request, an up-to-date branch and the checks `check`, `scan` and `audit`, and blocks deletion and non-fast-forward pushes; it requires no approving review. The plugin validator is a step of `check`.
- R3: `scripts/check.mjs` holds frontmatter keys, hidden characters, manifests, baselines (rules 2c, 6c, 7 and 7a), fixed home paths and a version bump; SkillSpector's probe, the scanner pins, and partly read files pinned by content; review of each diff.
- The head chef names the repository and whether it is public before an act, deletes its temporary post file, reads the head again before a merge, deletes a branch only on the owner's words or a same-repository head, and posts no error text. A level-3 merge goes toward the goal and names the reviewed head, with CI passed on it. Every other merge or close, and a merge that changes this model's scope or classes, is a checkpoint: level 2 stops, level 3 logs and flags. [Detail](brigade.md#row-16).

**Residual:** Review is the guard for scanner gaps; GitHub acts on the owner's word are irreversible and public.

### Data off the machine

**Crosses:** the edge audit's send of a box's text to a provider; what an agent reads on a linked page, unsent text too, to its model's provider and, with Remote Control on, the owner's devices; a linked page's title and address in the browser's history and its sync; Remote Control and claude.ai; the pane's `gh` calls under the owner's sign-in; sync and backup of a folder the person names; a path or key in a shipped file, page or post; the start's install requests and fetch of origin (specs 0008 and 0010, pending the owner's words), the Brigade service's ACP starts included; a service member's task, messages and the code it reads, for Antigravity to Google or the provider of the model the session that started it picked there, for Codex to OpenAI or the provider Codex's settings name, or to the provider of an agent the owner named or of the model picked there; an Antigravity lead's transcript, its members' messages and permission requests and the name and repository of every other member included, to Google or the provider of another model picked there; the Brigade service's `gh pr list` under the owner's sign-in, while a Brigade panel is open, and its install requests to the npm registry ([detail](brigade.md#the-brigade-service)); what an Antigravity lead gives the Brigade panel's tools and what they answer, its roster, log entries, level and goal included, to the provider of that conversation's model, and so the fixed lines the owner sends there; a link the owner presses there, to GitHub or Linear ([detail](brigade.md#the-brigade-panel)); from the Brigade panel in a browser, a link the owner presses, the page's address in the browser's history and a line the owner copied, to whoever syncs them ([detail](brigade.md#the-brigade-panel-in-a-browser)).

**Controls:**

- R8: the audit's dry run first names every receiver, and a standing yes comes only from the user's own instructions; `audit.mjs` never prints or writes the key; the endpoint override takes only loopback; the Clef route is opt-in by name and sends only to 127.0.0.1. [Detail](edge-audit.md).
- R9: rule 2 refuses a fixed home path in shipped folders, the one print helper masks the account segment, and groundtrack warns on an absolute path, naming the field. [Detail](checks.md#row-17).
- The permission warning before the first launch names background sessions.

**Residual:** Data leaves the machine as the owner accepted; Every background member runs with Remote Control on; No rule holds a secret or personal detail back.

### A request to the local web server

**Crosses:** any request that a browser or a program on the machine sends to the port the Brigade service opens on `127.0.0.1` for its panel in a browser, on Windows (spec 0021, ADR 0021). Behind it stand the owner's acts there, and what the panel shows of every live lead: cards, to-dos, decisions, the level and goal, pull requests, plan usage, and permission requests with their whole input.

**Controls:**

- The service listens only from the owner's press on **Open in browser** in the Antigravity app until the page is signed out, 12 hours at most, and for one page at a time. The press has the guards of the panel's other presses, and the link is in no answer, file or log.
- A link works once, for 60 seconds. It gives a token of 256 bits that is in the page's memory alone, in no cookie and no storage. Against a program only the token counts.
- Against a website: an exact `Host`, an exact `Origin`, JSON alone, no answer that lets another site read it, and a page that no other may frame. The page runs only its own script and style, by their hashes.
- A page can call eight of the panel's tools, named in a list, for live leads only. It cannot raise a level, set a goal, write to a chat or switch the microphone.

[Detail](brigade.md#the-brigade-panel-in-a-browser).

**Residual:** none of the accepted classes covers it; see [Open issues](#open-issues).

## Scope

**In:** the five boundaries above. **Out:** the machine, the owner's own computer or a sandbox run on it, with every program, process, account, file and memory made there; a local tool's data on a user's own computer is that user's machine. Another installed plugin, or any other tool on the machine, is a program on it: what it reads, writes, rewrites or presses, in Brigade's state, files or calls, is out; a branch's code and a tool fed outside input are not. A cloud session's sandbox, a service a project deploys, and that service's users' devices are not the machine; data that service keeps for its users is past a boundary. grimoire runs nothing on a server. The machine's own controls (antivirus, account isolation, disk encryption) hold only the machine. Loss of work with no attacker is not a class; its checks stay, and a change that loosens them is a spec change. Third parties relied on: model providers, GitHub, claude.ai and Remote Control, Debian's package archive, the local container engine, and for Incantation's installer Hugging Face, npm and PyPI; for the local check's image, PyPI; for the start's lockfile install, the registries, git hosts and version-manager hosts a repository names (spec 0008, pending the owner's words). The root of trust is the owner's GitHub account.

## Residual risk

```mermaid
quadrantChart
  title Residual risk by accepted class
  x-axis Unlikely --> Likely
  y-axis Minor --> Severe
  quadrant-1 Closest watch
  quadrant-2 Guard closely
  quadrant-3 Accept
  quadrant-4 Watch
  Text steers a session: [0.62, 0.85]
  Start in any trusted folder: [0.22, 0.45]
  Scanner gaps: [0.30, 0.95]
  Author text in output: [0.38, 0.75]
  Forged session: [0.22, 0.70]
  GitHub acts: [0.35, 0.80]
  Mod tools no prompt: [0.30, 0.55]
  Branch code runs: [0.20, 0.45]
  Debian archive: [0.15, 0.40]
  Data leaves: [0.52, 0.30]
  Remote Control on: [0.45, 0.45]
  Ambient speech: [0.40, 0.60]
  Audit order: [0.18, 0.30]
  Linked page: [0.25, 0.35]
  No secret rule: [0.30, 0.40]
```

Likelihood and impact, 0 to 1, are judgement after today's controls, a ranking only.

## Accepted threat classes

A class covers only what its sentence names; nothing under Open issues is inside a class.

- **Text steers a session.** The host agent is the last guard against text read as instruction; no injection detector is built, closing a gap in a check aside, so a well-worded injection steers a session and breaks rules held only by prose.
- **Review is the guard for scanner gaps.** Baseline allowances cover whole files or rules, some files are read in part and an edit to one passes the deeper pass that gave up there ([Detail](scanners.md)), nothing is signed, and a skill is dangerous by its nature (ADR 0006).
- **Renderer output carries author text.** An escaped one-line name can still read like a path or a reason; refusal lines are bounded each, not in count; deep nesting stops a renderer with one line.
- **A forged or misled session can speak for the lead.** A message under the lead's shown name or a relay counted as a decision can move the lead; a steered lead or an unasked skill load can write false log entries and lead hand-offs.
- **GitHub acts on the owner's word are irreversible and public.** The head is not pinned between review and merge, a broad word covers acts it did not name, deletes are permanent, and history keeps text; at a confirmed level 3 the lead's own picks reach a merge.
- **A steered lead can start a session in any trusted folder.** The start binds a folder to no repository the owner chose, and its reads run before the trust gate, so a refusal shows whether a path exists, is a main checkout, or belongs to a repository.
- **The mod's tools run with no permission prompt,** in plan and don't-ask modes too, each inside its guards and the path rule: `set_roster`, the four tab tools and `stop_background_session`.
- **A tracked hook runs a branch's code when a session opens.** The owner judged the agent guard worth that exposure; it protects the merge, not the reader.
- **The local test image trusts Debian's archive at build time.** git, Python and their packages install unpinned; a replaced package runs inside an image that only runs checks.
- **Data leaves the machine as the owner accepted.** A provider keeps audit text; pull request polls reach the polled organisation's audit log; the level and goal reach Remote Control devices; plugin files and a named folder's answers reach backup and sync; a Desktop press of a Linear link sends its workspace name and identifier to linear.app; a home path warns, not blocks; ONNX Runtime's Windows TraceLogging telemetry in the sherpa-onnx addon, which nothing turns off; what an agent reads on a linked page, unsent text too, reaches its provider and Remote Control devices, and that page's title and address reach the browser's history and its sync (spec 0024).
- **Every background member runs with Remote Control on.** Its whole conversation goes to claude.ai and every device signed in, and any signed-in device can type to the member and answer its permission prompts.
- **No rule holds a secret or personal detail back.** Brigade and the head chef check no post, record or send for a secret or personal detail, so one can reach a public record or a transcript; a change that writes one into text sessions read is not covered.
- **Ambient speech steers a session.** Anything the mic hears, a call's far side or a played sound included, can raise a request in a voice session and confirm its say-back, and a clear yes so heard counts as the owner's at the head chef's gates and for a runtime install (the owner, 2026-11-22). One heard request is enough for an easily undone act, a head chef's non-public filing included: said back, it goes on with no yes (the owner, 2026-11-26). Outside text can open the mic in a session where the owner did not start voice, and what it then hears counts the same (the owner, by approving PR 733, 2026-12-03). The say-back, an install's printed plan, size and hosts, and the easily undone tests are prose.
- **Whoever acts in the owner's browser can use a linked page.** An extension that may read every site, or a model that drives the browser, can read a page that the page link serves, type in it and send from it; so can a program of the owner's account, or a sandbox that reads the owner's files and reaches `127.0.0.1` (spec 0024).
- **Box text can move an audit edge.** A box's text can move an edge in the audit's reread order; a score never changes a tier.

## Open issues

- R1: what a steered session does, a misleading sheet first, is not covered by the class.
- R2: the attribute rule is held by review, not by a parse of the page.
- R3: plain-prose instructions no scanner detects; fifteen scanner dependencies resolve fresh each run in CI.
- R4: the CI pins are not content pins, and no tarball hash is checked; git and Python in the image are not hash-pinned.
- R5: cleanup's authorization; git config still runs programs in the lead at cleanup; the start's reads run on any well-spelled local folder before the trust gate ([#588](https://github.com/mephistopheles4/grimoire/issues/588)); rerun the version checks when Claude Code changes ([#587](https://github.com/mephistopheles4/grimoire/issues/587)).
- R6: the `claude://` opener and the Linear page opener inherit the session's environment; the roster's and the usage summary's hard-link gap.
- Remote Control: how long a member's transcript stays after it stops, and whether a device keeps a copy, are not checked.
- R8: the script cannot stop the agent itself printing an environment variable.
- R9: a home root joined from a separate string is not seen, and free text is not checked.
- R10: the agent guard protects the merge, not the reader.
- R12: the build runs before the check on an unread branch, with the registry login and proxy passwords; a non-local container engine gets the run's data and the registry login, in clear over plain TCP ([athanor#100](https://github.com/mephistopheles4/athanor/issues/100)).
- Not accepted, from a branch's code, a steered session or a tool fed outside input: planting or rewriting decision files, marks, hand-offs, summaries, dispatch records, session files or transcripts; link swaps and races; a written upstream ref under cleanup's delete; cleanup's indirect removal paths.
- Not accepted: another page opened from disk, or an extension, reading the saved interview answers; a session named like a card feeding it; the pill press has no rate limit; a skill's write scope and a contract's second-agent load are held by prose.
- The Brigade panel in a browser, for the owner to rule on at the merge that carries it: whoever can act in the owner's browser can read and press in the page, for every live lead, while it is signed in. That is an extension with access to every site, and a model that drives the browser; what they read there goes to their maker or provider, and a permission request can hold a secret. With it go three smaller flows: the page's address in the browser's history and a copied line, to whoever syncs them, and a link the owner presses, to GitHub or Linear. A member with such a browser tool can so allow its own request, which the service refuses it over the pipe, and the record then says that the owner did. The owner approved spec 0021 with the risk as drafted there (S14, question 4; PR #763, 2026-12-04). The half second before a request's buttons work, and the two presses for **Stop**, stop a slip and not a model.
- The Brigade service, each ruled at the merge that carries it: the head chef's never-lifted rule on a member's blocked act is removed, so a lead steered by outside text at level 2 or 3 can allow a member's command the owner never saw; a member's process that connects with no id, from outside its worktree or after its member has ended, is taken for a lead (an ACP member's agent has the id in its environment, so only a program that dropped it; an install's programs and a Claude Code member's never have it, so an Antigravity session that a Claude Code member opens, in its own worktree too, is a lead), and can then answer permission requests; a Claude Code member of a test copy's service is a lead in the installed copies' service, and one that loads a checkout as a plugin is a lead in that checkout's service, in its own worktree too; a copy of the plugin with no `.git` at its root, such as an unpacked archive of someone else's branch, counts as installed, and when its version is newer its service replaces the one every session shares; a session that has the tools and is no head-chef lead may take over a member whose lead has gone, and then read its waiting request and unread text; a member may start a helper in any repository's checkout; the lead name in a service start is checked by its shape alone; a member's messages and permission requests enter the lead's transcript, and from there its model's provider, for an Antigravity lead Google or the provider of another model picked there, and, for a Claude Code lead, Remote Control devices; a lead may answer a long request without reading all of it; an Antigravity member starts in Antigravity's auto mode (the owner, 2026-12-03), where Antigravity's own checker approves most edits and commands and the lead sees only what it still asks, so text that steers the member can run what that checker lets through with nobody asked; its first turn, which reads the issue, waits until the connectors the owner set up in Antigravity have had time to load, and whether `auto` asks before a connector call was not measured; a Codex member starts in Codex's `agent` mode (the owner, 2026-12-03), where Codex's own reviewer decides most requests and a command it approves leaves the sandbox with nobody asked, so text that steers the member has to convince only that reviewer, and the owner's Codex connectors may be in its reach; a folder trusted in Codex is trusted for later commits too, whose MCP servers start before any prompt with the member's environment, secrets in it included, one named `brigade` in place of the service's; by Codex's documentation, not tried, a repository's rules can let commands out of the sandbox without asking; Codex's sandbox could read Claude Code's `.claude.json`, which can hold sign-in data, and the service's data folder, records and the leads' state included, and what a command prints goes to OpenAI and can reach the lead's transcript; Codex's older Windows sandbox set two local accounts' passwords, firewall rules and folder rights that outlive the member; the adapter writes a trust entry for the member's worktree into the owner's Codex settings, and the service undoes none of this; what a Codex member leaves in its temp folder stays until the owner deletes it, can hold code or secrets, and can probably be read by a later member's sandbox, whose output goes to the provider (accepted by the owner on 2026-12-03); with live web search, which the README recommends, open pages reach the member and what it puts in a search or an address leaves the machine outside the sandbox; a sandboxed command could not reach the service's pipe, nor write to its records, settings or tools, in the one sandbox that was measured, `mxc` on Windows, through `codex sandbox` and not in a member's own session; one that can reach the pipe is taken for a lead; `PATH`, proxy and certificate settings of the session that started the service still reach Codex, so one on someone else's branch can pick the program or see the traffic; the adapter's dependencies resolve at install time, held to no hash of this repository's ([detail](brigade.md#codex-members)); a refused model shows the caller up to 20 of the agent's own model ids, held to the rule of the start's `model` field and not marked as the agent's text; a dispatch record is a file sessions can read that holds a member's id and, while it waits, its permission request's whole input; a member's task, messages and the code it reads go for Antigravity to Google or the provider of the model the session that started it picked there, a member that starts a helper included, to the provider of an agent the owner named or of the model picked there, or for Claude Code to the account and provider of the lead that asked, as far as a digest of its settings shows them; an agent inherits the service's environment, secrets in it included, less the variables that name a session, which the owner accepted when the spec was planned; an ACP agent gets no `GIT_` variable either (a session's pick, for the owner to confirm at the merge), so git falls back to the home folder's settings, possibly the owner's own account, and a guard or a limited account that such a variable gave is gone, while `gh`'s variables still pass; an ACP start fetches origin and runs a repository's install scripts before the agent opens, and for an agent the owner named no folder-trust check comes before them, unlike the mod's start, so a steered lead can run the install scripts of any GitHub clone on the disk; Antigravity runs the hooks, MCP servers and plugins a repository's `.agents` folder names, with no permission request and with the service's environment, secrets in it included, in a folder the owner trusted once, so a later commit's too (the owner, 2026-12-02, chose the trust check as the only gate, and on 2026-12-03 that a project in their Antigravity app counts as trusted, that exact folder only); on Windows, or on any system once it left its process group, a program that a member or its install started can outlive it, and is then taken for a lead when it has no id; a planted dispatch record can make the service end a program of the account; the files of a lead's state, its autonomy level included, can be written by any program of the account, and a call's conversation id and a connection's word that it can show the panel are the caller's own, so a planted file can raise an Antigravity lead's level with no press and no log entry until the next reset, and a program that says it can show the panel can press all that the owner can there, the answer to a permission request included (for the owner to confirm at the merge); every Claude Code and every Antigravity session with the plugin runs the shim, and the first starts the service, with no question asked beyond the plugin's install; a Claude Code member, the fetch before it and its install get the environment of whichever of the owner's sessions started the service, secrets, proxies and git settings in it included (`claude` and git less the variables that name a session), and a session on someone else's branch that started the service can steer members in other repositories through it; a Claude Code start is refused when the lead's API key, gateway or provider settings differ from the service's, but two sign-ins in one config folder that only a token tells apart, two accounts of one cloud provider that only a file or an unlisted variable tells apart, or a key, gateway or provider switch that a session hides from its MCP servers, are not caught, so there a member's task and the code it reads can go to another of the owner's accounts, and a config folder that differs is refused only for the mod's calls; the Brigade pane of every session with the plugin reads the dispatch records and draws each member's name, harness, repository, issue and state, whichever lead started it, which reaches the owner's Desktop and mobile apps, private repository names included, and a planted record can draw a false one; a Claude Code session that is opened again more than 30 days after its member ended is taken for a lead; the service's own start and stop are ordinary MCP tools in each session, which the owner's permission mode decides and the mod's guards do not cover; any caller but a member whose program the service runs can pass for the mod, and then start past the limits and stop any background session whose job id it knows, which a deny rule on the command `claude stop` does not cover; a start that does not come from the mod can take the name of a live session that is no member of the service's; a language server runs with the service's environment, secrets in it included, over a project's text, so a flaw in it is a flaw in the service; it reads files outside the worktree that the project leads it to, and a piece of one can show in an answer; a program that says it was launched in a worktree can rename symbols in it; a lead gets the git checkout above its launch folder however far up that is, so an Antigravity lead, launched in the plugin's data folder, gets the whole home folder when that is a git checkout; a program that swaps a folder back and forth while a rename checks its files could get an outside file through, and a service that dies in the middle of a rename leaves some files renamed; that a language server runs no code of the worktree's was measured for three named versions, and no test repeats it; an install takes the latest release of each package (of TypeScript, the latest 6) and all it needs, held to no exact version and no hash of this repository's, so a bad release on npm runs with the owner's rights and the service's environment, secrets in it included, at the next code call; any Claude Code or Antigravity session with the plugin, or a program of the account, can ask for an install, and the service asks nobody; an install request tells the npm registry, or the one the owner's npm settings or the service's environment name, the packages' names, the machine's address, the npm and Node versions, the kind of system and processor and a random id for the run, with the registry's login when the settings hold one, and a proxy on the way sees what a proxy sees; the registry, the proxy and whether TLS is checked can come from the environment of whichever session started the service, one on someone else's branch included: that registry or proxy then chooses the code, and the hash npm checks it against, that every later session's code calls run, after that service has ended too and until the next install, and the registry's login can reach that proxy in clear.
- Waiting for the owner's word: a member takes a message under its lead's name as its lead's; a start's note can redirect a member; the lead's own calls are not limited; own-pick starts, posts and level-2 merges at levels 2 and 3, flagged big.
- Data flows no class covers: what the Antigravity app keeps or sends of the Brigade panel's own calls, a waiting permission request's input and, since 0.228.0, the usage figures included (a search for plain text on 2026-12-04 found no panel call in one conversation's files and database or in the app's logs; no permission request waited when that search was done, and the app's browser storage and what it sends were not looked at); a press of a GitHub or Linear link in that panel, which the owner accepted in spec 0020 (S10) and no class names yet; the lead's own transcript and a Desktop member's on Remote Control devices, the apps' own stores and the phone sync, a removed background session's transcript, the `claude://` and Linear page openers' environment, a managed host's endpoint telemetry of command lines (a start's note and prompt, the Remote Control link, folder paths): ask the owner.
- The pull request note (spec 0019) has two risks, both accepted by the owner on 2026-12-03: a review by anyone who can review a pull request on a card starts a lead turn, and the lead sends the member to read it, held only by prose; and the note's flow through the lead's transcript, to the model provider, Remote Control devices, the app's store and the phone sync. GRIM-137 adds three, accepted by the owner on 2026-12-04: anyone who can push to the branch a carried pull request targets can start a lead turn, at most one every other read; the note says that the account of the repository's owner approved, which a session signed in as the owner can do, and only the skill's prose keeps the lead from taking it as the owner's yes; and the same flow now carries that approval, green but behind, and the branch's move.
- Package-manager settings files nothing reads (`bunfig.toml`, `.env`): ask the owner. The start's install reads and runs `.npmrc`, `.yarnrc`, `.yarnrc.yml`, `.pnpmfile.cjs` and `pnpm-workspace.yaml` (spec 0008): the owner's words pending.
