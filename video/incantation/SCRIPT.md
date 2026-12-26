# The Incantation film: the script

The fifth cut, about 85 seconds, 1920 × 1080. Waiting for the owner's yes: no voice is made and nothing is rendered.
[`index.html`](index.html) and [`lines.json`](lines.json) still hold the fourth cut, and change after that yes.

One evening in one house. Robin makes dinner while a web page for Sam's bakery gets finished on the computer in the other
room. The house stands as one drawing with three rooms, and the camera moves between them. Every person, name, file and
page in it is made up.

## Voices

| Who | Voice | Made |
| --- | --- | --- |
| Narrator | Fenrir, as before | OpenRouter |
| Robin, the person | Vindemiatrix, as before | OpenRouter |
| Wisp, which is Claude | Everly, as before | on this computer |
| Sam, who joins by phone | Achird, friendly (proposed) | OpenRouter |
| Chef, the first chat to join | Preston (Incantation gives this voice here) | on this computer |
| Pippa, the second chat to join | Pippa (Incantation gives this voice here) | on this computer |

## Scenes

### 1. Dinner calls (0 to 9 s)

The whole house in the evening. The computer glows in an empty room. Robin is in the kitchen. The name of the film stands in the sky.

- **Narrator:** Dinner needs you in the kitchen. Your work is on the computer in the other room. Take it with you.

### 2. The phone joins (9 to 19 s)

A minute earlier, at the desk. Robin types /incantation and turns on Multiplayer voice. The phone scans the code and joins.

- **Narrator:** Start Incantation, turn on the room, and join with your phone.
- **Wisp:** Hi. I'm listening. What shall we look at?

### 3. In the kitchen (19 to 30 s)

The phone leans on a jar beside the pot. The creature on it moves with each voice.

- **Robin:** Wisp, how is the bakery page coming along?
- **Wisp:** Nearly done. Only the order form is still being tested.
- **Narrator:** You cook. The work goes on.

### 4. Sam joins (30 to 42 s)

The camera moves on to the sofa. Sam has joined with another phone, and an S shows whose voice is heard.

- **Narrator:** It's Sam's bakery, so Sam joins too, from the sofa.
- **Sam:** Wisp, on Sundays we close at four, not five.
- **Wisp:** I'll change that now.

### 5. Two more chats join (42 to 55 s)

Robin asks for the first chat by voice. Sam adds the second one from the list on the phone.

- **Robin:** Wisp, bring the chef in.
- **Wisp:** Bring Chef in?
- **Robin:** Yes.
- **Chef:** Chef here.
- **Narrator:** Your other chats can join, each with a voice of its own.
- **Pippa:** Pippa here.

### 6. Say a name (55 to 65 s)

The page on the computer lists who is in the room. Robin asks across the kitchen, and the chat with that name answers.

- **Robin:** Pippa, does the order form work on a phone?
- **Pippa:** It does now. All twelve tests pass.
- **Narrator:** Say a name, and that one answers.

### 7. It waits for a yes (65 to 76 s)

The empty desk. The chat says back what it will do, and nothing happens until Sam's yes. Then it goes on.

- **Robin:** Wisp, put it online.
- **Wisp:** So I put the bakery page online. Shall I?
- **Sam:** Go ahead.
- **Narrator:** Before a big step, it asks, and waits for a clear yes.

### 8. Dinner is ready (76 to 86 s)

The whole house again. Robin and Sam stand at two full plates, and the bakery page is on the screen.

- **Wisp:** It's online.
- **Robin:** That's all.
- **Narrator:** Dinner is ready, and so is the page. Incantation. Think out loud together.

## Where each claim comes from

All from [Incantation's README](../../skills/incantation/README.md), unless another file is named:

- Phones join from the QR code, on the same Wi-Fi, and everyone who joins hears the others: "Multiplayer voice".
- With a phone in the room Wisp answers to its name, so each line to it starts with "Wisp". The first words after its own
  question need no name: "Group rooms" in [`tuning.md`](../../skills/incantation/references/tuning.md).
- "Bring Chef in?", then a yes; the list with **Add**; up to three more chats, each with its own voice; the chat that is
  named answers: "Other chats in the room". "Chef here." is the listener's own line, and a chat added from the list goes by
  its voice's name, here Pippa.
- A change to a file on your own computer is done at once, and putting a page online waits for a yes, which may come from
  anyone who joined: "What a session feels like" and "Multiplayer voice".
- "That's all" ends voice for everyone.
- The page, its popup and its creature in the stills are the real ones from [`brigade/voice`](../../brigade/voice/DESIGN.md),
  with made-up data.

Left out of the pictures: a phone's browser shows a certificate warning the first time, which Robin and Sam go past.
