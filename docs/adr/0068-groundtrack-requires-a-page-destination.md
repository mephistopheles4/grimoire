# groundtrack requires a page destination

Writing a page beside its input makes an ordinary read leave an untracked
artifact in a working tree. The renderer requires an explicit destination
before it writes HTML. The check and text modes write their answers to the
terminal. The skill puts its flightpath file and page in scratch and copies
them into the repository when the reader asks.

An inferred destination would save a flag at the cost of leaving files the
reader did not choose to keep. Callers that deliberately keep output, such
as the repository's page build, supply a path through the same command.
