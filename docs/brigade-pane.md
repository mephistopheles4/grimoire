# head-chef and the Brigade pane

The detail behind the [head-chef section of the root README](../README.md): what the head chef may do in your name, the Brigade pane (sessions, pull requests, decisions, the autonomy levels, the context and burn-rate views), and the usage summary files with their known limits. It moved here whole from the root README, so the front page stays a front page. For what the skill does, what counts as your yes and what cleanup names back, read [`skills/head-chef/README.md`](../skills/head-chef/README.md).

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [What the head chef does](#what-the-head-chef-does)
- [The Brigade pane](#the-brigade-pane)
  - [In the Antigravity app](#in-the-antigravity-app)
  - [In the Codex app](#in-the-codex-app)
  - [In a browser](#in-a-browser)
- [The skill's own pages](#the-skills-own-pages)
- [Usage summaries, and the limits of what the pane draws](#usage-summaries-and-the-limits-of-what-the-pane-draws)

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

## The Brigade pane

`/brigade`, typed at the prompt on the computer, opens the [Brigade page in your browser](#in-a-browser), offers the lead
its tools and asks it for the roster. Loading the head-chef skill, from the plugin or from your own skills folder, offers the
tools too, and opens nothing. The Brigade pane beside the chat is on its way out: `/brigade pane` still opens it, with what
this section says. It has one compact row per session the lead
started. A switch at the top shows Sessions, Pull requests or Decisions, and
the pane opens on Sessions each time. Sessions keeps three foldable groups: Waiting
on you, Working, and Done and stopped, which starts folded and counts the reports
its sessions sent since you opened the pane. Waiting on you holds your to-dos,
and the permission requests of the lead's Brigade members that wait on you: those
still held, and those the lead passed to you or nobody answered in time, which
were denied and stay for 24 hours, or until their member ends. A session that asks
to rejoin as a member that ended is there too, with **Admit** and **Refuse**, for 10
minutes at most. Each shows its
member, title, the lead's note and line count; a denied one starts with Timed out
or Passed to you, and one from before the service started again says its title
was not kept. **Show input** draws the whole input, every hidden character as a
red `\u{…}` escape. **Allow** comes half a second after the input is drawn, and
never for an input too long to have been kept whole; on one already denied it gives
the member a one-time pass. **Deny** and **Leave** take it off. These work only
with the key the Brigade service gives the pane as the session starts; without
it, or after the service started again, the pane says so, and Allow and Show input
come back when the session starts again. A session the lead marked idle, or a working one that is idle or waits on a
prompt, stays under Working, marked idle, and the status strip counts it apart. A row shows a checkbox, a status
dot, the title, the latest report's first line, the live busy or idle
state (a row shows the session's own title) and how long the session has been in its status. Model and
effort show as the settings line the lead wrote, at the right of the pull request pill on Desktop. When a member came back on another model or effort than it started on, or Brigade no longer knows what it started on, the row shows what it runs on instead, such as `sonnet, medium (started on low)`, and the short mark on Desktop ends in `!`. Pressing it opens a small
popover with the same words, and a `⋯` on each row holds Open, Split and
Dismiss, each only where it applies; a done or stopped row has its Dismiss on the row itself, and no `⋯` when nothing else applies. In the terminal Open and Dismiss are always shown. A pull request
pill opens the pull request in your browser, as soon as the row names its repository or the pane knows its own.
Each row names its harness, such as Claude Code or Antigravity. A member the Brigade service started that the lead has put on no
row has one of its own, with its state, repository and issue. Its buttons are **Messages**, which shows the newest of what it wrote, for a Codex member **Open**, and once it has ended **Dismiss**.
The row is there while it lives, and for a day after it ended by itself. A member of another harness that is on a row takes its live state from that record,
one whose service stopped without ending it says `not answering`, and one that failed says `failed`. Both stay under Working, and **Dismiss all** leaves them.
What a row says of its session comes from the Brigade service. After a plugin reload it is gone until you restart Claude, and the Sessions view
says so; the rows then show what the lead last wrote.
**Open** on a Codex member's row opens its chat in the Codex app. While the member lives you can read along there. The
chat does not follow by itself: press **Retry** in it for what came since. **Branch chat** there starts a second chat
that works in the same folder, beside the member. Once the member has ended, you can write in its chat. It then works
in that folder again, and Brigade does not see it. Linux has no Codex app.
Since 0.144.0, on Desktop only, a row that fits one of three actions shows a
button left of the `⋯`: **Ask lead** on an idle row, **Merge** on a done
row with no `repo` whose pull request `gh` says is open, and **Clean up** on a
done or stopped row with no pull request or one `gh` says is merged or closed.
Ask lead sends `What does "<title>" need from me?` to this chat at once, as your
message. The other two put one line in your prompt box and send nothing: you read
it and press Enter, so the yes is still yours. Merge fills `Merge PR #<n> in <owner>/<name>.`, and Clean up fills `Show me
what cleaning up "<title>" would remove.`, which asks for the list first. The
title sits in double quotes, with any `"` or `\` in it escaped. A title over 80
characters, all white space, or holding a control or other hidden character gets no button, and Merge and Clean up do nothing while the box holds a
draft (a toast says so). If the line can't be sent or the box can't be filled, a toast shows the line to type.
The terminal, the phone and VS Code draw no button; ask the lead in chat there.
Tick several rows and a bar at the foot dismisses them together. An idle row has no
checkbox and can be dismissed while it stays idle; it comes back when its status
changes or it stops being idle. Reopening the pane brings back a row you dismissed
while it was working or idle.

**Open in terminal**, beside **Messages** on a member's row, opens its session in a terminal window on the computer that runs Brigade. A member at work is asked about first, because this cuts its turn off. Close the window, or press **Take back**, and the member goes on. Meanwhile your lead leaves it alone, and what is sent to it waits. If no window opens, the row shows a command to paste into any terminal on that computer. The window opens on the model and effort the member already runs on, not on your own defaults. The harness's other settings hold there, not Brigade's, and Antigravity first asks whether you trust the member's folder. A model or effort that you pick in that window stays when the member is back, and its row and a note to your lead say so. In Codex the pick counts at once. In Claude Code and Antigravity it counts after one message, so send one before you close the window; Antigravity needs the grimoire plugin for it. A model or effort that a skill or `ultrathink` sets for one message is no pick, so send a plain message after you pick an effort. An effort that `CLAUDE_CODE_EFFORT_LEVEL` forces is kept as if you picked it. The member keeps no pick of Claude Code's long-context models. If the member was stopped, resume it before you open a second window or the service restarts, or the pick can be lost. With no pick, the member is on what it ran on before, and its row says when its harness did not take that. A phone shows **Take back** alone. The panels have both buttons too.

To clear **Done and stopped**, press **Dismiss** on a row, tick several, or press
**Dismiss all** in the group's heading. These rows stay away after `/reload-plugins`,
when you reopen the pane, and when the lead takes the card off its roster. A row comes
back when the pane sees its session work again, and **Show N dismissed** under the
groups brings them all back. Dismiss only hides a row: it stops nothing and deletes
nothing. A new lead session starts with nothing dismissed.

The pane's section bars, hover and selection bar are drawn
for Desktop's dark theme, so in a light theme they look darker than the rest of
the app.

The lead can put each session's pull request on its row. A pill shows the
number in the state's colour. The Pull requests view lists those pull requests, and any the lead listed with no session (such as a release one),
grouped Open, Draft, Merged and Closed (a draft has a grey pill), with title, added and removed lines, repository
and age. While the pane is open and a row carries a pull request, or one is listed, the Brigade service asks
`gh` for the details once a minute, and stops once every one is merged or closed. A listed one then leaves the view. When
a session's pull request is in another repository than the lead's own, the lead
can name it on the row (`repo`, as `owner/name`): the service then asks `gh` about
that repository too, the repositories taking
turns past six, and the pane names it on the Pull
requests row. A repository on another host is `host/path`, such as
`gitlab.com/group/name`. The pane names it too, but never asks `gh` about it. Such a pull
request has no link and shows only the state the lead gave. The pane does not say why. A row that names none means the repository its session works in, and with no such session known, the `origin` of the lead's folder. Until the service has seen such a row's pull request, or its session, that pull request has no link and gives no note. While one of these pull requests is open, the pane itself reads its
checks, merge state, target branch and reviews once a minute, at most 6 runs a
minute in all. A row's pull request older than the 100 newest is read by its number, at most
five a repository each minute, and no more once it is merged or closed. Once the lead is idle, it tells it when one has failed checks, a conflict,
an approval or a new review, has had no CI run on its head for 5 minutes or more, is
ready to merge, or is approved and green but still a draft or blocked, when the branch it targets moved,
and when it can't read them three times in a row. **The
details need `gh` installed and signed in, the Brigade service, and a lead in a checkout of a github.com repository.**
After a plugin reload they are gone until you restart Claude, and the Pull requests view says so. Without them the pill shows the number and the state the lead last knew, and the
Pull requests view says "PR details unavailable". The details of a
pull request opened from a fork are never shown.

When the pane says that Brigade is out of date, at the end of the Sessions view,
this chat still runs on the copy it started with, which is older than the Brigade
service, or than a copy that was installed since. `/reload-plugins` does
not change that. When a newer copy is installed already, restart Claude first, and update only when the line stays. Claude Desktop updates its copy when it restarts. In a terminal,
run `claude plugin marketplace update mephistopheles4`, then
`claude plugin update grimoire@mephistopheles4`, and start a new session.
When the service is the newer one, `/brigade` and `/brigade browser` add the same sentence after their own answer; the pane's
Open in browser leaves it out of its answer, since the pane already shows it.

The lead logs each decision it takes or relays with the `log_decision` tool,
and the Decisions view lays them out for you to review. The tool logs a call it
had to change and tells the lead what changed, and a relayed answer naming no
open wait shows as a card of its own, with the id the lead sent in brackets at
its question's end when there is room. To review shows the
oldest decision you have not read, at full size: "n of N", the pick, which session wrote it,
whether it was the lead's own pick or your answer as the lead relayed it, the
time and level, the question, the options, why, how to undo it, and when to
revisit it. "✓ Read, next" marks it read and shows the next; "⚑ Flag" marks
it read and puts it in Flagged to revisit; Skip shows the next without marking
it. Flagged to revisit, folded at first, holds the flagged decisions oldest
first; each row opens into the same card, with "⚑ Unflag", and its pick box
feeds the same selection island as the Sessions view, whose Dismiss unflags
the picked rows and marks them read. Since 0.93.0 the lead can flag a
decision it is unsure of, with a one-line reason: the decision goes straight
to Flagged to revisit, in the pane of the lead that flagged it. It never goes to To review, so Mark all as read never takes
it, and its card shows "Flagged by the lead" with the reason. Only you unflag it,
and the flag holds nothing up: the lead still acts on its pick. A session
still on an older version cannot read a log that holds a flag until it
reloads; never delete that log to clear its refusal. No press removes a
decision from a log.
Your marks survive a reload and a new lead. History, folded at first, holds
every decision newest first, 50 at a time. A row in Flagged or History draws
its headline on at most two lines; open it for the whole card. On Desktop and the terminal a
search box filters all three by every word you type.

Since 0.121.0 (issue 509) the tab draws only this session's own decision
log, and nothing from any other log: no carried card, no line for an ended
session, no fold, no flagged row and no count of another log's entries. The
current lead is the session whose id the pane reads as its own, so whatever
keeps that id keeps its log in view; a new session id starts a new lead with
an empty tab. Earlier sessions' logs stay on disk, untouched, and you see one
again only by resuming that session in its own chat. The tab reads this
session's own decision log and marks file and no other session's, and so does
a full log's drop rule. A question meant for you in an
earlier lead's log stays in that lead's log. "✓ Mark all as read", at the right of To review's heading,
marks everything under To review read in one write: every card of this
session's log, Lead, Relayed, waiting entries and alarms, including its own
waiting entries that no Relayed entry answers. It ignores the search: it takes everything
under To review, whatever is typed. The label does not carry a count. A press
takes up to 500 entries; each press takes up to 500 more, until To review
is empty. A press marks nothing if the set
changed since the pane last drew it, or if your marks file is so full that the
write would push out marks of entries you read. A question marked read keeps
its link, so an answer logged later still pairs with it.

A log never refuses the lead for being full of entries you have not read.
Past its cap of 500 entries or 256 KiB, entries you read and did not flag drop,
and then the oldest unread or flagged ones move to the decision archive beside
the log, `brigade/archive/`, in parts of at most 2,000 entries and 1 MiB. The
tab draws archived entries as this log's own, in To review, Flagged to revisit
and History, and an archived entry you mark read and do not flag leaves the archive. Of an
archive over 192 KiB the tab draws the oldest entries first, and a line at its
foot says how many are left out until you review those (since GRIM-444). Open
questions and their answers never move. Only a log full of open questions and
the pane's own entries (Owner, Pane and alarm) still refuses, and then the lead acts at Manual
(brigade-panel C9).

Since 0.91.0 a question in this lead's own log and the Relayed entry that
answers it, both unread, show on one card in To review. Since 0.132.0 that
card draws the question once, its options with the answer's pick marked, the
answer's pick as its headline, and the answer's writer, label, time, level, why,
to undo and revisit. One "✓ Read, next" marks
both read in one write, Flag flags both and Skip moves both. To review's count
and "n of N" count the card once; the tab's totals still count entries.

A mark from any bulk press records the press, not a
reading of each entry, and the marks one press writes share one press time.
A claim it marks stays in History only until its log's cap drops it as a
read entry.

At the foot of the Decisions view, the autonomy slider sets how far the lead
may go on its own. At Manual the lead asks you on every decision. At Auto
it decides the rest, takes each checkpoint your user-level instructions file
makes its own pick as a flagged pick, and sends you as to-dos what that file
says waits for you, while it carries on. At Turbo (Turbo mode before 0.113.0), once you
press Turbo or type `/brigade turbo <goal>` at the prompt or from your phone,
it runs toward your goal: it checks whether the goal is met, and if not,
continues, until it is met or you say otherwise. A press counts at once; the
lead asks for a goal in its chat when there is none, and acts at Auto until it has one. At Auto and Turbo the
lead follows your user-level instructions file: at Auto a checkpoint that file makes the lead's pick is
logged with an "Owner's call:" flag, and what the file says waits for you
waits, as a to-do; at Turbo, inside the goal, nothing waits, and the lead
decides it, flagged "Owner's call:", stopped only by Claude's own guardrails and the harness. Cleanup's yes is yours in chat at Manual and Auto, and at Turbo, inside
the goal, the lead takes it, logged and flagged first; a fresh session a context
figure prompts waits for you at Auto, and is logged and flagged at Turbo.
Only your press or your own `/brigade manual`, `/brigade auto [goal]`
or `/brigade turbo <goal>` moves the level, a press [in a browser](#in-a-browser) only down, and
the level in force is drawn on every view (on Desktop, at the pane's foot), Turbo in the warning colour; a lowering or an Auto you type also gives the lead one turn, so it reads the new level at once (a Turbo does not: tell the lead yourself); a Turbo the
command set shows its goal under the slider (an Auto goal reaches the lead through `read_autonomy` and is not drawn). On Desktop, while the pane is open, a chip left of the model name under the prompt names the level; a press on it opens a popover of the three levels beside the message box. A pick there is a press on the slider, with one difference: a raise acts while the popover is open, whether or not the pane is in view. The popover needs Claude Code 2.1.331 or later; on an older one the chip opens nothing. Each move
is logged as your own decision ("Owner"). The level is the last one set, kept in plugin
state, where a value of no known shape reads as Manual (from 0.116.0 to 0.185.0 the
mod held it in its memory; before 0.116.0 a rewritten value set the level back
to Manual and raised an alarm, and old logs still show those alarms as "Not from a
press"). A compaction keeps the level, whether a press or a command set it
(since 0.116.0). A new lead session starts at Manual, and so does
a clear and a resume. A reload of the mod, as a plugin update or
`/reload-plugins` brings, keeps the level, how and when it was set and a
command's goal (since 0.282.0, brigade-panel C4; the update to 0.282.0 itself still
resets once); a reload that finds a stored record it cannot put back resets to
1 and is logged as "Pane". Showing the pane again no longer resets it. A reset that
cannot be logged is said on the pane and tried again. The lead reads its level
with the `read_autonomy` tool, whether the pane is open, behind another tab or
closed. While Turbo is in force, a line above the lead's prompt says so,
with the time of its press and a Dismiss, which hides it until the next press
of 3, or the next compaction or reload. The line shows on the terminal and
Desktop only: the mobile app, claude.ai and VS Code draw nothing above the
prompt. Since 0.105.0 it stays above the next-step box at the end of the
lead's turn, and above any other survey. If you go back to a mod older than
0.88.0, its Decisions tab leaves out a compaction's Pane entry and counts it
among the entries it cannot draw.

Under its cache bar, one context bar shows how full the session's context is: amber
from 70%, red from 90%. Once the session has made two calls and its window is known, that
bar is a bar of the context against its window, with a tick where auto-compaction fires
(your `autoCompactWindow` setting when it is set and under the window, else the window
less 33k, never under half of it, marked with `~`) and a dot on the bar for each of the
last five turns since the last compaction that added more than 20k; amber and red then
count the way to the tick. Icon buttons on the row switch to two more views. Burn rate is a
sparkline of the new tokens the session spent in each of the last 30 minutes,
with its rate per minute. Context trend shows the same bar with `<used> of <window>` beside it, and
under it `compacts at ~N` with an estimate of the turns left from the average growth per turn
since the last compaction; it shows only when the row has that bar. No row draws a chart of
its last calls' context or a count of compactions, and none draws a reminder to reply or
to hand off. A row shows these buttons only when it has more than one view, and
keeps your choice while the lead session lasts. At the bottom of the pane
it shows the lead session's own rate limits and context. A faint extension on
the session and weekly limit bars shows where each will be at its reset if the
current pace holds, and a red note says how early a limit runs out when that
pace would pass 100%. It needs the plugin install above. The skill works
without it.

### In the Antigravity app

The Antigravity app has a Brigade panel in place of the pane. Open it from the side pane's **+** menu, under
**Plugins**. The lead opens it too when it starts a brigade. The panel belongs to the conversation it was opened in. When you
look at another conversation it goes out of sight but keeps asking the service, and it is as it was when you come back.

- **Sessions** shows what waits on you, then the sessions. A permission request has **Allow once** and **Deny**. They
  work after they stood still for half a second. A long request has a button that loads all of it, and can be allowed
  only then. A session that asks to rejoin has **Admit** and **Refuse**. **Ask lead** asks the lead in its chat what a session needs from you, on one press. Merge and Clean up show
  the line they send, and send it to the chat on a second press. **Open in Codex**
  on a Codex session opens its chat in the Codex app, and the line above it says what you can do there.
- **Decisions** shows what the lead decided, one at a time: read it, flag it or skip it.
- **Pull requests** groups those on the lead's cards, and those it listed with no session, by state.
- **Autonomy** stands at the bottom of each view. At Turbo you can write a goal. A restart of the app or of the Brigade
  service puts it back to Manual.
- While Incantation listens, in whichever app, one line says `The mic is open` or `The mic is muted`, with **Mute** or
  **Unmute** and **Stop**. **Stop** ends voice. While voice is off the line is not there.

While the Antigravity panel stays open in the side pane (including while you look at another conversation), it pushes `[brigade]` wake notes into the lead's chat when an armed session or its helper finishes, fails or has sat idle for 20 minutes, and when a pull request on the lead's roster (`PR #<n>`) changes checks, reviews, conflicts or merge state (`· note <n>-<mark>`). A card marked `waitsOnLead` sends only the 20-minute one. If a wake note misses the app's answer (`silent`), a warning notice stays at the top of the panel until a later wake reaches the chat.

After a restart of the Brigade service the panel goes on by itself. Your decisions are kept, the level is Manual, and sessions
other than Claude Code's have ended. How it looks and why:
[`brigade/panel/DESIGN.md`](../brigade/panel/DESIGN.md). What it can reach:
[the Brigade panel](security/brigade.md#the-brigade-panel).

### In the Codex app

The same panel opens in the Codex app. Open **Brigade** from the app's own list, beside a chat. The lead opens it too when
it loads head-chef. It belongs to the chat it stands beside, and the Codex command line has none.

- **In the chat.** The app can draw Brigade in the chat itself. It then shows only how much waits, as it was at that
  moment. Press **Expand** to open it beside the chat.
- **Your presses go to the chat once you have sent the page's sentence there.** Until then **Ask lead**, Merge and Clean up,
  and the line that tells the lead of a lower level, are there to copy. A lower level holds at once, also without its line.
- There is no **Open in browser**.
- Messages to the lead, and notes on a member or a pull request, go into the chat by themselves only after you
  have sent the sentence that the page shows there. Until then the lead works as before.

### In a browser

On Windows, macOS and Linux you can have the Brigade panel in your ordinary browser, as wide as you like, for the Antigravity app, the
Codex app and Claude Code. In the Antigravity app press **Open in browser** at the end of **Sessions**. In a Claude Code
lead type `/brigade` or `/brigade browser` at the prompt, or press **Open in browser** at the end of the pane's **Sessions**, on that
computer. No Brigade pane opens beside the chat. Plain `/brigade` also gives the lead a turn to send its roster, once a minute
at most; `/brigade browser` wakes nobody. From a phone neither opens anything. The button answers in the pane with the command's words. The Codex app opens none, but its chats are in the list. The
page starts on the lead that opened it, and **Change** lists the others.

For a Claude Code lead the page has three things more. **Open in Claude** on a card opens its session in the Claude app, where
the card or the session's Remote Control names one. An opened card has its session's context, cache, burn and last report. And
**Decisions** says how many archived decisions are left out until you review older ones.

Each chat can have its own page open beside the others, up to eight pages in all. Opening the panel again from the same chat ends
what that chat had open. A ninth page ends the one used longest ago. **Sign out** ends the page you press it on.

In Claude Desktop a Claude Code lead's page opens in the app's Browser pane, beside the chat, as the Incantation page does.
The small arrow out of a box at its top right opens the same page in your default browser too. Both then work side by side: each stays up to date, what you press on one shows on
the other, and **Sign out** ends only the one you press it on. Pressing the arrow again opens a new page in your browser in place
of the one it opened before.
Outside Claude Desktop, or when the Browser pane does not take the page, it opens in your default browser.

An Antigravity conversation or a Codex chat is in the list while it is open. A Claude Code lead joins when you type `/brigade` in it or press its pane's **Open in browser**, and is there as long as the page is signed in, with its Brigade pane open or closed. The lead's Brigade tools work
with no pane or page open; the pane and the page only show what they keep. The page shows what that pane shows of its
cards, to-dos, level, decisions and pull requests, up to 15 seconds later. The other sessions there are the lead's own, and one that another lead left behind when a card
is about it. A Claude Code session's own permission prompt is not there: answer it in that session.

You can do there what you do in the Antigravity app's panel, for each of these leads, with these differences:

- **What you press for the lead** goes into its chat by way of the Brigade panel beside that chat, in the Antigravity and
  the Codex app, so leave that panel open; in Codex, send its sentence there first. A Claude Code lead needs no panel. When
  nothing takes the line, the page says so and gives it to you to copy.
- There is no line for voice, so the mic is neither shown nor switched there.

The page goes on when you load it again. It ends when you press **Sign out**, open the panel again from the same chat, press the arrow again (for the page it opened before) or
open a ninth page while this one is the one used longest ago, or when the service ends. Nothing is lost: open it again from your lead.

Closing the tab doesn't sign you out, so press **Sign out** when you are done. That ends this page alone. The page in Claude
Desktop's Browser pane stays signed in after you press its arrow, and an agent may be able to drive that pane, so sign out there
too when you don't need it. Before you let an agent drive a browser, press **Sign out** on each page that is open in it. An agent can read and press there what you
can, a level with a goal included. What the page can reach:
[the Brigade panel in a browser](security/brigade.md#the-brigade-panel-in-a-browser).

## The skill's own pages

What it does, what counts as your yes, and what cleanup names back:
[`skills/head-chef/README.md`](../skills/head-chef/README.md). The skill's contract, which
its `SKILL.md` is generated from:
[`skills/head-chef/references/CONTRACT.md`](../skills/head-chef/references/CONTRACT.md).

## Usage summaries, and the limits of what the pane draws

Since 0.60.0 every session with the plugin writes its own usage numbers to a
small summary file. Since 0.228.0 the Brigade panel draws its Claude Code
sessions from these files too, and Claude's plan limits from `plan.json` beside them, which the
pane does not read. Since 0.61.0 the pane draws a member's card from that file
whenever it passes its checks, so a member whose transcript is too large to
read keeps its cache line, context meter and views. A member whose file fails the
path check, or fails its checks two reads running, is drawn from its transcript
instead. SECURITY.md says where the files are. The Brigade service reads both for
the pane.
Since 0.115.0 it looks for a member's summary in the data folder of every
install of the plugin, not only the lead's own, because a member started from
another install writes to that install's folder. It reads at most eight of them, each a plain folder named `grimoire-` and an id, by
the same checks. The passing file with the newest last call feeds the card.
Since 0.62.0 a member keeps the Remote Control link that was read while its
transcript was 4 MiB or less, once the transcript grows past that, until the
lead's session or the Brigade service ends. **Known limits:** a member first seen with a transcript already
over 4 MiB, or one that turned Remote Control on after it passed 4 MiB, shows
no link. If you notice a missing link, a read of just
the start of a large transcript, through a process, is the next step (issue
#308).
[`SECURITY.md`](../SECURITY.md) says what the file holds and who can read it.
**Known limit:** a card the pane draws from that file counts its cache down from 1 hour after the last call, because the engine's
per-call usage does not say whether a call cached for 5 minutes or for 1 hour.
A session whose main conversation is not on the 1-hour cache can then show
warm for up to 55 minutes after its cache went cold. This holds at every transcript
size, including members whose transcript the pane could read and whose window
it showed correctly before. Examples: a session in usage overage; a session on
an API key, or on Bedrock, Vertex or Foundry, without the 1-hour opt-in; a
session through the Claude apps gateway, or a gateway that drops the 1-hour
header; and a session where a setting or environment variable chooses 5
minutes.
