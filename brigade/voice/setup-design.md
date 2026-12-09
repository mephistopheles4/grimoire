# Setup in the voice page: design for sign-off

This is the design of Incantation's setup wizard on the voice page (GRIM-345). It has not been built. The owner signs off on this design and its UX first, and then a spec carries it. [`setup.html`](setup.html) beside this file draws every step in light and dark, at the width of the page beside a chat. `setup.html?walk` is the same flow as one clickable page. Product facts are in [PRODUCT.md](PRODUCT.md), and the page's look and rules are in [DESIGN.md](DESIGN.md).

## The brief

- **Who and when.** Mostly a newcomer, just after `/incantation install`, who has never seen Incantation. Also the owner, who comes back to change a model, a language or a voice.
- **What success is.** The newcomer gets from the chat to a first heard turn without typing a command or reading the README. The owner changes one thing without downloading the rest again.
- **Mode.** Operate: a task to finish, in the panel's world. The wizard keeps DESIGN.md's colours, type, buttons, notices and popover parts, and adds no new identity. The creature sleeps at the foot while voice is off (I13), as it does today.
- **The idea.** Make every choice that changes the download first, then one Install. While the download runs, set up the mic and the voices, which you choose by ear.

## The walk, step by step

0. **In the chat.** `/incantation install` checks Node and uv and opens the page. In Codex and Antigravity the page is the MCP app, so the same wizard is there too. A missing uv stops in the chat, with the README's line and its next step.
1. **Welcome.** One sentence on the promise (nothing but the written-out words leaves the computer), then the six steps with what each needs, and **Begin**. It says that nothing downloads before Install.
2. **Hearing.** Two rows: Parakeet (English only, 662 MB, today's model) and Cohere Transcribe 2.0 nano (14 languages, about 520 MB, Apache-2.0). Cohere is chosen by default, because the proof of concept found its English as good as Parakeet's.
3. **Languages.** Only the languages with a Phonon voice can be ticked: English (always on), French, Spanish, German and Portuguese, each with its count of voices. Under them, plainly: `No Arabic voice yet, Wisp answers in English.`, and the other heard languages with no voice. With Parakeet the step says why there is nothing to choose, and the Access step drops out of the trail.
4. **Access.** Only when a language other than English is ticked. Three things in order, each ticked when done: sign in to Hugging Face, accept the terms of `phonon-40m-multilingual`, and check. Both links open the default browser. A refusal names what Hugging Face said and the next step. **English only for now** skips the step and unticks the other languages.
5. **Download.** Before the press: every part with its size, the total, the most disk it takes against what is free, the time, and every host. The sticky foot says `Pressing Install is your yes. Nothing downloads before it.` After the press: one bar, and a row per part with its own state. A failed part has **Try again**, which carries on from where it broke off, while the other parts carry on. **Set up the mic** goes on without waiting.
6. **Mic.** The mics by name, never by number, and a live level under the chosen one (`Silent`, `Good`, `Too loud`). **Say a line** waits for the hearing model, says how far it has to go, and then writes out what it heard, labelled as the chat will label it (`You · <mic>`). While the download runs, a strip at the top of every step shows it, with **Details**.
7. **Voices.** One row per ticked language, with its native voice, **Play** and **Change**. Change opens that language's voices, each with Play. A switch gives one voice for every language, with its trade said: an English voice sounds English in French.
8. **Done.** A summary of every choice, each with **Change**, what is on disk, and **Start listening**. Wisp greets first.

**Every later visit** opens on that summary, titled `Voice setup`. A change goes to its step and back, and only what is new downloads.

## Rule change the spec must carry

**A press of Install on the page replaces the typed yes.** Today `SKILL.md`'s Install section has the person type a yes before the download, because on a first install no mic is open. With the wizard, the page shows the same plan (the parts, sizes, hosts, disk and time) and the press of **Install** is that yes. A heard turn still never starts a download. The spec states this, and `SKILL.md`'s Install section shrinks to checking Node and uv and opening the page.

## Decisions for the owner

The lead picked these for this design (flagged, not the owner's words):

1. Everything happens on the page. The chat keeps only the check of Node and uv.
2. A heard language with no voice is allowed, and Wisp answers in English.
3. Every step can be visited again, and nothing on disk downloads twice.

This design picked these:

4. **Cohere is the default** hearing model on a first install. Parakeet stays one press away.
5. **The order puts choices before the download, and the senses after it:** Hearing, Languages and Access change what downloads, so they come before Install. The mic and voices come after, while the download runs, because they need the files to be heard.
6. **Only languages with a voice can be ticked.** The others are named in one paragraph, not as rows that can't be used.
7. **The step trail is words, not numbers.** Below about 380 px it becomes `Setup · Mic · 5 of 6`.
8. **Codex's small form** says `Voice is not set up yet` and `Press Expand to set it up.`

## Open, for the spec

- **The Hugging Face token. This is auth, on the sensitive list.** A gated download needs the person's token. The comp shows two cases: a sign-in already on this computer, and a field for a read token, which the page keeps in Hugging Face's own place for it and never shows again. Where the token goes, who can read it, and whether the page takes it at all are for the spec, with the security pair (`adversarial-lens`, `data-lens`) on it.
- **The hosts and the size** of the Cohere model and the multilingual voices (`160 MB` in the comp is a stand-in). Phonon's catalog decides which voices and samples ship. A voice sample has to play from the local server, because the page loads nothing from elsewhere.
- **The list of 14 languages** comes from Cohere's model card at build time. The comp's list is a stand-in.
- **The mic level before the runtime is on disk.** The browser page can read it from the browser. Codex and Antigravity hold no mic (I42), so there the level comes from the voice server's meter, which needs the addon part first.
- **Whether a line said in the mic test is kept.** The design keeps none.
