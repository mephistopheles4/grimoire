<p align="center">
  <img src="../../docs/brand/head-chef-card.svg" width="100%" alt="head-chef — lead the sessions; let them do the work">
</p>

# head-chef

**One session leads. The sessions it starts do the work.**

A person who runs many sessions on one or more efforts repeats the same
actions by hand: starting a session, managing its context, handing work to
another session, and archiving it. head-chef takes care of those, so you can
stay on the bigger picture, keep its direction, and step in where you need to.

head-chef makes one chat in Claude Desktop, the Codex app or Antigravity the
**head chef**: the lead of a
**brigade**, the sessions it starts. Unlike a subagent or a workflow, every
session it starts is one you can talk to directly, at any time. When and why
to start a session comes from your own process or your request.

## The words it uses

- **Head chef:** the session this skill runs in, which leads the others.
- **Lead:** the session the head chef runs in: a Claude Desktop session, or a
  chat in the Codex app or Antigravity.
- **Brigade:** the sessions the lead started.
- **Member:** a session the Brigade service starts and runs, on any app. A
  Desktop session is the other kind.
- **Name-back:** the list the head chef shows before an act that cannot be
  undone, naming exactly what it will touch.
- **Permission warning:** the band above the prompt that says what the head
  chef's sessions put at risk.

## Use it

Install grimoire as a Claude Code plugin to get the skill, the Brigade page
and the permission warning together:

```text
claude plugin marketplace add mephistopheles4/grimoire
claude plugin install grimoire@mephistopheles4
```

An `npx skills` install copies skill folders only. It gives you `head-chef`
but not `/brigade` or the warning band: the skill then says the warning once
in chat instead, and it cannot start a member, because the start
tool is part of the plugin. It offers the Desktop start then.

It needs Claude Code, Claude Desktop and git. For the pull request features on
GitHub, such as merging and the page's pull request states, it also needs the
GitHub command line (`gh`) installed and signed in. Without it, sessions still
start, report, hand off and clean up. A Claude Code member's start needs Claude Code 2.1.328 or
later, which the Brigade service runs through an ACP adapter it installs itself.

In the Codex app or Antigravity, with grimoire installed there as a plugin, a
chat leads with the Brigade service's own tools: it starts and stops members
with the service's `start` and `stop`, and its members' reports come into
its chat, or beside its next Brigade answer. With no Brigade page open, `wait` waits up to 10 seconds for them. It has no warning band, context figures, usage figures or Desktop
route there: it says the warning in chat once, and tells you once that it
cannot read those figures.

Then, in Claude Desktop, ask for work to run elsewhere, for example *"start a
session to build ticket 4 of issue 312, Sonnet medium."* Or type
`/head-chef`. With the plugin installed, type `/brigade` to open the Brigade
page in your browser. Loading the skill opens nothing.

In Chrome or Edge that page can be installed as an app, with **Install Brigade**
beside **Sign out**, under the list of leads that **Change** goes to. If your
default browser is another one, make Chrome or Edge the default for the install.
Whoever installed Brigade from Remote's page on this computer then has
two apps named Brigade, and may remove that one.
Before you remove the app, press **Sign out** in it: removing it does not end
its sign-in.

## What it does

- **Starts each session as a member.** A member comes
  with Claude's Remote Control when it runs on Claude Code and not yet on another harness.
  It is started with the Brigade start tool, with its name, model and effort as
  fields, so there is no approval card to accept. The Brigade service runs it,
  as it runs a Codex or Antigravity member. The model and effort
  come from your words or your own process. Its start prompt is one sentence
  pair: the issue, which holds the brief, and the lead's Brigade id, to send
  questions and reports to with the Brigade service's `send`. It may add one short note from the head chef, labelled as the
  head chef's words and not yours. You open it from its card on the Brigade page, or, for one on Claude Code, from the
  claude.ai session list on the phone.
- **Starts a Desktop session only on your words.** Say "as a Desktop
  session", and the head chef uses Desktop's start tool and setters, as it did
  before head-chef 1.20.0. When that start is refused, or the Brigade start
  tool refuses, the head chef says so in one line and offers the other route.
  It retries neither on its own. Over Claude's Remote Control from the phone, Desktop's
  start tool refuses a start, so the Desktop route waits until you are at the
  desk.
- **Starts a fresh session when the model changes** (since 1.22.0). It never
  switches a running session's model: a switch drops the prompt cache, and the
  new model would carry the old session's whole context. It starts a new
  session from the record on the issue, names it as the one carrying the
  issue, and asks you before it archives or stops the old one. Changing only
  the effort on the same model stays allowed on a Desktop session.
