# Incantation uses one local speech runtime

The owner wants voice on this machine without a separate speech service. All of it
runs on the CPU, in one install:

- **To hear,** Parakeet through sherpa-onnx, unless the owner picks Cohere
  Transcribe, which runs in a Python worker
  ([ADR 0050](0050-incantation-hears-many-languages-and-answers-in-a-kept-voice.md)).
- **To speak,** Phonon.

One runtime gives setup and support one path, and avoids the upkeep of a separate
speech service and a second voice engine. CPU operation trades faster synthesis for
a smaller set of platform builds and libraries to support.

The Phonon worker needs an isolated Python environment, so setup requires
`uv` before downloading the runtime. An install without speech would leave
voice unusable. The engine and profile seams remain available for a later
choice without making a second engine part of this installation.

## How this was decided

- **2026-12-09.** GRIM-363 recorded it, in place of the Voicebox service and a
  second local engine for Kokoro.
- **2026-12-23.** GRIM-614 added the hearing model the owner can pick (0050).
