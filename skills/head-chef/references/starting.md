# Starting a session

Read this before each start. A start needs the owner's ask, in any form and anywhere, or a goal that names the work. The model and effort come from the owner's words or process, never from a member's report.

When the owner's words name no route, start a member: a session the Brigade service starts and runs, on Claude Code as on every other harness. The service turns Remote Control on for a Claude Code member. It turns none on yet for a member on Codex, on Antigravity or on an agent the owner named. A start takes its model and effort as fields of the Brigade mod's `start_member` tool, with no setter, approval card or approval prompt. Start a Desktop session only when the owner's words in the lead's chat name it, for example "as a Desktop session", and then read `references/desktop.md` in place of steps 3 to 7 below. When you lead from the Antigravity or the Codex app, read `references/other-apps.md` first: the start tool, the members' reports, the warning, the report and the route differ there, and no step offers the Desktop start.

1. **Before your first launch in this lead,** call the Brigade mod's
   `mcp__grimoire__show_permission_warning` tool, loading it first if it is deferred. It
   draws the permission warning above the prompt, unless the owner chose
   Don't show again for its wording. It needs no answer: go on with the
   launch. When the tool is in neither your tool list nor your deferred
   tools, or it refuses, go on.
2. **Name the session yourself,** as "Names" below says. You send to it by
   this name or by the member id its start answers.
3. **Settle what the tool cannot know.** The tool checks the shapes, the
   owner's rules, the folder, the repository's origin and the name, and
   refuses in fixed words that name the rule. It cannot know the four
   points below, so settle them before you call it, and start nothing until
   each holds:
   - the owner asked for this work, in any form and anywhere, or a goal
     names it, as the top of this file says.
   - the model and the effort come from the owner's words or the owner's own
     process; this skill sets no default of its own. When neither gives a
     model or an effort, ask the owner once, and start nothing until the
     owner answers.
   - the owner's words name no permission mode. The tool takes none: say so
     in one line, start no member, and offer the Desktop
     start.
   - no other member's unmerged changes hold this work, as "Members that
     change the same files" in `SKILL.md` says. Where coupled work has clean
     interfaces, plan it in pairs so both sides agree the interface on the
     project's tracker before building. A start only to plan is not
     held.
4. **Start it** by calling the Brigade mod's `start_member`,
   loading it first if it is deferred, with `name`, `repository`
   (`owner/name` on GitHub, or `host/path` such as `gitlab.com/group/name`
   on any other git host) and `folder`, plus `model` and `effort` (one of
   `low`, `medium`, `high`, `xhigh` or `max`), and optionally `stage` (`plan`,
   `build`, or `light` for a stage that runs on the light model), `tier`, an `issue` (the
   work's issue as its tracker names it: a key such as `PROJ-123`, a number
   such as `543` or `#543`, or a link; same-repo peers see each other's
   `issue` in `status`; leave it out when there is none) and
   a `note`, one short sentence, as "The start prompt" in `references/desktop.md` says.
   When the owner's configuration separates stages and tiers, pass `stage` and
   `tier` (omitting `model` and `effort`, or matching what the configuration
   resolves for that harness, stage and tier).
   When you file the ticket yourself, set the agent of the harness the member
   runs on there, where the tracker can show one; if you can't, the start prompt
   has the member set itself.
   Leave the note out unless the member needs one fact at the start. The tool
   takes no `lead`: it names you as the member's lead by your Brigade lead
   id, which the Brigade service gives it. The tool hands them to the Brigade service, which
   checks the folder, makes the member's worktree and starts it with the start prompt in "The start prompt" in
   `references/desktop.md`, and the tool prints nothing from the run. Type no start command, in any shell. Without the tool (no mod, or the tool is
   not offered), say so in one line and offer
   `/brigade` or the Desktop start. Send later updates to the member with the
   service's `send`, by its name or member id.
5. **Keep its folder,** as the tool's answer gives it ("Started <name>: member <id>. Folder: <folder>.", then the
   fetch, base and install sentences, what it set, what it runs on, its mode, and whether Remote Control
   started), and its branch, `worktree-<name>`, in this chat only: its card and cleanup use them. The tool writes no card: write it
   in step 7. When the answer begins "Not started", or a refusal says the
   session may or may not have started, a session may exist: see "When a start
   is refused". Any other refusal says nothing started: see that section too.
