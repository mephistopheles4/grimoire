# groundtrack design patterns

## One change, several readings

The flightpath file owns the change's node map and file set. Each graph names
an entry and its runs. The drawing follows calls from that entry, so two
sheets can show the same symbol from one definition. The page keeps each
sheet's reading position and view choices. The text command asks the reader
to name a graph when there are several. See [the change-wide file decision](../../adr/0066-one-flightpath-holds-one-change.md).

The check reports files that no node accounts for across the change. The
open node's files tab shows its files, the other nodes' files on its sheet,
and the complete change. The third group lets a reader place the open node
in the change as a whole. The list of graphs left undrawn answers a separate
scope question.

## Replay once, read several ways

The renderer checks the file's shape and folds its literal moves. Findings
can call attention to a legal but surprising graph without refusing it. The
page and the text output read the same replay model. A tree row stands for a
call site, so the same node can appear in different rows with different
outcomes. The row's frame outcome and its place on the error path are
separate. See [literal traces](../../adr/0065-groundtrack-replays-literal-traces.md)
and [shared replay state](../../adr/0003-fold-keeps-one-copy-of-a-walk.md).

## Controls follow the reader's pace

The head drives the run. The rail reads the current move and carries the
tools that change the reading. The cutaway shows one node at a time. The
sheet facts report the scope and provenance. Error marks combine words and
shapes with design-system roles so the reader can follow them without
depending on hue. See [the sheet's design roles](../../adr/0002-the-sheet-asks-for-a-role.md).

## A layer keeps the call graph in place

A layer renames dependency tokens and can choose its own entry. The shared
module derives cut calls from the renamed tokens in call arguments. Keeping
the geometry makes the change in dependencies visible when the reader flips
the layer.

## Author text crosses as data

The renderer validates ids used as attributes and escapes author text in
element content. The embedded data and maps keyed by author text have their
own boundaries. Follow [the rendering rules](../../security/rendering.md#three-rules-for-anyone-changing-a-page).
The HTML contains the viewer and its assets so opening it needs only a
browser. See [the self-contained page decision](../../adr/0067-a-groundtrack-page-carries-its-assets.md).
