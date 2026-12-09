# Setup in the voice page: design for sign-off

This is the design of Incantation's setup wizard on the voice page (GRIM-345). It has not been built. The owner signs off on this design and its UX first, and then a spec carries it. [`setup.html`](setup.html) beside this file draws every step in light and dark, at the width of the page beside a chat. `setup.html?walk` is the same flow as one clickable page. Product facts are in [PRODUCT.md](PRODUCT.md), and the page's look and rules are in [DESIGN.md](DESIGN.md).

Revision 3, after the owner's words on PR 956: hearing takes no choice of language, and there is no Languages step. The voices kept are the languages Wisp answers in.

## The brief

- **Who and when.** Mostly a newcomer, just after `/incantation install`, who has never seen Incantation. Also the owner, who comes back to change the model or a voice.
- **What success is.** The newcomer gets from the chat to a first heard turn without typing a command or reading the README. The owner changes one thing without downloading the rest again.
- **Mode.** Operate: a task to finish, in the panel's world. The wizard keeps DESIGN.md's colours, type, buttons, notices and popover parts, and adds no new identity. The creature sleeps at the foot while voice is off (I13), as it does today.
- **The idea.** Choose by ear, before the download. Every choice that changes what downloads (the model and the voices) comes before the one press of Install. The mic is set up while the download runs.

## The rule of a turn

Hearing finds the language of each turn by itself. Wisp answers:

1. in the language just spoken, when a kept voice speaks it, with that voice;
2. otherwise with the main voice, in the main voice's language.

So a person who speaks Arabic and keeps only Everly gets answers in English. That is a normal setup, and the page says nothing about it as a limit. Under the list of voices, two or three lines show the rule on the person's own voices, for example `You speak العربية → Everly answers in English`.

## The walk, step by step

0. **In the chat.** `/incantation install` checks Node and uv and opens the page. In Codex and Antigravity the page is the MCP app, so the same wizard is there too. A missing uv stops in the chat, with the README's line and its next step.
1. **Welcome.** One sentence on the promise (nothing but the written-out words leaves the computer), then the steps with what each needs, and **Begin**. It says that nothing downloads before Install.
2. **Hearing.** Two rows and no language to choose: Parakeet (English only, 662 MB, today's model) and Cohere Transcribe 2.0 nano (14 languages, about 520 MB, Apache-2.0), which hears every language it knows and finds which one was spoken. Cohere is chosen by default, because the proof of concept found its English as good as Parakeet's.
3. **Voices.** The only choice of language. Voices are grouped by language. Each group shows the voice kept, or `no voice kept`, and opens to its voices, each with **Play**, plus `No French voice` (and so on) to keep none. English is open at first, with Everly kept and marked **Main**. Any group with a kept voice has a **Main** pick, and exactly one is main. The main group cannot be left without a voice. The lines of the rule follow the person's choices.
4. **Access.** Only when a voice beyond English is kept, because those voices come from the gated `phonon-40m-multilingual`. Three things in order, each ticked when done: sign in to Hugging Face, accept the model's terms, and check. Both links open the default browser. A refusal names what Hugging Face said and the next step. **English voices only for now** drops the other voices and skips the step.
5. **Download.** Before the press: every part with its size, the total, the most disk it takes against what is free, the time, and every host. The multilingual voices are a part only when a voice beyond English is kept. The sticky foot says `Pressing Install is your yes. Nothing downloads before it.` After the press: one bar, and a row per part with its own state. A failed part has **Try again**, which carries on from where it broke off, while the other parts carry on. **Set up the mic** goes on without waiting.
6. **Mic.** The mics by name, never by number, and a live level under the chosen one (`Silent`, `Good`, `Too loud`). **Say a line** waits for the hearing model, says how far it has to go, and then writes out what it heard, labelled as the chat will label it (`You · <mic>`). A strip at the top shows the download, with **Details**. **Finish** leads to Done.
7. **Done.** A summary of every choice, each with **Change**, what is on disk, and **Start listening**. Wisp greets first.

**Every later visit** opens on that summary, titled `Voice setup`. A change goes to its step and back. When it needs a new part, such as a first French voice, the Download step shows that part alone, and its own Install is the yes for it.

## Rule change the spec must carry

**A press of Install on the page replaces the typed yes.** Today `SKILL.md`'s Install section has the person type a yes before the download, because on a first install no mic is open. With the wizard, the page shows the same plan (the parts, sizes, hosts, disk and time) and the press of **Install** is that yes. A later part, such as the multilingual voices, gets its own plan and its own press. A heard turn still never starts a download. The spec states this, and `SKILL.md`'s Install section shrinks to checking Node and uv and opening the page.

## Decisions

The owner's, in chat on PR 956, through the lead:

1. Hearing takes no choice of language.
2. There is no choice of language apart from the voices. The voices kept set the answer languages, and one kept voice is the main one, Everly by default.
3. The rule of a turn above.

The lead's picks, flagged:

4. Everything happens on the page. The chat keeps only the check of Node and uv.
5. Every step can be visited again, and nothing on disk downloads twice.

This design's picks, for the owner to confirm:

6. **Cohere is the default** hearing model on a first install. Parakeet stays one press away. With Parakeet the Voices step is the same: a French voice can still be main, and every English turn is then answered in French unless an English voice is kept.
7. **One voice per language.** Each group keeps at most one voice, so the rule always has one answer. The earlier switch "one voice for every language" is gone, because a voice now sets its language.
8. **The order is Hearing, Voices, Access, Download, Mic.** That puts the voices before Install, so the download holds only what is needed. It also means **Play has to work before anything is downloaded** (see Open).
9. **The step trail is words, not numbers.** Below about 380 px it becomes `Setup · Mic · 5 of 5`.
10. **Codex's small form** says `Voice is not set up yet` and `Press Expand to set it up.`

## Open, for the spec

- **Play before the download.** With Voices before Install, Phonon is not on disk yet when the person presses Play. The design assumes short samples of every voice ship with the plugin (a line each, about 1 MB for all of them in a compressed format), which the local voice server plays, because the page loads nothing from elsewhere. Who renders them, their licence, and the size are for the spec. **If samples can't ship**, the fallback order is Hearing, Download (English: Everly only), Mic, Voices. Play then works once Phonon is on disk, and keeping a voice beyond English opens Access and a second download with its own Install. The comps would change only in order.
- **The Hugging Face token. This is auth, on the sensitive list.** A gated download needs the person's token. The comp shows two cases: a sign-in already on this computer, and a field for a read token, which the page keeps in Hugging Face's own place for it and never shows again. Where the token goes, who can read it, and whether the page takes it at all are for the spec, with the security pair (`adversarial-lens`, `data-lens`) on it.
- **Phonon's catalog.** The real voice names (only Everly is real in the comp), and the size and hosts of the multilingual voices (`160 MB` in the comp is a stand-in).
- **Cohere's languages** come from its model card at build time. The comp names only Arabic, for the rule's example.
- **The mic level before the runtime is on disk.** The browser page can read it from the browser. Codex and Antigravity hold no mic (I42), so there the level comes from the voice server's meter, which needs the addon part first.
- **Whether a line said in the mic test is kept.** The design keeps none.
