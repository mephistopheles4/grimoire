# How Incantation works: an explainer video

A short film of one Incantation voice turn, made in
[HyperFrames](https://github.com/heygen-com/hyperframes) (Apache-2.0), with
Claude speaking in Incantation's own Phonon voice, made on this computer, and
the narrator and you in Gemini voices made through OpenRouter. [`SCRIPT.md`](SCRIPT.md) says what each
scene of the next cut shows and says (GRIM-747).

Nothing here ships with the plugin, and nothing here takes a dependency: this
repository refuses a `package.json` or a lockfile anywhere in its tree. So
HyperFrames is installed outside the checkout, at a pinned version, and run
from there.

## What is here

| File | What it is |
| --- | --- |
| `index.html` | The film: one HyperFrames composition, its timeline and the times of every line. |
| `lines.json` | Every spoken line, which voice speaks each part, and, under `cloud`, the parts OpenRouter speaks and how. |
| `voices.py` | Speaks Claude's lines with Phonon, reads the lines OpenRouter spoke, and measures how loud each frame is. |
| `make.mts` | Has OpenRouter speak the `cloud` parts, runs `voices.py`, and copies the page's creature. |
| `SCRIPT.md` | The script of the fifth cut, scene by scene. `index.html` and `lines.json` still hold the fourth. |
| `stills.html`, `stills-page.html` | One still picture of each scene of the fifth cut, with the real voice page on made-up data. |
| `stills.mts` | Shoots the stills, and puts them with the script's words into one page for a phone, in `out/stills/`. |

`make.mts` writes `assets/voice/`, `assets/page/` and `.cache/`, and a render
writes `out/`. The root `.gitignore` keeps all four out of git.

## Make it

You need Node 24 or later, FFmpeg, and Incantation's runtime (type
`/incantation install` in a session once). The model and Everly come from
that runtime. If `lines.json` names another Phonon voice, `make.mts` fetches
it from the same pinned revision of Phonon's public voice catalog, with no
token, and refuses a file whose size or SHA-256 differs.

The narrator and your lines need an OpenRouter key the first time, in
`OPENROUTER_API_KEY`. `make.mts` keeps each line's WAV in `.cache/cloud/`,
named by a hash of the model, voice, delivery and text, so a later run asks
again only for a line that changed, and needs no key when none did. It prints
what the run cost. The check and CI never run this step.

```bash
OPENROUTER_API_KEY=… node make.mts
```

Install HyperFrames once, in a folder outside this repository:

```bash
npm install --prefix <tools folder> --ignore-scripts hyperframes@0.10.52
```

Then, from this folder, with HyperFrames' usage notes and update checks off:

```bash
export HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 HYPERFRAMES_NO_UPDATE_CHECK=1 HYPERFRAMES_NO_AUTO_INSTALL=1
node <tools folder>/node_modules/hyperframes/bin/hyperframes.mjs lint .
node <tools folder>/node_modules/hyperframes/bin/hyperframes.mjs render --workers 1 --quality standard -o out/incantation.mp4
```

Render with one worker. The creature's motion builds up frame by frame, so a
render split between workers starts a new creature at each split.

## Shoot the stills

They need Chrome and two folders outside this repository: HyperFrames' own, as above, and one for the QR code's package.

```bash
npm install --prefix <QR folder> --ignore-scripts qrcode-generator@2.0.4
node stills.mts <tools folder> <QR folder>
```

A scene's number after the folders shoots that scene alone. No voice starts, and no mic opens.

## What leaves the machine

- `make.mts` sends the narrator's and your lines, with the voice and delivery
  asked for, to OpenRouter, which passes them to Google to speak. Claude's
  lines stay on this computer: Phonon speaks them offline. The script is made
  up, and nothing private is in it.
- `make.mts` fetches any extra Phonon voice from Hugging Face; the cut as it
  stands uses none.
- `index.html` names GSAP 3.15.0 at its CDN address. HyperFrames carries a
  copy of that release, and its docs say the blank template works offline; this
  cut did not check whether a render still asks the CDN. Its font step may fetch
  Inter and JetBrains Mono from Google Fonts and cache them.
- Phonon runs offline. None of Claude's lines leaves the machine.

## What is made up

Every name, branch, file, test and line in the film. In the film the page is
re-created from `brigade/voice/DESIGN.md` and the panel's colours; in the stills it is the
real page's own files on made-up data. Neither is captured from a running session, so no
real path, account or session shows.
