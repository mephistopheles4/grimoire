<p align="center">
  <img src="../../docs/brand/groundtrack-card.svg" width="100%" alt="groundtrack — a plan or a change, as a call graph you can step through">
</p>

# groundtrack

**A reader who did not write a change cannot see its shape.**

A change arrives as a list of files. A plan arrives as a list of tickets.
Neither says what calls what, what each part hands back, where it can break, or
what it needs in order to work.

groundtrack turns durable material into a call graph a reader can step
through. The agent reads the material and writes one `<topic>.flightpath.json`
by hand. That file states one change: one node map, and a list of graphs, each
an entry point with recorded traces from it.
A zero-dependency renderer turns it into one self-contained page.

**Live example: [a pull request, stepped through][demo].** For a complex
sheet, see [a larger pull request drawn as seven sheets][complex].

**[Take the tour on the worked example →][tour]** Press `tour` at the top
right. It walks the page on a real run, one region at a time.

This is that page, part by part. The drawing comes from the worked example and its
tour, so it says what the page says. The two sheets folded under it show what the
page hides until you click, and the tour's walk through its runs.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../docs/brand/example-greet-sheet-1-dark.svg">
    <img src="../../docs/brand/example-greet-sheet-1-light.svg" width="100%" alt="Sheet 1 of 3, the groundtrack page, part by part: the page on the greet example, at move 5 of the run where no such user exists. Each region is numbered, and a parts list says what it is: the drawing, the runs, the cutaway, the call stack, the error path, the effects ledger, the tools, the step controls, the arguments, the title block and the trace.">
  </picture>
</p>

<details>
<summary><b>The details: what the page hides, and the tour stop by stop</b></summary>
<br>
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../docs/brand/example-greet-sheet-2-dark.svg">
    <img src="../../docs/brand/example-greet-sheet-2-light.svg" width="100%" alt="Sheet 2 of 3, what the groundtrack page shows at move 5 and hides until a click: the rail with the call stack, arguments, error path and effects, the files tab, the contract tab, the tree and the tests layer.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../docs/brand/example-greet-sheet-3-dark.svg">
    <img src="../../docs/brand/example-greet-sheet-3-light.svg" width="100%" alt="Sheet 3 of 3, the greet tour, stop by stop: the page at each stop that changes it, with a frame on the region the stop explains, the run and the move, and what the reader sees written beside it.">
  </picture>
</p>
</details>

[demo]: https://grimoire.aymandiab.com/gallery/skills-groundtrack-examples-pr-313.html
[complex]: https://grimoire.aymandiab.com/gallery/docs-examples-realtime-shadows.html
[tour]: https://grimoire.aymandiab.com/gallery/skills-groundtrack-examples-greet.html

## Use it

Ask for it by name. The installer route keeps the plain name; the plugin route
namespaces it:

```text
/groundtrack <a plan, a change, a path>
/grimoire:groundtrack <a plan, a change, a path>
```

It works on a plan already made or work already done. It does not work on a
conversation, because nothing durable exists to check the graph against. It says
so, and offers to draw the plan once it is written.

When it finds more than one graph, it lists them all. It says which it would
start with and why, as its own opinion. Then it waits for your pick.

## The three channels

Every node carries three channels, and they are the point of the drawing.

- **success** — what flows out of the node.
- **error** — where it breaks: the tags it can throw as a **fail**. A fail is
  an expected error a caller is meant to catch. A **die** is a defect nothing
  is meant to catch, and it never appears in this list. The kind prints beside
  the tag in the tree, the text output and the contract tab. The renderer
  derives it from the file's `throw` steps and `raised` objects. A tag with
  neither prints bare.
- **requirements** — what it needs to work.

## The page

The page draws one graph and steps a cursor over one recorded trace. Nothing is
computed while you watch. Every branch an `if` took, every value an effect
returned, and every catch is a literal in the file. That is what makes the trace
a list of checkable claims rather than a program you have to believe.

A change with several graphs is one page with several sheets. On the page you
can:

- **Pick a sheet**, when the file states more than one graph. The sheet picker,
  the run picker and the step controls share the head's second row, under the
  title. A sheet draws what its entry reaches, and keeps its own run, cursor,
  layer, view and open node.
- Step forward and back, play the run, and hold it on the next effect or the
  next error.
- Read the call stack, the arguments, the error path, and the effects ledger.
- Open one node in the cutaway: its steps, the files it touches as a directory
  tree, and its contract. The cutaway follows the cursor while the run plays.
- Read the steps as a listing that carries the run: which lines executed, which
  branch never ran, and how each call and effect turned out.
- Flip between the drawing and a tree. Pan by dragging; zoom with the wheel, no
  key held, and the grid zooms with the drawing.
- Redraw the graph under a **layer**. Flip to the test layer, and a node that
  still reaches the real network is a design defect you can see.
- **Take the tour**, when the file carries one. Each stop moves the page to a
  run and a move, frames one region, and says what it is and what you see in
  it now. The arrow keys step it; escape ends it.

The static `--out` page makes no network request. Three monospace faces ship with
the skill and are inlined into it. When opened through the Brigade MCP service
(`skill_page_open`), the page runs inside your app or on
`127.0.0.1` (`skill-web.ts`) so you can send a view and optional note back to
your agent and ask the agent to step moves, views, tabs, layers, or tour stops
live. In a Claude chat the page opens in the chat, where the agent can't step it;
press **Open in browser** for the page where it can.

