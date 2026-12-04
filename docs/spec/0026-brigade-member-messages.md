# Spec: read a member's messages in Brigade, version 1

Status: Built, in 0.260.0. In force when the owner merges it.
Request: GRIM-163. It follows GRIM-158, which found that Antigravity's own app cannot show a member safely.
Tier: Standard, with the security pair on the diff, as the item asks.

<!-- toc -->

- [S1. Objective, driver and trade-offs](#s1-objective-driver-and-trade-offs)
- [S2. What the service keeps](#s2-what-the-service-keeps)
- [S3. Who sees it](#s3-who-sees-it)
- [S4. The Brigade panel](#s4-the-brigade-panel)
- [S5. The Claude Code pane](#s5-the-claude-code-pane)
- [S6. A member's text stays text](#s6-a-members-text-stays-text)
- [S7. Security and the docs](#s7-security-and-the-docs)
- [S8. Files, and the place in the row](#s8-files-and-the-place-in-the-row)
- [S9. Claims](#s9-claims)
- [S10. Left out](#s10-left-out)
- [S11. Picks for the owner to confirm](#s11-picks-for-the-owner-to-confirm)

<!-- /toc -->

## S1. Objective, driver and trade-offs

**Objective.** The owner opens a member's row in Brigade and reads what that member wrote, while it works and after it has ended. They can type nothing to it there, and its commands, edits and their output are not shown.

**Which members.** Each one whose program the service runs: Antigravity, Codex, and the agents the owner named. They reach the service in the same way, so a limit to Antigravity would be extra code. A Claude Code member is not one of them. Its messages never reach the service, and the owner opens it in its own app.

**Driver.** The owner's question, "I don't see the agy session in the desktop, I guess that's normal? can we change it?". So it must work in the pane of a Claude Desktop lead too.

**Trade-offs**

| Pull | Side taken | Why |
| --- | --- | --- |
| Functional suitability against less code: a file, or the service's memory alone | A file | The service restarts for each new version of the plugin as soon as no member lives. With memory alone, a member's messages would go just after it ended. With a file the pane needs no new call to the service either |
| One view for every surface, against what each can draw | The panel shows all that is kept, the pane the newest | The pane has no place for a long text |

## S2. What the service keeps

Today the service keeps one text a member: what the lead has not read, at most its last 20,000 characters. `read` empties it. That text, its limit and `read` stay as they are.

Beside it, the service writes the member's messages to `messages/<id>.json` in its data folder.

- **A message** has a number that counts up from 1, the time of its first piece, and its text. A new one starts where `read` puts an empty line today: after a tool call, and at a new turn. Nothing else the agent sends is in it: no thought, no tool call, no output and no permission request.
- **How much.** The last 100,000 characters. What is older goes, from the start of the oldest message on, and the file says that something went.
- **When.** At most once a second while the member writes, and at each change of its state. A write that fails is logged as any other, and the member goes on.
- **How long.** As long as its dispatch record: 30 days after the end. The same step removes both.

The dispatch record does not change. `read` does not touch the messages, and a look at them does not touch what `read` gives.

## S3. Who sees it

The owner. No tool that a lead or a member can call gives these messages. So the head-chef contract and its `SKILL.md` do not change, and the lead has a member's text by `read`, as before.

- **The panel** shows the messages of the members that it shows already, the current lead's own. Its page asks with `panel_member_messages`, a tool of the page like `panel_request_detail`, with that one's rules and no new ones. It also works in the browser, and in Codex while the owner's acts are off, because it only shows something.
- **The pane** reads the file, as it reads the records. It shows the messages of each member that has a card there.

## S4. The Brigade panel

This is one page, for the panel in the Antigravity app, in the Codex app and in the browser. A Claude Code lead gets it with `/brigade browser`.

**Where.** In an opened row, under everything that is there now. The buttons stay where they are, and no text pushes them down.

**What it looks like.** A small heading, `Messages`, then the messages, the newest first. Each has its time, such as `14:32`, and under it its whole text with its line breaks, in the panel's own body type. It uses the colours and lines that the panel has now. The panel's rule F1 allows no scrolling box inside the page, and with the newest first there is no need for one.

- The newest three show. `Show 10 older` adds ten at a press.
- While the row is open the page asks again with its poll, at most every 2.5 seconds. It names the newest message that it has, and gets that one again, because it may have grown, and those after it. A closed row asks for nothing.
- A screen reader finds the heading and each time. New messages are not read aloud by themselves, because a working member writes often.

| When | Words |
| --- | --- |
| A live member with no message | `It has written nothing yet.` |
| One that ended with none, or one from before this version | `No messages are kept of it.` |
| Older text went, under the last one | `Older text is no longer kept.` |
| The call failed and nothing is there | `The messages can't be read now. The panel keeps trying.` |

## S5. The Claude Code pane

The card of such a member gets one quiet button on a line of its own, `Messages`. A press opens the newest messages under the card, and a second press closes them. One card is open at a time.

- It shows at most the newest five messages and 6,000 characters in all, the newest first, each with its age, such as `5m`, as the pane gives every time. Of a message over 100 lines it shows the last 100. When there is more, the last line says `More is in /brigade browser.`, and on macOS and Linux, where the panel does not open in a browser, `Older messages are not shown here.`
- The mod reads the file at the press, and then with the pane's 10-second poll while it is open.
- It uses the words of S4. Where the file can't be read it says `The messages can't be read now.`

**What the pane can't show well** is a long conversation. It is a narrow column that the engine draws as a whole, with no good place to load older text. That is why it shows the newest and names the browser panel for the rest.

## S6. A member's text stays text

A member reads issues, pull requests and web pages, so a stranger can shape what it writes. That is the one attacker here. What each rule takes from them, and no other road gives:

| Rule | Without it |
| --- | --- |
| The panel draws the text through `h` and `fill`, which make text nodes alone. The pane draws it as `Text`. So an address is letters, and Markdown and HTML show as written | Markup could run or load something in a page that can press the owner's buttons, and a link could lead the owner to the stranger's page under a false name |
| The pane passes each line through `oneLine`, as it does with all other text of a session | A control sequence could act on the owner's terminal |
| No word of it goes into a button, the prompt box, a chat or a lead | It could become an instruction to a model |

The text can still be false. So can a member's report, and no rule here changes that.

**Left out, because they guard the machine against itself or give nothing:** a check of who on this computer reads the file, a limit on which lead's pane may open a card, a shorter life for a text that may hold a secret, and the red boxes for hidden characters. Those boxes are there so that an **Allow** is given for what is really asked. Nothing is allowed here, and they would mark many an emoji.

## S7. Security and the docs

`docs/security/brigade.md` and the threat model change in these places:

| Place | Now | After |
| --- | --- | --- |
| The service's data folder | What it holds today | And `messages/<id>.json`: what it holds, 100,000 characters, 30 days after the end |
| What a caller sees | A lead gets a member's text by `read` | The same, and one sentence: no tool of a model gives the kept messages |
| The panel's table of data | A permission request is the one text of a member's | One row more: the messages, in the file, and in the page's memory while the row is open |
| The dispatch-record reads of the pane | The records alone | The messages file of the opened card too |
| The panel in a browser, and the threat model's boundary for it | Eight tools, and what the page shows | Nine, and the messages |
| The threat model's open data flows | What the Antigravity and the Codex app keep or send of the page's calls is not known | The messages are in those calls too |

**What newly leaves the machine, for the owner to confirm.** Where the pane is drawn on another device through Remote Control, an opened card's messages go there. For a member that this session leads, the lead's `read` sends the text there too, as far as the lead has read it. For a member that an Antigravity, a Codex or another Claude Code lead started, this is new: its text can go to claude.ai and those devices for the first time. What the Antigravity and the Codex app keep or send of the page's calls is not known, and the messages are now in those calls. Whoever can act in the owner's browser, such as an extension, can read them in the panel there while it is signed in, those of a member that another lead left behind included, with no **Take over** first. And they are in a file, in the folder that Codex's sandbox could read in the one trial, so a Codex member that a stranger's text steers could send another member's messages to its provider.

`DESIGN.md` gets one rule, C17, for S4's look. Spec 0017 gets one sentence that points here.

## S8. Files, and the place in the row

Plugin version 0.260.0.

| File | Change |
| --- | --- |
| `brigade/service/acp.ts` | `events.text` says whether a piece starts a new message, in place of writing the empty line itself |
| `brigade/service/members.ts`, `files.ts` | The messages, their limit, and the file. `read` gets the same text as before |
| `brigade/service/panel-tools.ts`, `panel.ts` | `panel_member_messages`, in `APP_TOOLS`, `SHOWING` and `BROWSER_TOOLS` |
| `brigade/service/panel-view.ts` | One field more in `shownMember`: `hasMessages` |
| `brigade/panel/panel.js`, `panel.css`, `DESIGN.md` | The messages in an opened row |
| `brigade/messages.ts` (new) | The file's shape, its path, and what the pane shows of it. No engine import |
| `brigade/register.tsx` | The press, the read and the drawing |
| Docs and tests | S7's, and tests beside the files they test |

**The place in the row, for GRIM-159.** In each of these three places the change adds one line, the last one, and edits no line that is there:

1. `panel.js`, `card()`: the last child of the row's text column, after `noteAt(place)`. The `acts` line (the quick action, Stop, Dismiss), where an Open button would stand, is not touched.
2. `register.tsx`, `memberCard`: the last child of the inner column, under the line with the harness, the repository and the issue.
3. `register.tsx`, `card`: the last child of the outer column, under the views. The `⋯` menu, its items, and the terminal's Open and Dismiss are not touched.

The one line that both changes may edit is the `return` of `shownMember`, where each adds a field.

**For GRIM-162:** nothing is shared. The pane makes no call to the service for this.

## S9. Claims

| # | Claim | How it is checked |
| --- | --- | --- |
| 1 | `read` answers the same text as before, with the same limit and empty lines, whether or not the messages were looked at | `members.test.mjs`, `acp.test.mjs` |
| 2 | The file has the member's messages alone, in order, with a new one after a tool call and at a new turn | `acp.test.mjs`, with the fake agent |
| 3 | Over 100,000 characters the oldest text goes, and the file says so | `members.test.mjs` |
| 4 | The messages can be read after the member ended and after the service restarted, and go with the record | `members.test.mjs` |
| 5 | The page gets the messages of a member that this lead's panel shows, from the number that it names on. The browser page and a Codex page with its acts off get them too. A model's call is refused | `panel.test.mjs`, `codex.test.mjs`, `web.test.mjs` |
| 6 | An opened row shows the newest three first, adds older ones at a press, and shows a message that grew. A closed row asks for nothing | `brigade-panel.test.mjs` |
| 7 | HTML, Markdown and an address in a message are drawn as letters in the panel, also in headless Chrome, and in the pane, where a control sequence is gone too | `brigade-panel.test.mjs`, `set-roster.test.ts` |
| 8 | The pane's button opens and closes the newest messages, for a card of the roster and for a member with none, within S5's limits | `set-roster.test.ts`, and a test of `messages.ts` |
| 9 | Seen live: a real Antigravity member on a throwaway project, read in the panel and in the pane while it works and after it ended. Then the lead's `read` gives all of it | By hand, with pictures in the pull request |

Commands: `athanor run check`, `athanor run plugin-test`, and `node scripts/record-brigade-stats.mjs` on Windows. No skill changes, so there is no skill scan.

**Never:** a new tool or text for a model, a link made from a member's text, an edit to the owner's Antigravity settings or conversations.

## S10. Left out

- What the lead sent to the member. The item asks for what the member wrote.
- The names of its commands and edits.
- A search, a copy button, and Markdown drawn as Markdown.
- The messages of a Claude Code member.

## S11. Picks for the owner to confirm

1. **A file, kept as long as the record** (S2). The other way is memory alone, where a plugin update takes the messages of the members that ended.
2. **Codex members and named agents too** (S1), and not only Antigravity's.
3. **The pane shows them wherever it is drawn,** another device included, and it draws the members of every lead. So the text of a member that an Antigravity or a Codex chat leads can reach claude.ai for the first time (S7).
4. **The other three roads in S7:** the two apps' own storage, whoever can act in the owner's browser, and a Codex member's sandbox.
