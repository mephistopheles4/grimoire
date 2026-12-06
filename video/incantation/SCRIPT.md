# How Incantation works: the script

A first cut, 97 seconds, 1920 × 1080. One voice turn is the spine: the viewer
starts voice, asks what is failing, hears the answer, asks for a fix, says yes,
talks over Claude, and ends it. Every name, file and test in it is made up.

Three Phonon voices, made on this computer: **Preston** narrates, **Everly** is
Claude (the voice Incantation speaks with), and **Harper** is you. The lines
themselves are in [`lines.json`](lines.json); the times are in
[`index.html`](index.html).

On screen: a Claude Code chat on the left, and on the right the Incantation page
as it opens in a browser ([spec 0028](../../docs/spec/0028-voice-page-in-a-browser.md)),
re-created at video size, with the page's own creature moving by its state and
by the voices' loudness.

## Scenes

| # | Time | What shows | What is said |
| --- | --- | --- | --- |
| 1 | 0–7 s | Title: **incantation.** A familiar at your shoulder. | Narrator: "You're deep in a branch, and your hands are busy. What if you could just ask your coding session, out loud?" |
| 2 | 7–17 s | The chat; `/incantation` is typed. The page slides in: **Starting**, then **Listening**. The first line said appears on the page and in the chat's mic band. | Narrator: "Type slash incantation. It warms up its voice on your own machine, and opens the mic." Claude: "Hi. I'm listening. What shall we look at?" |
| 3 | 17–25 s | Diagram: mic, echo canceller, speech detector, loudness gate, each as it is named. A meter follows your voice. Page: **Hearing**. | Narrator: "Every thirty milliseconds, it strips out the echo of its own voice, and checks that you are really speaking." You: "What's failing on this branch?" |
| 4 | 25–35 s | Diagram: "You speak", then 1.5 s of quiet filling up, then "One sec.". A second bar: +2.5 s if you sound unfinished, up to 3 times. Page: **Thinking**. Your words reach the chat as a `[voice]` message. | Claude: "One sec." Narrator: "When you pause, it waits a moment. If you sound unfinished, it waits longer. It never cuts you off sooner." |
| 5 | 35–42 s | Diagram: your computer (mic, Parakeet, Phonon) and Claude beside it, joined by "text only". Then: "No audio leaves your machine." | Narrator: "Parakeet turns your words into text, right on your computer. Only the text goes to Claude. No audio leaves your machine." |
| 6 | 42–53 s | The chat lists the two failing tests. Page: **Speaking**; the creature swells with Claude's voice. | Claude: "Two unit tests in the gate module failed on the timeout check. Want the details?" Narrator: "Claude answers out loud, one short fact at a time, and Phonon speaks it, locally too." |
| 7 | 54–71 s | Your request, Claude's say-back with the label **It says it back first**, your "Go ahead." with **Acts only on a clear yes**. Page: **Working**; the chat shows the edit and the test run, 12 passed. | You: "No, fix the timeout check, and run the suite again." Claude: "So you want me to fix the timeout check in the gate tests, and run the suite again. Shall I?" You: "Go ahead." Narrator: "Anything that changes your work, it says back first, and it acts only on a clear yes." |
| 8 | 71–86 s | Claude starts its report; you talk over it, and it stops mid-word. Label: **You talked over it. It stopped at once.** Claude files the issue. | Claude: "Fixed the check, and all twelve tests passed. While I was in there, I noticed the…" You: "Thanks. File an issue to tidy the gate's timeouts later." Claude: "I'll file that as a new issue now." Narrator: "Talk over it at any time. It stops at once, and listens." |
| 9 | 86–97 s | The chat: "Stopped listening." The page: **Voice is off**, "You ended it by voice." End card: **incantation.** Think out loud together. Hearing and speaking run on your own computer. What is heard reaches the model as text. | You: "That's all." Narrator: "Say that's all, and the mic closes. Incantation. Think out loud together." |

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

- OpenRouter voices in place of Phonon.
- Music and sound on the visible actions.
- Splitting `index.html` into one file a scene, as HyperFrames' lint suggests.
- A "Looking into it." spinner word after the later turns, as the README's
  example has.
