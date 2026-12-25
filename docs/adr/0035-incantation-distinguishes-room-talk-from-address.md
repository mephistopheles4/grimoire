# Incantation distinguishes room talk from address

An open multiplayer room lets everyone in it steer the chat while people also talk
to each other. Incantation uses an explicit familiar-name address for group
acknowledgments by default. Anyone in the room can invite proactive
group replies, end voice with a whole-turn closing phrase, and answer a
say-back. This leaves the chat out of room conversation
unless addressed or invited in, while keeping it responsive when called on.

Inferring whether every turn is for the chat would make ordinary room talk
trigger cues or replies unpredictably. Name gating is a rule for when the
chat joins in, and not for who may say something
([ADR 0023](0023-multiplayer-voice-everyone-steers-talks-and-hears.md)).

## How this was decided

- 2026-12-25 (GRIM-724): anyone in the room may invite proactive replies, end voice and
  answer a say-back, since joining is the only gate.
