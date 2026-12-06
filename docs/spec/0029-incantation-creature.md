# Spec: the creature on the Incantation page

Status: Draft. Built in GRIM-177 together with this text: the owner asked for the build to start right away. In force when the owner merges it.

Request: GRIM-177. It changes the picture of the page of [spec 0023](0023-incantation-page.md) (S6.3), how often the page asks while voice is on (S6.4), and what the listener writes as loudness while it speaks. The page in a browser of [spec 0028](0028-voice-page-in-a-browser.md) gets it too.

Tier: Standard. No label of the sensitive list matches.

<!-- toc -->

- [S1. What it is for](#s1-what-it-is-for)
- [S2. The creature](#s2-the-creature)
- [S3. The loudness of Claude's voice](#s3-the-loudness-of-claudes-voice)
- [S4. The page around it](#s4-the-page-around-it)
- [S5. Where it can't move](#s5-where-it-cant-move)
- [S6. What it costs](#s6-what-it-costs)
- [S7. Hide on the mic band](#s7-hide-on-the-mic-band)
- [S8. How it is built](#s8-how-it-is-built)
- [S9. Claims](#s9-claims)
- [S10. Not in this version](#s10-not-in-this-version)

<!-- /toc -->

## S1. What it is for

**Objective.** The wave on the Incantation page goes, and the creature of the owner's website comes in its place. It lives under the whole page and shows by how it moves what voice is doing.

The owner's words: "I think the creature on my website looks much better. Use it as a visualizer." On the demo, where it lives under the page: "I really love the result with under the page. It's like 10 on 10." On how it moves: "I actually don't want any of the animations predetermined. They could have like some vague shape that they should follow in general, but I really want some randomness and really making it feel like it's alive, you know, it's a creature."

**The picture to match** is the newest demo on the item, `creature-voice-demo-2.html`, with **Under the page** chosen.

**Trade-off.** Interaction capability against performance efficiency: a living picture costs a graphics card work for as long as it moves. The owner's word decides for the picture, and S6 keeps the cost down where nobody would see the difference.

## S2. The creature

1. **Six states.** Each has its own rough shape, colours and motion:

   | State | Shape |
   | --- | --- |
   | Listening | It wanders about the page |
   | Hearing | It draws out thin, and each loud moment of the mic runs along it from head to tail. Its head stays at the top middle ([spec 0035](0035-voice-page-shows-who-said-what.md), S4) |
   | Thinking | It turns in on itself and coils |
   | Working | It stretches out and travels fast |
   | Speaking | It gathers in one place, swells with Claude's voice, and rings run out from it |
   | Muted | It sinks to the foot of the page, goes grey and all but stops |

   Starting, stopping and no answer look like muted. The state word says which it is.
2. **No fixed path.** A state gives only the rough shape. Where it goes, how fast, how tight it winds and how fat each part is come from random values that change smoothly. No two runs are the same.
3. **The loudness** is the listener's 24 digits, as before. The page plays the new ones at the pace they were measured.
4. **The colours** are the demo's, on the page's own ground, light or dark, or the colour that the app gives the page.

## S3. The loudness of Claude's voice

1. While a line plays, the listener writes **that line's loudness** into its row of digits, and not the mic's. It measures the sound that it hands to the player, one mic frame's length at a time. The scale, the file and its one line stay as they are, so every reader goes on working.
2. When the person talks over the line, the state is `hearing`, and the digits are the mic's again.
3. With the mic muted the digits stay zero, also while Claude speaks. The state is `muted` then, as today.
4. A spoken line is nearly as loud in each quarter second as in the next: 6 to 8 of 8 in two measured lines. So the page spreads those out, and each digit is one swell.
5. The short cue word between turns is not measured.

The band in the chat keeps its wave, which stands still while Claude speaks, as before. For up to six seconds after a line, the older part of the wave is the end of that line.

## S4. The page around it

1. **The text stays readable.** The creature is at its full strength only in an empty place between the state and the buttons, and faint under everything else. Each text on it has a contrast of at least 4.5 to 1.
2. **What was said scrolls in a box of its own.** The part above it lets the creature through, so no text may pass under it.
3. **The three buttons are icons:** a microphone, a speaker and a red square. A muted one has a slash and is filled in. The names, for a screen reader and as a tooltip, are `Mute the mic` / `Unmute the mic`, `Mute the voice` / `Unmute the voice` and `Stop voice`. The tooltip shows for the pointer and for the keyboard, and Escape puts it away.
4. **While voice is off** it is asleep at the foot of the page. In Codex, inside the chat, it isn't there.

[`brigade/voice/DESIGN.md`](../../brigade/voice/DESIGN.md) has the sizes and the rest of the look.

## S5. Where it can't move

| | What the person sees |
| --- | --- |
| Reduced motion | One still picture for each state, drawn anew when the state changes |
| No WebGL, or only one that the processor draws | No picture. Its place folds away, and the words and buttons say all of it, as they do for a screen reader |
| The graphics card is taken from the page | The last picture goes, and it comes back when the card does |
| A pane under 420 px high | No empty place for it. It is faint under the whole page |

**The apps' policy lets it run.** The page's policy names what may load and run. Drawing loads nothing, and the creature's code is in the page's one script, whose hash the policy has. In a frame with `sandbox="allow-scripts"`, which is how the apps frame the page, Chrome draws it. WebGL 2 is there in Claude Desktop's Browser pane (0028, S8). Codex and Antigravity were not tried. Should one of them switch it off, the second row of the table holds.

## S6. What it costs

1. **Hidden: nothing.** It draws no picture while the page can't be seen. The calls that bring the owner's words go on, as 0023 has it.
2. **Voice off: nothing after it has gone to sleep,** which takes a few seconds. Then the picture stands still.
3. **Muted: 15 pictures a second,** as it all but stops. Else about 60, and up to 75 on a screen that draws faster.
4. **A big or slow screen gets a coarser picture.** It is never drawn with more than 2.5 million points, and it goes down to half the points each way where the pictures come too slowly. No text is in it, so only the scales get softer.
5. **The page asks every quarter second** while the creature moves, which is how often a digit comes. Where it doesn't move the page asks every half second, as before.

## S7. Hide on the mic band

With the page open, Claude Code shows voice twice. The owner: "I think the one that we're putting on top of the prompt should be dismissible. We'll have to add another button perhaps beside the mute to dismiss the whole thing."

1. **Hide** is the last button of the mic band. It takes the whole band away, in this chat only.
2. **The band comes back by itself** when no Incantation page is open in a browser any more, as it is then the only sign that the mic is open, and each time voice starts. The mod asks the Brigade service every five seconds while the band is hidden. A page counts as there for ten seconds after its last call (0028, S5), so the band is back within about 15 seconds. No answer brings it back too.
3. With no such page open, a press hides nothing and says why.
4. A phone has no **Hide**, and always draws the band: the page is on the computer.
5. A reload of the plugin is voice going on, not voice starting: a hidden band stays hidden while a page is open. Nothing else is kept. A new chat draws the band.

The mod asks with `isThere` in the `voice` argument of the service's `status` tool, next to `open` and `started`. Unlike `started` it doesn't change which chat **Start listening** goes to. No lead tool reads whether the band is hidden.

## S8. How it is built

**One ticket, one pull request.** `brigade/voice/creature.js` is new: the demo's drawing, with only what **Under the page** needs. `page.ts` puts it before `page.js`. `page.html` and `browser.html` get a canvas. `page.js` and `page.css` get S4. `states.html` runs the real page with made-up answers, in place of a copy of it. In the skill, `listen.mjs` and `gate.mjs` get S3, and its README says what the digits are. S7 is in `brigade/mic-band.tsx`, `voice-page.ts` and `voice/browser.ts`. No dependency, no new tool, no new file that the listener writes.

**Checks:** `athanor run check`, `athanor run plugin-test`, `athanor run validate` and `athanor run scan -- skills/incantation`. By hand, with `states.html`: the six states in light and dark, at 300, 420 and 900 px, with the contrast read from the picture.

**Never:** a mic that the page opens, a sound or a heard word in a file, a change to the page's policy.

## S9. Claims

1. While a line plays, the newest digits follow that line's loudness: high where it is loud and zero where it is silent, whatever the mic hears. When the person talks over it they are the mic's.
2. The page runs the creature in each of the six states, in the apps' page and in the browser's. In a sandboxed frame under the page's policy a real Chrome draws it, with a picture that differs between two moments and between two states.
3. The same state, started twice, gives two different pictures after some seconds.
4. With reduced motion the picture of a state doesn't change, and that of another state is another one.
5. Without WebGL the page shows all its words and buttons and no empty place.
6. A hidden page draws nothing. With voice off it draws nothing after a few seconds.
7. Each of the three buttons has the name of what its press does, and it changes only when the server's answer says so.
8. All text over the creature has a contrast of at least 4.5 to 1, in each state, light and dark.
9. What was said scrolls in its own box, follows the newest line and leaves the owner where they have scrolled to. In a low pane only the band stays in sight. This is checked by eye, with `states.html`, and by no test.
10. A press on **Hide** takes the band away while a page is open. It stays away through a reload of the plugin. It is back once the page has gone, and when voice starts again. With no page open the press hides nothing and says so.
11. The mic band's other tests pass unchanged.
12. The creature swells with what the person says and with what Claude says, and rings run out only from a speaking one.
13. The page asks every quarter second while the creature moves, and every half second with a still one.

## S10. Not in this version

The creature in the mic band; the creature in the Brigade panel; the demo's two other stagings; the loudness of the cue word; a switch to turn it off other than the system's reduced motion.

Signed: build-creature-177
