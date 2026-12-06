# How Incantation works: an explainer video

A short film of one Incantation voice turn, made in
[HyperFrames](https://github.com/heygen-com/hyperframes) (Apache-2.0), with
Claude speaking in Incantation's own Phonon voice, made on this computer, and
the narrator and you in Gemini voices made through OpenRouter. [`SCRIPT.md`](SCRIPT.md) says what each
scene shows and says. This is a cut for review (GRIM-197).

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
| `make.mjs` | Has OpenRouter speak the `cloud` parts, runs `voices.py`, and copies the page's creature. |
| `SCRIPT.md` | The script, scene by scene. |

`make.mjs` writes `assets/voice/`, `assets/page/` and `.cache/`, and a render
writes `out/`. The root `.gitignore` keeps all four out of git.

## Make it

You need Node 24 or later, FFmpeg, and Incantation's runtime (type
`/incantation install` in a session once). The model and Everly come from
that runtime. If `lines.json` names another Phonon voice, `make.mjs` fetches
it from the same pinned revision of Phonon's public voice catalog, with no
token, and refuses a file whose size or SHA-256 differs.

The narrator and your lines need an OpenRouter key the first time, in
`OPENROUTER_API_KEY`. `make.mjs` keeps each line's WAV in `.cache/cloud/`,
named by a hash of the model, voice, delivery and text, so a later run asks
again only for a line that changed, and needs no key when none did. It prints
what the run cost. The check and CI never run this step.

```bash
OPENROUTER_API_KEY=… node make.mjs
```

Install HyperFrames once, in a folder outside this repository:

```bash
npm install --prefix <tools folder> --ignore-scripts hyperframes@0.10.15
```

Then, from this folder, with HyperFrames' usage notes and update checks off:

```bash
export HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 HYPERFRAMES_NO_UPDATE_CHECK=1 HYPERFRAMES_NO_AUTO_INSTALL=1
node <tools folder>/node_modules/hyperframes/bin/hyperframes.mjs lint .
node <tools folder>/node_modules/hyperframes/bin/hyperframes.mjs render --workers 1 --quality standard -o out/incantation.mp4
```

Render with one worker. The creature's motion builds up frame by frame, so a
render split between workers starts a new creature at each split.

## What leaves the machine

- `make.mjs` sends the narrator's and your lines, with the voice and delivery
  asked for, to OpenRouter, which passes them to Google to speak. Claude's
  lines stay on this computer: Phonon speaks them offline. The script is made
  up, and nothing private is in it.
- `make.mjs` fetches any extra Phonon voice from Hugging Face; the cut as it
  stands uses none.
- `index.html` names GSAP 3.15.0 at its CDN address. HyperFrames carries a
  copy of that release, and its docs say the blank template works offline; this
  cut did not check whether a render still asks the CDN. Its font step may fetch
  Inter and JetBrains Mono from Google Fonts and cache them.
- Phonon runs offline. None of Claude's lines leaves the machine.

## What is made up

Every name, branch, file, test and line in the film. The page is re-created
from `brigade/voice/DESIGN.md` and the panel's colours, not captured, so no
real path, account or session shows.