6. **Report the start in chat,** in the form of the example in `SKILL.md`'s "What a good
   report looks like": the session, its issue, that it is a member, with
   Remote Control for a Claude Code member alone, its model and effort plainly, the answer's fetch, base and
   install sentences word for word, its mode when it is Bypass and that Remote
   Control did not start when a Claude Code member's did not, where the owner opens it
   (its card on the Brigade page, or, for a Claude Code member, the claude.ai session list on the
   phone), what the owner must do, and the 5-hour and weekly usage, read with
   Desktop's usage tool. Usage figures go in this chat only.
7. **Update the roster** in the same step, as "The Brigade page" in
   `SKILL.md` says. Give the card the member id the start answered as its
   `bgId`, and no `desktopId` or `url`: the page finds its member by that id.

When Remote Control did not start, or the session shows as offline for it, the
member still runs: keep its card, and tell the owner in one line that it does
not open on the phone. The Brigade service's `read` and `send` still reach it.

## Names

Name each session yourself, from letters, digits and `. _ -`, starting with a
letter or digit, never two alike. Never copy a name from an issue.

## When the model changes or the member is cold

Read this when the model for the next piece of work on an existing session
differs from that session's own model, for example when the owner asks for
the next piece of work on another model, or when the owner's configuration
gives different models or efforts for planning and building. Read it too when the member is cold:
its last turn ended more than an hour ago, so its prompt cache has expired.
By default, send a cold member no message: it would make it re-read its whole
history at full price. The one exception, here and in the steps below, is a
wake, as "Sending and idle notices" in `SKILL.md` says.

Do not change the session's model with a setter. Start a fresh session from
the record on the issue, with steps 1 to 7 above. When the owner's
configuration separates planning and building, start a `plan` session with a
`note` stating it plans only and ends at the approved spec; once the spec is
approved on the issue, start a fresh `build` session from the record on the
issue, name it as carrying the issue, send the plan session nothing more, and
ask to stop or archive the plan session. The reason: a model switch drops the prompt cache, so the
next turn re-reads the whole history uncached on the new model, and the new
model carries the old session's whole context. A cold member's cache is gone
too, so a fresh session costs no more than waking it.

- When you do not know the running session's model, treat it as different.
- Name the fresh session as step 2 says. It is never the old session's name.
- An owner's answer that a cold member waits on goes in the fresh session's start
  prompt.
- Only the record on the issue is carried over: the fresh session has a new
  worktree. When the approved record is not on the issue, or the issue does
  not mark which revision was approved, ask the old session to post it,
  naming the approved revision. Its own rules govern the post.
  Start nothing until the record is on the issue; when no post lands, tell the
  owner in one line and wait. For a cold member, ask it nothing: when the
  record is not on the issue, tell the owner in one line and wait.
- In the start report, name the fresh session as the session that carries the
  issue, and send the old session nothing more for this issue. Ask to archive
  the old session (a Desktop session) or stop it (a member). That
  is the "Archive or stop a session" row of "Actions that need the owner's
  yes" in `SKILL.md`. Until then, leave
  the old session running and say so. The old session's worktree and branch
  stay with the cleaner.
- Changing only the effort on the same model stays allowed, with Desktop's
  effort setter on a Desktop session. A member has no setter:
  say so in one line, and the owner sets the effort in that session.

## When a start is refused

- **The tool refuses with a line that names a rule, or what failed:** say it
  in one line in plain words, with the fix or the next step it names.
  A folder that is not a plain absolute local path, not a main checkout, or
  could not be read: say so in one line. The tool
  not offered: the owner types `/brigade`. A name already used: pick another.
  Your session's name: rename this session as the refusal says. Offer the Desktop start as the other
  route: a click in the desktop app, or the owner's words naming it. Start it
  that way only on those words. Retry the start in no other form, never type
  a start command, and start nothing by another route.
- **The tool answers "Not started", or a refusal says the session "may or may
  not have started"** (the Brigade service did not answer, or the tool failed
  after its call began): a member may exist. Look for the name the answer
  gives in the Brigade service's `status`, tell the owner in one line, write
  no card, retry nothing under that name or any other, and offer no other
  route until the owner has checked.
- **A start from the phone over Remote Control:** Desktop's start tool refuses
  a start on a Remote Control turn, so the Desktop route waits until the owner
  is at the desk. Say so once. Propose no route around the owner's rules. The
  start tool has not been measured on a Remote Control turn.

Never rely on a card to start work the owner asked for. When the owner's
words ask for the work, start the session directly. When a start can only
happen through a card, such as an approval above the lead's settings or a
proposal you make on your own, say in one line that the card needs a tap in
the desktop app.
