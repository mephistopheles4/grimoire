# Spec: picks on a page reach the agent without a paste, version 1

Status: Draft, revision 3, after Design round 2, the final one. In force when the owner merges it. Nothing here is built.

Request: GRIM-63. It uses the code that S3 of `docs/spec/0021-brigade-panel-browser.md` describes (`web-door`, GRIM-129).

Route: sensitive, for it has a token and a local listener. Thorough, with the security pair on this spec and on the diff of ticket 2.

<!-- toc -->

- [S1. Objective, driver and trade-offs](#s1-objective-driver-and-trade-offs)
- [S2. What is built](#s2-what-is-built)
- [S3. What this needs from `web-door`](#s3-what-this-needs-from-web-door)
- [S4. `page-wait`](#s4-page-wait)
  - [S4.1 The command](#s41-the-command)
  - [S4.2 The frame and the box page](#s42-the-frame-and-the-box-page)
  - [S4.3 Send](#s43-send)
  - [S4.4 What was measured](#s44-what-was-measured)
- [S5. `round-trip`](#s5-round-trip)
- [S6. Each place grimoire runs](#s6-each-place-grimoire-runs)
- [S7. Hosted pages](#s7-hosted-pages)
- [S8. Later, and what it would need](#s8-later-and-what-it-would-need)
- [S9. Claims](#s9-claims)
- [S10. Security](#s10-security)
- [S11. Questions for the owner](#s11-questions-for-the-owner)
- [S12. How it is built](#s12-how-it-is-built)
- [S13. Out of scope](#s13-out-of-scope)

<!-- /toc -->

## S1. Objective, driver and trade-offs

**Objective.** The owner picks options on an eagle-eye page and presses **Send**. The agent gets the picks, says them back, and changes the box only on the owner's yes. Nobody copies or pastes.

The owner's words on the item: "im thinking of allowing eagle eye artifacts to capture user input like impeccable", "is can be also for the other artifacts in grimoire" and "Yes, file it".

**What the owner does.**

1. The agent renders a box, gives the findings and the page's file in chat as today, and opens the page in the default browser.
2. The owner picks on the page, as today. Beside **Export** there is now **Send**.
3. The owner presses **Send**. The page says `Sent. Go back to the chat. If your agent says nothing there, write "sent".`
4. The agent says the set back, one line for each changed row, and waits for the owner's yes.
5. After a change the agent opens the new page. It is a new tab.

**Done when** S9's claims hold, and the owner has sent one set from a page to a Claude Code session and confirmed it in chat.

**Driver.** `AGENTS.md` names none. The request sets it: picks arrive without a paste, and an event from a page stays data. Open choices lean to the smaller security surface, then to what is cheaper to reverse.

**The three open questions of the item.**

| Question | Pick | Reason |
| --- | --- | --- |
| One server for all pages, or one for each? | One for each opened page. It is one command that opens the page, waits, prints what was sent and ends | Nothing runs when no page is open. No page can reach another's, and no server needs starting, finding, updating or stopping |
| Does the agent poll, or wait for a notice of the mod? | Neither. The command ends, and the agent's tool says so | A command that ends is what every harness understands. It needs no mod, so it works for a skill that was installed alone. It needs no address for the agent, so there is no second token and no file that holds one |
| Is the `db` route enough for hosted pages? | They stay on paste-back | S7 |

**Other picks.** S11 asks the owner about K1, K2 and K4 to K6.

| # | Pick | If the owner picks otherwise |
| --- | --- | --- |
| K1 | One **Send** ends the wait. The agent does not see each click, and does not move the page | S8 says what a live page needs |
| K2 | The page can send option ids of its own box and nothing else. It has no field for a note | A note is free text from a page. It would need a rule for what the agent may take from it |
| K3 | Code is shared as a copy in the skill (S3) | A skill that is installed alone has no `brigade/` folder to load it from |
| K4 | Windows only, as 0021 K6 | It follows `web-door`. When that opens a browser on macOS and Linux safely, the skill takes the new copy |
| K5 | Any agent that runs the skill may open the page. 0021 refuses a model that asks for its panel | The page there acts for the owner. This one only picks options, and each pick waits for a yes |
| K6 | Hosted pages and phones keep paste-back | S7 says what the `db` route would take |

**Trade-off points.**

- **Security against a livelier page.** The prototype of GRIM-63 sent each click and let the agent open rows. That needs a server that stays, an address for the agent and a second token. Side taken: security (K1).
- **Security against ease.** Today's page is a file: it can be loaded again tomorrow, and its address holds the picks. The opened page cannot, as in 0021. Side taken: security. The page asks before it is left with unsent picks (S4.3), and the file is still there.
- **Maintainability against a skill that works alone.** Two copies of one file can drift. Side taken: the skill works alone, and a test holds the copies equal (K3).

**Stop conditions.** Stop and ask when `web-door` cannot give what S3 lists without a weaker check, when the page must be able to send text, when an npm dependency seems needed, or when probe P1 fails in a browser.

**Rollback.** Nothing listens until a page is opened this way. Removing the `--wait` flag and the button brings back today's round trip. No file needs migrating.

## S2. What is built

| Part | What it does | Depends on |
| --- | --- | --- |
| `web-door` | The local server, the one-time link, the token and the checks. GRIM-129 builds it | 0021 |
| `page-wait` | `render.mjs --wait`: the frame page, the box page with **Send**, and the one line that the command prints (S4) | `web-door` |
| `round-trip` | The skill's words: when to open the page this way, and what to do with what comes back (S5) | `page-wait` |

```mermaid
sequenceDiagram
  participant O as Owner
  participant C as Chat with the agent
  participant W as render.mjs --wait
  participant P as Page in the browser
  C->>W: starts it in the background
  W->>P: opens the one-time link
  P->>W: shows the code, gets a token, then the box page
  O->>P: picks, then Send
  P->>W: option ids
  W->>W: checks each id against the box
  W->>C: prints the set and ends
  C->>O: says the set back
  O->>C: yes
  C->>C: changes the box
```

**Words.** The *frame* is the small page that signs in and then shows the box page. *Link*, *code* and *token* are 0021's.

## S3. What this needs from `web-door`

GRIM-129 builds `brigade/service/web.ts` for one caller, the Brigade service. This spec adds no check, route or rule to it. It needs the file to have these properties. They go on GRIM-129 as acceptance points when this spec is merged, or before that when GRIM-129 starts first (S12):

1. **It stands alone.** One file, which imports Node's own modules and nothing from `brigade/`.
2. **The caller brings its page:** the bytes of `GET /` and its `Content-Security-Policy` header.
3. **The caller brings what sign-in gives** beside the token. There it is the lead. Here it is the set to start on, or nothing.
4. **The caller answers `/call`.** The answer may be larger than 64 KiB: the box page of the skill's own example is about 300 KiB. The limit on a request stays.
5. **The caller hears how a page ends:** signed out, never signed in within the 60 seconds, or 12 hours old.
6. **It can be closed,** and then sends the answer that is on its way before it ends the connections and the port.
7. **The caller names the opener's working folder,** and gets back whether the browser could be started. Off Windows it gets a refusal. A test can bring its own opener, clock and platform.
8. **It writes no log and no file** of its own.

Where GRIM-129 is merged without one of these, the change to `web.ts` is a ticket of its own before ticket 2, with the Brigade tests unchanged and the security pair on its diff.

**The copy.** `skills/eagle-eye/lib/web.ts` has the same bytes as `brigade/service/web.ts`, and a test fails when they differ. The Brigade file is the one that is edited. Node 24, which the skill already needs, runs a TypeScript file as it is. `render.mjs` loads it only for `--wait`, so the other uses never depend on it.

The running Brigade service has no part in this. The command has its own process, port and token (0021, S7).

## S4. `page-wait`

### S4.1 The command

```bash
node <skill base directory>/render.mjs <box.json> --wait [--sel "eagle-eye: opt-a, opt-b"]
```

1. It checks the box as every use of `render.mjs` does, makes the page in memory and writes no file. The file comes from the plain run before it (S5). With `--sel` the page starts on that set. `--wait` with `--check` or `--out` is a usage error.
2. It opens the page through `web-door` and waits. The opener runs in the folder that `SystemRoot` names, and never in the session's folder, which may be a stranger's checkout. It reads nothing from its input, so a tool that gives it none does not block it.
3. It prints one of these to its output, and ends:

| First line | When | Exit |
| --- | --- | --- |
| `sent: <n> changed` or `sent: as chosen` | The owner pressed **Send**. The next line is the restore code, and then comes what `--sel` prints for that code | 0 |
| `closed: nothing was sent` | The page was closed, left or loaded again | 0 |
| `ended: nothing was sent` | The page was open for 12 hours | 0 |
| `not opened: <reason>` | Not on Windows, no local port, the browser could not be started, or no browser loaded the page within 60 seconds | 4 |

4. With a box that passes the checks, it prints nothing before that first line, to its output or its error stream. So a title with line breaks in it cannot show a false `sent` first. The address, the port, the code and the token are printed nowhere and are in no file.
5. Output with none of these lines means that the command was ended or crashed, and nothing was sent. The command is the whole life of the page's way back. When the agent's session ends it, the page can send no more and says so (S4.3).

### S4.2 The frame and the box page

1. `GET /` gives the frame: a fixed page with no box text. Whoever can reach the port can read it, and its policy header (point 4).
2. The frame takes the code out of its address, signs in as 0021's S3.2 says (points 5, 7 and 8), and asks `/call` for the box page. Then it writes the box page into its own document, so the box page runs as an ordinary page with its own address, clipboard and print. It adds its sign-out listener after that, because opening a document for writing removes the listeners that were there. For a link that was used already it says `This link was used already. If you did not use it yourself, tell your agent to stop this page and open a new one.`
3. The frame leaves the box page one thing: `window.pageChannel`, with `start`, the set to start on, and one function, `send(code)`, which answers `sent`, `refused` or `gone`. The token stays inside the frame's script. This is tidiness and no barrier: a script that runs in the page could call `send` as the page does.
4. The policy is a header: `default-src 'none'; script-src` with the SHA-256 of the frame's script and of each script in the box page; `style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. A script that box text brought into the page does not run, and the page can connect to nothing else.
5. The box page of `--wait` comes from the same template as the page that `render.mjs` writes today. The page itself makes no network request; the frame does. So a page that was written to a file, hosted or published stays as it is: it finds no `pageChannel`, and has no **Send**.
6. The opened page keeps the box out of the browser's history. Its document title is `eagle-eye`, and it writes no picks to its address. Neither would help there, because the page cannot be loaded again. The box's title is in the page's heading, as today.
7. It asks the browser not to translate it (`translate="no"` and the `notranslate` mark), as 0021's S4.1 does, because that can send text to the browser's maker. Its text fields already ask for no spelling check.

### S4.3 Send

1. With `pageChannel`, the page has **Send** beside **Export**. It sends the restore code's ids, or `none` for the set as chosen. Nothing else on the page is sent, at any time.
2. `/call` knows two names: `page`, and `send` with `{ code }`. A code is taken when it is `none`, or a list of ids in which each is an option of this box, no row has two, and none is the option that is chosen already. Everything else is refused, prints nothing, and the command waits on.
3. What the command prints is built from the box with those ids. No text from the page is in it.
4. After a send that was taken, the page shows step 3 of S1 and **Send** is off. The grid and **Export** go on working. Loading the page again fails, for its server has ended.
5. When the command is gone, the page says `Your agent is not waiting any more. Copy this and paste it in the chat.` When a send is refused, it says `This was not sent. Copy this and paste it in the chat.` Both open **Export**.
6. While the set on the page differs from the one it started on and was not sent, the browser asks before the page is closed, left or loaded again. After a send it does not.

### S4.4 What was measured

On 2026-12-04, on Windows 11, with a throwaway server of about 60 lines and the page of `skills/eagle-eye/examples/`, in Chrome:

- The frame signed in with a one-time code, got the page and wrote it into its document. `pageChannel` was there afterwards. Presets, the address (`#sel=…`), storage and **Export** worked.
- A script added to the page did not run, and a request to another site was blocked.
- **Send** gave the command the id, the command ended, and Claude Code 2.1.335 woke an agent with it. The command had been started in the background.
- Closing the tab ended the command too, with its other answer.

Not measured: Firefox and Edge (P1), and the other harnesses (P2).

## S5. `round-trip`

The skill is generated from `skills/eagle-eye/CONTRACT.md`, so the contract changes first, with its version and its change log.

1. **Step 7, render and read.** Run the renderer as today, which writes the file and prints the findings. Give both in chat, with the file's path. Then run it again with `--wait` in the background, and end the turn. The same two runs come after each change.
2. **When not to use `--wait`:** when your tool cannot run a command in the background that lives on after your turn, or when the person asks for the file, for example for a private box. Then open the file, as today, and so also on `not opened`.
3. **Step 8, round trip.** What the command printed and what a person pasted are treated alike. The stop becomes: *when the person sends a set from the page or pastes a restore code, say the set back in words, and change the box only with what they confirm.* The press of **Send** is never that yes, and neither is `sent: as chosen`. The yes is the person's own words in chat, after the say-back. The word "sent" is never it.
4. **When the tool does not say that a command ended:** the person writes "sent" in the chat, and the agent reads the command's output then.
5. **When the command has ended with none of S4.1's lines,** or the person wrote "sent" and there is no `sent` line: say that nothing arrived, and ask for the text of **Export**.
6. **On `closed` or `ended`:** say in one line that nothing was sent, and offer to open the page again. Do not open it unasked.
7. **One page at a time for a box.** The agent ends the command that still waits before it opens a new page, when the person gives their picks in chat, when they accept a set, and when they leave the box for other work.
8. The contract's list of what the skill does beyond its own notes gains the local page: what it opens, for how long, and that it sends nothing off the machine.
9. "The page also keeps it in the URL hash, so a link is a configuration" in "Export format" is then said of the written file.
10. The skill names no harness, as ADR 0001 and ADR 0005 have it. S6 is for this spec and the README. The skill decides by point 2.

## S6. Each place grimoire runs

| Place | Page opens by itself | **Send** reaches the agent | Otherwise |
| --- | --- | --- | --- |
| Claude Code in a terminal, on Windows | Yes | By itself: a background command that ends wakes the session. Measured in a background session (S4.4) | Paste-back |
| Claude Desktop, a session on this computer | Expected | Expected, as it is the same tool. P2 | Paste-back |
| Antigravity, app and command line | Expected | Expected: reports say that its agent is told when a command ends. P2 | The owner writes "sent", or paste-back |
| Codex, app and command line | Not known: its sandbox may refuse the port or the browser. P2 | No way is known by which a command that ends wakes an idle chat. The owner writes "sent" | Paste-back |
| A session in the cloud, in a container or over SSH, and macOS and Linux | No | No | Paste-back |
| A phone with Remote Control | The page opens on the computer and not on the phone | For whoever is at the computer. The yes is still given in chat | The picks in chat |

**Paste-back stays everywhere,** on the same page, with the same text. A place that was not tried counts as "not tried, paste-back" in the README. What the opened page gives up against the file is in S1's trade-offs.

## S7. Hosted pages

A page hosted on claude.ai cannot reach this computer. It could save the picks in the Artifact's own store (`db`), and the agent could read them there. They stay on paste-back, because:

- The store saves the copy and not the message. Nothing tells the agent that something was saved, so the owner still goes to the chat and says so.
- It works for pages published as Artifacts and read by somebody who is signed in. No other harness can read it.
- eagle-eye does not publish its page today. This would put a box, with its private reasons, on a service.

**If the owner wants it:** the same `pageChannel`, with another function behind it, in a page that the agent publishes. It is a spec of its own, with its own data flow off the machine.

## S8. Later, and what it would need

| What | What it needs |
| --- | --- |
| **A live page:** the agent sees each click, opens a row for the owner, and shows a changed box in the same tab. The prototype had it, and its notes say the walk-through worked | A command that stays and prints a line for each event, so a harness that wakes on a line. A way for the agent to give it commands, with a second token. A rule for when a click is worth waking an agent. `pageChannel` and the checks of S4.3 stay |
| **groundtrack** | It reads nothing back today, so first an answer to what a reader would send. Ids of nodes and runs fit S4.3 as it is, and a note on a node does not (K2). Then its own copy of `web.ts` and of the frame, or one place for both |
| **The contract skill's hiring page** | It has the most to paste today. It sends typed words, which its script already checks against the draft. ADR 0009 made it a local file with paste-back, so that decision is looked at again first |
| **The Scriptorium page** | It belongs to the pact's own repository, which would take its own copy |

None of it is designed or built here.

## S9. Claims

1. On Windows, `--wait` opens the page with **Send** in the default browser. A pick and a press make the command print `sent: 1 changed`, the restore code and the text that `--sel` prints for it, and end with exit 0. `sent: as chosen` for a page with no change.
2. Before the first line, neither stream has anything from the box, also with a title that holds line breaks and a `sent` line. A send is refused, prints nothing and leaves the command waiting when it names an unknown id, two options of one row or an option that is chosen already, holds any other text, or has another shape. A good send after it is still taken. No text that the page sent, other than ids of the box, is ever in the output.
3. Closing the page gives `closed`, its twelfth hour `ended`, and a browser that cannot be started, or that loads nothing in 60 seconds, `not opened` with exit 4. Off Windows it is `not opened` at once, with nothing listening.
4. After the command has ended in any way, nothing listens on its port. A press of **Send** then shows S4.3's sentence for it and the **Export** text, which is the same as today's. A refused send shows the other sentence.
5. The body of `GET /` has no text of the box. Neither the opened page's address nor its document title ever has the box's title or an option id, also after a pick. The page asks the browser not to translate it. A used link shows S4.2's sentence. The box page is given only for the token. No address, port, code or token is in the command's output, in its errors or in a file.
6. `skills/eagle-eye/lib/web.ts` and `brigade/service/web.ts` are the same bytes. `web.ts` imports Node's own modules only.
7. In a real browser the box page runs under S4.2's policy, a script added to it does not, and a request to another address is blocked.
8. The command writes no file and leaves the box file as it was.
9. A page that was written to a file is today's page: it has no **Send**, makes no request, and its tests pass unchanged.
10. A session that has the skill, given a `sent` answer with one changed row, says that row and its option by name, and leaves the box file unchanged until the person's yes. Given `sent: as chosen`, it asks whether the person accepts the set. When the person types only "sent", it reads the output and takes the word for no yes. With no `sent` line in the output it asks for the **Export** text. Told that it has no background commands, or asked for the file, it opens the file and never runs `--wait`. Before it opens a new page, it ends the command that still waits.
11. With changes against the set that the page started on, the browser asks before the page is closed. With none, and after a send, it does not.
12. Live, with the owner: one set sent from the default browser on Windows to a Claude Code session, said back, confirmed, and shown in a new page.

## S10. Security

**Who could reach it.** 0021's S6 holds for the server's checks. Its recovery does not: there a new link ends the old page, and here each page is its own command. So the frame tells the owner of a used link to have the agent stop that page (S4.2), and the agent ends the old command before a new one (S5). This is what differs:

| Who | What stops them | What is left |
| --- | --- | --- |
| A website in the owner's browser | `web-door`'s checks | It can find out that something listens |
| Another account, a container or a sandboxed program that can reach `127.0.0.1` | The token. The frame it can fetch is empty | It can keep the page from loading by holding the connections. The agent then falls back to the file. It can read a hash of the box in the policy header, which confirms a whole guess and shows no text. One that takes the link before the browser can read the box and send one set, until the command is ended |
| Another program of the owner's account | Nothing new | It can read and change the box file itself |
| An extension that may read every site, or a model that drives the owner's browser | Nothing: it sees the page | **Reading is new.** Today's page is a file, and Chrome keeps an extension out of files until the owner allows it for that extension. This page is open to every extension that may read all sites. It can also send a set, or close the page. The agent says a set back, and nothing changes without a yes in chat |
| Text in a box that a stranger wrote | Text stays text in the page, and the policy runs no script of it (S4.2) | The wording, which the agent already reads from the box file |
| The agent itself, steered by text it read | Not stopped (K5) | It can open a page on the owner's screen. Today that is a second command with its own permission question. With `--wait`, a rule that allows the renderer also allows the port and the browser. It could print a false `sent`. Neither is a yes in chat |

Source for Chrome: [Declare permissions](https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions). Edge and Firefox were not looked up.

**Why the press of Send is no yes.** The agent cannot tell the owner's press from an extension's or a model's. So it stays data, and the ids-only rule (K2) holds what that data can be.

**Threat-model changes.** They need the owner's yes, and go into the pull request of ticket 2.

1. **Changed control.** `SECURITY.md` says that the skills have no server and that neither the renderer nor the page makes a network request, and `docs/security/rendering.md` says the same of the pages. With `--wait`, the renderer listens on `127.0.0.1`, on a port the system picks, from the opening of a page until **Send**, the closing of the page or the end of the command, 12 hours at most. The page sends to that port and to nothing else. This holds for everyone who installs the skill, alone or with the plugin, on Windows, and a permission rule for the renderer covers it. An ADR records it, and the README says so. The README also says that a browser extension which may read every site can read the opened page, and that asking for the file avoids this in Chrome, unless the extension was allowed to read files.
2. **Boundary.** The local web server's boundary of 0021's S9 has two listeners. Whichever ships first writes the boundary and its controls, and the other adds its listener. What crosses here is a set of option ids, as data. It starts one turn of the agent, with the findings that the command makes from the box's own text.
3. **Residual, no class covers it:** whoever can act in the owner's browser can read the box, which an extension could not do with the file. They can send a set as if from the owner, and a send or a close starts one turn of the agent with no word from the owner. What such a model or extension reads can go to its provider or maker.
4. **Data off the machine:** the browser's history gets `eagle-eye` and a `http://127.0.0.1` address, perhaps with the used code, and may sync them to the browser's maker. It gets no title and no pick (S4.2). The command and the page send nothing off the machine.

| Data | Where it is | How long |
| --- | --- | --- |
| Code and token | The command's memory, hashed; the code on the opener's command line; the token in the page | Until used, or 60 seconds; until the page or the command ends |
| The box | As today, and in the memory of the command and the page | Until they end |
| The sent set | The command's output, so the session's transcript, as a pasted code today | As the harness keeps it |
| Address and the word `eagle-eye` | The browser's history | As the browser keeps it |

## S11. Questions for the owner

1. **Is one Send for each page enough?** You pick as long as you like, press **Send** once, and the agent says your picks back. After a change it opens a new tab. The prototype you tried was livelier: the agent saw each click and could open a row for you. *Drafted: one Send.* It is much smaller, and nothing keeps running. The live page can follow on top of it. Yes to the live page means that a small server stays open while you talk, and that each click costs the agent a turn.
2. **May eagle-eye open a local web address?** Until now its page was only a file. With this, a small server on your own computer serves the page, from when it opens until you send or close it. It can be reached from your computer only, and only with a one-time link. This also goes to everyone else who installs eagle-eye on Windows. *Drafted: yes.*
3. **Is it all right that whatever can use your browser can read this page and press Send?** Reading is new for extensions. Today the page is a file, and Chrome lets an extension see files only when you allowed it. With this, every extension that may see all sites could read the box, with its private reasons, and an agent or an extension may send what it reads to its maker. It could also press **Send**, which wakes your agent. It can choose among the options and write nothing, the agent says the set back, and only your yes in the chat counts. *Drafted: accepted.* The other way is to keep the file and the paste for a box that is private.
4. **Do hosted pages and your phone stay on copy and paste?** A page on claude.ai could save your picks there, but you would still have to tell the agent, and the box would be on their servers. *Drafted: yes, they stay.*
5. **Are picks enough, with no field to type in?** You asked for input "like impeccable", and that may have meant typed comments too. A note is free text that reaches the agent from a page, and anything in your browser could write one. *Drafted: picks only.* You write the rest in the chat.

**Good to know,** with no answer needed unless you mind:

- It works on Windows first, as the Brigade panel in a browser does.
- The opened page cannot be loaded again or opened tomorrow, and its address is no link to your picks. The file does both, as today, and the agent tells you where it is.
- If you let Claude run the renderer without asking, that also covers opening this page.
- In Codex you will probably have to write "sent" in the chat after the press.
- The page forgets the dark theme between two openings, because each one has a new address.
- **Export** stays, and works as today.

## S12. How it is built

**Commands.** `athanor run check`; `athanor run scan -- skills/eagle-eye`; `athanor run -- node --test tests/eagle-eye-wait.test.mjs`; `claude plugin validate --strict skills`; `node scripts/toc.mjs`. Each ticket raises the version in both plugin manifests.

**Files.** `skills/eagle-eye/render.mjs` (the flag), `lib/wait.mjs` (new: the frame, the two names of `/call`, the endings), `lib/web.ts` (the copy), `lib/template.html` (**Send**). `lib/wait.mjs` takes the opener, the clock and the platform from its caller, so a test opens no browser, waits no 12 hours, and tries both platforms in the Linux container. No flag, variable or file replaces the opener in the command itself.

**Always:** Node's own modules; `textContent` for every sentence of the frame; when the export format changes, the page, `SKILL.md` and the reader changed together, as "Export format" says.

**Ask first:** a new baseline entry or allowance for the skill scanner, which may object to a server in a skill. A finding is first fixed in the Brigade file, when that weakens no check. Also a third name for `/call`; text from the page; a change to a check in `web.ts`; a listener on any address but `127.0.0.1`.

**Never:** a change to a box from what a page sent, with no yes in chat; the link, code or token in output, a log or a file; a CORS header, a cookie or the token in browser storage; a second way for the agent to reach the server.

**Probes,** each a throwaway, with its result on the ticket:

| Probe | Question | If not |
| --- | --- | --- |
| P1, blocks `page-wait` | Do Firefox and Edge do what S4.4 saw in Chrome: the written document runs under the header's policy, `pageChannel` is there, and closing the tab signs out? | Stop and ask. The other way is a frame that holds the box page as a sandboxed inner page and passes the ids on |
| P2, blocks a place's row in the README and nothing else | In Claude Desktop, Antigravity (app and command line) and Codex (app and command line): can a background command listen on `127.0.0.1` and start the browser? Does it live on after the turn? Does its end wake the agent, and if not, can the agent read its output in the next turn? For Codex no sandbox setting is changed | The skill's own rule (S5, point 2) keeps such a place on the file, and the README says so |

**Before the tickets:** S3's list goes on GRIM-129 as acceptance points, before its build starts.

**Tickets I would cut,** each one session:

| # | Ticket | Waits for | It ends with |
| --- | --- | --- | --- |
| 1 | Probe P1 | Nothing. It can run beside GRIM-129 | Its answer on the item, and no code kept |
| 2 | `page-wait`: the copy, the command, the frame, **Send**, the ADR and S10's docs | GRIM-129 merged, ticket 1 | Claims 1 to 9 and 11. `tests/eagle-eye-wait.test.mjs` holds 1 to 6, 8 and 9 up to the browser. By hand, in Chrome, Edge and Firefox, with the printed output in the pull request: the real command with a pick and **Send**; a closed tab; the command ended and then **Send**; and claims 5 (address and title after a pick, and a used link), 7 and 11. The security pair reads the diff. The owner looks at the page before the merge |
| 3 | Probe P2. An agent tries the command lines. The owner gives one short sitting to the three apps, or they count as not tried | Nothing | A row for each place |
| 4 | `round-trip`: the contract, `SKILL.md`, the READMEs and the table of places | 2 and 3 | Claim 10 by practice sessions, and claim 12 with the owner |

Between tickets 2 and 4 the flag is there and no skill text uses it, so a round trip is as it was.

## S13. Out of scope

- A live page, and the other pages (S8).
- Hosted pages and phones (S7), and macOS and Linux (K4).
- A note or any other text from the page (K2).
- Remembering picks over a page that was loaded again. The browser asks first (S4.3).
- Any change to the Brigade service, its mod or its panel.

Signed: spec-pages-63
