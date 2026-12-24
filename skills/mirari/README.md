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
the message still has to begin with `/mirari`. In Codex, type `$mirari`.

| Type | To see |
| --- | --- |
| `/mirari` | This chat |
| `/mirari older`, with a day or a topic | Older chats of the same app |
| `/mirari ledger` | What it has kept. You can also ask how you have been thinking |

From the plugin, the name is `/grimoire:mirari`. See the
[root README](../../README.md#install) for the ways to install it. It is plain
Markdown, with no script and no service.

No setting in Antigravity stops the agent from starting a skill by itself. There,
only the skill's own words hold it back.

## Your ledger

The first time, mirari asks where to keep the file and offers
`mirari/ledger.jsonl` in your home folder. If you pick another place, set the
environment variable `MIRARI_LEDGER` to its path, so that later chats find it. It
refuses a place inside a git checkout or on a network path.

- **It holds your exact words,** and it is not encrypted. In a folder that syncs,
  the sync service has them too.
- **Your chat's AI provider reads what mirari reads:** the transcript and this
  app's lines in the ledger. With Remote Control on, your other devices show it
  too. Lines from another provider's app are read only after you say yes.
- **You decide what is fair.** Say "cross that one out", and the entry stays but no
  longer counts.
- **To remove an entry,** delete its line in the file by hand. mirari never deletes
  one.
- **It skips words that hold a password, a key or a token.** That is a rule the
  agent follows, not a filter, so look through the file if you paste secrets into
  chats.

A move you make by yourself on three different days counts as learned, and mirari
stops teaching it. Each app counts its own chats.

## Where it works

| App | This chat | Older chats | Cards |
| --- | --- | --- | --- |
| Claude Code | From its transcript | Yes, about 30 days back by default | Plain text |
| Codex | From its transcript | Yes | Plain text |
| Antigravity | What is still in the chat | In the app, add the chat with `@` | Plain text |

[references/apps.md](references/apps.md) says which of these have been tried.

## The contract

`SKILL.md` is built from [references/CONTRACT.md](references/CONTRACT.md) with the
`contract` skill. To change what mirari does, amend the contract and build
`SKILL.md` again. Its history is in
[references/contract.changelog.md](references/contract.changelog.md).
