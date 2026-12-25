<p align="center">
  <img src="../../docs/brand/mirari-card.svg" width="100%" alt="mirari — Mirror, Mirror on the Wall">
</p>

# mirari

**Mirror, Mirror on the Wall**

You think well and badly in the same chat, and both go by unseen. mirari reads
the chat back and shows you a few moments: where you said something sharp, with
the steps that got you there, and where something didn't follow, with the
question that was skipped. It keeps them in a private file on your computer, so
you can see your own moves over time.

```text
Meta note: a question for you.
You said: "That check never catches anything, so let's delete it."
When should it fire, and does it?
Ask "what's wrong?" for my answer.
```

## Use it

mirari runs only when you ask for it. **In Claude Code, type `/mirari` at the start
of a message.** Saying "run mirari" does not start it there, so when you dictate,
the message still has to begin with `/mirari`. From the plugin, the name is
`/grimoire:mirari`. In Codex, type `$mirari` in its place.

| Type | To see |
| --- | --- |
| `/mirari` | This chat |
| `/mirari older`, with a day or a topic | Older chats of the same app |
| `/mirari ledger` | What it has kept |
| `/mirari how have I been thinking?` | A few lines from the ledger |

See the [root README](../../README.md#install) for the ways to install it. It is
plain Markdown, with no script and no service.

No setting in Antigravity stops the agent from starting a skill by itself. There,
only the skill's own words hold it back.

## Your ledger

The first time, mirari asks where to keep the file and offers the folder
`.grimoire/mirari` in your home folder. Each app has a file of its own there, such as
`claude-code.jsonl`. If you pick another folder, set the environment variable
`MIRARI_FOLDER` to its path, so that later chats find it. It refuses a folder
inside a git checkout or on a network path.

- **It holds your exact words,** and it is not encrypted. In a folder that syncs,
  the sync service has them too.
- **Your chat's AI provider reads what mirari reads:** the transcript and this
  app's ledger. If you use the app's Remote Control, which shows a
  chat on your other devices, the words go through its service to them too.
- **Ledgers are kept apart by app, not by provider.** Another app's file is read
  only after you say yes. But if you change the model's provider inside an app, the
  new one reads that app's older entries.
- **The agent may write entries with a command.** On a work computer that logs
  commands, the log can hold them.
- **You decide what is fair.** Say "cross that one out", and the entry stays but no
  longer counts.
- **To remove an entry,** delete its line in the file by hand. mirari never deletes
  one. Copies stay in the chats that showed it, and in any sync or backup.
- **It skips words that hold a password, a key or a token.** That is a rule the
  agent follows, not a filter, so look through the file if you paste secrets into
  chats.

A move you make by yourself on three different days counts as learned, and mirari
stops teaching it. Each app counts its own chats.

## Where it works

| App | This chat | Older chats |
| --- | --- | --- |
| Claude Code | From its transcript | Yes, about 30 days back by default |
| Codex | From its transcript | Yes |
| Antigravity | What is still in the chat | In the app, add the chat with `@` |

The notes are plain text in each of them for now.
[references/apps.md](references/apps.md) says what has been tried.

## The contract

`SKILL.md` is built from [references/CONTRACT.md](references/CONTRACT.md) with the
`contract` skill. To change what mirari does, amend the contract and build
`SKILL.md` again. Its history is in
[references/contract.changelog.md](references/contract.changelog.md).
