# Spec: incantation introduces itself as Wisp, and the person can rename it

Status: A draft, revision 2, built on the lead's go; revision 2 takes in Test round 1's findings, each on GRIM-223. In force when the owner merges it.

Request: GRIM-223. It changes the greeting of `skills/incantation` (Start step 5 of its `SKILL.md`, and the greeting row of `references/apps.md`) and adds one key to its settings file.

Tier: Standard. No label of the sensitive list matches: no sign-in, key or migration. The settings file gains one optional key, and an older file stays valid.

## S1. What it is for

**Objective.** When voice starts, the greeting gives the voice's name, Wisp, the creature on the mic band, in a few words that fit the moment. The person can give it another name by voice, and that name is used from then on, in every chat and every app, until they change it again.

The owner's words, by voice: "do a small introduction within context as your name being Wisp... if the user says we want to give it a different name, they just give it a different name. They could use Claude memories or whatever."

**Trade-off.** Interaction capability against a small change to a file the listener owns. A memory of one harness would cost no code, but other harnesses would not share it, and a model may forget to read it. The settings file is on this machine for every harness, and its keys are checked whole. The lead's pick: the settings file, read through a command that prints the name alone. The page's apps get the name in a later version (S6).

## S2. The introduction

1. The greeting holds the name in **one short clause**, inside the greeting's own sentence, for example "Hi, Wisp here, ready to pair on this branch." It adds no second spoken line. The words follow the context, as the rest of the greeting does; no line is fixed.
2. The name is the settings file's `name`, or `Wisp` when the key is absent or the file cannot be read. A read that fails never stops the start.
3. The session learns the name from `setup.mjs name` (S4.3), run in parallel with the guard at Start step 2, so the greeting waits for nothing more. It never reads the settings file for it: the file holds the recorder's full path, which can name the person's account, and a hash of the mic list, and the README asks that no session read it without need. With the page (`references/apps.md`), the session runs no script, so the name there is `Wisp` in this version (S6).
4. The rest of the greeting holds as it is: the fallback mic is named when there is one, and the first step offered comes from the session's state.

## S3. Where the name is kept

1. In the listener's settings file, `settings.json` in incantation's state folder, as the optional key `name`.
2. A valid name is 1 to 24 characters: letters of any script, each word separated by one space, hyphen or apostrophe, starting and ending with a letter. Nothing else: no digit, no other punctuation, no control or hidden character. `parseSettings` checks it as every other key; an invalid value makes the whole file invalid, as today.
3. The key is absent until the person renames. An older settings file, with no `name`, stays valid.

## S4. Renaming

1. The person asks in their own words ("call yourself Ember", "your name is Ember now"). It is a settings change, so it is not easily undone: the session says it back in one sentence, naming the new name, and waits for a clear yes.
2. On the yes it writes the name alone, with its file tool, to a new file `~/.grimoire/incantation/observe/name-<8 hex>.txt`, as it writes a line to speak, and runs `node <skill base>/scripts/setup.mjs name <8 hex>`. The person's words never reach a shell. The command reads that one file, deletes it whatever the result, drops a byte-order mark at its start and line breaks at its end, and writes `name`, leaving every other key as it stands. It prints `name <new name>` on success, or `setup: that name can't be used…` and exits 1 when the file is missing or the name fails S3.2, and the settings file is not touched. The session then says the new name in the report, and uses it from the next greeting on.
3. `setup.mjs name` with no name prints the current name, `Wisp` when none is set. Start runs it on every start, so it makes no folder: before install it writes nothing. A rename with no usable settings (none yet, or a file out of range) prints `setup: there are no usable settings yet…`, exits 1 and writes nothing.
4. A name only ever comes from the person's own words in this chat. It is never a secret, a key, a token or a personal detail read from a record; a request that would make it one is refused in one plain line.
5. With the page, the session runs no script, so it says in one line that the rename is made from a Claude Code chat. A person can't rename in a terminal by typing a name: the command takes only the file the session writes.
6. A fresh `setup.mjs choose`, as a mic change runs, keeps the name, as it keeps the dip turned off.

## S5. Claims

1. `parseSettings` takes a file with a valid `name` and keeps it; it refuses a `name` with a digit, punctuation other than a single space, hyphen or apostrophe between letters, a control or hidden character, or more than 24 characters.
2. `setup.mjs name <8 hex>`, with `Ember` in the name file, writes `name: "Ember"` and keeps the other keys as they were; a refused name prints the refusal, exits 1 and leaves the settings file byte for byte; the name file is gone after either. A name, or anything but 8 lower-case hex digits, after `name` is refused as a usage error, so the skill's own command check refuses any heard text there.
3. `setup.mjs name` with no name prints `name Wisp` for a file without the key, or with no settings at all, and the set name otherwise, and makes no folder. A second `choose` keeps the name, and a rename before install prints `setup: there are no usable settings yet…`, exits 1, writes nothing and deletes the name file.
4. The contract and `SKILL.md` say the greeting gives the name in one short clause, learned from `setup.mjs name` at Start step 2 and never from reading the settings file, and that a rename, in a paragraph of its own, waits for a clear yes and refuses a secret or a detail from a record in one plain line; `references/apps.md` says the page greets as Wisp and points a rename to a Claude Code chat.

## S6. Not in this version

- The name in the page's apps, and a rename from the page: the page's tools read and change no settings. A later version can have the voice server's `ready` answer carry the name.
- A name on the mic band or the page: the creature keeps no label.
- Saying the name in any line but the greeting.
