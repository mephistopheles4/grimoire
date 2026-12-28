# Setup in the voice page: the design

This is the design of Incantation's setup wizard on the voice page (GRIM-345), as signed off before the build. The wizard is built, and what holds today is in [incantation C57 to C67](../../docs/spec/incantation/04-claims.md). [`setup.html`](setup.html) beside this file draws every step in light and dark, at the width of the page beside a chat. `setup.html?walk` is the same flow as one clickable page. Product facts are in [PRODUCT.md](PRODUCT.md), and the page's look and rules are in [DESIGN.md](DESIGN.md).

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

The main voice is one of Phonon's English voices, or one of Pocket TTS's when the person adds and picks it, and the person can add other languages, each with a voice of its own. A turn in a language that is not added gets an English answer. That is a normal case: the Voice step says `Wisp answers in the language you speak when you have added it here, and in English when not.`, and nothing on any screen words it as a limit or as something to come.

## The walk, step by step

0. **In the chat.** `/incantation install` checks Node and uv and opens the page. In Codex and Antigravity the page is the MCP app, so the same wizard is there too. A missing uv stops in the chat, with the README's line and its next step.
1. **Welcome.** One sentence on the promise (nothing but the written-out words leaves the computer), then the steps with what each needs, and **Begin**. It says that nothing downloads before Install, and that the mic and the voice are set up while it runs.
2. **Hearing.** Two rows and no language to choose: Parakeet (English only, 662 MB, today's model) and Cohere Transcribe 2.0 nano (14 languages, about 520 MB, Apache-2.0), which hears every language it knows and finds which one was spoken. Cohere is chosen by default, because the proof of concept found its English as good as Parakeet's.
3. **Download.** Before the press: six parts with their sizes. Beside **Install**, in the sticky foot, the total and the time (`833 MB · about 2 minutes`) and `Pressing Install is your yes. Nothing downloads before it.` The hosts are not on screen (owner, in chat): they are listed under Answers. A disk without room is a refusal before the press, with its next step, and not a line on every install. Nothing needs a sign-in. After the press: one bar, and a row per part with its own state, the voice before the hearing model. A failed part has **Try again**, which carries on from where it broke off, while the other parts carry on. **Set up the mic** goes on without waiting.
4. **Mic.** The mics by name, never by number, and a live level under the chosen one (`Silent`, `Good`, `Too loud`). **Say a line** waits for the hearing model, says how far it has to go, and then writes out what it heard, labelled as the chat will label it (`You · <mic>`). A strip at the top shows the download, with **Details**.
5. **Voice.** Phonon's English voices, each with **Play**, and one kept: Everly by default. Until Phonon is on disk, Play is dashed and a line says how far it has to go. **Show all 37** opens the rest. Under them a row for each language that can be added (claims C160 and C161). **Finish** leads to Done, also while a language downloads.
6. **Done.** A summary of every choice, each with **Change**, what is on disk, and **Start listening**. Wisp greets first.

**Every later visit** opens on that summary, titled `Voice setup`. A change goes to its step and back. When it needs a new part, such as Cohere after Parakeet, the Download step shows that part alone, and its own Install is the yes for it.

**Other languages.** The Voice step draws a heading and a list per language. A language is no part of Install: its own **Add** shows the size first and is the yes for it. Phonon's other models are gated, so the added languages speak with Kyutai's Pocket TTS, which needs no sign-in (GRIM-823). Pocket TTS's own English is a row of the same kind right under the English list, and its voices and that list are one choice.

## The yes to a download

**A press of Install on the page is the yes to the download** ([ADR 0049](../../docs/adr/0049-incantation-installs-on-the-owners-press-in-the-page.md)). The page shows the same plan (the parts, their sizes, the total and the time) and the press of **Install** is that yes. A later part gets its own plan and its own press. **Play** on a voice not on this computer is the yes for that one file. A heard turn never starts a download.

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

This design's picks:

8. **Cohere is the default** hearing model on a first install. Parakeet stays one press away.
9. **The order is Hearing, Download, Mic, Voice.** Only Hearing changes what downloads. The mic and the voice are chosen while the files arrive, and the voice part downloads before the hearing model so that Play works early. No sample ships with the plugin, so nothing is redistributed.
10. **The step trail is words, not numbers.** Below about 380 px it becomes `Setup · Mic · 3 of 4`.
11. **Codex's small form** says `Voice is not set up` and `Press Expand to set it up.`

## Answers

What the design left open, as built:

- **The hosts.** The install contacts huggingface.co, us.aws.cdn.hf.co, registry.npmjs.org, github.com, release-assets.githubusercontent.com, objects.githubusercontent.com, pypi.org and files.pythonhosted.org. The page shows none of them.
- **The voices.** Phonon's English catalog is 37 voices from `gradium/phonon-voices`, pinned, Apache-2.0 and ungated. The list draws the first six, Everly first, and **Show all 37** for the rest. On Play each greets by the name the person gave Wisp and asks one short thing, both picked at random.
- **`phonon-31m-en`** is the Phonon part that was there before the wizard, unchanged.
- **The mic level** comes from the voice server's own capture in every app, since no app frame holds the mic.
- **A line said in the mic test** is kept nowhere.
