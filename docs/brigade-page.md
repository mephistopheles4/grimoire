# head-chef and the Brigade page

The detail behind the [head-chef section of the root README](../README.md): what the head chef may do in your name, the Brigade page (sessions, pull requests, decisions and the autonomy levels), and the usage summary files with their known limits. It moved here whole from the root README, so the front page stays a front page. For what the skill does, what counts as your yes and what cleanup names back, read [`skills/head-chef/README.md`](../skills/head-chef/README.md).

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [What the head chef does](#what-the-head-chef-does)
- [The Brigade page](#the-brigade-page)
  - [Sessions](#sessions)
  - [Pull requests](#pull-requests)
  - [Decisions](#decisions)
  - [The autonomy level](#the-autonomy-level)
  - [A Claude Code lead on an old copy or with no key](#a-claude-code-lead-on-an-old-copy-or-with-no-key)
  - [In the Antigravity app](#in-the-antigravity-app)
  - [In the Codex app](#in-the-codex-app)
  - [In Claude's chat](#in-claudes-chat)
  - [In a browser](#in-a-browser)
  - [On a phone](#on-a-phone)
- [The skill's own pages](#the-skills-own-pages)
- [Usage summaries, and the limits of what the page draws](#usage-summaries-and-the-limits-of-what-the-page-draws)

<!-- END doctoc -->

## What the head chef does

Reach for it in Claude Desktop, the Codex app or Antigravity when you want
work to run in another session, or want to lead several at once. head-chef
starts each session through the Brigade service, or a Desktop session on
your words, with the model and effort set, and reaches each with the
service's `send`. Its start prompt points the session to its issue, which holds the
brief. It takes the session's milestone reports, relays between sessions, and
cleans a session up when you say it is done, on your yes in chat, from the desktop
or your phone.
It takes the when and the why from your own process, and it never counts a
message from another session as your yes to start, archive or delete. On your
own words in its chat, it can also merge, close, edit, delete or label an
issue or a pull request, file an issue, or post a comment. The sessions it starts get only
their issue and the lead's Brigade id, send to the lead with the service's
`send`, and treat a message from the lead by their own rules; a session cannot
tell a forged sender from the lead. Before its first launch in a lead, a
permission warning above the prompt says so. Read the skill's README before
you install. Not for work in the same session.

## The Brigade page

One page shows what a lead and its sessions are doing, and takes your presses. The Brigade service serves it, and it is the
same page for every lead. In the Antigravity and the Codex app it stands beside the chat. For a Claude Code lead `/brigade`,
typed at the prompt on the computer, opens it [in a browser](#in-a-browser), offers the lead its tools and asks it for the
roster. Loading the head-chef skill, from the plugin or from your own skills folder, offers the tools too, and opens nothing.
It has three views, **Sessions**, **Pull requests** and **Decisions**, and the autonomy level at the bottom of each.

### Sessions

**Waiting on you** holds your to-dos, and the permission requests of the lead's members that wait on you: those
still held, and those the lead passed to you or nobody answered in time, which were denied and stay for 24 hours, or until
their member ends. **Allow once** and **Deny** work after they stood still for half a second. On a request that is already
denied, Allow gives the member a one-time pass. An input too long to have been kept whole can't be allowed. A session that
asks to rejoin as a member that ended is there too, with **Admit** and **Refuse**, for 10 minutes at most.

**Working and idle** and **Done and stopped** hold the sessions, one row each, with the state, the age, the work and the
pull request. A member the Brigade service started that the lead has put on no row has one of its own, while it lives and
for a day after it ended by itself. An idle session with a run of its own still going says `waiting on its run`, and one whose
pull request has checks running says `waiting on CI`, where the page reads those checks; an Antigravity session shows only the second. One whose service stopped without ending it says `not answering`, and one that failed
says `failed`. Press a row to open it. It then has its context, cache and burn, its model, its last report, and the buttons
that fit. Each is an icon with a short word under it:

- **Chat** opens the member's whole conversation, with a box to write to it. Your lead sees what you write there too.
- **Ask** asks the lead what an idle session needs from you, on one press. **Merge**, on a done row whose pull request
  `gh` says is open, and **Clean up**, on an ended row with no open pull request, show the line they send, and send it to the
  lead's chat on a second press.
- **Open** opens the session of a Claude Code lead's card in the Claude app, where the card or the session's
  link for Claude's Remote Control names one. On a Codex member it opens the chat in the Codex app. While the member lives you can read along there.
- **Terminal** opens the member's session in a terminal window on the computer that runs Brigade. A member at work is
  asked about first, because this cuts its turn off. Close the window, or press **Take back**, and the member goes on.
  Meanwhile your lead leaves it alone, and what is sent to it waits. If no window opens, the row shows a command to paste into
  any terminal on that computer.
- **Stop** ends the session, after it asked.
- **Dismiss** hides the row on every page of this lead: it stops nothing and deletes nothing. The row stays hidden when you
  reload the page, and comes back when its session works again or the Brigade service restarts. **Undo** brings it back at once, and **Show N dismissed** brings them all back. **Select** dismisses several.

A terminal window opens on the model and effort the member already runs on, not on your own defaults. The harness's other
settings hold there, not Brigade's, and Antigravity first asks whether you trust the member's folder. A model or effort that
you pick in that window stays when the member is back, and its row and a note to your lead say so. In Codex the pick counts at
once. In Claude Code and Antigravity it counts after one message, so send one before you close the window; Antigravity needs
the grimoire plugin for it. A model or effort that a skill or `ultrathink` sets for one message is no pick, so send a plain
message after you pick an effort. An effort that `CLAUDE_CODE_EFFORT_LEVEL` forces is kept as if you picked it. The member
keeps no pick of Claude Code's long-context models. If the member was stopped, resume it before you open a second window or
the service restarts, or the pick can be lost. With no pick, the member is on what it ran on before, and its row says when its
harness did not take that. A member that is on another model or effort than it started on has `check its model and effort` on its row.

**Clean up** asks for the list of what would go first, so the yes is still yours. A title over 80 characters, all white space,
or holding a control or other hidden character gets none of the three quick buttons; ask the lead in chat.

### Pull requests

The lead can put each session's pull requests on its row, and list those that no session works on, such as a release one. The
view groups them Open, Draft, Merged and Closed, with title, added and removed lines, repository, review and age. While the
page is open and one is there, the Brigade service asks `gh` for the details once a minute, and stops once every one is merged
or closed. When a session's pull request is in another repository than the lead's own, the lead can name it on the row
(`repo`, as `owner/name`): the service then asks `gh` about that repository too. A
repository on another host is `host/path`, such as `gitlab.com/group/name`. The page names it too, but nothing asks `gh` about
it. Such a pull request has no link and shows only the state the lead gave. A row that names none means the repository its
session works in, and with no such session known, the `origin` of the lead's folder.

In Claude Code, while one of these pull requests is open, the service reads its checks, merge state, target branch and
reviews once a minute too, with the page open or not, and gives them to the mod. Once the lead is
idle, the mod tells it when one has failed checks, a conflict, an approval or a new review, has had no CI run on its head for 5
minutes or more, is ready to merge, or is approved and green but still a draft or blocked, when the branch it targets moved,
and when they can't be read three times in a row. The notes stop, after one that says so, when the service gives no
reading: when the Brigade server is not connected, when the mod holds no key until you restart Claude, or when an older
service still runs after an update because it has live members. The same goes for the cards of a repository the service can't
read, or that name none in a folder whose `origin` is not on GitHub. They go on by themselves once a reading comes. **The details need `gh` installed and signed in, the Brigade service, and a
lead in a checkout of a github.com repository.** The details of a pull request opened from a fork are never shown.

### Decisions

The lead logs each decision it takes or relays with the `log_decision` tool, and this view lays them out for you to review.
The tool logs a call it had to change and tells the lead what changed, and a relayed answer naming no open wait shows as a
card of its own, with the id the lead sent in brackets at its question's end when there is room.

**To review** shows the oldest decision you have not read, at full size: who decided, the time and level, the question, the
options and the pick, why, how to undo it, and when to come back to it. A question and the answer that the lead relayed for it
are one card. **Read, next** marks it read and shows the next, **Flag** marks it read and puts it in **Flagged to revisit**, and
**Skip** shows the next without marking it. The lead can flag a decision it is unsure of, with a one-line reason: it goes straight
to Flagged to revisit and never to To review. Only you unflag it, and the flag holds nothing up: the lead still acts on its
pick. **Mark all as read** marks everything under To review, whatever is typed in the search, up to 500 entries a press. It
marks nothing if the set changed since the page last drew it, or if your marks file is so full that the write would push out
marks of entries you read. A mark from it records the press, not a reading of each entry. **History** holds every decision,
newest first, 50 at a time. Open a row there to read it whole, and press **Flag** in it to put it in Flagged to revisit, even if you have already read it. The search filters all three by every word you type. **Clear history** empties it on every
page of this lead, for you and for whoever joined over [Remote](#on-a-phone). What still waits stays: a question without an answer, and
an unread or flagged decision. **Show 17 cleared**, under the list, brings the rest back, and a search finds them meanwhile.
No press removes a decision from a log, and the lead still reads all of it.

The view draws only this lead's own decision log, and nothing from any other. A new session id starts a new lead with an empty
view. Earlier leads' logs stay on disk, untouched, and you see one again only by resuming that session. Your marks survive a
reload.

A log never refuses the lead for being full of entries you have not read. Past its cap of 500 entries or 256 KiB, entries you
read and did not flag drop, and then the oldest unread or flagged ones move to the decision archive beside the log,
`brigade/archive/`, in parts of at most 2,000 entries and 1 MiB. The view draws archived entries as this log's own, and an
archived entry you mark read and do not flag leaves the archive. Of an archive over 192 KiB it draws the oldest entries first,
and a line says how many are left out until you review those. Open questions and their answers never move. Only a log full of
open questions and the level's own entries (Owner, Pane and alarm) still refuses, and then the lead acts at Manual.

A session still on an older version cannot read a log that holds a flag until it reloads; never delete that log to clear its refusal.

### The autonomy level

The level sets how far the lead may go on its own. At **Manual** the lead asks you on every decision. At **Auto** it decides the
rest, takes each checkpoint your user-level instructions file makes its own pick as a flagged pick, and sends you as to-dos
what that file says waits for you, while it carries on. At **Turbo** it runs toward your goal: it checks whether the goal is
met, and if not, continues, until it is met or you say otherwise. A press counts at once; the lead asks for a goal in its chat
when there is none, and acts at Auto until it has one. At Auto a checkpoint that your instructions file makes the lead's pick is
logged with an "Owner's call:" flag, and what the file says waits for you waits, as a to-do. At Turbo, inside the goal, nothing
waits, and the lead decides it, flagged "Owner's call:", stopped only by the app's own guardrails and the harness. Cleanup's yes
is yours in chat at Manual and Auto, and at Turbo, inside the goal, the lead takes it, logged and flagged first; a fresh session
a context figure prompts waits for you at Auto, and is logged and flagged at Turbo.

Only you move the level, or whoever joined over Remote: with a press on the page, or for you in Claude Code also with `/brigade manual`, `/brigade auto [goal]` or
`/brigade turbo <goal>`, at the prompt or from your phone. A lowering or an Auto you type also gives the lead one turn, so it reads
the new level at once (a Turbo does not: tell the lead yourself). Each move is logged as your own decision ("Owner"), and a joined person's under their name. A move up
that can't be logged does not happen. The lead reads its level with the `read_autonomy` tool, with a page open or not.

The level lasts until you change it or clear the chat. Quit Claude and open the same chat again, and the level is back, with how
and when it was set and its goal; a compaction, a plugin update and `/reload-plugins` keep it too. Where the plugin can't be sure of
the level it kept, the level is Manual, and the log says "The level, reset", unless it already ends at Manual. When the log itself can't be read, nothing is logged,
and the level can come back at a later opening. A new chat and a cleared one start at Manual.
When the same chat is open in two places, a change of level in one sets the other to Manual within seconds. While Turbo is in force, a line above the lead's prompt says
so, with the time of its press, the date too when that was another day, and a Dismiss, which hides it until you set Turbo again. The
line shows on the terminal and Desktop only: the mobile app, claude.ai and VS Code draw nothing above the prompt.

### A Claude Code lead on an old copy or with no key

When `/brigade` says that Brigade is out of date, this chat still runs on the copy it started with, which is older than the
Brigade service. `/reload-plugins` does not change that. When a newer copy is installed already, restart Claude first, and update
only when the line stays. Claude Desktop updates its copy when it restarts. In a terminal, run
`claude plugin marketplace update mephistopheles4`, then `claude plugin update grimoire@mephistopheles4`, and start a new session.

The mod reports the lead to the page with a key that the service gives it as the session starts. Where it has none, `/brigade` says
that no page opened and names the step: restart Claude for a new key.

### In the Antigravity app

The Antigravity app has the page beside the chat, as the Brigade panel. Open it from the side pane's **+** menu, under
**Plugins**. The lead opens it too when it starts a brigade. The panel belongs to the conversation it was opened in. When you
look at another conversation it goes out of sight but keeps asking the service, and it is as it was when you come back.

- At Turbo you can write a goal on the panel. The level and its goal last through a restart of the app or of the Brigade service.
- While Incantation listens, in whichever app, one line says `The mic is open` or `The mic is muted`, with **Mute** or
  **Unmute** and **Stop**. **Stop** ends voice. While voice is off the line is not there.

While the Antigravity panel stays open in the side pane (including while you look at another conversation), it pushes `[brigade]` wake notes into the lead's chat when an armed session or its helper finishes, fails or has sat idle for 20 minutes, and when a pull request on the lead's roster (`PR #<n>`) changes checks, reviews, conflicts or merge state (`· note <n>-<mark>`). A card marked `waitsOnLead` sends only the 20-minute one. If a wake note misses the app's answer (`silent`), a warning notice stays at the top of the panel until a later wake reaches the chat.

After a restart of the Brigade service the panel goes on by itself. Your decisions and the level are kept, and sessions
other than Claude Code's have ended. How it looks and why:
[`brigade/panel/DESIGN.md`](../brigade/panel/DESIGN.md). What it can reach:
[the Brigade panel](security/brigade.md#the-brigade-panel).

### In the Codex app

The same panel opens in the Codex app. Open **Brigade** from the app's own list, beside a chat. The lead opens it too when
it loads head-chef. It belongs to the chat it stands beside, and the Codex command line has none.

- **In the chat.** The app can draw Brigade in the chat itself. It then shows only how much waits, as it was at that
  moment. Press **Expand** to open it beside the chat.
- **Your presses go to the chat once you have sent the page's sentence there.** Until then **Ask**, Merge and Clean up,
  and the line that tells the lead of a lower level, are there to copy. A lower level holds at once, also without its line.
- Messages to the lead, and notes on a member or a pull request, go into the chat by themselves only after you
  have sent the sentence that the page shows there. Until then the lead works as before.

### In Claude's chat

In a Claude Code chat in Claude's app, type `/brigade`, or ask the lead to show the Brigade page. In the chat it is small: counts, and who waits
on you, as of the time it names. The app's own **Show in another pane** puts all of it beside the chat, with its buttons. Claude may ask you before what the page does.
The settings that end each question, one by one, are in
[the security notes](security/brigade.md#the-panel-in-claudes-chat). Remote's switch and the microphone are not there.

### In a browser

On Windows, macOS and Linux you can have the Brigade panel in your ordinary browser, as wide as you like, for the Antigravity app, the
Codex app and Claude Code. In the Antigravity or the Codex app press **Open in browser** at the end of **Sessions**. In a Claude Code
lead type `/brigade browser` at the prompt, on that computer, or plain `/brigade` where the chat draws no page. Plain `/brigade` also gives the lead a turn to send its roster, once a minute
at most; `/brigade browser` wakes nobody. Typed from your phone, both open nothing on the computer and answer with a link for the phone ([below](#on-a-phone)). The
page starts on the lead that opened it, and **Change** lists the others.

Each chat can have its own page open beside the others, up to eight pages in all. Opening the panel again from the same chat ends
what that chat had open. A ninth page ends the one used longest ago. **Sign out** ends the page you press it on. It stands under the list of leads: on a lead, press **Change** first.

In Claude Desktop a Claude Code lead's page opens in the app's Browser pane, beside the chat, as the Incantation page does.
The small arrow out of a box at its top right opens the same page in your default browser too. Both then work side by side: each stays up to date, what you press on one shows on
the other, and **Sign out** ends only the one you press it on. Pressing the arrow again opens a new page in your browser in place
of the one it opened before.
Outside Claude Desktop, or when the Browser pane does not take the page, it opens in your default browser.

#### Brigade as an app

In Chrome or Edge you can install the page as an app, which opens in a window of its own from an icon, with no link. Open it in
your default browser, press **Change** if it shows a lead, and press **Install Brigade** under the list. When the button is not there, the page may be the one in
Claude Desktop's Browser pane, whose arrow opens the one that can, or a fifth page, or another program holds the page's port.
If your default browser is neither Chrome nor Edge, make one of them the default for the install.

The app shows the list of leads and waits for you to pick one, also when there is only one.
A second window of the same browser offers **Use it here**. While Brigade is not running the app says so, and it goes on by itself
once your next chat starts it.

The app stays signed in for as long as you use it, and for 90 days when you don't. **Sign out**, in the app or on another Brigade page
in that browser, ends that. Press it before you remove the app: removing it ends nothing. `/brigade browser sign-out`, typed in a Claude
Code lead, ends the sign-in of every browser, and each page on that port. With your browser's sync on, the app's name and address go to
that browser account.

If you installed Brigade from Remote's page on this computer, you have two apps named Brigade, and may remove that one.

#### The list of leads

An Antigravity conversation or a Codex chat is in the list while it is open. A Claude Code chat that leads is there by itself, with no `/brigade` typed. The lead's Brigade tools work
with no page open; the page only shows what they keep, up to 15 seconds later. The other sessions there are the lead's own, and one that another lead left behind when a card
is about it. A Claude Code session's own permission prompt is not there: answer it in that session.

**Start a new head chef**, right under the leads, starts one in Claude Code, Codex or Antigravity.

**In Claude Code** it opens a new session in a terminal window on the computer that runs Brigade, and makes it a
lead. Pick the folder, and write what it should lead if you like. The folders are those that Claude Code trusts and that an open
chat uses, or a Brigade member used in the last 30 days. When yours is not there, open Claude Code in it once. The session has your
own permission mode and model, and the account and provider of the chat that started Brigade. Closing its window ends it, and a restart of Brigade doesn't. Claude's Remote Control is on, so you find it in the
Claude app too, its conversation goes to claude.ai, and any device signed in to your account can read it and type to it.
If no window opens, the page shows a command to paste into any terminal on that computer; a phone doesn't get it. If the
session doesn't lead after two minutes, it probably has a question for you: answer it in its window, then type `/head-chef` there.

**In Codex or Antigravity** it opens a new chat in the app on that computer, with head-chef typed and not sent. Nothing starts until someone
there adds what it should lead and presses **Send**, also when you pressed the button on a phone. Have the app open first. It needs the grimoire plugin in that app.

- **Codex** opens in the folder you pick, of the same folders as for Claude Code, and keeps it as a project until you remove it there. For a folder
  that is new to it, Codex asks whether you trust it, before the chat opens. Your yes lets that folder's settings run code, and Brigade may then start
  Codex members there too. Text you had not sent in a new chat may be replaced. Linux has no Codex app, so the form there doesn't offer it.
- **Antigravity** keeps the project it used last, so check it before you send, and pick another if it is the wrong one. Text you had not sent in a new chat stays in the box,
  with the new line after it, so a second press leaves head-chef there twice: delete one.

Brigade can't tell whether the app opened. If nothing did, check that the app and its grimoire plugin are installed. Both were tried on Windows alone.

Under **Start a new head chef** stand your other open Claude Code chats. **Make lead** types `/head-chef` in that chat for you, and the chat moves
up to the leads once it has loaded. From then on the page shows that chat's whole past to everyone who joined. A chat at work does it when that work is done; until then Stop in that chat takes it back.
When nothing came of a press, the row says why and what to do. A chat that was open before you updated grimoire shows once you
open it again.

**Recent in Codex and Antigravity** is a closed line under the other open chats, with how many it holds. Press it to see the chats of those two apps used in the last 24 hours, up to 10 for each. The apps
don't tell Brigade which chats are open, so a chat you closed can stand there too. They can't be made a lead from here: ask for the
head-chef skill in the chat itself, which needs grimoire in that app. An archived Codex chat leaves within about a minute. An
Antigravity chat shows once a message is sent in it while Brigade runs, goes by the first line that Brigade saw, and leaves 24 hours after its last use.

With one lead the page opens it by itself, but for the installed app, which waits for your pick, and **Change** goes to the list.

You can do there what you do in the Antigravity app's panel, for each of these leads, with these differences:

- **What you press for the lead** goes into its chat by way of the Brigade panel beside that chat, in the Antigravity and
  the Codex app, so leave that panel open; in Codex, send its sentence there first. A Claude Code lead needs no panel. When
  nothing takes the line, the page says so and gives it to you to copy; where the lead has **Chat**, that puts it in the box there.
- **Chat**, beside **Change**, opens the conversation of a Claude Code, Codex or Antigravity lead: what you, people who joined and the lead wrote, without its steps. What
  you write in the box goes into that chat as your own words, also while the lead works. If that chat was cleared before your words went in, the next lead's
  **Chat** offers them back. A line that the lead writes just before a long step can show late.
  - **In Claude Code** your words go in when the step ends, or after the answer that the lead waits for. Answer a question or a permission
    in Claude Code. Your own message can't start with a slash.
  - **In Codex** a chat has **Chat** once it has a roster, a member or a decision of its own. Your words go in by way of the Brigade panel beside
    it, so leave that open, and send its sentence first. Codex holds them over its box until the lead has finished its whole turn, and you can take
    them away there. The page doesn't show whether the lead works. It can't read some older Codex chats, and then says so.
  - **In Antigravity** a chat has **Chat** under the same condition, and your words also go in by way of the panel beside it. They go in within
    seconds, also while the lead works. The page doesn't show whether the lead works. After Brigade starts again, the conversation shows once the
    lead has given its next answer. A message that you take back in the app stays on the page until the next one is sent there.
- There is no line for voice, so the mic is neither shown nor switched there.

The page goes on when you load it again. It ends when you press **Sign out**, open the panel again from the same chat, press the arrow again (for the page it opened before) or
open a ninth page while this one is the one used longest ago, or when the service ends. Nothing is lost: open it again from your lead.

Closing the tab doesn't sign you out, so press **Sign out** when you are done. That ends this page alone, and the app's sign-in if this browser keeps one. The page in Claude
Desktop's Browser pane stays signed in after you press its arrow, and an agent may be able to drive that pane, so sign out there
too when you don't need it. Before you let an agent drive a browser, press **Sign out** on each page that is open in it. If that browser
keeps the app's sign-in, end that too, also when no page is open: press **Sign out** in the app, or type `/brigade browser sign-out`
in the chat of a Claude Code lead and close the app's window, which goes on showing what it last had. An agent can read and press there what you
can, a level with a goal included. What the page can reach:
[the Brigade panel in a browser](security/brigade.md#the-brigade-panel-in-a-browser).

### On a phone

A phone on your home network, or on its VPN, can have the page too. With Tailscale on both devices, so can a phone
anywhere: see [Brigade on your phone, away from home](phone-away-from-home.md).

- **From the computer:** press **Remote** on the page and turn it on. That opens a room on your computer that phones join. Scan the QR code, or press **Copy** and send
  the link under it. With Tailscale in use, that is the Tailscale link, and the home link is behind **Someone here without Tailscale?** The Codex and the Antigravity app show both too.
- **Away from the computer:** type `/brigade` in a Claude Code lead over Claude's Remote Control. While the room is on, the answer
  is the same link. When the Tailscale link is up, it comes first. While the room is off, type `/incantation phone on` first. The link is in the chat, so
  claude.ai and your model's provider get it.
- **On the phone:** press **Join**. The names are optional. **Autonomy** starts closed there: press its line to open it, and the phone remembers how you left it.

**Whoever joins can do everything you can**, under their own name: read a Claude Code, Codex or Antigravity lead's whole conversation and write in it, allow, make an open chat a lead, set the level, write to a lead or a member, and
use Remote's popup to let others in, remove a phone or turn the room off. The link lets in anyone who has it and
can reach your computer while the room is on. **Remove**, and turning the room on, make a new one. When the phone loses the network the page says that nothing
answers, and goes on by itself once it is back.

## The skill's own pages

What it does, what counts as your yes, and what cleanup names back:
[`skills/head-chef/README.md`](../skills/head-chef/README.md). The skill's contract, which
its `SKILL.md` is generated from:
[`skills/head-chef/references/CONTRACT.md`](../skills/head-chef/references/CONTRACT.md).

## Usage summaries, and the limits of what the page draws

Since 0.60.0 every session with the plugin writes its own usage numbers to a
small summary file. The page draws a Claude Code session's figures from that file
whenever it passes its checks, so a session whose transcript is too large to
read keeps them. Claude's plan limits come from `plan.json` beside those files. A member whose file fails the
path check, or fails its checks two reads running, is drawn from its transcript
instead. SECURITY.md says where the files are. The Brigade service reads both for
the page.
Since 0.115.0 it looks for a member's summary in the data folder of every
install of the plugin, not only the lead's own, because a member started from
another install writes to that install's folder. It reads at most eight of them, each a plain folder named `grimoire-` and an id, by
the same checks. The passing file with the newest last call feeds the card.
Since 0.62.0 a member keeps the link of Claude's Remote Control that was read while its
transcript was 4 MiB or less, once the transcript grows past that, until the
lead's session or the Brigade service ends. **Known limits:** a member first seen with a transcript already
over 4 MiB, or one that turned Claude's Remote Control on after it passed 4 MiB, shows
no link. If you notice a missing link, a read of just
the start of a large transcript, through a process, is the next step (issue
#308).
[`SECURITY.md`](../SECURITY.md) says what the file holds and who can read it.
**Known limit:** a card the page draws from that file counts its cache down from 1 hour after the last call, because the engine's
per-call usage does not say whether a call cached for 5 minutes or for 1 hour.
A session whose main conversation is not on the 1-hour cache can then show
warm for up to 55 minutes after its cache went cold. This holds at every transcript
size, including members whose transcript could be read. Examples: a session in usage overage; a session on
an API key, or on Bedrock, Vertex or Foundry, without the 1-hour opt-in; a
session through the Claude apps gateway, or a gateway that drops the 1-hour
header; and a session where a setting or environment variable chooses 5
minutes.
