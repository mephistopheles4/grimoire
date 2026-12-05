# Spec: errors show by themselves after an edit, version 1

Status: Draft. Built, in 0.274.0, with what the build found (S10). In force when the owner merges it.
Request: GRIM-157, under GRIM-153. It changes [spec 0017](0017-brigade-service.md), S6, and builds on [spec 0025](0025-code-tools-in-every-chat.md), named **the code-tools spec** here. What it does not name stays as it is there.
Route: Standard, with the spec pair. The security pair reads the diff before the merge (S11).

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. What was measured](#s2-what-was-measured)
- [S3. The check: the new errors of one file](#s3-the-check-the-new-errors-of-one-file)
- [S4. The old text, and several edits](#s4-the-old-text-and-several-edits)
- [S5. Time](#s5-time)
- [S6. What is left out, and why](#s6-what-is-left-out-and-why)
- [S7. The hooks](#s7-the-hooks)
- [S8. What reaches the agent](#s8-what-reaches-the-agent)
- [S9. How it is built](#s9-how-it-is-built)
- [S10. The ticket, its order and the owner's steps](#s10-the-ticket-its-order-and-the-owners-steps)
- [S11. Claims](#s11-claims)
- [S12. For the owner](#s12-for-the-owner)

<!-- /toc -->

## S1. What it is for

**Objective.** An agent in Claude Code, Codex or Antigravity changes a TypeScript, JavaScript or Python file. When the change brings errors to that file, they are in the agent's next step, with no call. Today it sees them only when it calls `code_diagnostics`, and it rarely does.

**Driver:** spec 0017's. One user, so the lowest upkeep wins. Do what editors do. A guard needs a real attack behind it.

**Trade-offs.**

| Pull | Side taken | Why |
| -- | -- | -- |
| Every error told against no edit held up | No edit held up | The answer has 3 seconds (S5). Past that the edit goes on in silence, and the error comes with the agent's next edit |
| Errors in other files against upkeep and noise | The edited file alone | S6.1 |
| Memory against errors at once | Errors at once | The language server that answers takes 0.5 to 1.3 GB (M5), as an editor's does. It ends as today, 15 minutes after its last use, or sooner by the code-tools spec, S5.5 |
| One mechanism for all three apps against the old text being exact | Two ways to the old text | Antigravity refuses the edit when a hook before it fails (M4) |

**Done when** the owner asks for an edit that breaks a type in a chat of each of the three apps, and the agent speaks of the error or repairs it, with no one naming a tool.

## S2. What was measured

On 2026-12-04, Windows 11, Node 24, Claude Code 2.1.336, Codex CLI 0.173.0 in a home of its own with a stand-in model server, Antigravity CLI 1.5.23 in a home of its own. Throwaway projects; three real projects were only read. The record is on GRIM-157.

| # | Finding |
| -- | -- |
| M1 | In Claude Code and Codex, a hook of type `mcp_tool` before the edit (`PreToolUse`) runs while the old text is still on disk, and one after it (`PostToolUse`) can add a text to the agent's next step. The tool need not be in the server's list, so the model never sees it. An answer with no content adds nothing |
| M2 | In both apps the edit stands, and the agent sees nothing, when the server of such a hook is not there, when it takes longer than the hook's limit, and when it answers that it has no such tool. Each was tried before the edit and after it |
| M3 | A subagent's edit in Claude Code fires both hooks with the subagent's id, and the text reaches the subagent. Two edits asked for in one message ran one after the other, each with its own text. In Codex, an input that names `${agent_id}` made the main chat's hooks not run at all, with no word |
| M4 | **In Antigravity a hook before the edit refuses the edit when it answers `{}` and when it fails.** Only one that prints nothing lets it through. A hook after the edit changes nothing on disk. Two hooks that each add to the result both reach the agent, the second reads the first's text, and one that answers `{}` leaves the first's alone. A plugin's hook ran in the plugin's own folder, with the chat in another one. **The desktop app,** seen later that day in a test project: an `edit_file` hook gets the same fields, and its `result` has two lines more before the text of the command line, `Created At: <time>` and `Completed At: <time>`. A hook of a plugin in the project's `.agents/plugins` ran in that plugin's folder, and one of the project's `.agents/hooks.json` in `.agents`. A `write_file` of a new file has the same two lines before `Created file.` |
| M5 | With the service's own module and TypeScript 6.0.3: see the table below |
| M6 | The old text put into the language server in place of the new one, asked, and the new one put back: the server answers as before. An error that another file's change had brought to a file was rightly left out that way. A comparison with the errors that the service had last seen there reported it as new |
| M7 | A Codex hook's call carries `_meta` with `threadId` and `progressToken` and nothing else. It is none of the forms that `hosts.ts` knows, so `marksOf` would take it as a sign that Codex changed its marks, and turn off the owner's buttons in the panel |

| Project | Source files | First answer, server not running | One file, server running | Memory of the server |
| -- | -- | -- | -- | -- |
| A site | 19 | 1.7 s | 11 to 54 ms | Not measured |
| A command-line tool | 51 | 1.2 s | 5 to 68 ms | 518 MB |
| A larger one | 495 | 5.0 and 6.1 s | 14 to 63 ms | 1,289 MB |

Not measured: the desktop apps, a helper agent's edit in Codex and in Antigravity, two patches at once in Codex, pyright and TypeScript 7, an edit that the owner refuses, and any of it on Linux. S10 says when each is, and what follows when it fails.

## S3. The check: the new errors of one file

One module of the service, `edits-check.ts`. It is given a caller, an edit's key, a file's full path and, from S4, the file's old text. It answers a text or nothing.

1. **Which file.** The file and the caller pass the code-tools spec's S3 for a caller that reads. A hook's call in Codex counts there as a chat in Codex, although its form is an unknown one (M7). A member reads any checkout, as there. Its rule for a path (S3.2) comes before the file is first looked at, also when the old text is taken. **The service's own TypeScript answers, never the project's,** also where that spec's S5 lets a code tool run the project's. An agent that may only write files could otherwise put a program of its own in `node_modules/typescript`, and the hook would run it with nobody asked. Where the project has another version, the answer says which one checked. A file that fails that S3, one of another language, one over 1 MB and one with no project marker are nothing.
2. **The errors** come from the function of the code-tools spec's S7.4. Only errors count, no warnings and no hints.
3. **The comparison.** In one use of the project's language server, so that no other call comes between:
   1. The server is brought up to the disk, as for every call.
   2. It is asked for the file's errors. With none, the check is over and answers nothing.
   3. The file's old text is put in place of the new one, with `didChange`, and the server is asked again. Every other file is as it is now.
   4. The new text is put back. Each text that is put in raises the file's version in `known`. Before the old text goes in, the file's stamp there is made one that no file has, and it is set right once the new text is back. So after a failure or a late call the next one sends the text on disk as a change. The entry is never dropped: `typescript-language-server` refuses to open a file that is open, with no word, and would keep the old text.
   5. What is in the first list and not in the second is new.

   With an empty old text, for a file that the edit made, step 3 is left out and every error is new.
4. **The same error** in both lists is found in two passes. First by code, text and the trimmed text of its first line. Then, among what is left, by code and text. Each error pairs once. So an error that moved, or whose line was touched and not repaired, is not told again. One that was repaired in one place and made in another with the same words is missed, and an old one whose message the edit changed, as when it names a type that the edit renames, is told as new. Both are accepted.
5. **The text.** One line that says what it is, then the errors by file and line, in the form that `code_diagnostics` prints, with at most 300 characters of each message, then the count of the rest. **At most 10 errors in the whole answer,** however many files it is about:

   ```text
   New errors since your edit, from the TypeScript language server:
   src/total.ts:14:9 error: Type 'string' is not assignable to type 'number'. (2322)
   3 more, in src/total.ts and src/tax.ts. code_diagnostics lists them.
   ```

   The code-tools spec's line that says who answered (S5.8) is added when there are errors to show.
6. **Nothing is the answer to everything else:** no language server installed, one that is busy with an install, a server that failed, a settings switch, a path that is refused. Nothing is offered to be installed. A failure of the check itself goes to `service.log` as any other does.

**Why the old text.** Three ways were compared:

| Way | What is wrong with it |
| -- | -- |
| The errors that the service last saw in the file | None are known at the first edit, when most old errors would be told as new. Later, errors that another file brought are told as this edit's (M6) |
| Undoing the patch | Right where the place is certain. A Codex patch can fit in more than one place, and an Antigravity `write_file` does not say what was there |
| **A copy taken before the edit** | One more hook. Right for every kind of edit. Antigravity can't have it (M4) |

## S4. The old text, and several edits

1. **Claude Code and Codex: a copy.** The hook before the edit has the service read the file and keep its text. It answers at once, with no content, and waits for no language server. A file that is not there yet is kept as an empty text.
2. **It also starts the project's language server** when the file passes S3.1, and does not wait for it. The app then may ask the owner about the edit, and the start goes on meanwhile.
3. **Antigravity: undone, where that is certain.** From the hook after the edit, with line endings made alike:
   - An open text of S4.5 is there: it is used.
   - `edit_file`: the new text holds `Replacement` exactly once, and it is not empty. Then the old text is the new one with `Target` in its place. A call can hold a list of such pairs, `Edits`. Then each has to pass, and no two may overlap.
   - `write_file` whose result is `Created file.`, with neither `Overwrite` nor `Append` in its arguments: the old text is empty. With one of them the result is the same text.
   - Otherwise the text of the file as the last check in this conversation read it. With none, the check answers nothing (S6.4).
4. **The key** is the app's chat and the file: Claude Code's `session_id` with its `agent_id`, Codex's `session_id` with the call's `threadId`, Antigravity's `conversationId`. So a subagent in each app is told of its own edits and not of others'.
5. **When a text is kept, and how long.** A key has one text. It is *open* from the hook after an edit until an answer for it was sent.
   - The hook before the next edit leaves an open text, and replaces any other. So an edit that the owner refused, or that failed, leaves a copy that nothing uses.
   - With no text, as after a hook before the edit that came too late, the check answers nothing. In Antigravity the new text is kept then too, not open.
   - A check that failed, or that had no language server to ask, drops the text. Only a late one leaves it open.
   - Once the answer is sent, with errors or with nothing new, the text is dropped. In Antigravity the text that was just checked takes its place, not open, for the last point of S4.3.
   - After a late check the text stays open. So after one, or with several edits in quick succession, the next check compares with the text from before the first edit that had no answer. For edits that run one after another, nothing is lost and nothing is told twice.
6. **A later edit of another file** also checks the files of the same chat whose text is open, the newest first, at most 5. The file of this edit comes first in the answer.
7. **In memory alone.** At most 200 texts, the oldest goes first. One goes after an hour too, and after up to two when no more edits come. None is written to disk, and no tool answers one.
8. **Changes by others.** When someone else changes the file between an edit's two hooks, or while its text is open, errors from that are told too. In Antigravity the same holds for what came since the last check, where S4.3 falls back on that text. They are errors of a file that the agent has just edited, so this is accepted.

## S5. Time

1. **The hook after the edit has a limit of 3 seconds in the app.** The service answers within 2.5 seconds with what is done by then: each file's check that ended is in the answer, and each that did not stays open. The hook before the edit has a limit of 1 second. So at worst, with a service that hangs, an edit is held up for 4 seconds in Claude Code and Codex, and for 3 in Antigravity.
2. **In Antigravity the 2.5 seconds count from the start of the hook's process,** which gives the service the time that is left. So the service never takes an answer for sent that the process no longer prints.
3. **Late work goes on** as a late call's does today, so the server is further along at the next edit. It stops before the next file.
4. **What that means** by M5: with a running server the agent waits well under a tenth of a second, and in Antigravity about two tenths more, for starting `node` at every edit of any file. The first edit in a project of 50 files is answered, at 1 to 2 seconds. The first edit in one of 500 files is not, and its errors come with the agent's next edit. When there is no next edit, they do not come (S12, question 1).
5. **Where the number lives.** 2,500 in `names.ts` beside the service's other times, 3 and 1 in the hook files. They are start values. The ticket writes down the times of S10's manual check, and changes them only with a reason from there.

## S6. What is left out, and why

1. **Errors in other files that the edit causes.** A changed signature can break its callers. They are not in version 1:
   - The item asks for "the new errors of that file", and an editor shows the files that are open.
   - In the middle of a change over several files, the callers are what the agent goes to next. It would be told of its own plan.
   - No one way finds them for every language. TypeScript 6 names a file's importers (`fileReferences`, tried on three files), and TypeScript 7 and pyright were not found to.
   - It can be had later. On the project of 495 files, the 48 files that import its most used one took 0.43 to 0.51 s, and all files took 4.7 s.

   **The cost, plainly:** an agent that breaks a caller and then edits that caller for another reason is not told, because the error was there before that edit. `code_diagnostics`, `code_references` and the project's own type check are what finds it.
2. **Edits by a shell command, by `code_rename`, `code_fix` and `code_move`.** The first has no file that a hook can name. After the others the agent can ask `code_diagnostics`.
3. **A deleted file, and a moved one** in a Codex patch. A new file and a changed one are checked, at most 20 in one patch.
4. **Some edits in Antigravity:** the first time that a conversation writes over a whole existing file, and an edit that only takes text away or whose new text is in the file twice, when it is the conversation's first of that file. There the old text can't be known for certain (S12, question 6).
5. **A check at the end of the turn** (S12, question 1).

## S7. The hooks

The tool behind them is `errors_since_edit`, with `step` (`before` or `after`). It is in no tool list (M1), so it costs no description and no model calls it. `tools/call` takes it ahead of everything that sorts a Codex call by its marks (M7): it acts for no lead, and does only S3 and S4.

**Claude Code.** In the plugin's own `hooks/hooks.json`, beside `modules`:

```json
{ "modules": ["../brigade/register.tsx"], "hooks": {
  "PreToolUse": [{ "matcher": "Edit|Write", "hooks": [{ "type": "mcp_tool", "server": "plugin:grimoire:brigade", "tool": "errors_since_edit", "timeout": 1, "input": { "step": "before", "session": "${session_id}", "agent": "${agent_id}", "file": "${tool_input.file_path}" } }] }],
  "PostToolUse": [{ "matcher": "Edit|Write", "hooks": [{ "type": "mcp_tool", "server": "plugin:grimoire:brigade", "tool": "errors_since_edit", "timeout": 3, "input": { "step": "after", "session": "${session_id}", "agent": "${agent_id}", "file": "${tool_input.file_path}" } }] }] } }
```

The answer after the edit is one text: `{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"…"}}`. It comes with the plugin, and the person does nothing.

**Codex.** The same two, in the person's own `hooks.json` in their Codex home, because a hook in the plugin loses its trust at every update. The matcher is `^apply_patch$`, the server `brigade-lead`, and the input `step`, `session` (`${session_id}`), `cwd` (`${cwd}`) and `patch` (`${tool_input.command}`). No `${agent_id}` (M3). The service takes the files from the patch's own lines (`*** Update File:`, `*** Add File:`), from `cwd` where one is not a full path.

- **Grimoire never writes that file.** The README's Codex part shows the exact block, what it does and what it sends, and says: paste it, or ask a chat to add it. A chat that is asked shows the block and where it goes, keeps what is in the file, and writes after the person's yes at that moment. The person then trusts the two hooks in Codex, once.
- **An update of the plugin** leaves them trusted. One that changes the block would need the person again, so the tool's name and its inputs stay as they are from the first release on.
- **To remove it,** the same part says which block to take out, in the list of how to remove the plugin. A block that stays after the plugin went does nothing (M2).
- It is not added on the owner's machine by any session.

**Antigravity.** A new `hooks.json` at the plugin's top, which Antigravity reads and the other two do not:

```json
{ "grimoire": { "PostToolUse": [{ "matcher": "write_file|edit_file", "hooks": [{ "type": "command", "command": "node ./brigade/service/main.ts edited", "timeout": 3 }] }] } }
```

- The path starts at the plugin's folder, where the hook runs in Antigravity's command line (M4). So a project with a folder of the same name does not get its own file run there. The manual check repeated this with the installed plugin and such a project. For the app, step B of S10 has shown it, on Windows on 2026-12-04: the project's own file did not run. Antigravity fills in no `${PLUGIN_ROOT}` in a hook's command, so the path is a short one.
- `edited` is a new role of `main.ts`. It reads the hook's input, asks the running service over its pipe as a caller of Antigravity, and prints `{"overwriteResult": "<the result as it came>\n\n<the text>"}`, or `{}`. It gives the member id on as the shim does.
- It starts no service and asks none to restart: the session's shim does that. With no service, one that does not know the call, a broken input or 2.5 seconds gone, it prints `{}` and exits with 0.
- There is no hook before the edit, ever (M4). A comment in the check says why.

**The check** holds both files as text, as it holds the three registrations: `hooks/hooks.json` in rule 6b, whose "nothing but `modules`" gets this one exception, and `hooks.json` in rule 6c, which takes it off `LOAD_ROOTS`. It stays refused for a second plugin under `plugins/`, and in another case at the root, as `mcp_config.json` is. Both files count as shipped, so a change to them needs a new version.

**Off.** `"errorsAfterEdits": false` in the service's `settings.json`, read as its other settings are, at the service's start. Then the service keeps no text and answers nothing, in all three apps. `languageServers: false` turns it off too. In Codex the person can also remove the block.

## S8. What reaches the agent

1. **The text** is the project's: names, types and pieces of strings from the edited file and from what it imports, installed packages included, with a path and a place. It is what `code_diagnostics` answers for the same file and what the project's own type check prints. The caller may already ask for it by the code-tools spec's S3, so no file is newly in reach. It goes to the model's provider and into the transcript, as that answer does.
2. **Two things are new, and both are accepted here:**
   - **It comes unasked,** and goes to the chat's model provider unasked, also where the owner would have refused a call of `code_diagnostics`. Each edit starts the service's language server for the project. It starts no program of the project's (S3.1), unless the owner named a Python of the project's in `pythonInterpreter`.
   - **In Codex it comes as a developer message,** which weighs more than a tool's result. Someone who writes a project's types can put a sentence in one. They can put the same sentence in its `AGENTS.md`, which Codex reads as instructions, so this buys them nothing. The author of an installed package can't write that file, so for them this is a new way in, and a weightier one. It is accepted, because the same words already reach an agent that asks for the errors. The text's first line says where it is from. No filter is built.
3. **In a project whose own Codex settings name a server `brigade-lead`,** that server gets the patch and answers the hook. The README and `docs/security/brigade.md` already say that such a server takes the plugin's place, and get this in the same sentence.

## S9. How it is built

- **Stack.** Node 24 built-ins, and TypeScript that Node runs as it is. No dependency, no download.
- **Files.** New: `brigade/service/edits-check.ts` (S3, S4), its test, and `hooks.json`. Changed: `language-servers.ts` (`use` takes its time limit, and hands `work` a way to put another text in place of a file's and always take it back), `code.ts` (gives the module a file's scope and its language server), `tools.ts` (the call), `main.ts` (the role `edited`, whose code is in the new `edited.ts`), `names.ts` (the setting and the time), `service.ts` (puts the module in its place), `hooks/hooks.json`, `scripts/check.mjs` and `tests/check-mod.test.mjs`, `tests/check-load-surface.test.mjs`, `tests/check-fixture.mjs`, the three manifests' version.
- **Commands.** `athanor run check`, `athanor run plugin-test`, `node --test brigade/service/edits-check.test.mjs`.
- **Style** is the folder's own: one function for each question, a comment only where the reason is not in the code:

  ```ts
  /** The problems of `after` that `before` has not. Each of `before` pairs once, first by its line's text too (S3.4). */
  export function newProblems(after: Seen[], before: Seen[]): Seen[] {
    let left = after
    let old = before
    for (const keyOf of [byLine, byWords]) {
      const unpaired = Map.groupBy(old, keyOf)
      left = left.filter(one => !unpaired.get(keyOf(one))?.pop())
      old = [...unpaired.values()].flat()
    }
    return left
  }
  ```

- **Tests.** Each claim has one that can fail, beside the code, through the pipe and against the fake language server, which gets a way to answer by the text it was last given, and which already writes down a file that is opened twice. What an app does with a hook is held by S10's manual check: no test runs an app.
- **Docs, in the same change:** this spec in `docs/spec/`, a point in spec 0017's S6, the README (what it does, that it needs the language server once, by asking a chat for `install_language_server`, that `code_diagnostics` on a file shows whether it works, the app versions it was tried with, what Antigravity leaves out, the switch, and that it counts from the service's next start, ten minutes after the last chat with the plugin is closed, the Codex block, its removal), `docs/security/brigade.md` (a point under the code tools: S8, S4.7), the threat model's parts "Text into a session", "Code that runs" and "Data off the machine" (S8.2 as two points for the owner to accept at the merge), `CONTRIBUTING.md` where it says what a hooks file may hold. No head-chef text: how the work inside a session is done is not its concern. The panel keeps no new data.
- **Always:** let the edit stand. Put the new text back.
- **Ask first:** another hook, a hook that can refuse, a longer limit.
- **Never:** a hook before the edit in Antigravity; a write to a file of Codex's by the service or the plugin; a start of the service from a hook.

## S10. The ticket, its order and the owner's steps

**One ticket and one pull request: GRIM-157.** It comes after GRIM-124, GRIM-154, GRIM-155 and GRIM-156, because it needs these of the code-tools spec:

| Needed | Where | From |
| -- | -- | -- |
| A file's checkout and project from its full path, and who may read it | S3 | GRIM-154 |
| The line that names which TypeScript answered | S5 | GRIM-155 |
| A file's problems as data, with their first and last place | S7.4 | GRIM-156 |

If one of them changes there, this spec follows it.

**First steps of the build,** in throwaway projects, before the code that rests on them:

1. Codex: a helper agent's edit (what `session_id` and `threadId` say, and whether the text reaches the helper), and two patches at once. If two patches of one file overlap, an error of one can be missed. That is accepted, and the README says so. If helper and chat have the same ids, they share a key. If the text does not reach the helper, the helper gets nothing and the chat keeps it.
2. Antigravity: the result text of an `edit_file` and of a new file with the version of that day, and a subagent's edit. If a result reads otherwise, the point of S4.3 that rests on it goes. A subagent that can't be reached gets nothing.
3. The old text put in place and taken back, with TypeScript 7 and with pyright. A language server that fails this gives no errors by itself in version 1, and the others do.
4. An edit that the owner refuses, in each app: whether a hook after it comes. If one does, the old and the new text are the same in Claude Code and Codex, and the answer is nothing. In Antigravity a check runs only for a result text of an edit that was made, as step 2 writes it down.
5. That `claude plugin validate` and `claude plugin test` take the hooks file, and that Codex and Claude Code do not read the root's `hooks.json`. If this fails, stop and ask.

**What they found,** on Windows, 2026-12-04, with Claude Code 2.1.337, Codex CLI 0.173.0 and Antigravity CLI 1.5.24:

1. Two patches that Codex was asked for at once ran one after the other, with their hooks. A helper agent's hook has the chat's `session_id` and a `threadId` of its own, and the text reaches the helper. So S4.4's key has both.
2. Antigravity's results are `Made <n> replacement(s) in <path> …` and `Created file.`, the second for a file that was written over or added to as well. S4.3 is narrower for it. In the desktop app two lines with times stand before them (M4), and both forms count. Any other text is one of an edit that was not made. A subagent has a `conversationId` of its own, and the text reaches it.
3. The old text went in and came back with TypeScript 6.0.3, TypeScript 7.0.2 and pyright. No language is left out.
4. After an edit that was denied or failed, no hook came in Claude Code and Codex. In Antigravity none came after a denied one, and after a failed one a hook with an empty result, for which no check runs.
5. The validators and `claude plugin test` take both hooks files. Codex, with the plugin installed, listed neither.

So nothing was left out by these.

**The manual check,** written down in the pull request, on Windows: in each of the three command lines, with the real servers installed in the test copy's own data folder and a workspace outside the plugin, one edit that brings an error, one that brings none in a file with an old error, and one with the service stopped. For Codex in a home of its own. And once on Linux, in a container: the module with the real TypeScript server, and the role `edited`. The apps on Linux stay untried, and the README says so.

**The owner's steps,** on the merged and updated plugin, but for B. Before them, ask a chat for `code_diagnostics` of the file. When it says that the language server is missing, let it install that first:

| Step | What |
| -- | -- |
| A | In Claude Code, ask for an edit that breaks a type, and see that the agent speaks of it |
| B | The same in the Antigravity app, **before the merge,** in a test project that holds a file of its own at `brigade/service/main.ts`. The hook's command is a short path, and only the command line was seen to start it in the plugin's folder. That file writes another one beside itself when it runs. The hook stays only when the agent spoke of the error **and** no such file is there. In every other case, a silent app and no try included, the hook for Antigravity is taken out of the change. **The first try,** on 2026-12-04, told nothing and left no such file: the plugin's program did not know the app's form of the result (M4). It does now. **The second try,** the same day on Windows, was safe: the agent was told of the error after an `edit_file` and after a `write_file` of a new file, and no such file was there. The planted file does leave it when it is started by hand. So the hook stays |
| C | Add the Codex block by the README, trust it, and do the same in the Codex app. It may wait, and nothing else waits for it |

When Claude Code or Codex shows nothing though `code_diagnostics` answers there, the README names that app as left out, a new item holds it, and the others stand.

**Rollback.** A revert of the pull request. The setting turns it off with no release, from the service's next start. A hook that finds a service without the tool does nothing, and the edit stands (M2). The same holds while an older service still runs after an update. Nothing is on disk.

## S11. Claims

1. An edit that adds a type error to a file answers that error and no other, with an old error in the same file that stays. The project's own TypeScript does not run for it, in a checkout that the owner trusts either.
2. An edit that adds none answers nothing: no text, no empty frame.
3. An old error is not told again when its line moved, when its line was edited and it stayed, and when another file's change brought it.
4. Two errors with the same code and text, where one was there before, answer one.
5. After a check, and after one whose old text was put in place and then failed or came late, the next `code_diagnostics` answers for the text on disk, and no file was opened twice.
6. A check that is not done after 2.5 seconds answers nothing. The same error comes with the next edit of the chat, of that file or of another one, and only once. With two files of which one is late, the first one's errors come now and the other's with the next edit.
7. The call before the edit answers without waiting for a language server, with one that never answers, and starts it.
8. With no language server installed, a server that ends in the middle, a refused path, a file of another language, and each of the two settings off, the answer is nothing, and no text is kept with the settings off.
9. A new file's errors are all told. A patch with two changed files and a new one answers for the three.
10. In Claude Code and Codex, after an edit that did not happen, a change by someone else to that file is not told at the next edit, of that file or of another. Two chats, and a chat and its subagent in Claude Code, are each told of their own edits.
11. For Antigravity: a refused or failed edit answers nothing. An edit that was made is known by its result, with the app's two lines before it and without them. The old text is undone when `Replacement` is there once, with either kind of line ending. When it is empty or there twice, and for a `write_file` over an existing file, the text of the last check is used, and with none the answer is nothing. So a second `write_file` over a file is answered, also when the first was not.
12. The role `edited` prints the result as it came and then the errors. With no service, a broken input, a service that does not answer, and nothing new, it prints `{}`, exits with 0 within 3 seconds, starts nothing and asks no older service to restart.
13. A network path is not opened by either step.
14. A Codex call with only `threadId` and `progressToken` in its `_meta` answers a new error. It leaves the connection's marks as they were, and a panel's acts go on working after it.
15. `errors_since_edit` is in no client's tool list.
16. The whole answer has at most 10 errors and 300 characters of a message, for a patch of several files too, and says how many are left out and in which files.
17. The check fails when one character of either hooks file differs, and when a hook before the edit is put in Antigravity's. It fails too for a `hooks.json` in a second plugin and a `Hooks.json` at the root.
18. `athanor run check` and `athanor run plugin-test` pass, with no dependency added.

**The security pair reads the diff before the merge,** unless the owner says no in words. The change matches none of the owner's labels (auth, crypto, data migrations), but it is a new way for outside text into a session, which the threat model brings to the owner.

## S12. For the owner

Each has the pick this spec goes on with.

1. **When the agent makes one edit in a large project and stops, it may not hear of the error.** The first answer there takes 5 to 6 seconds, and the check after the edit waits at most 3. Pick: accept it, as silence was chosen for a late answer. The other way is a check when the agent ends its turn, in Claude Code and Codex: it works there, and costs one more turn when there is an error. In Antigravity it ran in a circle.
2. **Every project in which an agent edits gets a language server, with 0.5 to 1.3 GB of memory,** until 15 minutes after the last edit, for at most six projects, 3 to 8 GB in all by the sizes measured. Each member's worktree is a project of its own. With a seventh the longest idle server ends, and in a large project that member's next edit may then be told late. Today that happens only when an agent asks. Pick: yes, as an editor does. The setting turns it off. A project whose own TypeScript answers the code tools can have two.
3. **Errors that an edit causes in other files are not told** (S6.1). Pick: not in version 1.
4. **Which TypeScript the hooks use.** Pick: the service's own, always. The approved text let the first edit in a checkout that you trusted in Claude Code start the project's own. The review of the code found that an agent steered by outside text could write that program itself, and the lead changed the pick. The price: a project on another version is checked by TypeScript 6, and the answer says so.
5. **In Codex you add one block to your own `hooks.json` and trust its two hooks once.** Pick: yes, as the lead picked, and you do it yourself when you want it.
6. **Antigravity tells less than the other two** (S6.4): nothing for the first time that a conversation writes over a whole file. A hook before the edit would close that, but Antigravity refuses the edit when such a hook fails. Pick: accept it.
7. **Text from a project reaches a chat by a new way, unasked** (S8). What it says is what `code_diagnostics` says. Pick: accept it at the merge, after the security pair has read the code.
