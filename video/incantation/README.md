# How Incantation works: an explainer video

A film of one evening with Incantation, about two and a half minutes long, made in
[HyperFrames](https://github.com/heygen-com/hyperframes) (Apache-2.0), with
the three chats speaking in Incantation's own Phonon voices, made on this
computer, and the narrator and the two people in Gemini voices made through
OpenRouter. [`SCRIPT.md`](SCRIPT.md) says what each scene shows and says.

Nothing here ships with the plugin, and nothing here takes a dependency: this
repository refuses a `package.json` or a lockfile anywhere in its tree. So
HyperFrames is installed outside the checkout, at a pinned version, and run
from there.

## What is here

| File | What it is |
| --- | --- |
| `index.html` | The film: one HyperFrames composition, drawn by `paint(t)` from the time alone, and the times of every line. |
| `lines.json` | Every spoken line, the quiet before it, which voice speaks each part, and, under `cloud`, the parts OpenRouter speaks and how. |
| `voices.py` | Speaks the chats' lines with Phonon, reads the lines OpenRouter spoke, brings them all to one loudness, and measures how loud each frame is. |
| `make.mts` | Gets the film ready in three steps: `voices`, `times` and `page`. |
| `page.html` | The real voice page and its popup on made-up data, in each state the film shows. |
| `SCRIPT.md` | The script, scene by scene, and where each claim comes from. |

`make.mts` writes `assets/voice/`, `assets/page/` and `.cache/`, and a render
writes `out/`. The root `.gitignore` keeps all four out of git.

## Make it

You need Node 24 or later, FFmpeg, and Incantation's runtime (type
`/incantation install` in a session once). The model and Everly come from
that runtime. `make.mts` fetches the other two chats' voices from the same
pinned revision of Phonon's public voice catalog, with no token, and refuses a
file whose size or SHA-256 differs.

### 1. The voices and their times

The narrator's and the two people's lines need an OpenRouter key the first time, in
`OPENROUTER_API_KEY`. `make.mts` keeps each line's WAV in `.cache/cloud/`,
named by a hash of the model, voice, delivery and text, so a later run asks
again only for a line that changed, and needs no key when none did. It prints
what the run cost. The check and CI never run this step.

```bash
OPENROUTER_API_KEY=… node make.mts voices
node make.mts times
```

`times` writes each line's start and length into `index.html`, from the real
lengths and the gaps in `lines.json`. In `index.html`, the block "what
happens when" sets each scene's start and most steps from the line that names
them. The camera (`CAMERA`), the light (`LIGHT`) and the walks (`ROBIN` and
`SAM`) stand just below it and count from those times, so change them together.
To slow a step down, move its time, and make the gap before the next line long
enough to hold it.

### 2. The page

This step needs Chrome, and two folders outside this repository: one for
HyperFrames and one for the QR code's package.

```bash
npm install --prefix <tools folder> --ignore-scripts hyperframes@0.10.75
npm install --prefix <QR folder> --ignore-scripts qrcode-generator@2.0.4
node make.mts page <tools folder> <QR folder>
```

No voice starts, no mic opens, and no running session is read.

### 3. The film

From this folder, with HyperFrames' usage notes and update checks off:

```bash
export HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 HYPERFRAMES_NO_UPDATE_CHECK=1 HYPERFRAMES_NO_AUTO_INSTALL=1
node <tools folder>/node_modules/hyperframes/bin/hyperframes.mjs lint .
node <tools folder>/node_modules/hyperframes/bin/hyperframes.mjs render --workers 1 --quality delivery -o out/incantation.mp4
```

Render with one worker. The creature's motion builds up frame by frame, so a
render split between workers starts a new creature at each split.

Lint warns that the fonts are named and not carried: the film uses Windows' own
Segoe UI Variable, so render it on Windows to get the same letters.

### 4. Where it is shown

The film is not in the repository, as GitHub shows a film kept there as a bare
link. [Incantation's README](../../skills/incantation/README.md) opens with its
address on a line of its own, and GitHub draws a player there.

GitHub takes the upload only from an account with write access, so it needs a
person's own sign-in: an app is refused. Either drag the file into a comment or
a description on GitHub, or have `gh` attach it to a pull request:

```bash
gh pr comment <number> --body "The film, for the README." --attach <film>.mp4
```

Then put the address it gives in Incantation's README.

## What leaves the machine

- `make.mts` sends the narrator's, Robin's and Sam's lines, with the voice and delivery
  asked for, to OpenRouter, which passes them to Google to speak. The chats'
  lines stay on this computer: Phonon speaks them offline. The script is made
  up, and nothing private is in it.
- `make.mts` fetches the voices Preston and Pippa from Hugging Face, once.
- `index.html` names GSAP 3.15.0 at its CDN address. HyperFrames carries a
  copy of that release, and its docs say the blank template works offline; this
  cut did not check whether a render still asks the CDN. Its font step may fetch
  Inter and JetBrains Mono from Google Fonts and cache them.

## What is made up

Every person, name, chat, page, test and line in the film. The voice page in it
is the real one from `brigade/voice`, drawn on made-up data by `page.html`, and
never captured from a running session, so no real path, account, session, link
or join code shows. The QR code holds an address that is kept for examples and
belongs to nobody.
