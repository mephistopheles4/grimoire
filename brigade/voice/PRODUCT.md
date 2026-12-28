# Product

<!-- impeccable:product-schema 1 -->

This is the product record of Incantation's voice page. The page's look is in [DESIGN.md](DESIGN.md), and its behaviour and safety are in the specs it names. Where they differ, the spec holds. The facts marked *lead's pick* came from the lead session on 2026-12-09 (GRIM-345), and the owner has not confirmed them yet. Those marked *owner, in chat* are the owner's words on PR 956, as the lead relayed them.

## Platform

web

## Users

- **The owner.** A solo developer who pairs with a coding agent by voice, hands-free, and looks at the page only now and then. One look has to answer three things: is the mic open, did it hear me right, and what did the chat say. The owner also comes back to setup to change the hearing model or the voice (*lead's pick*).
- **A newcomer** who has just installed the `grimoire` plugin and has never used Incantation. The setup wizard is mostly for them (*lead's pick*). They come in from a chat, with `/incantation install`, and they may not know what a runtime or a hearing model is.
- **Someone who joined by phone,** from a QR code or a link (docs/spec/incantation/03-modules.md). They can do what the person at the computer can, but for setup, which is about the computer.

## Product Purpose

Incantation turns a coding session into a session you talk with. It greets you, speaks short plain turns, listens all the time, and says back any request that changes something before it acts. The page shows the state of voice, starts, mutes and stops it, and shows what was said. With GRIM-345 the page also holds the whole setup: the person picks a hearing model, a mic and a voice, and watches the download. The chat only checks that Node and uv are there and opens the page.

Setup succeeds when a newcomer gets from `/incantation install` to a first heard turn without typing a command or reading the README, and when the owner can change one choice without downloading again what is already on disk (*lead's pick*).

## Positioning

Hearing and speaking run locally on the CPU, in the listener's own processes. No audio leaves the machine, and only the heard text reaches the model provider. The setup must keep that claim true and visible. The only network contact is the download, and nothing downloads before the person presses Install. The page shows the parts, the total and the time, and no list of hosts (*owner, in chat*). Nothing in setup asks for a sign-in, an account or a token, and no model is gated (*owner, in chat*).

## Operating Context

- **Where the page runs.** In Claude Code it opens in the Browser pane of Claude Desktop where there is one, and else in the default browser. On a Mac it opens in the default browser unless the owner typed `/incantation browser` (incantation C27). In Codex and Antigravity it is an MCP app inside the chat (docs/spec/incantation/03-modules.md), so the same wizard serves those apps. On a phone it is a joined copy with everything but the setup.
- **What comes before it.** The person types `/incantation install` in a chat. The chat checks Node and uv and opens the page. Today the whole install happens in the chat (`skills/incantation/SKILL.md`, Install), and the person types a yes before the download, a mic number and a voice id.
- **What the runtime is.** Six parts, with today's sizes from `setup.mjs runtime plan`: addon 9 MB, hearing 662 MB, detector 1 MB, python 190 MB, turn 9 MB, phonon 113 MB. They come from Hugging Face, npm, GitHub and PyPI. The plan reports the total download, the peak disk use and the expected time.
- **Hearing models.** Parakeet hears English only, and it is the model today. Cohere Transcribe 2.0 nano (q4 ONNX, about 520 MB, Apache-2.0) hears 14 languages, among them Arabic, French, German, Spanish and English. In the lead's proof of concept on 2026-12-09 it ran on CPU at Parakeet's speed with Parakeet's English accuracy, and it followed a switch of language in the middle of a sentence.
- **Voices.** Phonon speaks, from its English model `phonon-31m-en`, which downloads with no sign-in. It has 37 voices, and Everly is the default. Each voice speaks one language, in one accent. Phonon's other models are gated on Hugging Face, so setup does not use them (*owner, in chat*). The other languages speak with Kyutai's Pocket TTS, each added by a press of its own.

## Capabilities and Constraints

- **Strict page.** The page's Content Security Policy is `default-src 'none'`, with hashed scripts and styles and Trusted Types. It loads no font, image or script from elsewhere. A voice plays through the local voice server, never from a remote address.
- **The app's colours.** The page takes the app's colours when an app sends them, and keeps the panel's tokens (`../panel/DESIGN.md`) otherwise, in light and dark.
- **Sizes.** The page works from 300 px wide, and it has a low-pane form under 420 px high.
- **A press confirms.** A press of Install on the page replaces the typed yes before the download. That changes the rule in `SKILL.md`'s Install section, and the spec must carry the change.
- **Revisitable.** Every step can be opened again later. A part already on disk is not downloaded again (*lead's pick*).
- **Hearing takes no language choice.** The hearing model hears every language it knows and finds which one was spoken, each turn (*owner, in chat*).
- **The voice sets the answer language.** Setup has no separate choice of language: the person keeps a voice. Each turn, Wisp answers in the language just spoken when a kept voice speaks it, and otherwise with the main voice, in its language (*owner, in chat*). A turn in a language that the person has not added gets an English answer. That is a normal case, and no screen words it as a limit or as something to come.
- **No sign-in, no token, no redistribution.** Setup never asks for a Hugging Face sign-in or a token, uses no gated model, and ships no model output of its own, such as rendered voice samples (*owner, in chat*).
- **Refusals name their next step,** as `AGENTS.md`'s Refusals section asks.
- **Open:** whether a mic test keeps a sample of audio, and how long, is not decided. The proof of concept says nothing about it.

## Brand Commitments

- The name is **Incantation**, and its familiar is **Wisp** by default (the owner can rename it).
- The words are plain, in short sentences, one fact at a time, with the panel's terms and none of its jargon.
- The creature from the owner's website lives under the page. The owner approved it on a demo (brigade/voice/DESIGN.md).
- The page looks like the Brigade panel, and its rules I1 and on are in [its full design](.impeccable/design-full.md).

## Evidence on Hand

- `states.html`: every state of the voice page, in light and dark, run with made-up answers.
- `speakers.html`: the prototype of who is speaking, which the owner approved.
- `skills/incantation/README.md` and the demo video linked there.
- The proof-of-concept numbers above come from the lead's session and are not yet in a committed benchmark. Do not cite other figures.

## Product Principles

1. **Local is the promise.** Every screen that touches the network says what it downloads and how much. Nothing else leaves the machine.
2. **One press, one consequence.** A press that downloads or changes the mic says what it will do before it does it, and the person can see that it happened.
3. **Hear before you choose.** Mics and voices are picked by ear and by eye, never by number or id.
4. **Come back without cost.** Changing one choice never makes the person redo or download again the rest.
5. **The page is glanced at.** State comes first and stays in sight. Detail waits until the person asks for it.

## Accessibility & Inclusion

- A screen reader reads every state. The live region stays quiet, because a loudspeaker's words go into the mic (DESIGN.md, I24).
- Lines run in their own direction (`dir="auto"`), so Arabic and Hebrew read right.
- Reduced motion gets still pictures.
- The README advises a headset, also for screen-reader users.
