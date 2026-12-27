<p align="center">
  <img src="../../docs/brand/eagle-eye-card.svg" width="100%" alt="eagle-eye — coupled decisions, as a morphological box">
</p>

# eagle-eye

**A decision is made once it has been seen against the whole system.**

Most tools ask about one decision at a time. That works until the decisions
are coupled: picking the cheap database changes what the deployment can be,
which changes who can be on call. A list of questions then hides the thing you
need to see.

eagle-eye draws a **morphological box** instead. One row per decision. One
cell per option. An **edge** between two options that rule each other out, or
that require each other. Then it renders a page that reads any configuration
back.

**Live example: [the decision to publish this repository][demo].** Click an
option and watch the grid recolour. That page was written by the skill, about
itself.

**[Take the tour of the page →][tour]** Open the skill's own design box and
press `Tour` at the top right. It walks the page one region at a time, changes
one option, and shows the verdict move.

This is that page after one option changes. The drawing comes from the box and
its tour, so it says what the page says. The two sheets folded under it show what
the page hides until you click, and the tour's walk.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../docs/brand/eagle-eye-skill-sheet-1-dark.svg">
    <img src="../../docs/brand/eagle-eye-skill-sheet-1-light.svg" width="100%" alt="Sheet 1 of 3, the eagle-eye page, part by part: the page on the skill's own design box after one option changes to Prompt-only, with the verdict “does not hold”. Each region is numbered, and a parts list says what it is: the brief, the index, the verdict, the findings, the presets, the coach, the send button, the views and reset.">
  </picture>
</p>

<details>
<summary><b>The details: what the page hides, and the tour stop by stop</b></summary>
<br>
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../docs/brand/eagle-eye-skill-sheet-2-dark.svg">
    <img src="../../docs/brand/eagle-eye-skill-sheet-2-light.svg" width="100%" alt="Sheet 2 of 3, what the eagle-eye page hides until a click: two option cards with what each rules out, every decision in one grid with the selected options filled, what the send button gives your agent, and the coach's question.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../docs/brand/eagle-eye-skill-sheet-3-dark.svg">
    <img src="../../docs/brand/eagle-eye-skill-sheet-3-light.svg" width="100%" alt="Sheet 3 of 3, the eagle-eye tour, stop by stop: the page at each stop that changes it, with a frame on the region the stop explains, the verdict there, and what the reader sees written beside it.">
  </picture>
</p>
</details>

[demo]: https://grimoire.aymandiab.com/gallery/
[tour]: https://grimoire.aymandiab.com/gallery/skills-eagle-eye-examples-eagle-eye-skill.html

## Use it

Ask for it by name:

```text
/eagle-eye <topic>
```

Or let it offer. On three or more open decisions, where at least two are
coupled (one choice changes what is possible in another), it says how many it
sees and asks before it builds a box. Two independent choices never earn a
box, and it stays out when you ask for the quick route.

## What the page tells you

Seven findings. Six read the configuration you are looking at. The seventh
reads the box itself.

| Finding | What it points at |
| --- | --- |
| row not opened | A row with edges to the rows you changed on the page, that you did not open. |
| weakest edge | The lowest-evidence edge your verdict depends on. Measure this one first. |
| most connected | The option with the most edges. Change it and the most moves. |
| row with no edges | Independent, or an edge is missing. |
| strawman not rejected | A deliberately weak option that nothing rules out. Give the reason, or pick it. |
| chain | Edges that join into a relation, and whether the box says that relation itself. A cycle reports on its own. |
| evidence for the verdict | If every edge is true, can the set still be wrong? Names the rows whose active edges are all argued. |

## Why the edges carry a tier

Every edge states **why**, and every edge is `measured`, `sourced`, or
`argued`. An argued edge is your reasoning, and the page colours on it exactly
as hard as it colours on a measurement. Naming the tier is how you find out
that a confident-looking verdict rests on three guesses.

## The page talks to your agent

**Send to your agent** gives the set you picked to the agent that opened the
page. The agent says it back, and changes the box only after your yes in chat.
You can also tell the agent in chat, or by voice, what to change on the page, and
it does it in the tab you look at. A line in the corner says what it did. In a Claude
chat the page opens in the chat, where the agent can't see or change it before you
send; **Open in browser** gives you the page that it can.

While a page is hosted, it runs either inside your app or on your
own computer at `127.0.0.1` via the Brigade MCP service (`skill-web.ts`). Know
who can read such a page:

- **Your agent can read all of it, before you press Send,** what you typed and did
  not send too. Not in a Claude chat: there it gets what you send, and the app keeps
  what you have not sent, maybe in your Claude account, until you press Reset. What
  it reads goes to its model's provider, as your chat does.
- **In a browser, an extension that may read every site can read it and press the
  button,** and so can a model that drives your browser. For a static `--out` file
  opened from disk, Chrome keeps extensions out until you allow it.
- **A program that runs as you can too,** and a sandbox that reads your files and
  can reach `127.0.0.1`. Persisted hosted state sits in the Brigade service's
  data folder (`skill-pages/`, mode `0600`) until Reset or cleanup.
- In browser mode, the browser keeps the page's title and address in its history,
  and may sync them. Your picks are not in that address.

**Ask for the static `--out` file when a box is private.** It is the same page
with zero network requests. The button then copies, and you paste in the chat.

## Run the renderer by hand

No install, no dependencies. Node 24 or later:

```bash
node skills/eagle-eye/render.mjs <box.json> --out page.html
```

| Flag | What it does |
| --- | --- |
| `--check` | Validates a box and prints the findings. Writes no file. |
| `--out <page>` | Writes one self-contained HTML file. |
| `--sel "row: opt-a, opt-b"` | Reads a configuration from the command line. |

## Running the eval cases

The seven cases in [`evals/eagle-eye/`](../../evals/eagle-eye) test what an
agent does with the skill. Each run costs tokens, so run them only when you
want to check the skill, never as part of merging:

```bash
claude plugin eval <repo> --tag eagle-eye --scaffold --model sonnet --judge-model sonnet --runs 1 --ablation none --no-publish --max-cost-usd 1 --allow-tools "Write(./**)" "Edit(./**)"
```

The agent may write only in the case's own folder. On 2026-12-25 one run of
each on `claude-sonnet-5-6`, started one at a time, cost about $0.50 in all. The
cost limit is checked only before each case starts, so the last one can pass it.

The judge is Sonnet because Haiku, the default, got three replies wrong that
day: it failed each on all three votes. Sonnet passed all three, after failing
two made-up replies for each that break its rule.

## What is in this directory

| Path | What it is |
| --- | --- |
| [`SKILL.md`](SKILL.md) | The skill. The prose an agent follows, generated from its contract. |
| [`CONTRACT.md`](CONTRACT.md) | The terms the skill is generated from. Change this, not `SKILL.md`. |
| [`render.mjs`](render.mjs) | The renderer and the validator. |
| [`audit.mjs`](audit.mjs) | An optional audit of the argued edges. It ranks them, so you know which to reread first. It sends the box's text to the model provider, and only when you run it with a key. The provider charges each request to that key. |
| [`box.schema.json`](box.schema.json) | The shape of a box file. |
| [`lib/`](lib) | The page's template, `eagle-eye.js` (the module the page and tests run), and `page.mjs` (the non-CLI builder shared with `render.mjs` and Brigade MCP skill pages). |
| [`reference/`](reference) | How to write an edge, the edge audit, and the box file in detail. |
| [`examples/`](examples) | A complete box: the skill's own design, boxed. |

The renderer names no fixed path to itself, so this directory runs from
wherever it lands.
