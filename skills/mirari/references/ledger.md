# The ledger

One private file of JSON Lines, in UTF-8: one entry a line.

## Contents

- Where it is
- The check on its path
- One entry
- What goes in
- Read only this app's lines
- Write safely
- Show it

## Where it is

Look, in this order, for:

1. the path the person gives in this request;
2. the path in the environment variable `MIRARI_LEDGER`, when it is set;
3. `mirari/ledger.jsonl` in the person's home folder.

Use the first that is given or set. When no file is there, there is no ledger
yet, even when a path was set: the file may have been moved. Ask where to keep
it, offer place 3, and write nothing until the answer. When the person picks
another place, say once that `MIRARI_LEDGER` must name it for later chats to find
it. Never save the path in any other file.

When the folder looks like one that syncs, such as OneDrive or iCloud, say so
once.

## The check on its path

On every run, whichever place gave the path, check before you read or write:

- the file is on this computer, not on a network path;
- no folder above it is a git checkout. `git -C '<folder>' rev-parse
  --show-toplevel`, on the nearest folder that exists, names one or fails.

Use one plain command for each step, such as `printenv MIRARI_LEDGER`, so that an
app that checks commands can let it through. A check you can't make counts as
failed.

When a check fails, name the path, write nothing, and ask for another place. A
project's own settings can set `MIRARI_LEDGER`, and a home folder can itself be a
checkout.

## One entry

Every line has exactly these eleven fields, in this order. A field with nothing
to say holds `null`, and is never left out.

| Field | Holds |
| --- | --- |
| `v` | `1`, the format's version |
| `date` | The day the words were said, `YYYY-MM-DD`, local time |
| `chat` | `<app>:<the app's id for the chat>`, or `<app>:unknown`. The app is `claude-code`, `codex`, `antigravity`, or another app's short name |
| `by` | `person` or `agent` |
| `words` | The exact words, copied |
| `kind` | `sharp`, `question`, `move` or `doubt` |
| `move` | The move's short name, or `null` |
| `question` | `information`, `events`, `boundaries`, `building blocks`, `delivery`, `people`, `talk`, or `null` |
| `note` | The note as shown, without its quote. For a move, what it was about. For a doubt, why it is one |
| `outcome` | What came of it, in one short line, or `null` until known |
| `crossed_out` | `true` or `false` |

One made-up entry of each kind:

```json
{"v":1,"date":"2027-02-03","chat":"claude-code:made-up-1","by":"person","words":"The calendar already sends a reminder.","kind":"sharp","move":"asking what it is for","question":"boundaries","note":"What you saw: we were about to write a second reminder. How you got there: you asked what the new part was for.","outcome":"The new part was dropped.","crossed_out":false}
{"v":1,"date":"2027-02-03","chat":"claude-code:made-up-1","by":"person","words":"That check never catches anything, so let's delete it.","kind":"question","move":null,"question":null,"note":"About deleting a quiet check. When should it fire, and does it?","outcome":null,"crossed_out":false}
{"v":1,"date":"2027-02-05","chat":"claude-code:made-up-2","by":"person","words":"So the slow page and the full disk are the same problem.","kind":"move","move":"linking two things","question":null,"note":"You tied a slow page to a full disk before anyone suggested it.","outcome":null,"crossed_out":false}
{"v":1,"date":"2027-02-09","chat":"codex:unknown","by":"agent","words":"Nobody uses the export, so it is safe to remove.","kind":"doubt","move":null,"question":null,"note":"No source for \"nobody\" in what could be read, but one may have been given earlier.","outcome":null,"crossed_out":true}
```

## What goes in

- **`sharp` and `question`** are the notes a summary shows. **`move`** is a move
  the person made unprompted. **`doubt`** is a note left out of the summary.
- A sharp note that is also an unprompted move is one `sharp` entry with `move`
  filled, not two entries.
- **Reuse a move's name.** Read the names already there, and use one that fits.
- **Learned is counted, never stored:** entries with the same `move`, `by`
  `person`, kind `sharp` or `move`, not crossed out, on three different dates.
- **No second entry for the same words** in the same `chat`. A longer or shorter
  quote of the same passage is the same words, and a crossed-out entry counts.
  Where the chat is `unknown`, the date must match too.
- **`outcome`** comes from what the person said or did. Never guess it.
- **No secret in any field.** Words that hold a password, a key or a token get no
  entry and no note.

## Read only this app's lines

One file serves every app, and its lines hold exact words. Words said to one
provider's AI must not reach another's. So search the file for the lines whose
`chat` starts with this app's name, such as `"chat":"codex:`, and never open the
whole file. Count moves and repeats among those lines alone.

Show another app's lines only when the person asks for them. First name the
provider that would then read them, and wait for the yes.

## Write safely

- **To add lines to a ledger that exists,** append them in a shell, through a quoted
  here-document (`cat >> '<path>' <<'EOF'`) or, in PowerShell, a single-quoted
  here-string piped to `Add-Content`. Never put the words anywhere else in a
  command: a quote can hold `$(...)` or a backtick, and it would run. The app's
  file tool is for the first write alone, because it reads the whole file, or
  replaces it.
- **To change a line,** search for it with line numbers, among this app's lines.
  Read that one line, with the file tool's offset and limit, and edit it. Never
  read the file without them.
- Write each line without spaces after `:` and `,`, so that the search above
  finds it.
- Change nothing in a line that is already there but its `outcome` or
  `crossed_out`. Never reorder, reformat or delete.
- Afterwards, count the lines and parse the new ones. When the count is not the
  old number plus the new lines, or a new line is not JSON, say so at once.
- Leave a damaged line, or one with a `v` you don't know, as it is, and tell the
  person.

## Show it

For `ledger`, show this app's newest entries, ten at a time, with crossed-out ones
marked; then each move with its number of days, and which are learned.

Asked how they have been thinking, answer in a few lines from the same entries.
Give each point a quote and its date. Say what was done, never what the person is
like. Make no report file.
