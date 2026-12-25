# groundtrack philosophy

groundtrack serves a reader trying to understand a plan or change they did
not write. It shows what calls what, what comes back, where a run can break,
and which dependencies it needs. The reader can pause on a step and check
the drawing against the written material behind it.

## What the reader can trust

The driver is reviewability. The skill works from durable material with a
defined file set. The agent authors a flightpath file and labels its traces
as authored, so the reader can judge the account against that material. The
renderer checks the trace against the graph it declares. The actual branch
taken by the program and the value an effect returned remain the author's
claims. See [the decision to replay literal traces](../../adr/0065-groundtrack-replays-literal-traces.md).

## Trade-offs

- The reader chooses which entry points to draw. The agent says which it would
  start with, as its own opinion, and waits. The scope rule, files no
  node accounts for, and graphs left undrawn make that cut visible. See
  [one flightpath per change](../../adr/0066-one-flightpath-holds-one-change.md).
- One page carries its own assets. The reader can open it from disk or share
  it without arranging a service. See [the self-contained page decision](../../adr/0067-a-groundtrack-page-carries-its-assets.md).
- The skill writes to scratch by default. Keeping a copy in the repository
  is the reader's decision. See [the explicit output decision](../../adr/0068-groundtrack-requires-a-page-destination.md).
- A file from a stranger can exceed the renderer's measured limits. A file
  the reader needs can be split. The limits balance ordinary use against a
  stalled command or tab. See [the bounded work decision](../../adr/0004-refuse-a-hostile-file-at-three-measured-limits.md).
