# The Incantation film: the script

147 seconds, 1920 × 1080. [`lines.json`](lines.json) holds the lines as they are spoken, and [`index.html`](index.html) the film.

One evening in one house. Robin makes dinner while a web page for Sam's bakery gets finished on the computer in the other
room. The house stands as one drawing with three rooms, the camera moves between them, and the light shows which room is
spoken of. Every person, name, file and page in it is made up.

## Voices

| Who | Voice | Made |
| --- | --- | --- |
| Narrator | Fenrir | OpenRouter |
| Robin, the person | Vindemiatrix | OpenRouter |
| Wisp, which is Claude | Everly | on this computer |
| Sam, who joins by phone | Achird | OpenRouter |
| Chef, the first chat to join | Preston (Incantation gives this voice here) | on this computer |
| Pippa, the second chat to join | Pippa (Incantation gives this voice here) | on this computer |

## Pace, light and walks

Each thing that happens gets a moment of its own: it is named, it happens, it stands long enough to be read, and then the
next one starts. The room comes from pauses. No recording is sped up or slowed down.

The room that is spoken of is lit, and the others are dim. Robin and Sam are one figure each, and walk from room to room
through the doors. The camera waits until a walk from one room to another is over.

"A minute earlier" shows Robin leaving the pot, walking to the desk and sitting down. The walk starts where scene 1 left
Robin, so the eye follows one person from the kitchen to the computer, and the label says when. Starting the scene with
Robin already at the desk would make them jump from one room to the other.

## Scenes

### 1. Dinner calls (0 to 9 s)

The whole house in the evening, and the name of the film in the sky. The kitchen lights up, with Robin in it. Then the
light goes to the room with the computer.

- **Narrator:** Dinner needs you in the kitchen.
- **Narrator:** Your work is on the computer in the other room.

### 2. The phone joins (9 to 35 s)

A minute earlier. Robin walks to the desk and sits down. Then one step at a time: Robin types /incantation, the voice starts
and says hello, Robin opens Multiplayer voice and turns it on, the code shows, the phone scans it, Robin presses Join, and
Robin's phone stands in the list.

- **Narrator:** Start Incantation.
- **Wisp:** Hi. I'm listening. What shall we look at?
- **Narrator:** Turn on the room.
- **Narrator:** Then join with your phone.

### 3. In the kitchen (35 to 56 s)

Robin gets up, carries the phone to the kitchen and leans it on a jar beside the pot. The creature on it moves with each
voice.

- **Narrator:** Take it with you.
- **Robin:** Wisp, how is the bakery page coming along?
- **Wisp:** Nearly done. Only the order form is still being tested.
- **Narrator:** You cook. The work goes on.

### 4. Sam joins (56 to 70 s)

The light and the camera go to the sofa. Sam presses Join on another phone, and an S shows whose voice is heard.

- **Narrator:** It's Sam's bakery, so Sam joins too, from the sofa.
- **Sam:** Wisp, on Sundays we close at four, not five.
- **Wisp:** I'll change that now.

### 5. Two more chats join (70 to 92 s)

Robin asks for the first chat by voice. Sam opens the list on the phone: Chef comes into it and speaks. Then Sam adds the
second one there, and Pippa speaks.

- **Robin:** Wisp, bring the chef in.
- **Wisp:** Bring Chef in?
- **Robin:** Yes.
- **Chef:** Chef here.
- **Narrator:** Your other chats can join, each with a voice of its own.
- **Pippa:** Pippa here.

### 6. Say a name (92 to 107 s)

The page on the computer lists who is in the room. Robin asks across the kitchen, and the chat with that name answers.

- **Robin:** Pippa, does the order form work on a phone?
- **Pippa:** It does now. All twelve tests pass.
- **Narrator:** Say a name, and that one answers.

### 7. It waits for a yes (107 to 130 s)

The empty desk. The chat says back what it will do, and nothing happens while the narrator says why. Sam says yes, the page
goes online, and it shows on the computer's screen.

- **Robin:** Wisp, put it online.
- **Wisp:** So I put the bakery page online. Shall I?
- **Narrator:** Before a big step, it asks, and waits for a clear yes.
- **Sam:** Go ahead.
- **Wisp:** It's online.

### 8. Dinner is ready (130 to 147 s)

The whole house again, with every room lit. Sam gets up from the sofa and walks to the kitchen, to two full plates.

- **Robin:** That's all.
- **Narrator:** Dinner is ready, and so is the page.
- **Narrator:** Incantation. Think out loud together.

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
- The page, its popup and its creature are the real ones from [`brigade/voice`](../../brigade/voice/DESIGN.md),
  with made-up data.

Left out of the pictures: a phone's browser shows a certificate warning the first time, which Robin and Sam go past. The
phone's camera and the check mark after Join are drawn for the film, and so is the green frame around a new row in a list.
