# Brigade panel claims

What people rely on, each in at most 800 characters. To find the tests of a claim, search the test files for its citation, such as `brigade-panel C4`.

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [The autonomy level](#the-autonomy-level)
- [The decision log](#the-decision-log)
- [Notes to the lead](#notes-to-the-lead)
- [Lead tools in Claude Code](#lead-tools-in-claude-code)
- [Owner's presses](#owners-presses)
- [The page](#the-page)
- [Cards and reads](#cards-and-reads)
- [The shared view](#the-shared-view)
- [The lead's queue](#the-leads-queue)
- [Dismissing and movement](#dismissing-and-movement)
- [Quiet traffic](#quiet-traffic)
- [Several pull requests on a card](#several-pull-requests-on-a-card)
- [The view snapshot](#the-view-snapshot)
- [A member's chat (GRIM-538, the web panel's in GRIM-540)](#a-members-chat-grim-538-the-web-panels-in-grim-540)
- [A press for the lead (GRIM-566)](#a-press-for-the-lead-grim-566)
- [Motion and the scroll bar (GRIM-586)](#motion-and-the-scroll-bar-grim-586)
- [Back and forward in a browser (GRIM-598)](#back-and-forward-in-a-browser-grim-598)
- [A plugin reload](#a-plugin-reload)
- [Pull requests with no session (GRIM-581)](#pull-requests-with-no-session-grim-581)

<!-- END doctoc -->

## The autonomy level

**C1.** A press on the page sets the level and logs an Owner entry, and `read_autonomy` answers the level; a raise that cannot be logged does not happen, while a lowering happens logged or not.

**C2.** `/brigade auto` with a goal sets Auto and its goal, which `read_autonomy` names, and any `/brigade level` form is refused and sets nothing.

**C3.** A stored level other than 1, 2 or 3 reads as Manual, and the level in force is Manual while a Pane entry waits or for a Turbo with no press time.

**C4.** A pressed or commanded level lasts, with its time and goal, through a reload of the mod and a reopening of the chat, and in an app through restarts of the app and of the service. In Claude Code a clear ends it, and a level that fails its check is put back to Manual, with a Pane entry unless the log already ends at Manual. So is a level, there or in an app, that the decision log doesn't bear out. In an app a damaged level reads as Manual. With a log that can't be read the level is Manual for that run, and its record stays.

**C229.** A dismissed Turbo line stays hidden for as long as that Turbo lasts, through a compaction, a reload of the mod and a reopening of the chat. Setting Turbo again, by a press or a command, shows it. A clear drops the dismissal, and a kept one of another shape counts as none.

**C5.** In an app's panel and in a browser the owner sets the level and its goal, a lower level is told to the lead in one fixed line, and opening or closing a page changes none.

**C102.** A press on a Claude Code lead, in the browser panel or in Claude's app, goes to its mod once. With no seat it is refused before anything is written. One that the mod does not fetch in 5 seconds is withdrawn, and the page says that nothing changed.

## The decision log

**C6.** `log_decision` stamps each entry's id, time and level itself, refuses an input carrying them or a source other than lead or relayed, and refuses a subagent's call.

**C7.** A missing pick is logged as "not given", never as the first option, and a call claiming the owner as source is logged as the lead's.

**C68.** An answer that names no open wait is logged unpaired, as a card of its own, with the id it named at the end of its question while there is room; it closes no wait, and the tool's answer says so.

**C69.** The tool's answer says in fixed words what the mod changed in the call, each thing once, and repeats none of the call's text; a call the mod did not change gets no note.

**C8.** The Decisions tab draws this session's log alone: nothing from another session's log or marks file is drawn, counted, marked or read.

**C9.** A full log drops read, unflagged entries oldest first and never reuses an id; unread, flagged and unanswered waiting entries never drop, and Owner, Pane and alarm entries never drop. A flagged or unread entry moves to the archive instead, and when nothing can drop or move the append is refused.

**C10.** The archive keeps ids and marks, and the tab draws the log and its archive as one session's, each entry once.

**C11.** The review queue puts the oldest unread entry first, a lead's flagged entry stays under Flagged until the owner marks it, and History shows at most 50 a page.

**C12.** Mark all as read takes everything under To review in this session's log, and a press whose set has moved marks nothing.

**C184.** **Clear history**, by the open History heading, hides the settled decisions from History on every page of that lead, for the owner and whoever joined the phone room, with no question first. **Show N cleared** brings them all back. The service keeps it through a restart, for the 50 leads cleared last, and a mark it cannot read hides nothing. A search looks through the cleared ones too. The decision log and the lead's own `view` stay whole, and `view` doesn't say that anything was cleared.

**C185.** A clear hides no question without an answer and no unread or flagged decision, and changes nothing in To review or Flagged. A decision that waited at the clear stays in History once it is read, until the next clear. One that is flagged after a clear shows in History again.

**C233.** A row of History or Flagged has the question as its title and the pick under it. Opened, it says the question, the pick, who decided and the work once each, and has **Flag**, or **Unflag** once it is flagged, also for a decision that was read. A refusal stands in that row. A change of the level has neither.

**C186.** An idle card says `waiting on its run` while its member's own background work runs (brigade-service C199), else `waiting on CI` while an open pull request that it carries has a check that has not ended. An hourglass then stands in place of the moon, and the lead's `view` has the same in `waitsOn`. The checks are those the page has read already, on any harness, and the word goes with the next read that finds them ended. With no read in the last two minutes, or for a card at work or ended, there is no such word.

**C231.** A session whose member waits for a permission has the hourglass in its dial, says `waits for a permission` and is not counted as working. The heading of Working and idle also counts the failed ones, as in `7 · 2 working · 1 failed`.

## Notes to the lead

**C13.** A working member whose session vanishes, or whose run ends done or failed, with no report is noted to the lead once, after the grace period, in fixed text, and one that only goes idle is not (GRIM-645); a report or a new send re-arms or stops the note.

**C14.** One pull request move gives one note, nothing is told while the lead works, and after it only what still stands.

**C15.** A Claude Code lead's mod runs no `gh`: its pull request notes go by what the service read of that lead's own pull requests, each pass counts once, and three failed reads in a row, or three minutes with no reading, of a repository or of any, are told once until a reading comes.

**C16.** A send or a start after the last `set_roster` gets the roster reminder, and a turn end gives the roster note alone.

**C17.** In Antigravity an armed lead gets a wake note in fixed words, with a mark `status` verifies, when its member or helper finishes or fails, and none when it goes idle (C126); the lead's own read drops a pending note, and one lead's note never reaches another.

**C125.** A member's open pull request that is approved and green but still a draft, or blocked by GitHub, is noted to the lead once while that stands, last in its line, a push re-arming it, and wakes it; an approval counts on the head, or on an older head while GitHub's review decision is still approved, and never while a review or a change is required (GRIM-555).

**C126.** A member that sits idle 20 minutes, with no send from its lead since, is noted to the lead once each idle spell, and the note wakes the lead. The member working again, a send or a stop ends the spell. It is the only note for a member that goes idle (GRIM-556, GRIM-645). On a Claude Code lead it is the member's own state that counts, and a card marked stopped gives none. An Antigravity or Codex lead gets it with its wake, for an armed member, also on a card marked `waitsOnLead` and with no pull request cards. There a refused wake offers it again, a take-over ends the spell too, and one lead's note never reaches another.

**C128.** A carried pull request whose head has had no CI run for seven reads in a row, 5 minutes or more, in a repository whose 5 most recently updated merged pull requests show that it runs CI, is noted to the lead once per head, and the note wakes it. It names the conflict when GitHub says there is one. A new head, or a read that finds a run, starts the count over; a target-branch move and a failed read don't. Where those merged pull requests show a pull request run, only such a run or one started by hand counts, so another app's check, GitHub's own scans and a commit status hide no missing one; such a head is never called green (GRIM-565).

## Lead tools in Claude Code

**C18.** A send to a member whose last turn ended over 60 minutes ago is refused in fixed words unless its first line is the cold-wake line with a reason; 60 minutes or less, or a busy member, passes.

**C19.** A send to a twin name is refused, naming the local row by its ref.

**C20.** Until the mod has offered them, `log_decision` refuses and writes nothing and `read_autonomy` answers 1; the tools are offered again on a reload and a head-chef load.

**C21.** The permission warning hides for good only on an acknowledgement of its current wording, and the owner's deny or ask rule naming the tool refuses the call and shows nothing. I understand hides it for the rest of that session: a later call of the tool shows nothing, and its answer says the owner has pressed it.

## Owner's presses

**C22.** A tool of the panel is hidden from the model's tool list. The model's call is the lead's and is taken, except an Allow of a request, an answer to an entry on the owner's list or to a request to rejoin, the level and a press that opens or closes the Autonomy part, which stay the owner's; a helper agent's call is refused. In Claude Code every call without the page's mark is refused (C177).

**C23.** The owner answers a request once, and may allow a long one before the page has loaded all of it. A page in a browser shows a held request and a list entry with Allow, Deny and Leave. It allows with no load first, and so does a connection that took a member over.

**C25.** A new request's buttons take no press for half a second, buttons that moved take none, and Merge and Clean up go out only on a second press, word for word. The half second starts again when a drawing finds the buttons in another place, as in the middle of a motion, and Allow shows as off until it is over. After it one press answers, though the page was drawn on the way.

## The page

**C27.** The page is one document whose policy names its own script and style, and in Chrome it makes no markup from a string and runs no other script.

**C28.** The page takes no message but its app's, keeps hostile text as text, and draws each hidden character.

**C29.** A link opens only on a press, through the app, and only to an `https` address with no userinfo, port or IP host.

**C105.** In Claude Desktop's Browser pane a press on a link has the service open its own copy of it in the default browser, only when the page's newest snapshot of that lead holds it as an `https` link, or the message that the page names, a member's or one of the lead's own chat, holds it as a link; every other address is refused, and the page then shows it as text. The page says when it opened one, as Windows keeps the browser behind the app.

**C30.** A client that cannot show the panel, a member and a stranger get no panel, and a lead sees and steers its own members alone.

**C31.** A browser page lists the live leads, each Claude Code chat that leads included (C194), then the other open Claude Code chats (C201), and then the recent Codex and Antigravity ones (C222). It shows each by its session title, with its app, its folder and when it was last active (brigade-service C202). It refuses a call for any chat that is not a live lead, but for **Make lead** (C203), and a press there is done as the owner for the chosen lead's members alone. It writes to a member as an app's panel does, and the record, the log and the lead's copy name the browser (GRIM-566). The page in the Browser pane and the one popped out of it do so side by side.

**C106.** Each chat has its own page in a browser beside the others', with its own lead and its own token. Those in the default browser are on one kept port, no more than 4 at once beside the page of a kept sign-in, so a press there still gets a connection. A page past those, and each in the Browser pane, is on a free port of its own. A page opens, signs in and is answered while every connection to another port is held; pages on one port share its 32. A chat that opens again ends its own pages alone. Signing out ends one page, and on the kept port also the sign-in that its browser keeps, with the page of that sign-in. A page whose window closed counts as open for 30 seconds more, and goes on when it comes back. The seats and the ports go with the last.

**C267.** A page in a browser waits 30 seconds for the answer to its sign-in. Then one that a link opened says that it has ended and how to go on, unless its tab still has an earlier sign-in. It does not send its code again, as a code works once. One with a kept sign-in asks again by itself, and goes on with at most a press of **Use it here**.

**C268.** At **Sign out** a page in a browser shows **Signing out** alone for up to 30 seconds, and starts no call. The request itself has no limit, so one that comes late still counts. Once the service confirms it, also later, the page has ended and the sign-in that its browser kept is gone. When the browser has kept another one since, the page goes on with that. Else the page says that it was not confirmed and what ends the sign-in. One that a link opened says so where it has ended. One with a kept sign-in signs in again and goes on, and says so, also on a lead and where it is open in another window, until the service refuses that sign-in or the page is loaded again.

**C190.** A browser may keep a sign-in for the page on the kept port. While one is kept, the port stands for as long as the service runs, after a restart too, and the key signs a page in beside those that links opened, ending none. The same key has one page at a time: a second window waits for **Use it here**, also when the first is hidden. A tab that a link opened never signs in by that key once it has ended. `brigade-keys.json` holds no key.

**C191.** The kept ports of Incantation's page, of Brigade's and of the pop-out are never one number, and no other page that grimoire serves listens on one of them.

**C192.** The page that a kept sign-in opened shows the list of leads and other open chats (C201) and asks nothing of a lead until one is picked there, also when there is only one and when it is loaded again before the pick. A made-up code in the address shows no lead. A press, Enter included, counts from half a second after such a page loads, shows or gets the focus, also with a made-up code in its address, and at once when the press itself brings the focus, unless it is a double click's second.

**C193.** On the kept port, once the browser says that it can install the page, **Install Brigade** stands beside **Sign out** on the list of leads. A page on a lead has neither. The installed app then keeps its sign-in, or shows **Keep the app signed in** there and on a lead, with why when a sign-in could not be kept. The app says when it looks for leads, how a lead comes, that it is open in another window, that the service does not answer and that it is signed out, each with what to do. When the service answers again it goes on by itself. When the service did not confirm a **Sign out**, the page says so and keeps the sign-in, and a page of a link goes on saying so once it has ended.

**C194.** A Claude Code chat that leads and never typed `/brigade` is on the list of every page and joined phone (GRIM-859). It leaves the list when its mod's reads stop. Opened there, its mod takes a seat by itself, and the chat then goes by the rules of any lead with a seat. Once no page has asked for that lead for 30 seconds, no seat is asked for. Until it has a seat, a press for the mod is refused and changes nothing.

**C201.** The page of a browser and of a joined phone lists each open Claude Code chat that does not lead, by its title, folder and activity, under the leads, whose rows also say how many sessions each has (GRIM-859). A member, the oracle and a chat whose mod can't take the press are not on it. The home folder reads "home", and no path is there. Codex and Antigravity chats that never used Brigade stand in a part of their own (C222).

**C230.** How many things wait on the owner stands beside **Sessions**, in one column and in two, beside the arrow that goes back from a narrow page's chat, and in the title of the browser's tab, as in `(3) Brigade`. With none waiting there is no number.

**C202.** With no lead and another open chat the page shows the list. With recent chats alone (C222) it says that no lead is open, with those chats behind their closed line (C237). With one lead it opens that lead, but for a page that a kept sign-in opened (C192). **Change** is always there and leads to the list. A chat that comes to lead while the list is read opens nothing by itself.

**C203.** One press on **Make lead** runs `/head-chef` in that chat once, and in no other, however many presses and pages there were, and also while voice is on. A chat at work runs it once it is idle, and the row says so until then. The chat then moves up to the leads.

**C204.** A press that no chat takes in 10 seconds is withdrawn, and a mod that asks later runs nothing. A command that was stopped or made no lead shows as failed. Each such row says what to do next and has its button back.

**C205.** **Make lead** on a chat that is not on the list is refused with a next step and starts nothing, and so does a file of asks left from before. No model has the call.

**C206.** A chat that loaded head-chef but whose report has not come in 30 seconds, and one whose mod was loaded again and lost the command, each end with a next step and the button on the row.

**C207.** A **Make lead** from a phone shows in the chat as the guest's. Removing the phone, or turning the room off, withdraws one that no chat has taken, unless the computer pressed for that chat too.

**C208.** The service's log notes each **Make lead** that asked a chat, and each start of a new head chef that opened a window, gave a command or asked an app to open, by the act, and as a guest's when it was one, and a failure by its code alone. It has no name, title, folder or path.

**C209.** Where Claude Code skips the plugin's hook on the skill, as under a managed security default, the mod's own command still makes the chat a lead, once, by the check of whose copy loaded. A `/head-chef` typed while the command is queued is neither missed nor counted twice. A command that another plugin answered with text in Claude Code's place makes no lead there. This was not measured on such an account, and no test covers a `/head-chef` typed there, since the test kit can't answer as Claude Code does.

**C210.** With Claude Code picked, **Start** in the form **Start a new head chef** opens one window that runs `claude` in the picked folder, with a session id of the service's, the project's unapproved tool servers off, Remote Control on, and the name "head chef" for the session and for Remote Control, and nothing more but, in a test copy, that copy as its plugin. No text from the page is on a command line. The window has no member's variable, and closing it ends the session ([ADR 0105](../../adr/0105-a-new-head-chef-is-an-ordinary-session-in-a-window.md)).

**C211.** Once the new chat's mod asks, it is told once to run `/head-chef`, with the person's line as the arguments. No other chat is told.

**C212.** For Claude Code the form offers only folders that Claude Code trusts, of those that an open chat uses or that a Brigade member used in the last 30 days, by a name, with the folders above it as far as two need them to read apart, and a key that is good on that page alone. A key that was not offered to that page, or whose folder is trusted no longer, is refused, and the page shows the new list. No answer to a page holds a path, but for the command of C214 and two folders that differ only at the top, whose names are the whole path.

**C213.** While a window of Claude Code is on its way, a second such start from any page is refused, so two presses open one window. After that a press opens another.

**C214.** When no window opens in 20 seconds, the answer to the press at the computer has the command to paste, good once and for 10 minutes. No snapshot has it. A phone gets a refusal in its place, and its ticket is dropped at once.

**C215.** Every page and joined phone whose list shows says how the newest window stands: open, not leading after 2 minutes, closed before it led, or leading, with **Open**. A page that saw it open says so when the service started again before it led. Each but the first has its next step or its button, and the word goes 10 minutes after the last change.

**C216.** The new head chef goes on when the service ends. No record names it. The service's files hold its id only in the bell, while the chat is asked, and on macOS the window's own file holds the ticket until that is claimed or dropped.

**C217.** A start of Claude Code from a phone shows in the new chat as the guest's, with a line and with none. Removing the phone, or turning the room off, withdraws a ticket or an ask that nothing has taken. A window that is open stays.

**C218.** With no Claude Code, one that is too old, or no grimoire in it, the form says which while Claude Code is picked, with the next step, and has no **Start**. A `claude` below the home folder is found. One inside the picked folder is refused at the press. The version is asked once for each opening of the form, and once more at the press.

**C219.** A ticket that was used, dropped or is over 10 minutes old starts nothing. A head chef's ticket never opens a member, nor a member's a head chef.

**C220.** A project's tool server that the person has not approved stays off in the new window, also one that the project's own settings approve, and one that came between the press and a command pasted later. A `.mcp.json` that can't be read opens no window.

**C221.** Before the press for Claude Code the form says, on a phone too, that a window opens on the computer, that closing it ends the head chef, that the conversation goes to claude.ai, and that any device signed in to the account can read it and type to it.

**C222.** With no lead chosen, the page of a browser and of a joined phone lists the Codex and Antigravity chats used in the last 24 hours, by title, app, folder's name and last activity, the newest first and at most 10 of each app (GRIM-863). Codex's are of the 50 it names first, and Antigravity's are those that the hook told the running service of (brigade-service C203). None needs to have called Brigade. The part says that it shows recent chats, not open ones, how to lead from one, and when an Antigravity chat shows.

**C237.** On the list of leads, **Start a new head chef** stands right under the leads, and before the other open chats. The recent chats (C222) are one closed line with how many there are, and what is said about them is behind it too. When Codex's chats could not be read, a message under the line says so, whether the line is closed or open.

**C238.** The list of leads, and every page that stands in place of a lead, fills a screen up to 640 px wide and is 640 px wide in the middle of a wider one. Its sentences are at most `60ch` wide. Its foot has **Remote**, **Install Brigade** and **Sign out** under a line, and they start where the text starts. No test holds it.

**C239.** With no lead and no other open chat the page says what a lead is. In a browser and on a joined phone **Start a new head chef** is the solid button under it, and why a chat may be missing is behind the closed line `A chat of yours is missing here?`. In an app the page says how that chat comes to lead.

**C240.** A lead with no session yet has an example of what to write in its chat. While it has none, **Waiting on you** is drawn only when something is in it, a ticked to-do and what came of a request included, or when the roster is damaged.

**C241.** The form **Start a new head chef** offers Claude Code, which is picked at first, Codex and Antigravity, in a browser and on a joined phone alike. On Linux, which has no Codex app, it leaves Codex out, and a press for it is refused and opens nothing. A window of Claude Code that is on its way holds off neither app, nor an app a window; the page that pressed holds its App field still until the press is answered.

**C242.** **Open in Codex** opens one link of the Codex app: a new chat in the picked folder, with `$grimoire:head-chef ` in its box and not sent, and with no folder when the form had none to offer. A folder's name with a space, a comma, `&`, `%`, `#` or letters beyond ASCII arrives whole.

**C243.** **Open in Antigravity** opens one link of the Antigravity app: a new chat with `/grimoire:head-chef ` in its box and not sent, and with no folder.

**C244.** No text from a page is in either link. A press for Codex or Antigravity that carries a line is refused and opens nothing.

**C245.** An app with no grimoire installed says so once it is picked, with the next step, and has no button. A press for it is refused and opens nothing. The others can still be started, which holds for Claude Code too. It is read from the disk, so a plugin that is turned off in the app counts as installed.

**C246.** Codex gets the folders of C212, and a page gets no folder's name while no app that takes one can start. A folder's key that was not offered to that page, or whose folder Claude Code trusts no longer, opens nothing, and the page shows the new list.

**C247.** With Codex or Antigravity picked, the form says before the press, on a phone too, that the chat opens on the computer that runs Brigade, that the app should be open first, and that nothing starts until someone presses Send there. For Codex it also says that text not yet sent may be replaced, and for Antigravity to check the project. After the press that page alone says what to do next and what to check when nothing opened, and for Antigravity to delete a line that stands twice.

**C248.** The link of C243 is the only one into Antigravity's desktop app in the code ([ADR 0073](../../adr/0073-grimoire-reaches-antigravity-only-through-agy.md)).

**C249.** A press for Codex or Antigravity leaves its act in the log, and that it was a guest's, and a failure its code, with no folder, link or line. Its answer has no path and no link. No app and no model is offered the call.

**C250.** On a page in a browser and on a joined phone, **Chat** in the lead's bar opens the lead's own chat, with what people and the lead wrote in it (GRIM-869). It shows for a Claude Code lead, and for a Codex or an Antigravity chat as C263 says. The panel beside a lead's own chat does not have it. Which rows of the chat reach the page is brigade-service C206 to C210, for Codex C212 to C217, and for Antigravity C218 to C221.

**C251.** The service reads that chat for a lead that is live at that call, and for no other. No app's tool list holds the call, and an app's call of it is refused with and without the mark of a page.

**C252.** The lead's messages stand at the left and have their Markdown read, with the site's name after each link. The owner's stand in the bubble at the right, and a joined person's or a phone speaker's there under their name. What Brigade itself brought is one dim line. The head says `idle`, `working` or `waits for an answer`. There is no **Stop**.

**C253.** The page asks for what is new 2.5 seconds after the last answer, only while the chat is open and the page is in view. What the owner rewound in the chat goes from the page too, in Antigravity once the next message is sent there (brigade-service C220).

**C254.** The chat opens with its newest 30 messages, and **Show older** brings 30 more over them. The message that was at the top stays where it was. A stretch of the record with no message in it is read past without another press.

**C255.** When the record can't be read, or its new rows are of no kind that the service knows, the page says `The conversation can't be read now. Look in Claude Code.` **Show older** stays. It keeps what it showed, and the line goes with the next good answer.

**C256.** Below 900 px the lead's chat takes the page, and the way back is that of a member's chat. From 900 px it is the right-hand column, and a press on another session's row puts that member's chat in its place. The browser's Back and Forward go through it as through a member's chat.

**C257.** The box under the lead's chat sends what is typed there, several lines too, as one message into that chat as the owner's words, between turns or into the turn that runs, and a joined person's under the line that names them, where each line of theirs that reads as a heading of Brigade's own gets `> ` before it and a tag that the page would leave out is broken. A tab goes as four spaces, and other control characters are left out. The box is shut while the message goes out, and empty once the app took it. A draft stays while the page shows another lead.

**C258.** A message that was not taken stays in the box, with why: the chat did not answer in 5 seconds, its seat is not ready, its grimoire is older, the message is too long, the app refused it, or the owner's starts with a slash, which Claude Code refuses from a mod (2.1.358). With no answer in 15 seconds the page says to look above before it is sent again.

**C259.** The mod answers a message within a second, also when it waits for a step to end, so a second one sent meanwhile goes in after it. It refuses a text with nothing in it, or with a control character other than the line break.

**C260.** A message that was taken stands under the conversation, as on its way, until the conversation has it: `goes in when its step ends` while the lead works, and `goes in after the lead has its answer` while it waits, where a line over the box says the same. One that is not there after the lead was idle for a minute, after ten minutes with no state known, is marked as not seen. What was written to a lead that is gone, a draft too, stands in the open lead's chat with the name of the one it was for, as not sent or as one that may not have arrived; a lead that comes back has it in its own again. **Put it back in the box** puts it before what is typed there, and **Forget it** drops it. The page keeps this in its memory alone.

**C261.** Where the page has the lead's own chat, what it says of a line for the lead (C129, C178) points to **Chat**, and **Chat** puts a line that was not taken in the box in place of a copy.

**C262.** No app's tool list holds the call that sends it, an app's call of it is refused with and without the mark of a page, and the service logs no word of a message.

**C263.** A Codex or an Antigravity chat has **Chat** once it has a roster, a member or a decision log of its own (GRIM-869). The service checks that at each read and each message. One that only used a code tool, or whose log has only what people pressed, as a level, is refused.

**C264.** What a person writes to a Codex lead goes in by way of the Brigade panel beside that chat, as the line of C129 does: with the code that the panel's sentence names, the owner's as the owner's words, and a joined person's under the line that names them. When no panel takes it in 5 seconds it is withdrawn and never goes in late. One that a panel took and gave no answer for is given up after 25 seconds, and the page says to look above and in Codex.

**C265.** For a Codex lead the page names Codex where it says where to look. It shows no state, as Codex gives none. A message that was taken reads `goes in once the lead has finished its turn`, since Codex holds it over its box until then and a person can take it away there. After ten minutes the page says that it may still wait there. When no panel took it, the text stays in the box, with what to open and that the panel's sentence comes first.

**C266.** What a person writes to an Antigravity lead goes in by way of the Brigade panel beside that chat, within the times of C264 (GRIM-869). Antigravity has no code: the owner's words stand there as they were typed, and a joined person's under the line that names them. The page names Antigravity where it says where to look. It shows no state, as the record gives none. A message that was taken reads `on its way`, and after ten minutes `Not seen in the lead's chat`. Until the service knows where the chat's record is, the page says `The conversation shows after the lead's next answer.`, also below a message that was sent meanwhile.

**C223.** A chat that leads, a member's, live or ended, a helper agent's, the oracle's, and one not used for 24 hours are not among the recent ones. One that comes to lead moves to the leads. A Codex lead whose app shows no panel, as in a terminal, is not among the page's leads and so stays among the recent ones. A Codex chat that Codex names no more leaves at the next read.

**C224.** A recent Antigravity chat goes by the first line that the service heard of it, and a later one does not change that. A line that starts with `[brigade]` is never its title.

**C225.** A read of Codex's chats starts only when a page with no lead chosen asks, at most once a minute, and one at a time however many pages and phones ask. After one that failed the next waits 5 minutes. No answer to a page waits for a read. Codex's rows go 2 minutes after the last page asked.

**C226.** A Codex that is missing, too old, slow or answers nonsense takes no Antigravity row away. When it is not installed the page says nothing of it. When a read failed the page says so with the next step, and has none of its rows until a read succeeds.

**C227.** No row of a recent chat has a button, and **Make lead** for its id is refused. No path or preview of one reaches a page, and of its id only as much as tells two alike rows apart. No title or folder of one is in the log or a file, and no tool of any app answers with them.

**C228.** A read of Codex's chats sends Codex only `initialize`, `initialized` and `thread/list`. It ends its program and all that this started: after its answer, after a failure, after 15 seconds, and before the service ends. On Windows, when Codex's program ends by itself during a read, what it started keeps running.

**C195.** Chrome and Edge find nothing that keeps Brigade from being installed as an app of its own, beside Incantation's. With the service down, the app's address shows a page that says so, and the real page once the service answers.

**C196.** A page on a free port, the Browser pane's included, has no manifest and no worker, and can keep no sign-in: it is told what to do instead. `/brigade browser sign-out`, which needs no seat and also works over Claude's Remote Control, ends every kept sign-in and every page on the kept port, and no other page.

**C200.** The **Remote** popup shows each state of the way in over Tailscale in its own words, with its next step, a state it doesn't know included, and an open one goes on by itself when the state changes. Once that way is chosen, the home link is behind one line, **Someone here without Tailscale?**, and while the Tailscale link is open **Stop using Tailscale** is under **About this room**.

**C108.** At most 8 pages and waiting links are open. A ninth is never refused: it ends the signed-in page used longest ago, and a link that waits only when no signed-in page is left.

**C109.** When a Claude Code chat's session id changes while its seat lasts, its page goes with it, and its next open ends that page and any the new id had.

**C111.** Two pages on one lead each hold their call. A press on one acts once and is drawn by the other, and of an Allow and a Deny together the first counts. The same tick of a to-do from both counts once.

**C112.** The pop-out opens a page in the default browser beside the one it was pressed on, which stays. It ends any other page of its chat, so the one popped out before, unless a browser keeps its sign-in, and none of another chat's, two presses at once open one, and it opens nothing when the page it was pressed on has ended before. With 8 open, the page it was pressed on is never the one that ends.

**C32.** The panel opens a Codex member's chat without ever being told the chat's id.

**C33.** A damaged file is told of in its own tab, and the rest still draws.

## Cards and reads

**C34.** A member with no roster card has a card while it lives and for a day after it ended by itself.

**C36.** The roster file is capped at 256 KiB of written UTF-8, and its strict check holds every rule the mod's read does.

**C38.** A transcript over 4 MiB is not read, and a name on two rows is reported as shared with neither transcript read.

**C39.** The mod asks the engine for no usage breakdown, and the writer names no cost or limits of its own.

## The shared view

**C40.** The shared view file imports nothing, and the page gets the same rules as Node.

**C41.** The Sessions groups have fixed titles in a fixed order, and the levels fixed names.

## The lead's queue

**C42.** In Antigravity the page sends each queue entry with `ui/message`; the entry leaves only on the page's taken, a refused or silent one goes again, and after three failed tries it goes to the pull.

**C43.** In Codex the page shows the owner its sentence and delivers nothing until the owner says it was sent; each entry then carries the sentence's code, and a newer chat of the same lead takes the queue.

**C44.** With no page for over a minute the pull takes over, and wake notes come through the same queue, never refused and not counted toward the 20.

**C45.** In Claude Code the mod puts entries in as one prompt between turns, not in the owner's role, and on the next tool result while the lead works, never on a call that carries `engine` or that a page open in the chat made, and acknowledges each.

**C46.** The mod's own notes go through the same relay, and with voice on a heard line and a Brigade entry both reach the chat, one after the other.

**C47.** The start prompt names the lead by its Brigade id, with the record's name as a JSON string, and no session title; the mod asks the service for the id at each start, and with none the start is refused.

## Dismissing and movement

**C48.** A failed row's sign dismisses it on one press, telling nobody, and **Undo** brings it back for 8 seconds.

**C49.** In Working and idle, **Select** boxes the idle and failed rows alone, `Choose the failed` ticks every failed row, and **Dismiss N** hides those chosen.

**C50.** A working sign's trace moves, and only where the system does not ask for less movement; no other sign moves.

## Quiet traffic

**C51.** A wake of the relay's opens with its fixed first line, and its row draws as one dim Brigade line on every surface, in the expanded view too; the owner's prompt, another plugin's and a heard line keep theirs. The line names what woke the lead in a few words, who wrote, who stopped or a note's first line, and none of a member's own text.

**C52.** The lead's turn start and end tell the service whether routine messages may ride.

**C53.** A pull request note that names only target branches that moved, none in conflict, is routine: it wakes no idle lead until 15 minutes pass, and goes with the next prompt that wakes it. In Claude Code, a pull request note that still waits once GitHub is known to say that a pull request it names merged or closed never goes out, and what it said of the others is told later; a pull request whose state can't be read just then keeps it, whatever its card says (GRIM-750).

**C67.** A message through the service from a session's launch folder is a report from the card whose one row ran there, and the relay tells the watch each entry's folder once.

## Several pull requests on a card

**C54.** A card carries up to three pull requests, each one shows in Pull requests, and the lead gets a note for each of them.

**C55.** With several pull requests on a card, Merge shows only when exactly one is not ended, and Clean up only when every one is known merged or closed.

**C56.** A card with two or more pull requests draws one chip with the state of the set, their count and a count of each review mark. The set is open while any of them is, else a draft, merged or closed, and the chip's name counts each state (GRIM-758). Its press lists each with its state and mark, and each row opens its own pull request. A card with one pull request keeps its pill, with its review mark beside the number.

**C58.** Each row in Pull requests carries its review mark: changes asked, then approved by the repository's owner, then approved, then commented, from reviews by anyone but the author whom GitHub marks as the repository's owner, a member or a collaborator; the run keeps no review text, login or branch name.

**C59.** Open and draft pull requests that stack on one another show in Pull requests as one entry, `Stack of N`, with each layer listed from the top down with its mark, each opening its own. Its sign has the state of the set, by C56's rule (GRIM-759). The gh run's base and head names link the layers and are not kept.

## The view snapshot

**C60.** No surface keeps a timer for lead data: the page, its app and browser adapters and the mod each hold one call for the snapshot at a time. The mod's other timers read its own files and what it reports of them, watch pull requests and quiet members for the lead's notes, look for a newer copy, list what waits on the owner and read the level.

**C61.** A card's word and group come from `cardLook` alone: a failed member with no roster card is "failed", under Working, in the snapshot and on the page, and the page works out no look from a raw state.

**C62.** The page keeps the snapshot fields it knows and ignores the rest; a snapshot of a shape version it does not read draws one fixed line with its next step and no lead data.

**C63.** The mod's snapshot read and its report of the lead's state go through one client, which meets a missing service, a refusal and an answer that does not parse with one fixed outcome each.

**C74.** After the Brigade service restarts, the mod's first try renews its key also while the mod polls the owner's list.

**C72.** The service tells a chat that a newer plugin copy is installed only when that copy is where Claude Code or the Claude desktop app loads it from, and says nothing for a copy of another app or an equal one.

**C73.** A page that opens draws what the lead's mod reported before it, and where the page could not show the lead, `/brigade browser` opens nothing and says why.

**C64.** The mod, for its pull request watch, puts each card in the group that the snapshot has it in, so a pull request on two cards goes under the one still at work. A status the head chef wrote since the snapshot was made holds over the snapshot's there.

**C71.** The page reads the messages of a member whose chat is open again when the snapshot says there is more to read, and not before; that holds for a member that failed and goes on.

**C75.** The page names the worktrees that ended sessions left behind in a group of Sessions that starts folded, with how many there are in all, and draws no group when there are none or the service names none. It offers no removal.

**C76.** Where the view was over its size and an input came shorter, the request or list entry has no Allow until the page has read it whole.

**C99.** The page's Decisions tab draws the log, marks and archive that the mod reported of this session, as the service's snapshot has them, and the level and goal in the snapshot are the mod's too. A report of another session, as after a clear, makes another snapshot, so nothing of the session before stays. A press is checked against the mod's own files and written there.

**C100.** A report holds the decision archive with the log, up to 192 KiB of it, its oldest entries first, and a question only with its answer. The tab says how many archived decisions are left out, and reading the ones drawn makes room for them. The lead's own `view` leaves that count out.

## A member's chat (GRIM-538, the web panel's in GRIM-540)

**C118.** A card press shows the card's details and no message. Chat on an opened card opens the member's whole conversation, oldest first, and below 900 px it takes the list's place, where All sessions or Esc goes back to the list, as does the member leaving the list. A rule marks the first message the page had not drawn before.

**C119.** From 900 px the list and the chat sit side by side, the card whose chat is open is the one selected card and has no Chat button, a row press switches the chat, and Esc puts the focus back on that row. The chat opens at its newest message, with a permission it waits on and the box in sight, and nothing scrolls sideways from 300 px. No test holds what is in sight, or that nothing scrolls sideways.

**C120.** In an app's panel and in a browser the box says `Your lead sees it too`, takes at most 20,000 characters, and lends no spelling or writing service its text. Enter sends through `panel_send_member`, Shift+Enter makes a new line, the box and Send are off while the call runs, and a refused send keeps its text with the reason under the box.

**C121.** Each of the owner's messages says its delivery and `lead saw it` or `lead has not seen it`, and the page asks again while one can still change. One whose turn broke off says that it may not have been read. What someone who joined wrote carries their name and their phone's, and is not drawn as yours. A member that has ended keeps its conversation, and the box's place says why it takes no message. A permission it waits on stands between the conversation and the box, with Allow and Deny.

## A press for the lead (GRIM-566)

**C129.** What the owner presses for the lead goes into the lead's own chat as the owner's words, on the panel in an app and in a browser: **Ask lead** on one press, Merge and Clean up on the second, and a lowered level by itself. From a browser and from the panel in Claude's app, a Claude Code lead's mod submits it, and the panel beside an Antigravity or a Codex chat takes it in; in Codex, only once the owner has sent the panel's sentence, under the code it names, which is that chat's alone. No other lead's chat gets it, nor the session that comes after a clear.

**C178.** A line for the lead (C129) that nothing takes in 5 seconds is withdrawn; one that a panel took just as it closed is given up after 25 seconds, and the page says to look in the chat. While a Claude Code lead is in the middle of a step, the page says that the line goes in when the step ends, with nothing to copy. A line that was not taken stays on the page to copy, with why; on a page with the lead's own chat, C261 holds.

**C131.** The chat on the panel, in an app and in a browser, draws a message's Markdown, the member's and the owner's: paragraphs, headings, lists, quotes, code, tables and links. A message brings no HTML, script, image or style of its own: HTML stays the letters that were typed, and an image becomes a link. A link opens only an `https` address with a named host, no user and no port, and its site stands after it unless its words are that very address; any other address is text. A wide code block or table scrolls inside itself. A message over 20,000 characters, one that takes too long to read, or one it cannot read, is drawn as it was typed. One drawing of a chat reads for a tenth of a second, and the next one reads on. No test holds that a wide part scrolls inside itself.

**C132.** On the panel, in an app and in a browser, a press on the top line of the Autonomy part closes it to one line, and opens it again. The line names the level and since when, and at Turbo says when no goal is set. The level cannot change while it is closed, and the second click of a double click sets none. A warning about the level still shows, and an open goal box keeps the part open. The focus stays on the line and the page where it was scrolled, also at a press while the part still moves. The part turns at the press, and a late or failed answer does not turn it back (GRIM-800). The service keeps the choice, for every page on the computer and every lead, and also when it starts again. On a joined phone the part starts closed, and the phone keeps its own choice.

**C232.** Below 900 px the plan usage is not drawn while the goal box is open, so the box and its buttons fit.

**C234.** No text on the page, and nothing its live region says, has the mark `NEXT:` of a refusal: the next step reads as a sentence after what failed.

**C236.** With touch, a press reaches at least 44 px around a to-do's box, a link in a to-do, a pull request's number on a card and the sign that dismisses a failed session. With a mouse the areas are as large as they look. No test holds it.

## Motion and the scroll bar (GRIM-586)

**C142.** On the panel, in an app and in a browser, each change moves for its time (DESIGN.md, X6), and nothing that left is still in the page after it, also when changes follow each other fast. A redraw with no change starts no motion. A card's row of buttons is never seen cut while the card opens or closes (GRIM-787). Where the system asks for less motion, nothing travels and nothing is cut: what enters fades in. No test holds that no button is seen cut.

**C144.** While a chat opens, gives its place to another and closes, the page is never wider than its window. The chat stands at its newest message and follows the next ones, and its line and box stand still as messages come. No test holds the page's width, or that the line and box stand still.

**C145.** The panel's scroll bar always takes its place, so nothing that opens or closes moves the panel to the side. No test holds it.

**C147.** The words, the focus and the caret in the message box stay as a message comes. When cards change places, the focus stays on a card's button, and the page stays where it was scrolled (GRIM-832). A row on its way out takes no focus and no press, and a focus in it goes to its group's heading. No test holds the page's place.

**C180.** On the panel, in an app and in a browser, every plan's usage is closed when the page loads, also where an older version kept some open (GRIM-785). One that a press opens stays open until a press closes it or the page loads again. The service keeps none of it.

**C235.** Antigravity's quota groups share one button, which shows the most used limit of any group. A press opens every group, and a press on any of them closes all.

**C174.** Under 900 px, the opened plans have 12 px on both sides and one width, whether they scroll or not, and also where a scroll bar takes no room (GRIM-720). No test holds it.

## Back and forward in a browser (GRIM-598)

**C149.** On the page in a browser, back and forward go through the chats, the tabs and the leads that the owner chose, in their order. A chat closed by its own button does not come back at the next press on back: with another chat open before it, that one does. A lead that is no longer listed, and a chat whose member is not, is skipped, and skipping never leaves the page. Presses faster than the service answers go to the same places.

**C150.** Back and forward undo and repeat no act: nothing that was sent, allowed, dismissed, marked or set changes, also when they change the lead. A fold, an opened card and a search are no places, so back does not stop at them.

**C152.** A message or a goal that was typed and not sent is there again when the owner comes back to its lead, and shows for no other lead. Once it was sent it is not kept, and while it is being sent it cannot be sent again. Leaving the page drops it.

**C153.** From the first place, back leaves the page. A page that is come back to, or loaded again, is connected and at its place.

**C154.** The panel inside the Antigravity and the Codex app writes nothing to a history. The page in Claude Desktop's Browser pane does as in the default browser.

**C155.** A session that asks to rejoin as the lead's member is under Waiting on you in an app's panel and in a browser, with the start of its request's number, its facts marked unverified, how many others ask under the name, and **Admit** and **Refuse**, which take a press as an Allow does. The model's press of either is refused, and so is one for another lead's member.

## A plugin reload

**C115.** After a plugin reload `/brigade browser` opens the panel with no word of a restart, and the mod goes on listening on the seat it had.

**C116.** A reload uses a kept key only once the connection's list shows the connection holds that key. With none there it asks or renews before the first prompt, and with another key there it contests.

**C117.** What a reload takes back is kept in the mod's session state alone, never with the transcript, and is in no answer, row or toast. A value of the wrong shape is passed over, a test copy with a `.git` at its root neither keeps nor takes it, and a load whose id is no longer the one kept asks for no key and listens on no seat.

## Pull requests with no session (GRIM-581)

**C133.** Both `set_roster` tools keep a valid `prs` of pull requests with no session. They refuse a missing or unknown field, a bad repository or number, a duplicate and a 21st entry, and the kept roster is unchanged. A call or a saved file with no `prs` works as one did before it, and an empty list is not written.

**C135.** On a roster with no cards, an entry's failed checks, conflict, approval, new review and readiness to merge are each told in a note naming its repository and number, in the mod and in the service. After three failed reads of its repository in a row, the note names the repository.

**C137.** An entry draws one row under Pull requests, whose pill opens the pull request, and changes nothing in Sessions. An entry that a card on the roster also carries gives one row and one note, under the card's name.

**C138.** An entry GitHub reports merged or closed gives no row on the page, and no watch read once it is the only one left in its repository. This holds also in the service with no page open for an entry never seen open.

**C140.** The lead's `view` lists an entry with its repository, number and state, an empty `cardTitle` and no title, a merged or closed one included.

**C141.** A Claude Code lead with entries reports them beside its roster, which a service older than this takes as before.

**C156.** On the panel's page, **Open in terminal** on a member at work asks first, and a press opens nothing before the answer. An idle member opens on one press.

**C157.** When no window opened, the row the owner pressed in shows the command to paste, for as long as its ticket is good or until a window has opened.

**C158.** A member in the owner's terminal stands in Working and idle, says so, and has **Take back**, which asks first, in place of its other acts.

**C162.** A live member that is not on the model or effort it started on, or whose start was not kept, has `check its model and effort` on its row. A member that is not live has it not.

**C163.** A card's `repo`, and the one on each of its pull requests, takes `owner/name` on github.com or `host/path` on any host, by the rule a start uses (brigade-service C75). `github.com/owner/name` is kept as `owner/name`, and a roster that passed before is unchanged. A repository on another host is named on its row with no link and no state from `gh`, and no `gh` run is ever built for it. A pull request with no session takes `owner/name` alone.

**C164.** A card that names no repository, whose member works in another one than the lead's, never takes the lead's pull request of the same number. The page links to that member's repository or to nothing and offers no Merge for it, and the mod gives the lead no note of it. This holds while the service keeps the member's record, except for a card without a `bgId` whose member a closed connection left behind, over a day after it ended. That card means the lead's own repository, as one with no member does. A pull request the card got since the snapshot is in its member's repository, and has no note while the snapshot shows no member for it. A card that names a repository keeps its link. With no snapshot at all the mod's watch reads the lead's own repository.

**C165.** A bare `/brigade` typed at the computer has the lead show the page in the chat where the app draws pages, and else opens it as `/brigade browser` does; it offers the lead's tools and gives the lead one turn to send its roster, at most once a minute, also when no page could open. Over Remote Control it opens nothing on the computer and answers with the link that joins on the page, or with the way to turn the phone room on, and offers the tools and gives the turn too. From any other origin it does nothing.

**C166.** A head-chef load opens no view, makes the session a lead, offers its tools and says in one fixed line that `set_roster` is ready and that `/brigade` opens the page, or that the tool could not be offered. After a plugin reload the reads of a lead start again with no view, and a session that never led starts none. Known gap: where the security default skips `skill.prompt`, the confirmed typed load has no test, since the test kit cannot give such a load.

**C167.** On the page, **Open in Claude** on a Claude Code lead's card names the card by its title. The service makes the link of that card's own id or Remote Control link, in one of two fixed forms and for that lead's roster alone. A card with neither, or with one that holds anything more, has no such button. The page never has the link.

**C168.** An opened card with no member shows its session's context, cache time and burn, its model, and its last report as text. The lead's own `view` has none of them and names them as left out.

**C170.** The service keeps which cards of a lead are dismissed, in memory. Every page of that lead hides the same ones, also after a reload of the page, and **Undo** and **Show N dismissed** act on every page. A finished card that worked and ended again while no page looked shows again, and so does one whose dismissal got no answer. A restart of the service shows them all again. The lead's own `view` doesn't say which cards are dismissed. A dismissed card's pull request gives the lead no note, until the card shows again, and a note that already waits for the lead when the card is dismissed never goes out.

**C172.** **Remote** on every page, on the computer, in an app and on a joined phone, opens the room's one popup. While someone can join, and at the computer before the room is turned on, it says that anyone with the link can join and do everything you can, commands on the computer included. It holds the switch, the QR code, the link that joins, with **Copy** but for an app's frame, and who joined with **Remove**. On a phone the QR code and the link are under **Share this room**, and the popup opens the voice page with **Open Voice**. Under **About this room**, on every page, are the rest of what there is to know, on a phone also where one's words go, and the presses that few need. Nothing of the room is asked before that.

**C187.** Every text field of the Brigade page on a phone has text of 16 px or more, so Safari does not zoom in when one is pressed, and every line keeps its size when the phone is on its side. Nothing stops a zoom with two fingers (GRIM-845). No test holds it.

**C188.** On a phone on its side, the message box of a chat stands over Autonomy from the start, also while the browser shows its own bars. While the box has the focus it stands alone at the foot of the page, so Autonomy does not push it out of the room that the keyboard leaves. Once the focus leaves it, it stands over Autonomy again at once (GRIM-846). No test holds it.

**C189.** On a phone, the row with **Close** in the phone room's popup on the Brigade page stays in view while the rest scrolls, and the popup does not scroll sideways at 320 px (GRIM-846). No test holds it.

**C181.** The phone room's popup stays where the reader scrolled it when a new answer comes, when a phone joins or leaves, and when the window changes its size (GRIM-788). A test holds only that placing it again keeps its height.

**C182.** While the Brigade service's phone room is on and no other host holds it, the page says at its top, with the popup closed, that the certificate of the owner's own name for the room ends soon, has ended or cannot be used, or that the last renewal of the room's certificate failed (incantation C164), with the next step and without the name, and says so no more once that is put right. It stands with a lead shown, with none and where one is picked. The lead's own view, a model's call of `panel_room` and the snapshot that a Claude Code lead's mod asks for hold no word of it.

**C183.** In a browser the page has the head chef mark as its tab icon, on this computer and on a phone, and fetches nothing from another site for it (GRIM-801). The Brigade server names the same mark in `serverInfo.icons` to an app that speaks MCP 2025-11-25, and says nothing of it in the older versions, which have no such field. Whether an app draws it was not tried.

**C173.** On a phone the page takes the join code off its address, asks nothing before the phone has joined, and sends its key with each call. When the computer refuses the key, the page forgets it and shows Join in place of the brigade, asks nothing until the phone has joined, and then goes on with no reload. When another tab of the phone has joined since, the page takes that key instead. When the room is off, it ends, says so and keeps the key. When the computer does not answer, it says so, keeps trying however long that takes, and goes on.

**C175.** The panel in the chat has one button, **Expand**, only while the app says that it can put the page beside the chat. It asks the app for that, and when the app keeps the page in the chat, the panel says so and what to press (GRIM-718). Whether the real Codex app says it was not tried.

**C177.** In a Claude Code chat whose app says that it draws pages, `open_brigade` shows the panel of the lead that the chat's own mod reported, and of no other (GRIM-767). The service takes a call of the panel's tools there only with the mark that Claude puts on a page's call. In the chat the page asks once, for the counts and the names of who waits on the owner, and says when it asked. Beside the chat it is the whole panel, fills its pane, holds one question at a time and starts them at least 5 s apart. It has no **Expand**, phone room or microphone, and puts no line of the lead's queue into the chat. No test holds that it fills its pane.

**C179.** A press on the panel beside a Claude Code chat (C177) acts as on the panel in a browser; what the mod does goes through its seat, which it takes once the panel has asked and which lasts while the panel asks and for 30 s after. With no seat such a press is refused and changes nothing.

**C176.** An opened card's buttons are icons with a short word under each, on one row from 340 px up, on every screen (GRIM-744, GRIM-758). The six that can show at once stand three and three on a page under about 340 px. On a wide card a button is at most 88 px wide. Words made larger than normal can still leave **Dismiss** alone on a second line. A press on its way shows its word there and moves no button. The accessible name has the full words, and during a press its word. Where the full words say more than the short one, they are also the tooltip. No test holds the rows and the widths, or that a press moves no button.