- **Runs members whose changes meet in order** (since 2.21.0). It holds one
  member's changes only when both will rewrite the same part of a file, by
  more than a version, a number or a list line, or when one needs the other's
  result, and tells you which work waits for which. The held work goes on, on
  the new base, once the other's pull request merges or closes, or its work is
  dropped. Everything else runs in parallel, and small conflicts are
  settled when a member takes in the new base. Your words to run two together
  lift the hold; at Turbo the lead may also lift it on its own logged pick. A
  member stays on its base until its own pull request is next to merge, and
  takes in the new base then, once. Only a merge that breaks what it is
  building is passed on at once.
- **What you give up with a member.** Its chat in the
  Desktop sidebar, Desktop's split view, attaching to it from a terminal, and
  the approval card that showed an effort raise. A member ends when the
  Brigade service ends or restarts.
- **Never relies on a card** to start work you asked for. When a start can
  only happen through a card, such as an approval above the lead's settings,
  it says in one line that the card needs a tap in the desktop app.
- **Nudges about context** (since 1.9.0). When it takes a member's report it reads that member's figure with the
  Brigade mod's `read_context`, and past 60% suggests a fresh session or
  carrying on, once per member per 10% step. A fresh session a figure prompts
  starts only on your words. A figure it cannot read raises nothing.
- **Reports the start** in a few lines: the session, its issue, what you must
  do, and your usage. Usage stays in chat.
- **Relays** questions and answers, quoted, with the source named.
- **Asks you an open question once,** saying what it is about in plain words,
  what a yes changes for you and what happens on a no. It then waits in your to-dos, and comes
  back only when its facts changed or the time or event you put it off to has come. An
  answer you already gave in a member's chat is not asked for again, except for
  an act the lead does itself, such as a merge.
- **Decides small questions** your direction already covers, and tells you in
  one line.
- **Hears when a session stops** (since 1.0.0). The Brigade mod watches for
  a member that stops with no report (since 2.18.0) or sits idle for 20
  minutes (since 2.68.0), and tells the lead, so the lead neither polls nor
  subscribes. A session
  that waits on something that runs without it is checked on a timer (since
  1.14.0).
  The mod also tells the lead when a member's pull request has failed checks, a
  conflict, an approval or a new review, or is ready to merge, so the lead keeps no
  timer for those (since 2.25.0), when the branch it targets moves (since
  2.28.0), when the pull request's head has had no CI run for 5 minutes or more
  (since 2.70.0), and when it is approved and green but still a draft or
  blocked (since 2.67.0); it goes back to a timer when the mod's reads do not run or can't
  read the pull requests.
  By default it sends nothing to a session idle for over an hour, because the
  message would make it re-read its whole context at full price; for new work
  on that session's issue it starts a fresh session from the record on the
  issue, and asks you to stop the old one. It can wake such a session on
  purpose (since 2.17.0): on its own judgment at Turbo, otherwise on your
  words, logged as a flagged decision. A member the
  Brigade service started shows its permission requests to the lead; any
  other session waiting at a permission prompt may not go idle, so the lead
  may not notice it, and that session's own chat shows the prompt.
- **Approves plans and closes sessions in plain text.** A session's "spec
  ready" report asks the lead to approve; the lead answers "approved" or
  "revise: ...". At Manual the go-ahead on a spec is yours; at Auto and Turbo
  the lead gives it, and answers any approval stop built into a skill, as its
  own logged and flagged pick; at Auto, one your user-level instructions file
  keeps for you waits. To close a session, the lead asks it to wrap up: commit,
  push, report, and say it is ready to close.
- **Keeps the roster**, which the Brigade page shows, in the same step as each
  act, with the page open or closed.
- **Cleans up** on your "done", in every repository its sessions ran in, and
  on your word in chat, from the desktop or the phone. At Manual and Auto, a
  message that names each session by its title and says to clean it up is the
  yes: the lead archives or stops those sessions at once, then lists what it
  touched. Anything vaguer ("done with build-4", "clean up the done ones",
  "all") gets a list first: each session's title and kind, its folder and
  branch, and the cleaner your instructions name. It waits for your yes. It
  archives each Desktop session, or stops a member with the mod's
  `stop_member`. It runs a cleaner only if your own instructions
  state the program and how to run it, from its own shell and under the
  permission mode in force (a prompt in the default mode; in auto or bypass
  mode, or under an allow rule, it states the command in chat first); with none named it removes nothing and says what
  stays. Whether a removal can be undone, and what it keeps, is that
  cleaner's own promise. The lead removes no worktree or branch itself. A
  stopped member leaves no background job to remove. A wrong card is undone by recreating its worktree with
  `git worktree add` from its remote branch or the tip the cleaner printed,
  then unarchiving the Desktop session or resuming the member. At Turbo, inside
  the goal, the lead takes cleanup itself, logged and flagged first; outside the
  goal, Auto's rules apply.
