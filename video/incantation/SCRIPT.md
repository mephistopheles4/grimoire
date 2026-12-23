# How Incantation works: the script

A fourth cut, 119 seconds, 1920 × 1080. The hook is being away from the desk:
you're in the kitchen making dinner, and by voice you keep the work on your
computer moving. One voice turn is the spine: you start voice before you step
away, ask how the tests went, hear the answer, ask for a fix, say yes, talk
over Claude, and end it. Every name, file and test in it is made up.

This cut shows an earlier timing: 1.5 s of quiet, the cue right after it, and up
to three holds. The [README](../../skills/incantation/README.md) has today's.

Three voices. **Everly** is Claude: the Phonon voice Incantation speaks
with, made on this computer, so Claude sounds as it does in a real session.
**Fenrir** narrates, calm and steady, and **Vindemiatrix** is you, warm and
relaxed; both are Gemini 3.8 Flash TTS voices, made through OpenRouter. The lines
themselves are in [`lines.json`](lines.json); the times are in
[`index.html`](index.html).

On screen: a Claude Code chat on the left, and on the right the Incantation page
as it opens in a browser ([Incantation modules](../../docs/spec/incantation/03-modules.md)),
re-created at video size, with the page's own creature moving by its state and
by the voices' loudness.

## Scenes

| # | Time | What shows | What is said |
| --- | --- | --- | --- |
| 1 | 0–9 s | Title: **incantation.** A familiar at your shoulder. Keep your work moving while you're away from the desk. | Narrator: "You're in the kitchen, making dinner, and your work is on the computer in the other room. What if you could keep it moving, out loud?" |
| 2 | 9–23 s | Over the whole desk, for the rest of the film: **You: in the kitchen, making dinner** · Claude Code: on the computer in the other room. The chat; `/incantation` is typed. The page slides in: **Starting**, then **Listening**. The first line said appears on the page and in the chat's mic band. | Narrator: "Before you step away, type slash incantation. It warms up its voice on your own computer, and opens the mic." Claude: "Hi. I'm listening. What shall we look at?" |
| 3 | 23–33 s | Diagram: mic, echo canceller, speech detector, loudness gate, each as it is named. A meter follows your voice. Page: **Hearing**. | Narrator: "Every thirty milliseconds, it strips out the echo of its own voice, and checks that you are really speaking." You: "How did the test run go?" |
| 4 | 33–45 s | Diagram: "You speak", then 1.5 s of quiet filling up, then "One sec.". A second bar: +2.5 s if you sound unfinished, up to 3 times. Page: **Thinking**. Your words reach the chat as a `[voice]` message. | Claude: "One sec." Narrator: "When you pause, it waits a moment. If you sound unfinished, it waits longer. It never cuts you off sooner." |
| 5 | 45–55 s | Diagram: your computer (mic, Parakeet, Phonon) and Claude beside it, joined by "text only". Then: "No audio leaves your machine." | Narrator: "Parakeet turns your words into text, right on your computer. Only the text goes to Claude. No audio leaves your machine." |
| 6 | 55–68 s | The chat lists the two failing tests. Page: **Speaking**; the creature swells with Claude's voice. | Claude: "Two tests failed, both on the same timeout. Want the details?" Narrator: "Claude answers out loud, one short fact at a time, and Phonon speaks it, locally too." |
| 7 | 68–87 s | Your request, Claude's say-back with the label **It says it back first**, your "Go ahead." with **Acts only on a clear yes**. Page: **Working**; the chat shows the edit and the test run, 12 passed. | You: "No, fix the timeout, and run them again." Claude: "So you want me to fix the timeout, and run the tests again. Shall I?" You: "Go ahead." Narrator: "Anything that changes your work, it says back first, and it acts only on a clear yes." |
| 8 | 88–103 s | Claude starts its report; you talk over it, and it stops mid-word. Label: **You talked over it. It stopped at once.** Claude files the issue. | Claude: "Fixed it, and all twelve tests passed. While I was in there, I noticed the…" You: "Thanks. File an issue to tidy the timeouts later." Claude: "I'll file that as a new issue now." Narrator: "Talk over it at any time. It stops at once, and listens." |
| 9 | 103–120 s | The chat: "Stopped listening." The page: **Voice is off**, "You ended it by voice." End card: **incantation.** Think out loud together. Hearing and speaking run on your own computer. What is heard reaches the model as text. | You: "That's all." Narrator: "Say that's all, and the mic closes. Dinner's ready, and so is the work. Incantation. Think out loud together." |

## Where each claim comes from

- The 30 ms frames, the echo canceller, the speech detector and the loudness
  gate; the 1.5 s pause and the 2.5 s hold, up to three times; Parakeet and
  Phonon on the CPU; text only to the model's provider; the say-back and the
  clear yes; barge-in; "that's all": [Incantation's README](../../skills/incantation/README.md),
  "How a turn works" and "What a session feels like".
- The page's states, its words ("The mic is open", "Voice is off", "You ended
  it by voice.") and its look: [`brigade/voice/DESIGN.md`](../../brigade/voice/DESIGN.md).
- Filing an issue in your own tracker is said back and done in the same turn,
  with no wait for a yes: the README, "Easily undone acts go on".

## Left for the polish pass

- A brisker narrator: Fenrir's calm delivery made the film 20 s longer than cut 2.
- Music and sound on the visible actions.
- Splitting `index.html` into one file a scene, as HyperFrames' lint suggests.
- A "Looking into it." spinner word after the later turns, as the README's
  example has.