## Run the renderer by hand

```bash
node skills/groundtrack/scripts/render.mjs <topic>.flightpath.json --check
node skills/groundtrack/scripts/render.mjs <topic>.flightpath.json --out page.html
node skills/groundtrack/scripts/render.mjs <topic>.flightpath.json --text [--graph <id>]
```

| Flag | What it does |
| --- | --- |
| `--check` | Validates. Refusals on standard error, exit 1. Findings on standard output, exit 0. One line and exit 2 when the renderer cannot finish. |
| `--out <page>` | Writes one self-contained HTML file. |
| `--text ["<run>"]` | Prints the same graph as an indented tree, for one run. |
| `--graph <id>` | Which graph `--text` reads. A file stating several needs one named; asked without it, `--text` lists them and stops. Refused with `--check` and `--out`, which both read every graph — the page carries them all and picks between them. |

`--text` gives the answer in a reply and the answer on the page as one graph
seen two ways.

The file's shape is in
[`references/flightpath-file.md`](references/flightpath-file.md), and the
validator is what enforces it. No machine-readable schema ships, because a
second artifact that can silently disagree with the first is not worth having.

## Running the eval cases

The cases in [`evals/groundtrack/`](../../evals/groundtrack) test what an agent
does with the skill. Each run costs tokens, so run them only when you want to
check the skill, never as part of merging. This runs three of the four:

```bash
claude plugin eval <repo> --tag groundtrack --scaffold --model sonnet --judge-model sonnet --runs 1 --ablation none --no-publish --max-cost-usd 0.5 --allow-tools "Write(./**)"
```

The agent may write only in the case's own folder. On 2026-12-25 one run of
each on `claude-sonnet-5-6`, started one at a time, cost about $0.25 in all. The
cost limit is checked only before each case starts, so the last one can pass it.

The judge is Sonnet because Haiku, the default, got a reply wrong that day: it
failed one from `asks-which-files` on all three votes. Sonnet passed the same
reply, after failing two made-up ones that break the rule. A case cannot name
its own judge, so the flag covers them all.

The pass rule of `asks-which-files` was then made stricter. The case has passed
once since, on 2026-12-27, for $0.08.

The fourth case, `draws-what-the-code-does`, has a tag of its own,
`groundtrack-shell`. It has passed once, in its only run with the setup below.
Its agent draws a change, checks it and renders the page, so it also needs leave
to use the whole shell. With a narrower grant, in the first run on 2026-12-25, one
harmless command was refused and the agent gave up on the shell.

Claude Code runs that shell in a sandbox and refuses the run where it has none.
On Linux the sandbox needs `bubblewrap` and `socat`. On Windows, run the command
below inside WSL2, with those two, Claude Code and a Linux Node installed there.

In that sandbox `/tmp` and `/var/tmp` are empty and read-only. The case's folder
is made in the temp folder, `/tmp` by default, so the agent can't write there. A
Node kept in `/tmp` can't be found either. The second run on 2026-12-25 failed on
these two faults, before a page was rendered. So:

- Keep Node on `PATH` and outside those two folders. One in your home folder works.
- Point `TMPDIR` at a folder outside them too, as the command does.

With one case and one run, `--max-cost-usd` is no cap: it is checked only before
the run starts. The run that passed cost $0.28, and the two that failed cost $0.30
and $0.37.

```bash
mkdir -p "$HOME/eval-tmp"
TMPDIR="$HOME/eval-tmp" claude plugin eval <repo> --tag groundtrack-shell --scaffold --model sonnet --judge-model sonnet --runs 1 --ablation none --no-publish --max-cost-usd 1 --allow-tools Bash "Write(./**)" "Edit(./**)"
```

On 2026-12-27 one run with this setup passed all five of the case's checks, on
`claude-sonnet-5-6` and Claude Code 2.1.358 under WSL2. That is one pass, once: it
shows the agent can do it, not how often it does.

## What is in this directory

| Path | What it is |
| --- | --- |
| [`SKILL.md`](SKILL.md) | The skill. The prose an agent follows. |
| [`scripts/render.mjs`](scripts/render.mjs) | The renderer, the validator, and the text output. |
| [`scripts/page.mjs`](scripts/page.mjs) | The non-CLI builder shared between `render.mjs` and the Brigade MCP skill-page host (`skill_page_*` and MCP Apps). |
| [`scripts/groundtrack.js`](scripts/groundtrack.js) | The one module the page and the tests both run. |
| [`references/flightpath-file.md`](references/flightpath-file.md) | The shape of a flightpath file. |
| [`references/writing-traces.md`](references/writing-traces.md) | How to write a trace, and the two mistakes measurement says you will make. |
| [`references/CONTRACT.md`](references/CONTRACT.md) | The terms agreed for the skill. Change these first, then `SKILL.md`. |
| [`references/contract.changelog.md`](references/contract.changelog.md) | The contract's history: each version, why, and where it came from. |
| [`examples/`](examples) | Three complete files: a small one that uses every move kind, a real pull request with a test layer, and a plan of sixteen tickets. |
| [`assets/`](assets) | The page template and the three vendored faces. |

## The honesty property, and its limit

The material is durable, so a sceptical reader can check the drawing against
it. The validator proves the trace is a legal path through the graph the file
declares. **It cannot prove which branch was taken or what an effect
returned.** Those stay the author's claims, and the skill says so rather than
hiding it.
