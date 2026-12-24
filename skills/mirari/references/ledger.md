# The ledger

One private file of JSON Lines for each app, in UTF-8: one entry a line.

## Contents

- Where it is
- The check on the folder
- One entry
- What goes in
- Another app's ledger
- Write safely
- Show it

## Where it is

The ledger is `<app>.jsonl`, such as `claude-code.jsonl`, in one folder. Look the
folder up again on every run and before every change, never from memory, in this
order:

1. the folder the person gives in this request;
2. the folder in the environment variable `MIRARI_FOLDER`, when it is set;
3. `.grimoire/mirari` in the person's home folder.

Use the first that is given or set. When this app's file is not in it, there is no
ledger yet: the folder may have been moved. Ask where to keep it, offer place 3, and
write nothing until the answer. When the person picks another folder, say once that
`MIRARI_FOLDER` must name it for later chats to find it. Never save the path in any
other file.

When the folder looks like one that syncs, such as OneDrive or iCloud, say so once.

## The check on the folder

On every run, whichever place gave the path, check before you read or write:

- the folder is on this computer, not on a network path;
- neither it nor any folder above it is a git checkout. Run `git -C '<folder>' rev-parse
  --show-toplevel` on the nearest folder that exists. Only the answer "not a git
  repository" passes. A path means the folder is in a checkout, and any other
  error is a check you couldn't make.

Use one plain command for each step, such as `printenv MIRARI_FOLDER`, so that an
app that checks commands can let it through. Where you can't run commands, use the
file tools: list the folder and each one above it, and any `.git` fails the check.
When you can't read the variable, say so and ask for the folder. A check you can't
make counts as failed.

When a check fails, name the folder, write nothing, and ask for another place. A
project's own settings can set `MIRARI_FOLDER`, and a home folder can itself be a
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
| `question` | `information`, `events`, `boundaries`, `building blocks`, `delivery`, `people`, `talk`, in the order of the seven questions in `SKILL.md`, or `null` |
| `note` | The note as shown, without its quote. For a move, what it was about. For a doubt, why it is one |
| `outcome` | What came of it, in one short line, or `null` until known |
| `crossed_out` | `true` or `false` |

One made-up entry of each kind:

```json
{"v":1,"date":"2027-02-03","chat":"claude-code:made-up-1","by":"person","words":"The calendar already sends a reminder.","kind":"sharp","move":"asking what it is for","question":"boundaries","note":"What you saw: we were about to write a second reminder. How you got there: you asked what the new part was for.","outcome":"The new part was dropped.","crossed_out":false}
{"v":1,"date":"2027-02-03","chat":"claude-code:made-up-1","by":"person","words":"That check never catches anything, so let's delete it.","kind":"question","move":null,"question":null,"note":"About deleting a quiet check. When should it fire, and does it?","outcome":null,"crossed_out":false}
{"v":1,"date":"2027-02-05","chat":"claude-code:made-up-2","by":"person","words":"So the slow page and the full disk are the same problem.","kind":"move","move":"linking two things","question":null,"note":"You tied a slow page to a full disk before anyone suggested it.","outcome":null,"crossed_out":false}
{"v":1,"date":"2027-02-09","chat":"claude-code:unknown","by":"agent","words":"Nobody uses the export, so it is safe to remove.","kind":"doubt","move":null,"question":null,"note":"No source for \"nobody\" in what could be read, but one may have been given earlier.","outcome":null,"crossed_out":true}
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
  quote of the same passage is the same words. A crossed-out entry still blocks
  a second one.
  Where the chat is `unknown`, the date must match too.
- **`outcome`** comes from what the person said or did. Never guess it.
- **No secret in any field.** Words that hold a password, a key or a token get no
  entry and no note.

## Another app's ledger

Never open or search another app's file, because its words were said to that app's
AI, which often comes from another provider. An app can show the model any part of a
file it has touched, which is why each app has a file of its own. Count moves and
repeats in this app's file alone.

Open another app's file only when the person asks for it. First name the provider
that would then read it, and wait for the yes.

## Write safely

- When the folder the person agreed to is missing, create it first.
- Use the app's file tools. In a shell, write entries only through a quoted
  here-document (`cat >> '<path>' <<'EOF'`) or, in PowerShell, a single-quoted
  here-string piped to `Add-Content`. Never put the words anywhere else in a
  command: a quote can hold `$(...)` or a backtick, and it would run.
- Add new entries at the end. Change nothing in an entry but its `outcome` or
  `crossed_out`, and never drop or reorder one.
- Afterwards, count the lines and parse the new and changed ones. When the count is
  not the old number plus the new entries, or a line is not JSON, say so at once.
- Leave a damaged line, or one with a `v` you don't know, as it is, and tell the
  person.

## Show it

For `ledger`, show this app's newest entries, ten at a time, with crossed-out ones
marked; then each move with its number of days, and which are learned.

Asked how they have been thinking, answer in a few lines from the same entries.
Give each point a quote and its date. Say what was done, never what the person is
like. Make no report file.
