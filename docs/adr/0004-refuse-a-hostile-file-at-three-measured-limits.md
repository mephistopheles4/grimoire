# groundtrack refuses a hostile file at three measured limits, and accepts the rest

A flightpath file is made to be shared, so groundtrack may render one a
stranger wrote. Such a file can try to stall or crash the renderer or the page
on the reader's machine ([row 5](../security/checks.md#row-5)). This decision
takes that as low likelihood and low impact: the worst case is a frozen tab or
command the reader can close.

The renderer refuses a file at three limits, set in
`skills/groundtrack/scripts/page.mjs` and all checked before it reads a run:

- **A graph more than 1,000 calls deep.** A deeper call structure could
  overflow the call stack of the walks that still recurse once per call:
  `reachable`, which picks the nodes a graph draws, and the layout's `walk`
  and `dfs`. The tree view walks with an explicit stack.
- **A tree view of more than 20,000 rows.** The tree draws one row per path
  from the entry, so a graph whose calls fan out and meet again draws
  exponentially more rows than it has nodes.
- **A search for cut calls that costs more than 1,000,000 units.** The unit is
  counted by `cutEdgesWork` in `groundtrack.js`: for each layer that renames
  anything, its renamed tokens times the sum of the argument characters and
  the call steps, summed over the layers. The same count bounds how many cuts
  there can be.

Each refusal names its limit. The cut budget's also names the file's count;
the other two stop counting at the limit, so they say "more than". Every
other cost that was measured is made to grow in step with the file rather
than capped. The numbers, the files that produced them and the machine are in
["Row 5, measured"](../security/rendering.md#row-5-measured).

The limits were sized against `docs/examples/realtime-shadows.flightpath.json`, the
largest real sheet: it sits 71 times under the depth limit, 66 times under the
row limit and 12.9 times under the cut budget. The cut budget is the tightest,
so a much larger real sheet with many layers and long call arguments would
meet it first.

## In the Brigade service

The reasoning above is about a command and a tab, which the reader can close.
The Brigade service holds every chat's members, so there a page file is checked
in a worker, a process of its own with 512 MB of memory for its heap and 10 seconds
(`brigade/service/page-files.ts`). A box, a draft or a flightpath may be 16 MB,
and a page 64 MB. A file that reaches a limit ends its worker, and the call is
refused with a next step. The open pages may hold 128 MB together, counted in
characters. The worker reads the file, runs the skill's own check
with the three limits above, and reads the page's HTML; it checks a contract's
answers the same way. The service parses none of them itself.

- **What the limits are based on.** The largest real sheet is 1.5 MB, and it is
  checked in well under a second. The size limits are about ten times that, and
  the three commands finish in under 1.5 s on files up to 25 MB
  ([row 5, measured](../security/rendering.md#row-5-measured)).
- **A process, not a thread.** Node ends a whole process when a thread's memory
  runs out in some allocations, so a thread's own limit would not hold.
- **Four workers at most.** Each may take 512 MB, so the number bounds what
  all chats' files take together. Files on their way count toward the 20 pages
  that may be open.
- **One new limit on what a file says.** Data nested more than 1,000 levels deep
  is refused, since the service writes it out as JSON, which nests one call in
  another. The worker's other limits hold whatever the slow path is, so a new
  slow path needs no cap of its own there.

## When to stop

**Stop by how much harm is left, not when a reviewer runs out of findings.**
Four rounds of adversarial review each found another slow file that passed
every limit so far. A renderer with this many algorithms always has another
slow path, so "find a file that stalls it" always succeeds. The work stopped
when the next fix cost more than so low a risk justifies.

A change that finds a new slow path should record it in "Row 5, measured" and
weigh it against that low risk before adding a limit.

## Considered Options

**Capping moves, nesting and total moves was rejected.** The cost they fenced
was `fold` copying every state, and a cap tight enough to bound it refused
real files first. Fixing `fold` instead removed the cost at its source; see
[0003](0003-fold-keeps-one-copy-of-a-walk.md).

**Capping node-id length was tried and removed.** Measurement showed cost
follows file size, not id length, and a 128-character cap stopped none of the
slow paths it was meant for.

**Fixing every slow path until review finds none was rejected.** It does not
converge, and each round added code a future reader has to understand.

## Consequences

A real file can be refused. The refusal says which limit, so the fix is to
split the change or raise the constant in `page.mjs` with a
measurement to back it. The page's own drawing is not held to the renderer's
time: a 20,000-box page takes about 6 s, nearly all of it the browser
building boxes. Browser tests open the page and work its view
(`tests/skill-pages-browser.test.mjs`); none times its drawing, so a change
there needs checking in a browser.

## How this was decided

- **2026-09-26.** Pull request 149. Two costs inside `fold` were left as accepted,
  and #147 then removed both, to make `fold` simpler.
- **2026-12-23.** GRIM-614 rewrote the page to what holds: the limits sit in
  `page.mjs`, the measurements in `rendering.md`, and the threat model gives no
  ratings (0018).
- **2026-12-29.** GRIM-851 added the worker, with the limits in
  [In the Brigade service](#in-the-brigade-service). Picked by the session that
  built it; approving its pull request accepts them.
