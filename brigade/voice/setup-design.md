# Setup in the voice page: design for sign-off

This is the design of Incantation's setup wizard on the voice page (GRIM-345). It has not been built. The owner signs off on this design and its UX first, and then a spec carries it. [`setup.html`](setup.html) beside this file draws every step in light and dark, at the width of the page beside a chat. `setup.html?walk` is the same flow as one clickable page. Product facts are in [PRODUCT.md](PRODUCT.md), and the page's look and rules are in [DESIGN.md](DESIGN.md).

Revision 4, after the owner's rule on PR 956: no sign-in, no token, no gated model and no redistribution. Hearing takes no choice of language, and the voice sets the language of the answer.

## The brief

- **Who and when.** Mostly a newcomer, just after `/incantation install`, who has never seen Incantation. Also the owner, who comes back to change the model, the mic or the voice.
- **What success is.** The newcomer gets from the chat to a first heard turn without typing a command or reading the README. The owner changes one thing without downloading the rest again.
- **Mode.** Operate: a task to finish, in the panel's world. The wizard keeps DESIGN.md's colours, type, buttons, notices and popover parts, and adds no new identity. The creature sleeps at the foot while voice is off (I13), as it does today.
- **The idea.** One choice before one press, and the rest while the download runs. Hearing is the only choice that changes the download, so it comes first. Install follows. The mic and the voice are set up while the files arrive, and the voice downloads first so that Play works early.

## The rule of a turn

Hearing finds the language of each turn by itself. Wisp answers:

1. in the language just spoken, when a kept voice speaks it, with that voice;
2. otherwise with the main voice, in the main voice's language.

The voices offered are Phonon's English voices, so the kept voice is the main one, and every answer is in English. A turn in Arabic or French gets an English answer. That is a normal case: the Voice step says `Wisp answers in English with the voice you keep, whatever language you speak to it.`, and nothing on any screen words it as a limit or as something to come.

## The walk, step by step

0. **In the chat.** `/incantation install` checks Node and uv and opens the page. In Codex and Antigravity the page is the MCP app, so the same wizard is there too. A missing uv stops in the chat, with the README's line and its next step.
1. **Welcome.** One sentence on the promise (nothing but the written-out words leaves the computer), then the steps with what each needs, and **Begin**. It says that nothing downloads before Install, and that the mic and the voice are set up while it runs.
2. **Hearing.** Two rows and no language to choose: Parakeet (English only, 662 MB, today's model) and Cohere Transcribe 2.0 nano (14 languages, about 520 MB, Apache-2.0), which hears every language it knows and finds which one was spoken. Cohere is chosen by default, because the proof of concept found its English as good as Parakeet's.
3. **Download.** Before the press: six parts with their sizes. Beside **Install**, in the sticky foot, the total and the time (`833 MB · about 2 minutes`) and `Pressing Install is your yes. Nothing downloads before it.` The hosts are not on screen (owner, in chat): they are listed under Open, for the spec. A disk without room is a refusal before the press, with its next step, and not a line on every install. Nothing needs a sign-in. After the press: one bar, and a row per part with its own state, the voice before the hearing model. A failed part has **Try again**, which carries on from where it broke off, while the other parts carry on. **Set up the mic** goes on without waiting.
4. **Mic.** The mics by name, never by number, and a live level under the chosen one (`Silent`, `Good`, `Too loud`). **Say a line** waits for the hearing model, says how far it has to go, and then writes out what it heard, labelled as the chat will label it (`You · <mic>`). A strip at the top shows the download, with **Details**.
5. **Voice.** Phonon's English voices, each with **Play**, and one kept: Everly by default. Until Phonon is on disk, Play is dashed and a line says how far it has to go. **Show all 37** opens the rest. **Finish** leads to Done.
6. **Done.** A summary of every choice, each with **Change**, what is on disk, and **Start listening**. Wisp greets first.

**Every later visit** opens on that summary, titled `Voice setup`. A change goes to its step and back. When it needs a new part, such as Cohere after Parakeet, the Download step shows that part alone, and its own Install is the yes for it.

**Ready for more voice languages, with nothing on screen about it.** The Voice step draws one list when the catalog holds one language. When it holds more, the same step draws a heading and a list per language, and the rule of a turn above already says which voice answers. Download would then hold that language's model as a part, before Install. No screen mentions any of this. Gradium told the owner that its other models are gated because they are in beta, and the owner keeps English voices alone until they are ungated (owner, in chat, through the lead).

## Rule change the spec must carry

**A press of Install on the page replaces the typed yes.** Today `SKILL.md`'s Install section has the person type a yes before the download, because on a first install no mic is open. With the wizard, the page shows the same plan (the parts, their sizes, the total and the time) and the press of **Install** is that yes. A later part gets its own plan and its own press. A heard turn still never starts a download. The spec states this, and `SKILL.md`'s Install section shrinks to checking Node and uv and opening the page.

## Decisions

The owner's, in chat on PR 956, through the lead:

1. Hearing takes no choice of language.
2. The voice sets the answer language, and there is no other choice of language.
3. No sign-in, no token in the app, no gated model, and no redistribution. Cohere's ONNX build from onnx-community is ungated and stays. Phonon's English model, `phonon-31m-en`, is ungated and gives the voices. Phonon's other models are gated and are not used.
4. No wording of a temporary limit: no "for now", "yet" or "coming soon".
5. No list of hosts on screen: the Download step keeps the parts, the total and the time.

The lead's picks, flagged:

6. Everything happens on the page. The chat keeps only the check of Node and uv.
7. Every step can be visited again, and nothing on disk downloads twice.

This design's picks, for the owner to confirm:

8. **Cohere is the default** hearing model on a first install. Parakeet stays one press away.
9. **The order is Hearing, Download, Mic, Voice.** Only Hearing changes what downloads. The mic and the voice are chosen while the files arrive, and the voice part downloads before the hearing model so that Play works early. No sample ships with the plugin, so nothing is redistributed.
10. **The step trail is words, not numbers.** Below about 380 px it becomes `Setup · Mic · 3 of 4`.
11. **Codex's small form** says `Voice is not set up` and `Press Expand to set it up.`

## Open, for the spec

- **The hosts.** Today's runtime plan contacts huggingface.co, us.aws.cdn.hf.co, registry.npmjs.org, github.com, release-assets.githubusercontent.com, objects.githubusercontent.com, pypi.org and files.pythonhosted.org. The spec keeps that list and checks it, and the page shows none of it.

- **Phonon's English catalog.** The real voice names (only Everly is real in the comp) and the line each voice says on Play.
- **Where `phonon-31m-en` downloads from,** and whether its size differs from today's 104 MB Phonon part.
- **Cohere's languages** come from its model card at build time.
- **The mic level before the runtime is on disk.** The browser page can read it from the browser. Codex and Antigravity hold no mic (I42), so there the level comes from the voice server's meter, which needs the addon part first. That part downloads second, in seconds.
- **Whether a line said in the mic test is kept.** The design keeps none.
