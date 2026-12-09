# Incantation uses one local speech runtime

The owner wants voice on this machine without a separate speech service.
Incantation uses Parakeet through sherpa-onnx to hear and Phonon to speak.
Both run on the CPU. One runtime gives setup and support one path and avoids
the upkeep of the separate Voicebox service and a second local voice engine
for Kokoro. CPU operation trades faster synthesis for a smaller set of
platform builds and libraries to support.

The Phonon worker needs an isolated Python environment, so setup requires
`uv` before downloading the runtime. An install without speech would leave
voice unusable. The engine and profile seams remain available for a later
choice without making a second engine part of this installation.
