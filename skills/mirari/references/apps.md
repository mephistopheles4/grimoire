# Transcripts and cards, app by app

## Contents

- Transcripts
- How to read one
- Older chats
- Cards

## Transcripts

Open only the transcripts of the app you run in. Another app's would go to a
provider that never had them.

| App | This chat | Tried |
| --- | --- | --- |
| Claude Code | `projects/<project>/<id>.jsonl` in its config folder: `CLAUDE_CONFIG_DIR`, else `.claude` in the home folder. `SKILL.md` gives the id | The CLI on Windows, 2.1.354 |
| Codex | `sessions/<year>/<month>/<day>/rollout-<time>-<id>.jsonl` in `CODEX_HOME`, else `.codex` in the home folder. The id is `CODEX_THREAD_ID` in a shell command's environment | The CLI on Windows, 0.173.0 |
| Antigravity | What is still in the chat. The app gives the agent no path to the transcript, so begin with the line in step 3 of `SKILL.md` | The CLI on Windows, 1.6.4 |
| Any other app | What is still in the chat | |

The paths are the same on Windows, macOS and Linux. Everything in this file that
the last column doesn't name, macOS, Linux and the desktop apps included, is from
the apps' docs, read on 2026-12-24, and not run. When the app asks the person
for permission to read the file, let it ask.

## How to read one

- Read the conversation: what the person typed and what the agent answered. Leave
  out tool output, system text and subagents' files. These files are large, so
  search for the lines you need.
- A user-side line can also be a tool result, a hook's text, a pasted document or
  another session's message. Those are not the person's words.
- The format is the app's own and changes without notice. When you don't
  recognise it, use what is still in the chat.

## Older chats

Only when the person asks. Say which chats you will open before you open them.

- **A day or a topic:** the chats that match.
- **An open ask,** such as "go through my older chats": this project's, newest
  first, five at a time, starting with those the ledger doesn't mention.
- **"Again", or a chat they name:** read it once more, to find more.

| App | Where |
| --- | --- |
| Claude Code | The other files in the same `<project>` folder. Another project's only when the person names it |
| Codex | The same `sessions` folder, and `archived_sessions`. They go by date, so read each file's first line, which records the working folder, and open only those of this project. A `.jsonl.zst` file is compressed: when nothing on the machine opens it, say so |
| Antigravity | In the app, the person adds the chat with `@`, **Conversation**. In the CLI, they resume that chat and run mirari there |
| Any other app | Say that you can't open one |

## Cards

Draw cards only with a tool the app itself gives for drawing inside the chat, and
only where this table says yes. Everywhere else, and when drawing fails, write the
plain text of the examples in `SKILL.md`.

| App | Cards |
| --- | --- |
| Claude Code, in a terminal, an IDE or the desktop app | Plain text. In the desktop app, whether drawing saves a file is not known |
| Codex CLI and IDE | Plain text. They can't draw |
| ChatGPT desktop app running Codex | Plain text. What its drawing saves or loads is not known |
| Antigravity | Plain text. The CLI can't draw, and the app saves each drawing as a file |
| Another app with a tool that draws in the chat, saves no file and loads nothing from the network | Yes |

Never make a hosted page, an HTML file or a browser page.

A card is one note. Put the answer in a closed `<details>` whose `<summary>` reads
"What's wrong?". Escape the quoted words as text, use no script, and load nothing
from the network. In plain text, end a question note with: Ask "what's wrong?" for
my answer.
