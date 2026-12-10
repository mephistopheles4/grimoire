# groundtrack claims

## Authoring and checking

**C1.** The skill takes durable material with a defined file set. The agent authors the flightpath file, labels its provenance and tells the reader what validation can prove. No automated test of an agent's authoring or handoff.

**C2.** The command distinguishes an invalid document shape from an invalid move. A move refusal names the graph, run and move. Tests in [groundtrack-render.test.mjs](../../../tests/groundtrack-render.test.mjs) include “a refusal in the file shape names a path into the document, and no run” and “a refusal in a walk names the path, then the graph, the run and the move”.

**C3.** Findings remain visible on a successful check. Unaccounted files are computed across the change. Tests in [groundtrack-render.test.mjs](../../../tests/groundtrack-render.test.mjs) include “a finding prints on standard output and the exit code stays zero” and “the unaccounted-files finding reads every node of the change”.

**C4.** The validator bounds call depth, tree rows and work to find cut calls. The three limit tests in [groundtrack-render.test.mjs](../../../tests/groundtrack-render.test.mjs) each exercise the boundary and one past it. See [ADR 0004](../../adr/0004-refuse-a-hostile-file-at-three-measured-limits.md).

## Reading the change

**C5.** A sheet draws the nodes its entry reaches. A symbol two entries reach has one definition, and each sheet gets its own initial reading state. Tests in [groundtrack-fold.test.mjs](../../../tests/groundtrack-fold.test.mjs) include “a node two entries reach is in both drawings, and defined once” and “a sheet's state starts on its own graph, and two sheets do not share one”.

**C6.** The files tab groups the open node's files, the other nodes' files on the sheet and the complete change. Tests in [groundtrack-fold.test.mjs](../../../tests/groundtrack-fold.test.mjs) include “the other nodes on this sheet are the sheet's, not the change's” and “the tab's three groups cover every file the change states”.

**C7.** With several graphs, the text command lists the graph choices and stops unless one is named. A selected graph can print a named run, or suggest the longest one. Tests in [groundtrack-render.test.mjs](../../../tests/groundtrack-render.test.mjs) include “a several-graph file without --graph lists the graphs and stops”, “--graph names the graph that prints” and “two graphs of one change may each have a run of that name”. The default is tested by “the suggested run is the longest walk” in [groundtrack-fold.test.mjs](../../../tests/groundtrack-fold.test.mjs).

**C8.** An earlier cursor state reads the same as a walk stopped at that move. Mutating its view does not change another state's view. Tests in [groundtrack-fold.test.mjs](../../../tests/groundtrack-fold.test.mjs) include “every state prints exactly what a walk stopped at that state prints” and “writing into one state's views reaches no other state”.

**C9.** The tree gives each call site a row and stops a branch at a repeated node. The tree, drawing and text agree on frame outcomes, and the error path can mark a row separately. Tests in [groundtrack-fold.test.mjs](../../../tests/groundtrack-fold.test.mjs) include “one row is a call site, so a node called twice appears twice”, “the tree marks a repeat and stops, so a cycle terminates”, “the tree, the drawing and the text agree on the word for every row of every shipped example” and “the error path is a second signal, independent of the walk state”.

**C10.** A dependency token renamed in a call argument cuts that call in the layer. A renamed token absent from call arguments cuts nothing. Tests in [groundtrack-fold.test.mjs](../../../tests/groundtrack-fold.test.mjs) include “a renamed token in a call step argument cuts that edge” and “a token that appears in no call argument cuts nothing”.

**C11.** Tour stops must name a run and move the file carries. The text command prints a numbered summary and a region description for each stop. The page offers its tour control when stops exist. Tests in [groundtrack-render.test.mjs](../../../tests/groundtrack-render.test.mjs) include “a tour stop names a run of its graph by name, and nothing else resolves”, “a tour stop moves only to a move its run has, counted the way the page counts”, “the text prints the tour, one line per stop, and a file with no tour prints none” and “the page offers the tour when the file carries one, and says why not when it does not”. The text test asserts both lines per stop. The control test checks the generated HTML.

## Producing a page

**C12.** The default render writes no page without an explicit destination and refuses to overwrite its input. Tests in [groundtrack-render.test.mjs](../../../tests/groundtrack-render.test.mjs) include “a default render writes nothing and says so” and “--out naming the input file is refused, and the input survives”.

**C13.** Author text rendered as element content is escaped, and ids that fail validation cannot become picker attributes. Tests include “author text reaches the page as text, in every field the page shows” in [groundtrack-render.test.mjs](../../../tests/groundtrack-render.test.mjs) and “a graph title reaches the picker as text, and its id as a validated attribute” and “a graph id the id pattern refuses reaches no attribute” in [groundtrack-fold.test.mjs](../../../tests/groundtrack-fold.test.mjs). See [the rendering tests and their scope](../../security/rendering.md#what-the-tests-hold).

**C14.** The HTML carries its data and viewing assets and needs no network request to open. Tests in [groundtrack-render.test.mjs](../../../tests/groundtrack-render.test.mjs) include “the page embeds the file” and “the emitted page holds zero external references”. [The rendering checks](../../security/rendering.md#the-pages-make-no-network-request) inspect the generated page's resource references.
