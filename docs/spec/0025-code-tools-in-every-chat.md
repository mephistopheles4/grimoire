# Spec: the code tools in every chat

Status: Draft, revision 4: revision 3 without the guards that stop no attacker of the threat model's In side, or one who has another road. In force when the owner merges it. Built: the four tickets of S10. Ticket 2 added M11 to M13 and S5.9, the part of S5.4 on installed packages, in S5.2 the member's agent, in S5.6 and claim 18 the try after an install, and three clauses in S11. Ticket 3 added M14 to M16, in S2 how `hover` is asked for and what need not be said, in S3.2 the paths of `navto`, in S7.4 what a problem's last place is, the last two sentences of S6.3 and S6.4, and S6.6 to S6.8. Ticket 4 added M17 to M22, in S7.1 the sentence on titles, in S7.2 the sentences on the order of edits, on line ends and on what the next call sends, in S7.2 the folders that a fix and a move leave alone, in S7.3 how a name is checked and when a move starts a language server, and two clauses in S11. GRIM-161 added S5.10, M23, M24 and claim 31, and the download in S8. GRIM-409 added the short path from a chat's folders to S3.1, and claims 32 to 34.
It changes [spec 0017](0017-brigade-service.md), S2, S3.5, S6, S8 and claims 1, 21 and 24, and [spec 0022](0022-brigade-panel-codex.md), S4.11 and S5.7. What it does not name stays as it is there.
Route: Thorough, with the security pair on this spec. It starts a project's own code, and it takes a path from any chat.

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. What was measured](#s2-what-was-measured)
- [S3. `code-scope`: which file a caller may name](#s3-code-scope-which-file-a-caller-may-name)
- [S4. `trust`: how the service learns that the owner trusts a folder](#s4-trust-how-the-service-learns-that-the-owner-trusts-a-folder)
- [S5. `typescript`: which TypeScript answers](#s5-typescript-which-typescript-answers)
- [S6. `code-look`: the tools that read](#s6-code-look-the-tools-that-read)
- [S7. `code-change`: the tools that write](#s7-code-change-the-tools-that-write)
- [S8. How it is built](#s8-how-it-is-built)
- [S9. Claims](#s9-claims)
- [S10. The tickets and the owner's steps](#s10-the-tickets-and-the-owners-steps)
- [S11. What the threat model gets](#s11-what-the-threat-model-gets)
- [S12. Not in this version](#s12-not-in-this-version)

<!-- /toc -->

## S1. What it is for

**Objective.** An agent in any chat has what a person has in a good IDE: the project's errors, go to definition, uses, callers, types, quick fixes, rename and move. It gives a file's full path and nothing else.

The owner's words: "the idea is to give agents the same tools I would have when coding in a very sofisticated ide". And: "are we sure what you described as safer isn't friction? when I add a folder to Claude I already answer a trust box".

**What is wrong today.**

- The tools work only in a session that was started inside a git worktree. A chat in the Codex app or the Antigravity app is refused.
- They run TypeScript 6 alone, whatever the project has.
- They have errors, uses and rename, and nothing else.

**Driver:** spec 0017's. One user, so the lowest upkeep wins. Do what editors do. A guard needs an attacker from the threat model's In side, and something that attacker can't get by another road.

**Trade-offs.**

| Pull | Side taken | Why |
| -- | -- | -- |
| Ease against security: which folders | Ease. Reading asks for no trust. Changing asks for the trust the owner already gave in the same app | The service's own programs run nothing of the project and stay on this machine's local disks (S3.4). No new box and no list of the service's own |
| The right errors against security: whose TypeScript | The project's own, for Claude Code alone and only where no sandbox is on (S5.2) | A chat in a sandbox could write a program into `node_modules` and have the service run it outside |
| The right errors against upkeep: one fallback or two | One, TypeScript 6, as today | It is meant to find what 7.0 finds. A second copy would be a native program that S3.4 can't hold, and one more download |
| A tool for each act against the cost of descriptions | Four new tools, not eight | Each description is in each session's context |

**Done when** the owner, in a Codex chat and in an Antigravity chat, asks for the errors and the callers of something in a project and gets them; and a Claude Code session on a TypeScript 7 project gets errors, uses and a rename from that project's own version.

## S2. What was measured

On 2026-12-04, Windows 11, Node 24.22.0, in throwaway projects of a few files. Each ticket repeats on the real code what it relies on.

| # | Finding |
| -- | -- |
| M1 | TypeScript 7.0.2 serves the protocol itself: `tsc --lsp --stdio`. It answers errors (`textDocument/diagnostic`), definition, hover, implementation, symbols by name, callers and calls, quick fixes, organize imports, and the edits for a moved file. Each fix came as a plain edit with no command. The program is `@typescript/typescript-<system>-<processor>/lib/tsc`, a file of its own |
| M2 | `typescript-language-server` 6.1.0 with TypeScript 6.0.3 answers the same, but not `textDocument/diagnostic`. Its fixes come as an edit and a command beside it. Some come with no edit until `codeAction/resolve` is asked. "Install all missing types packages" is a command with an empty edit |
| M3 | pyright 1.1.414 answers errors, definition, hover, symbols by name, callers and calls. It has no implementations and no edits for a moved file, and its answer to `initialize` says so. It offered no fix for an undefined name |
| M4 | TypeScript 7 runs `npm install types-registry@latest` by itself for a JavaScript project with dependencies. `disableAutomaticTypingAcquisition` in `initializationOptions`, which stops version 6, does not stop it. Answering `workspace/configuration` does: section `js/ts` with `tsserver.automaticTypeAcquisition.enabled: false`, or section `typescript` with `disableAutomaticTypeAcquisition: true` |
| M5 | A module that each Node process of a server loads first, through `NODE_OPTIONS`, can keep Node's file calls to local paths. It reached the language server, the `tsserver` it starts, and pyright |
| M6 | While a project's TypeScript 7 runs on Windows, its package folder can be renamed, which npm does first in an upgrade. Deleting the whole project fails until the program ends |
| M7 | Codex asks the owner before a tool that does not say it only reads (its code at 0.173.0, `requires_mcp_tool_approval`). Not one of the code tools says so today |
| M8 | Read in Codex's code at 0.173.0: a call's turn metadata holds `sandbox_mode`, one of `read-only`, `workspace-write`, `danger-full-access` and `external-sandbox`. Codex says there that the label must not be used to allow anything |
| M9 | Read in Claude Code 2.1.336: it keeps the trust box's answer in `~/.claude.json`, as `projects["<path with />"].hasTrustDialogAccepted`, for the top of the checkout. It looks no higher than that, and a worktree counts as its main checkout. |
| M10 | Read in TypeScript's code on `main`: from 7.1 a project's `contentMappers` run a command the project names, and only when `initializationOptions` has `runExternalCode: true` |
| M11 | `typescript-language-server` 6.1.0 gives the same errors, uses, definitions and renames with a project on TypeScript 5.0.4, on 5.9.3 and on 6.0.3 |
| M12 | TypeScript 7.0.2 gives the same edits as 6.0.3 for 17 renames: from an import, at a shorthand, a destructured name, an export with and without another name, a default export, an overridden and an implemented method, a private name, a quoted key, a namespace, a file with a byte-order mark and Windows line ends, a JavaScript file, a keyword as the new name. Its uses and definitions are the same too |
| M13 | TypeScript 7.0.2 watches no file by itself. A package that is installed, or a file outside the project that changes, stays as it was until the client tells of it with `workspace/didChangeWatchedFiles`. Version 6 sees both |
| M14 | Asked for a symbol's type and documentation as plain text, TypeScript 7.0.2 puts nothing between the two: `number[]): numberAdds up`. As markdown its answer is right. `typescript-language-server` 6.1.0 gives markdown whatever it is asked for, and pyright's plain text is right |
| M15 | `typescript-language-server` looks for symbols by name only in what the settings file of one open file covers. TypeScript 6.0.3's own command `navto`, given no file, looks in all that is open. Both give the range of the whole declaration, which can start at a decorator. TypeScript 7.0.2 gives the name's own range, and stops at 256 symbols without saying so. Version 6 finds a name by its start and by the start of a word in it, and version 7 by any part. Small letters find capitals in both. A capital finds small letters in version 6 and not in 7: `Start` finds no `start` there |
| M16 | At an import, TypeScript 6.0.3 and 7.0.2 know nothing that could have callers, and pyright does. An import of an overloaded function leads to a definition for each form, and each has all the calls. A call in no function is given as one of the whole file. `typescript-language-server` says that it has callers and calls only to a client that says it can use them |
| M17 | A fix's edits can name one file twice, and spell its address two ways in one answer (`c%3A` and `C:`). Several insertions can stand at one place, and only their order is right. New text ends its lines with `\n` in a file with Windows line ends too, and an editor turns them into the file's own. TypeScript 6.0.3 counts U+2028 and U+2029 as line ends, which the protocol and TypeScript 7.0.2 do not |
| M18 | Asked for the actions of kind `source` over the whole text, TypeScript 6.0.3 offers "Organize Imports", "Sort Imports", "Remove Unused Imports", "Remove all unused code", "Add all missing imports" and "Fix all fixable JS/TS issues", and 7.0.2 the first three and "Fix All". A fix with nothing to do can come with an empty edit. 7.0.2 offers fewer fixes for a problem than 6.0.3 |
| M19 | For a moved file both give the edits of the imports that name it, and of its own under its old address, also when only capital letters change. Both ask for an edit of a `tsconfig.json` that names the file. 7.0.2 says that it has such an answer only to a client that says `fileOperations.willRename` |
| M20 | After a change of capital letters alone, TypeScript 6.0.3 on Windows keeps the old name for as long as it runs, and calls each import by the new one an error (1261). A server that starts after the change does not |
| M21 | Asked what a move changes, TypeScript 7.0.2 works from the first text that it was given of a file that belongs to another settings file than the moved one, or to none. Once that file has changed, an edit lands in the middle of a line, or an import is left as it was. The first question to a new server is answered right. 6.0.3 is right each time, and so is a rename with 7.0.2. But once a file has moved, 6.0.3 no longer finds the uses of its names in such other files, so a rename leaves them out. A new server finds them |
| M22 | While `typescript-language-server` 6.1.0 checks a file that has changed, it answers with the fixes of the problems that it knew before, in place of those that it is given and whatever kind it was asked for. It waits half a second first, and the next question is answered right. It makes "Remove all unused code", "Add all missing imports" and "Fix all fixable JS/TS issues" from its own problems always, which can be old ones even then |
| M23 | A plugin of the service's own can lead TypeScript 6.0.3 to types that the project has not: a module of Node's that nothing resolves is resolved to the `index.d.ts` of an `@types/node` in another folder, and Node's globals come with it. The project's `tsconfig.json` stays as it is, `"types": []` included. On this repository all 256 errors about Node went. `tsserver` loads a plugin by its name alone, from a `node_modules` folder |
| M24 | TypeScript 7.0.2 took the types from a file that is open and not on disk, in a folder that the settings file covers, with a `/// <reference path>` to them. It also took an open `tsconfig.json` with another text than the one on disk |

**What the client said it can do** for M1 to M3, which the service's `initialize` has to say too: `workspace.configuration`, `workspace.workspaceFolders`, `workspace.workspaceEdit.documentChanges`, `workspace.fileOperations.willRename`, `textDocument.diagnostic`, `hover` with `markdown` for TypeScript and `plaintext` for Python (M14), `definition` without links, `implementation`, `callHierarchy`, and `codeAction` with `codeActionLiteralSupport` (`quickfix`, `source`), `dataSupport` and `resolveSupport` for `edit`. The servers answer `definition` and `implementation` without it, so the service does not say those two.

M1, M4, M6 and M11 to M16 were the same in a Linux container with Node 24.22.1, but for one thing: there a project can be deleted while its TypeScript 7 runs. With M17 to M22 in the code, `code_fix` and `code_move` gave the same results there as on Windows. Not measured: the rest on Linux, and any of it on macOS.

## S3. `code-scope`: which file a caller may name

1. **The path.** `file`, and `new_path` of a move, is a full path, or one from the top of the caller's own worktree. A caller has an own worktree when it is a member, or when its launch folder lies in a checkout and it is neither Codex nor Antigravity. A caller with no own worktree whose client said in `initialize` that it has MCP's `roots` capability, as Antigravity's does, may give `file` as a short path too: the service asks the client `roots/list` at that call, waits at most 2 seconds, and takes the local `file:` folders it names. The path is taken from the one folder that holds a file by it. One that starts with `..`, or that a link leads out of its folder, is refused; so is one that no folder holds, or that two hold as different files. A move's short `new_path` is taken from that same folder, or, when `file` is a full path, from the innermost folder that holds it; one that starts with `..` is refused. A client that names no folder gets the refusal below. Any other caller that gives a short path is told to give the full one. (GRIM-409)
2. **A path on this machine.** A path that is not a plain local one is refused before anything on disk is looked at: on Windows a drive letter first, elsewhere one `/`. `/` and `\` both pass on Windows, and `.` and `..` are resolved first. **The same rule holds for each path that a language server's answer names,** before the service looks at it: one that fails it counts as outside the checkout. In the code that is one check, where an answer's address becomes a path (`pathOf` in `lsp.ts`). `navto` (M15) answers with a path, which is checked before it becomes an address, because an address can spell a path that is not local as one that is.
3. **The checkout** is the nearest folder above the file's real path that has a `.git`. With none, the file is refused. A file on a network drive that has a letter is worked on by that letter. One that a link inside the project leads off this machine's local disks is refused, in words that say so. The project is, as today, the nearest folder from the file up to the checkout's top that holds a marker.
4. **The servers stay on this machine's local disks.** Each Node process of a language server, TypeScript's own child process included, first loads a module of the service's own (M5). With it a file call takes a local path alone, and any other file is not there. A real path on a network drive keeps the drive's letter there too, so that TypeScript finds a project's packages. It looks at the arguments of a call that are paths, and at no file's content. It holds for the service's copies, and for a project's own TypeScript up to 6. A project's own version 7 is a native program that it can't reach (S11).
5. **Who may read and who may change.**

   | Caller | Reads a file of | Changes a file of |
   | -- | -- | -- |
   | A member | Any checkout | Its own worktree, as today |
   | A lead in Claude Code | Any checkout | Its own worktree, as today, and a checkout that Claude Code's list trusts (S4) |
   | A lead in another client with a launch folder | Any checkout | Its own worktree, as today |
   | Any call of a Codex connection: a chat, a helper agent, a form that nobody knows | Any checkout | One that Codex's list trusts |
   | A chat in Antigravity | Any checkout | One that Antigravity's lists trust |
   | A connection with an unknown member's id, a member that has ended | Nothing, as today | Nothing |

   A helper agent of a Codex chat is refused every tool today. The code tools are what a helper needs to work on code, and the rule that keeps it from passing for its chat is about steering members. The same goes for an unknown form. They stay refused `install_language_server`, as every steering tool.
6. **Answers** give paths from the checkout's top. When that is not the caller's own worktree, the first line names the top.

## S4. `trust`: how the service learns that the owner trusts a folder

1. **Each app's own list,** for a caller in that app:

   | App | Where |
   | -- | -- |
   | Claude Code | `.claude.json` in the home folder, or in the one that `CLAUDE_CONFIG_DIR` names, an entry of `projects` with `hasTrustDialogAccepted: true`. New |
   | Codex | `config.toml` in `~/.codex`, or in the folder that `CODEX_HOME` names, as spec 0017 S4.10 reads it |
   | Antigravity | `trustedWorkspaces` and the app's projects, as spec 0017 S4.1 reads them |

   A yes in one app does not count in another. The lists do not mean the same: Antigravity's app makes some of its entries by itself. And a project that the owner works on in an app is on that app's list, so it costs no box.
2. **Exact.** An entry covers the checkout it names, and not one inside that folder or around it. Entries are compared as text with the checkout's real path, and on Windows with capitals ignored.
3. **A worktree counts as its main checkout.** Its `.git` file names a folder `<main>/.git/worktrees/<id>`. In this order: that path is a plain local one by S3.2; `<main>` is trusted by S4.2, compared as text; and only then the file `gitdir` in that folder is read, and its text must name this worktree's `.git`. An unpacked archive can carry a `.git` file that points at a trusted project. It can't write into that project, so the last step fails for it.
4. **Codex's no** for the main checkout or for the worktree itself wins over its yes for the other.
5. **What is kept.** Nothing. A file is read at the call, and one function hands back paths alone. No word of any file that this spec reads from an app, S5.2's settings included, reaches an answer, a log or a record. Those files can hold sign-in data.
6. **The refusal** says that this app's list does not name the checkout, names the checkout's top, and says how the owner adds it: open that folder in the app and answer its box. Reading goes on working. A file that can't be read names no folder.

## S5. `typescript`: which TypeScript answers

1. **What the project has.** From the project's root up to the checkout's top, the first `node_modules/typescript` whose `package.json` has that name and a version. A link there is followed, as Node does. It is read as data.
2. **The project's own runs** when all of these hold. Otherwise the service's own copy of TypeScript 6 does, as today.
   - The caller is Claude Code, a lead or a member, by the client's name in `initialize`. A member is one only when it was started as a Claude Code member: an agent that the owner named can have Claude Code inside.
   - Claude Code's list trusts the checkout (S4). An own worktree that the list does not name is not enough.
   - On macOS and Linux, no settings file of Claude Code turns its sandbox on (`sandbox.enabled: true`): `settings.json` in `~/.claude`, or in the folder that `CLAUDE_CONFIG_DIR` names, and `.claude/settings.json` and `.claude/settings.local.json` in the caller's launch folder, its worktree and its main checkout. One that is there and can't be read or parsed counts as a sandbox that is on. On Windows nothing is looked at.
   - It is version 5 or newer, with the file the service needs: `lib/tsserver.js`, or from 7 the program of M1, found as Node finds it from the package's real folder.

   Codex, Antigravity and agents the owner named never run the project's own. Codex's chats are in a sandbox as a rule, its label may not be used to allow anything (M8), and the other two say nothing of one. There a model steered by outside text could write its own program over `node_modules/typescript` inside the sandbox, ask for errors, and have it run outside with the owner's rights.
3. **How each runs.**

   | Version | Program | What it is told |
   | -- | -- | -- |
   | 6 and older | The service's own `typescript-language-server`, with `tsserver.path` naming the service's copy or the project's | As spec 0017 S6.5. The project's own may load the plugins that its settings name, as in an editor. The service's copy loads none |
   | 7 and newer, the project's own alone | The program itself, with `--lsp --stdio` and no shell | M4's two settings, and `runExternalCode: true` in `initializationOptions`, so that its content mappers work as in an editor |

   The working folder is the tools folder, as today. The environment is the service's own, with S3.4's `NODE_OPTIONS`.
4. **A server belongs to one TypeScript.** The key of spec 0017, S6.4 also holds the path of the TypeScript, its version, and the change time of its `package.json` and of its program. A new server replaces only one of the same path with another version or time. Servers of different paths live side by side, within the limit of six. The key of a version 7 also holds the change times of each `node_modules` from the project's root up to the checkout's top, of the scopes in it and of the files there whose names start with a dot, where installers keep their lists, and those of each `node_modules` that S5.9's look meets. So an install starts a new one (M13). An upgrade starts a new server too, a Codex chat never gets one that runs the project's code, and two chats that take turns do not stop each other's.
5. **A project's own version 7 ends after 2 minutes with no call,** not 15, so that the owner can delete a worktree (M6).
6. **One that does not start,** or that ends before its first answer, is not tried again until its `package.json`, its program or the packages of S5.4's folders up to the checkout's top change. A call in the middle of an install can find it half there, and after the install it is another one. The service's copy answers, and S5.8's line says why.
7. **Errors.** Version 7 is asked with `textDocument/diagnostic`, as pyright is. Version 6 and older stay with the two commands of today.
8. **The answer says who answered** when the project has another version than the one that did: `Answered by the service's TypeScript 6.0.3. The project has 7.0.2.` One that S5.6 is about adds why: `The project has 7.0.2, which did not start.`
9. **What version 7 is told.** Before each call the service looks through the whole checkout, with the folders that spec 0017's S6.4 skips left out, but not those whose names start with a dot, where tools write types. It tells a version 7 which source and `.json` files outside the project are new, changed or gone since the last call (M13). It reads their names, sizes and times alone. A folder that is a repository of its own, a submodule included, is left out: an answer that rests on a change in one can be old until that version 7 ends. With 30,000 files beside the project a call took 0.4 seconds longer.
10. **Node's types.** A project that uses Node and has no `@types/node` gets the service's, which `install_language_server` puts beside the service's TypeScript 6. An editor downloads them by itself. A plugin of the service's own (M23) leads an import of one of Node's modules to them when nothing in the project resolves it and TypeScript finds no types of Node for that file. So a project that has them keeps its own, a package with the name of a module of Node's stays what is meant, and a project whose files import no module of Node's, such as one for the browser, gets none of Node's globals. What the types of an installed package import does not count. Types of its own are an `@types/node` that TypeScript finds: a project that declares Node's modules or globals in a file of its own gets the service's beside them, and can so get errors that are not in its code. The project's files do not change. Only the service's copy gets the types. The project's own TypeScript, 7 included, finds what the project's own check does. With no types installed, by an install from before this rule, the copy answers as it did, and an answer with one of TypeScript's two errors that ask for them says what installs them.

## S6. `code-look`: the tools that read

| Tool | Input | Answers |
| -- | -- | -- |
| `code_diagnostics` | `file`, and new `fixes` (yes or no) | As today. With `fixes`, under each problem the titles that `code_fix` takes there, and at the end those for the whole file |
| `code_references` | As today | As today |
| `code_symbol` (new) | `file`, `line`, `symbol`, `occurrence`, `kind` | `definition`: where it is defined. `about`: its type and its documentation, at most 4,000 characters. `implementations`: what implements it. `callers`: who calls it, with the line of each call. `calls`: what it calls |
| `code_find` (new) | `file`, any file of the project, and `name` | The symbols whose name matches, with kind and place |

1. **One tool with a kind.** Five tools would have the same four inputs and five descriptions. `code_references` stays apart, because other text names it already.
2. **These four say to every client that they only read** (`readOnlyHint`), so that an app need not ask the owner at each look (M7).
3. **Places** are lines of the form of today's: path, line, column and the line's text, at most 200, with the count of the rest. A place outside the checkout is counted and not shown, and not opened when it fails S3.2. Before the line's text, a caller's place has `in` and the function that the call is in, or `in no function`, and a symbol that `code_find` found has its kind. A call that two definitions lead to is shown once (M16).
4. **What a server can't do** is taken from its answer to `initialize` (M3). Then the tool says: `The language server for Python has no answer for implementations.` No result is another answer: `total has no callers in the project.` At a symbol that nothing can call, such as a type, the answer for `callers` and `calls` says that the server finds no function, class or method there.
5. **Descriptions.** Each first sentence says when to use the tool, such as "Finds who calls a function, before you change it". None speaks of "your worktree" any more, since a Codex chat has none. All code tools together take at most 6,500 characters in the tool list.
6. **Callers and calls from an import.** Where the server knows nothing to call at the symbol, the service asks at the symbol's definition (M16). For a package's function, TypeScript 6 has no answer there either: the file is not open. The answer then says to ask at a call.
7. **How `code_find` matches** is the server's way: the start of a name, or of a word in it, is found with each of them, best in small letters. For TypeScript 6 and older the service asks `navto`, so that each part of the project is searched (M15). At 256 symbols from version 7 the answer says "or more".
8. **`calls` counts what is called,** once each, at the place where that is defined. `callers` counts the calls.

## S7. `code-change`: the tools that write

`code_rename` stays, and two are new. None of the three has the mark of S6.2, so an app asks the owner as for any tool that writes.

| Tool | Input | Does |
| -- | -- | -- |
| `code_fix` | `file`, `title`, and for a problem's fix its `line` and `column` | Applies the fix with exactly that title, as `code_diagnostics` listed it under the problem at that place. Without a place it is one for the whole file, such as organizing the imports |
| `code_move` | `file`, `new_path` | Moves or renames one file, and updates the imports that name it and its own |

1. **Only edits.** The service applies a fix's edit, after `codeAction/resolve` where the server has that. It never runs a fix's command (M2), and a fix with no edit is not listed. So "install types" can't start a download. A fix or a move that would also make, delete or rename another file is refused. Two fixes at one place with the same title and the same edit are one. With different edits, neither is listed. A title is shown on one line, with at most 300 characters, and `code_fix` takes it in that form. Only actions of the kind that was asked for count. For a whole file, version 6 is asked for the three that are about imports alone, and before a problem's fixes it is asked once for nothing (M22).
2. **The checks on each write** are the ones of a rename (spec 0017, S6.3): every target is opened and checked before the first is written; a plain file of the checkout, in the project; the open file is the one that was looked at, and it has no second hard link; a failed write puts the others back; nothing is written once the caller was told that the call took too long. A rename also checks that each edit replaces the old name. A fix and a move can't, so there the opened file must hold the text that the server was given: the service keeps a digest of each text it sends. A file that changed meanwhile means that nothing is changed and that the answer says to ask again. A target that the server was never given, such as a `tsconfig.json` that names the moved file or a source file past today's limits, means that nothing is changed and that the answer names it. Edits at one place go in by their order, and new text gets the line ends of its file (M17). After a write the server gets the new text with the next call, whatever the file's time says. A fix and a move are refused for a file in a folder that the project's look leaves out, seen from the checkout's top. An app can keep such a folder from its own chat, as Codex keeps `.codex`, and a fix can bring an import of the chat's own code into a script there.

   Why the open file is looked at: a chat in a sandbox that text from outside steered can run a program that puts a link in the file's place, and the service, which is in no sandbox, would write through it to a file that the sandbox keeps from that chat.
3. **A move.**
   - The new path is in the same project, in a folder that the look covers from the checkout's top down (no `node_modules`, no folder whose name starts with a dot, no folder with a `.git`), has an ending of the same language, and is not taken. A change of capital letters alone is let through. Missing folders are made, and go again when a step fails. On Windows a name that would be another file than it spells is refused, such as one with a colon or a dot at its end. A change of capital letters, by this tool or by any other, starts a new language server with the next call (M20). Each move has a server of its own, and the next call starts another (M21). So does a TypeScript file that went while another came, as in a move by another program, so that a rename after it finds the uses in files of another settings file or of none (M21, GRIM-179).
   - The real path of the file, and of the nearest folder of the new path that exists, lies in the checkout.
   - **The file is written the way a rename writes** (`openOwn` in `edits.ts`), and not moved by path, which would replace a file that lies there. In this order: the new file is opened so that it fails when one exists; the open file has to be the one at the new path, in the checkout; the text goes to the open file; the imports are written; the old file is removed. When a step fails, the imports are put back and the new file is removed. A change of capital letters alone is a plain rename. The tool does not run git.
   - Where the language's server has no such answer, as for Python, nothing is moved.
4. **The place for errors that show by themselves.** What finds a file's problems is a function of its own that gives them back as data: the first line and column, the line and column just after the last character, severity, code and text. `code_diagnostics` only prints them, and `code_fix` asks with them. This spec adds no hook, no tool and no state for "new since the edit".

## S8. How it is built

- **Stack.** Node 24 built-ins, and TypeScript that Node runs as it is. No dependency in the repository. One new download, the latest `@types/node`, with the TypeScript server (S5.10).
- **Files,** all in `brigade/service/`. New: `trust.ts` (S4; the readers of the two lists move there from `acp.ts`), `local-files.ts` (S3.4's module), `typescript.ts` (S5.1 to S5.3), `node-types.ts` (S5.10, the plugin too), `problems.ts` (S7.4), `edits.ts` (the checked write, out of `code.ts`, and S7.3), `fixes.ts` (S7.1). Changed: `code.ts`, `language-servers.ts`, `lsp.ts` (a program with its arguments and environment, and the server's own list of what it can do), `members.ts` (`worktree`), `tools.ts`, `hosts.ts` (any Codex call of a code tool), `words.ts`, `fake-language-server.mjs`.
- **Commands.** `athanor run check`, `athanor run plugin-test`, and `node --test brigade/service/code.test.mjs` for one file.
- **Style** is the folder's own: one function for each question, refusals in fixed words from `words.ts`, a comment only where the reason is not in the code:

  ```ts
  /** Whether the owner trusts this checkout in the app that asks (S4). Nothing that was read is kept. */
  export function isTrusted(checkout: string, app: App, home: string): boolean {
    const { yes, no } = LISTS[app](home)
    const folders = [checkout, mainOf(checkout, yes)].filter(folder => folder !== undefined)
    return folders.some(folder => names(yes, folder)) && !folders.some(folder => names(no, folder))
  }
  ```
- **Tests.** Each claim of S9 has one that can fail, beside the code, against the fake language server. A planted program that writes a file shows what did not run. The real servers run in a manual check that each ticket records, with their versions, on Windows and on Linux.
- **Docs, in the same change:** spec 0017's S3.5, S6, its claims 1 and 21 to 26, and S8, whose "Never: read a harness's sign-in or token file" gets its one exception in words: the trust entries of `.claude.json`, and `sandbox.enabled` of the settings files. Spec 0022's S4.11 and its claim 10. The code-tools points of `docs/security/brigade.md`, the threat model's lines (S11), `SECURITY.md` where it says what the code tools do, and `CONTRIBUTING.md` where it says how to run the real servers, with the callers for which a planted TypeScript must and must not run. No head-chef text: how the work inside a session is done is not its concern.
- **Always:** check each target before the first write; say in the answer what was not searched.
- **Ask first:** another file read from an app, another download, another language.
- **Never:** keep a trust list of the service's own, write a file of an app, run a fix's command, run a project's code for a caller that S5.2 does not name.

## S9. Claims

Scope and trust (ticket 1):

1. A Codex chat's call and an Antigravity chat's call with a full path get errors and uses, for a checkout that no list names too.
2. A rename from each of the two in a checkout that its own app's list does not name changes nothing. The words say how the owner adds it. One that only another app's list names is refused too.
3. With an entry in the caller's own app, a rename works in the checkout and in a worktree of it. An entry for a folder around it or inside it is not enough. A no of Codex for the main checkout refuses its worktree too.
4. A folder whose `.git` file points at a trusted checkout that does not name it back is not trusted.
5. The service opens local paths alone: the caller's, the one that a `.git` file names, and one that a language server's answer names, for a look and for an edit. A file that a link leads off this machine's local disks is refused in words that say so, and one on a network drive that has a letter is worked on.
6. With the module of S3.4, the Node processes of a language server open local paths alone, and those as before. The test runs a process that loads the module and then makes each kind of file call.
7. A member reads a file of any checkout, and changes one of its own worktree alone. Its calls of today answer as before.
8. A lead in Claude Code goes on reading and changing in its own worktree when no list names it.
9. A helper agent of a Codex chat and a Codex call in an unknown form get an answer from the code tools, and are refused `install_language_server` and every steering tool.
10. No text of a file read from an app is in an answer, a log or a record, and a broken one names no folder.
11. The tools that only read say so to every client, and the ones that write say it to none.

Whose TypeScript (ticket 2):

12. In a checkout that Claude Code's list trusts, Claude Code gets errors, uses and a rename from the project's own version 7, and from its own version 5 or 6.
13. With a planted TypeScript of version 6 and one of version 7 in `node_modules`, neither runs for: a Codex chat, a Codex member, an Antigravity caller, an unknown client, on macOS and Linux a Claude Code caller whose settings turn the sandbox on (in each place of S5.2, and by a broken file), and a checkout that Claude Code's list does not name, the caller's own worktree included. Each gets an answer from the service's copy.
14. A project with no TypeScript gets an answer.
15. Dropped, with the short list of variables that it was about.
16. The service's copy loads no plugin of the project, and no version starts npm for a JavaScript project with dependencies.
17. After an upgrade of the project's TypeScript the next call is answered by the new one. Calls from Claude Code, then Codex, then Claude Code on one project use two servers, and the first answers the third call.
18. A project's own version 7 ends after 2 minutes with no call. One that does not start leads to an answer from the service's copy that says so, and is tried again once it or the project's packages have changed.
19. The answer names the version that answered when the project has another.
31. With the service's copy, a file that imports a module of Node's shows no error for Node's names in a project with no `@types/node`, also with `"types": []`, and still shows a real one. A project with an `@types/node`, or a package with the name of that module, is left as it is, and one whose own files import no module of Node's gets none of Node's globals. With no types installed the answer says what installs them.
32. A chat whose client names its folders gets a short path from the one of them that holds it, also when another of them holds the same file by a link. A short path that leads out of its folder by a link, or that starts with `..` though it comes back in, is refused, and so is one that no folder holds. A caller that the service refuses is refused as before, and its client is not asked first. A client that says it can name its folders and then names none gets the refusal of today.
33. Two folders of a chat that each hold a different file by one short path get a refusal that asks for the full path.
34. Such a chat moves a file by a short `file` and a short `new_path`, and by a full `file` of one of its folders and a short `new_path`; a short `new_path` that starts with `..` is refused.

Looking (ticket 3):

20. `code_symbol` answers each of its five kinds for TypeScript 6, TypeScript 7 and, but for `implementations`, Python. For that one the answer says that Python's server has none.
21. `code_find` finds a symbol by a part of its name, and shows nothing outside the checkout.
22. The code tools take at most 6,500 characters in the tool list, and none of their texts says "your worktree".
23. What finds the problems gives them back as data, with each problem's first and last place, and `code_diagnostics` prints the same ones.

Changing (ticket 4):

24. `code_diagnostics` with `fixes` lists the titles that `code_fix` then takes, and none that has no edit.
25. `code_fix` adds a missing import by the title that was listed, takes the right one of two problems on a line by `column`, and organizes the imports of a file. A title that is not offered there changes nothing and is answered with those that are. For a Python problem with none, the answer says that Python's server offers no fix there.
26. A fix that is a command, "install types" included, is neither listed nor run: no program starts.
27. `code_move` moves a TypeScript file and changes the imports that name it and its own relative ones. For Python it moves nothing and says why.
28. A fix and a move change nothing when one target is outside the project, has a second hard link, is not the file that was looked at once it is open, no longer holds the text that the server was given, or was never given to it. A move also changes nothing when its new path is taken, has another language's ending, leads out of the checkout by a link, or lies where the project's look does not go. A file that appears at the new path meanwhile is not replaced. When a step fails, every file is as it was.
29. Dropped, with the refusal by Codex's read-only label.

All tickets:

30. `athanor run check` and `athanor run plugin-test` pass, with no dependency added.

## S10. The tickets and the owner's steps

One after another, because they change the same files. Each leaves the tools working.

| # | What | First step | Claims | Needs |
| -- | -- | -- | -- | -- |
| 1 | S3, S4, S6.2 and the wording of S6.5 for the three tools | None. S3.4 is built first | 1 to 11, 30 | A `tsconfig.json` in this repository, merged |
| 2 | S5 | The language server's current version with a project on TypeScript 5: if it fails, S5.2's floor goes up. Rename's special cases on version 7: one that fails is refused there. M1, M4 and M6 again, on Linux too | 12 to 14, 16 to 19, 30 | 1 |
| 3 | S6 but `fixes`, and S7.4 | None | 20 to 23, 30 | 2 |
| 4 | S7.1 to S7.3, and `fixes` | None | 24 to 28, 30 | 3 |

Looking and changing are two tickets, because writing files needs its own review and reading does not wait for it. The rule of S3.2 for a server's answers is in ticket 1, with its test, and ticket 3 relies on it. Tickets 1, 2 and 4 get the security pair at Test; ticket 3 does not.

**The owner's steps.** Each runs on the merged plugin, after its update, unless it says otherwise.

| Step | When | What |
| -- | -- | -- |
| C | After ticket 1 | Ask for the errors of a file in a Codex chat and in an Antigravity chat |
| D | After ticket 2 | In Claude Code, ask for errors in a project on TypeScript 7. The answer must have no line about the service's copy |
| E | After ticket 3 | In both apps, ask "who calls this function?" with no tool's name. The chat must pick the right tool |

**Rollback.** Each ticket is one pull request, and a revert brings back the tools of before. Nothing new is kept on disk.

**Stop and ask** when a first step fails in a way its cell does not cover, or when an app's file has another form than S4 says.

## S11. What the threat model gets

For the owner to accept at the merge of the ticket in brackets:

- **Reading reaches any checkout on this machine, from any chat,** one that was never opened in an app included. The text goes to that chat's model provider: for Codex OpenAI or the provider its settings name, for Antigravity Google or the provider picked there, for any other client its own; and, for a Claude Code session with Remote Control on, to claude.ai and the owner's devices. The app's own rules on what it may read are not asked, and Codex does not ask the owner before a look. The flow also goes into the threat model's "Data off the machine". (1)
- **Changing from a Codex or Antigravity chat** happens outside that app's sandbox, in any checkout its own list trusts, not only the one the chat is about, and in folders inside it that the app protects. The app's question before the call is the only ask. (1)
- **The service reads `~/.claude.json`** and Claude Code's settings files. They can hold sign-in data, and it keeps none of it. (1 and 2)
- **Staying on the local disks** goes by how a path is spelled (S3.4). (1)
- **More text from outside reaches a chat.** A project's settings and imports can lead a server to other files on this machine, and a piece of one can show in an answer. Types and documentation, of installed packages too, show with up to 4,000 characters. (1 and 3)
- **In a checkout that Claude Code's list trusts, a look from Claude Code runs the project's own TypeScript,** with the plugins and content mappers that its settings name, with the owner's rights and the service's environment. That is the environment of whichever of the owner's sessions started the service, secrets included, so one project's token can reach another project's code. The tool that looks goes on saying that it only reads (S6.2). All this holds for a branch of someone else's too, as with that branch's hooks and tests, something unpacked into the checkout with a `node_modules` of its own, what a sandboxed chat of another app wrote there, and what the asking session wrote there itself. Where the owner allowed the tool for good, nothing asks. (2)
- **A project's own version 7 is not held to the local disks,** because it is a native program that S3.4 does not reach. (2)
- **The look for Claude Code's sandbox** does not see one turned on by a managed setting, on the command line, in a folder the session moved to later, or in another folder of Claude Code's settings than the one that `CLAUDE_CONFIG_DIR` names to the service. It also does not tell plan mode from any other. (2)
- **A fix and a move write as a rename does,** and make, move and remove a file besides, where S3.5 lets the caller change files. The new text is what the language server says. A project's own TypeScript, where it runs (S5.2), so decides what is written in the checkout, and it could write there itself. (4)
- **A race is left.** A program that swaps a folder back and forth while the few checks of a write run could get an outside file changed through it, as with a rename. With a move it could also have an empty file or empty folders made outside, which the service tries to remove, or a file of the same name removed. Text goes into a new file only after the check that it lies in the checkout. And a service that dies in the middle leaves some files changed, or the moved file at both places. (4)

## S12. Not in this version

- Errors that show by themselves, a debugger, a test runner.
- Other languages, and Python's implementations and moves, which pyright lacks.
- Refactorings beyond rename, move and quick fix, such as extracting a function.
- Moving a folder, and a move that has to change a `tsconfig.json`.
- A project's own TypeScript older than 5, and one under another name in `node_modules`. The one named `typescript` counts.
- The service's own copy of TypeScript 7. Come back to it when a project uses what 6 can't read.
- The project's own pyright, and the project's own TypeScript for Codex or Antigravity.
- A file in no git checkout.