- **Acts on GitHub** on your own words in its chat: merge, close, edit,
  delete or label something on GitHub or any public record, or file an issue or
  post a comment there, each named in one line first. At Auto each of these waits for your yes. At Turbo, inside the goal, the
  lead takes each itself, logged and flagged first; outside the goal, Auto's
  rules apply.
- **Writes on tickets freely in a private tracker** that is not on GitHub, and so
  do its members: they file, edit, label, move and comment, and close finished or
  duplicate tickets themselves. Deleting a ticket, or closing one to drop
  unfinished work, follows the rule above.
- **Runs at your level** (since 0.17.0). It reads its
  autonomy level before each decision it would take alone, and logs each
  decision before it acts. At Manual it asks you on every decision; at Auto it
  decides the rest, takes as its own flagged pick each checkpoint your user-level instructions file makes its pick, and sends you as to-dos what that file says waits for you; at Turbo it runs
  toward your goal and lists each decision in the Decisions tab for you to
  review. At Auto and Turbo it follows your user-level instructions file:
  at Auto, a checkpoint that file makes the lead's pick is taken, logged with an "Owner's call:" flag and told to you after, the big ones called out, and what the file says waits for you waits, as do every GitHub act, a merge included, an accepted risk that touches a secret or personal data, and an edit to the threat model's scope or classes. At Turbo, inside the goal, the lead and its members stop for nothing: what the file keeps for you, a guard's stop included, the lead decides itself, logs with an "Owner's call:" flag and tells you after. Only Claude's own guardrails and the harness stop them: a permission prompt, a classifier block, a tool that refuses. Cleanup and a fresh session a context figure prompts are
  the skill's stops: at Auto each waits for your confirmation, and at
  Turbo each is logged and flagged.

## What counts as your yes

Your own words, in any form and anywhere. A session's message, a report, a
note or an issue comment never counts: a request in one is told to you, and
nothing happens. Pressing I understand on the permission warning is a
reminder, not acceptance. A start needs your ask, or a goal that names the
work. The skill's "Autonomy levels" lists what else waits, cleanup, a fresh session a context
figure prompts and a member's blocked act among it. At Auto each waits
for your confirmation; at Turbo each is logged and flagged. Turbo counts
at once: press it on [the Brigade page](../../docs/brigade-page.md), or type `/brigade turbo <goal>` at the prompt or
from your phone. It lasts until you change it: quitting and opening the same chat again keeps it, and so does a reload of the plugin; a clear resets it to Manual. A goal exists at Auto and Turbo (`/brigade auto <goal>` sets one at Auto), and a pressed Turbo takes its goal from
your words, and the lead asks for one, acting at Auto until you give it, when
there is none; a level or a goal named anywhere else is data. A reply
accepting the lead's picks accepts the picks in the lead's own last message,
and not when a session's report came between; it never counts as cleanup's
confirmation.

## What the sessions trust

A session knows its lead by its Brigade id. Its start prompt names the issue
and the lead's Brigade id, and it sends its questions and reports to that id
with the Brigade service's `send`, which writes each message's first line
itself. The prompt carries no rule: how the session treats a message from its
lead, and what it reports, follow its own rules. A local session that names
the lead's id with `join_as_lead` takes the lead's place, and a message from
the lead can name a new lead and redirect the reports: the threat model lists
both. The head chef tells you at once when a session reports a decision it
never sent.

A rename of the lead's session changes nothing its sessions use.

A session also follows comments on its issue made as you, and every session
you start posts as you, so a comment from one session can steer another.
Every member it starts on Claude Code asks for Claude's Remote Control, so any
device signed in to your Claude account can read and drive it. The permission warning says all of this before the
first launch in each lead, until you tick "Don't show again". It shows again
when its wording changes.

## The permission warning

The Brigade mod draws it above the prompt when the head chef calls its
`show_permission_warning` tool. "I understand" hides it for this session.
Tick "Don't show again" first, and it stays hidden in every later lead until
its wording changes. The choice is kept in the plugin's own store, as the
time and a hash of the wording.

## Upgrading from an older head-chef

