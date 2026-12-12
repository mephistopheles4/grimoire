# Members run in order only where their work meets

Recorded in GRIM-376 from spec 0014 (GRIM-9), still in force.

**The need.** On 2026-10-31 five members in one repository changed the same few
files. Each merge made the others take in a new base, and at least three
reviews were stopped part-way. The lead later replayed 238 merges of `main` into
a pull request: 102 had no conflict, 54 clashed only in a version, a change log,
a README or an index, and 82 had a real clash in another file. Those came in
bursts.

**Decision.** The lead holds a member's changes only when they and another
member's unmerged work rewrite the same part of a file, by more than a version,
a number or a list line, or when one needs the other's result. Its planning may
go on. Work under way goes first; between two not yet begun the lead picks, and
at Manual the owner does.

A member keeps its base while it works and is reviewed. It takes the new one in
once, when its own pull request is next to merge. Only a merge that breaks what
it is building is told at once.

**What it costs.** Held work can wait a day for a merge. A wrong guess means a
larger conflict when the base comes in, and that conflict shows up late, after
the reviews. The lead reads a blocking pull request only when a report comes or
the owner writes, so held work can sit for a while after a merge.

**What was not chosen:**

- **Holding for every shared file.** It would hold work for nothing: two pull
  requests that shared three files conflicted on one line of an index.
- **Taking in the base before each review.** With several members it never
  ends. The owner's words: "I just don't want to keep spinning in circles and
  rebasing over and over."
- **A tool or pane field that finds overlaps, or a timer.** The rule is text,
  which is cheaper to reverse, and a timer would be polling.
