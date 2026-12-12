# Incantation hears many languages, and answers in a kept voice

Recorded in GRIM-374 from spec 0054, still in force.

**The need.** Parakeet hears English. The owner wanted to speak other languages
without a sign-in, on the CPU, through the same local runtime.

**Decision.** The owner can choose Cohere Transcribe as the hearing model, from
a pinned, ungated ONNX build, and the wizard offers it first. A settings file
that names no hearing model hears with Parakeet, so an older settings file
reads the same. With Cohere, each turn carries its language. Wisp answers in
the language just spoken when a kept voice speaks it, and otherwise in the main
voice's language, and the delivery tells the chat which.

**What it costs.** The kept voices speak English today, so a turn in another
language gets its answer in English, with the chat told so. A settings file that
names Cohere is refused by a grimoire from before the key, so choose Parakeet
with `setup.mjs choose` before going back to one.

**Alternatives.** A cloud recognizer would send audio off the machine. Making
Cohere the default for every settings file would change what an older install
hears without the owner's choice.