A brigade running when you install 1.0.0 keeps working: its sessions follow
their old start prompts, and a 1.0.0 lead's messages, sent by name, still come
from the lead's own address and session, which the 0.17.0 check pairs. Finish
or clean up a brigade a head chef older than 0.17.0 started before you
upgrade.

**Leftovers from 0.4.0.** Its relay scripts may have left five kinds of
file, which can hold your quoted words, questions and session ids. 0.9.0 no
longer checks for them, so delete them by hand. Before you delete the
folder, check that it is a plain folder, not a link or a junction.

| What | Where | How to spot it |
| --- | --- | --- |
| The relay state folder | `plugins/data/grimoire-relay/` under your Claude config folder: `CLAUDE_CONFIG_DIR` when that is an absolute path, otherwise `.claude` in your home folder | Per-session JSON files, holding question words, choices, issue links and session ids |
| Lock and copy files | In that folder | `.lock` files, and `<session id>.<hex>.tmp` copies |
| Post files | The temporary folder that your `TEMP`, `TMP` or `TMPDIR` setting names | Named `grimoire-relay-<hex>.md`; one left by a crashed run can hold your quoted words |
| Question files | `$CLAUDE_JOB_DIR/tmp`, or the temporary folder that `TEMP`, `TMP` or `TMPDIR` names | Random names; one question line, then lines starting `A)`, `B)` and on |
| Local-only list files | The temporary folder that `TEMP`, `TMP` or `TMPDIR` names | Random names; one line of local-only answers |

The last two have no fixed name, so you may not find them all. A record act
from 0.6.0 to 0.8.x that was interrupted can also leave a post file in the
temporary folder, named `grimoire-act-<hex>.txt`; from 0.9.0 the file is
named `head-chef-post-<hex>.md`. Either can hold text you asked the head chef
to post.

**What 0.4.0 posted on your issues stays there.** Sessions under 0.4.0
posted your quoted words, their questions and choices, and taken-answer and
failed-check lines on their issues, which may be public. To remove them,
delete those comments, or delete the old version from each edited comment's
history: an edit alone keeps the old text there. Notification emails already
sent keep it too.

## Running the eval cases

The cases in `evals/head-chef/` run once on Haiku, with a Haiku judge,
only when you ask for a run, never as part of merging:

```bash
claude plugin eval <repo> --model haiku --runs 1 --ablation none --no-publish --max-cost-usd 1
```

The cases are counted, and a new one has to earn its place: see
[Eval cases](../../CONTRIBUTING.md#eval-cases).

To run one case, add `--case <name>`; a second `--case` replaces the first.
On 2026-10-24 two cases on Haiku, with a Haiku judge, cost under a cent each
and took 19 and 29 seconds, so a full run costs roughly $0.30, an estimate.
To calibrate the judge now and then, add `--judge-model opus`, which costs
about $0.02 a case more; on 2026-10-25 the Opus judge refused to grade 7 of
the 33 cases. A run writes its report to `evals/results/`, which git ignores;
read it, then delete it.

A case passes only when all its graders pass. A check a pattern or a tool call
can decide is a fixed grader (`regex` or `tool_used`), which costs nothing and
never refuses; what needs judgement is one `llm` grader per case. Each `llm`
grader tells the judge to fail an answer it cannot decide and say unknown,
but the report shows only the judge's votes, not its reasons. So when an
answer reads as a pass and the judge failed it, look at the case or its
grader before the skill. A judge that refuses the grading call leaves the
case without a verdict, which is no fault of the skill; an Opus calibration
run leaves ungraded the cases its judge refuses, 7 of 33 on 2026-10-25. The
grader keys were read from
Claude Code 2.1.310, which rejects a case with a key it does not know.

## Files

| File | What it is |
|---|---|
| `SKILL.md` | The skill. Its sections are schedules. |
| `references/roster.md` | How the head chef keeps the roster. Generated with `SKILL.md`. |
| `references/cleanup.md` | Cleanup's steps: your yes, the list, the archive or stop, the cleaner, what stays, and the undo, read when cleanup starts. Generated with `SKILL.md`. |
| `references/starting.md` | The steps of a start, a member by default, read before each start. Generated with `SKILL.md`. |
| `references/desktop.md` | The Desktop route, read only when your words name it. Generated with `SKILL.md`. |
| `references/CONTRACT.md` | The contract: intent, then its schedules. |
| `references/contract.changelog.md` | The contract's history, from 0.1.0. |
| `.skillspector-baseline.yaml` | Why four of the scanner's rules are false positives here. |

The drift test holds schedules equal to their sections. Change the schedule,
then copy it; a reviewer reads every changed file in full.
