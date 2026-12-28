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

**French** is the second language that Wisp speaks (GRIM-823), when the person has
added it, and the first of those that Kyutai's voices can speak: the code takes any
of them as data, by the same rules. The delivery then says `spoken fr answer fr`. The line's own words choose
the voice, and no setting pins it: `py3langid` tells French from English and from each other language added, and a line
of four words or fewer, too short to tell, goes by the language last heard. One
voice reads a whole line. When a language can't speak, Wisp says so once and answers in
English. German, Spanish, Portuguese, Italian and Dutch came next, by the same rules.

**What it costs.** A turn in any other language gets its answer in English, with the
chat told so. After a turn in an added language, its voice reads a short English line. A settings file that
names Cohere is refused by a grimoire from before the key, so choose Parakeet
with `setup.mjs choose` before going back to one.

**Alternatives.** A cloud recognizer would send audio off the machine. Making
Cohere the default for every settings file would change what an older install
hears without the owner's choice.

## How this was decided

- 2026-12-27 (GRIM-823): Wisp speaks French too, where every answer was in English. The
  owner chose Kyutai's own `pocket-tts` over a lighter copy of it, by voice, as the lead
  relayed: "If it's gonna be easier to just use the bigger version and get all the voices
  and languages, then let's do that instead, no?"
- 2026-12-27 (GRIM-823): German, Spanish, Portuguese, Italian and Dutch joined French. The owner, as
  the oracle passed it on: "We should simply support all the languages that the model allows".
