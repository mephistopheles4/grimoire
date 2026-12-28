# Incantation uses one local speech runtime

The owner wants voice on this machine without a separate speech service. All of it
runs on the CPU, in one install, but for the added languages, below:

- **To hear,** Parakeet through sherpa-onnx, unless the owner picks Cohere
  Transcribe, which runs in a Python worker
  ([ADR 0050](0050-incantation-hears-many-languages-and-answers-in-a-kept-voice.md)).
- **To speak,** Phonon.

One runtime gives setup and support one path, and avoids the upkeep of a separate
speech service. CPU operation trades faster synthesis for
a smaller set of platform builds and libraries to support.

The Phonon worker needs an isolated Python environment, so setup requires
`uv` before downloading the runtime. An install without speech would leave
voice unusable. The engine and profile seams remain available for a later
choice without making a second engine part of this installation.

The languages beside English are that later choice. Phonon speaks English only, so
French, and any other, comes from Kyutai's Pocket TTS, a second engine a person may
add one language at a time: commands of its own, a folder for each language, and one
Python layer that they share, with nothing of it in an install without them. Its
upkeep is four more lock files, a CI step on each system and a weekly look at its
files. A language loads at the first turn in it, so a talk in English starts nothing
of it.

A person may also add Pocket TTS's own English and pick one of its voices in place of Phonon's.
Only then does a talk in English start that second engine.
The two load side by side, and `ready` waits up to 10 s for the picked voice, so the greeting is in it.
Phonon stays: it speaks when that voice takes longer, whenever it fails, and for each joined chat.

## How this was decided

- **2026-12-09.** GRIM-363 recorded it, in place of the Voicebox service and a
  second local engine for Kokoro.
- **2026-12-23.** GRIM-614 added the hearing model the owner can pick (0050).
- **2026-12-27.** GRIM-823 added French as a part of its own.
- **2026-12-27.** GRIM-823 added Pocket TTS's English, picked by hand. The owner, as the oracle
  passed it on: "And I think I also want English."
- **2026-12-28.** GRIM-841 made `ready` wait for the picked voice. Before, the greeting came in Phonon's.
  In a container with 2 or 4 CPUs, that voice was up about 3 s after Phonon.
