# Specs describe each part today

Accepted in GRIM-360, from the proposal in PR 964. Narrowed in GRIM-375: the
owner asked to "nuke the rules from girmoire that have no business there"
(relayed by the lead). How a spec is written, stored and changed comes from the
configuration a person runs. This repository keeps where a part's documents
live, their four-document shape and the claim checks. The spec of a change is a
Linear document on its item ("i want a linear document on the issue"), as
[the issue tracker doc](../agents/issue-tracker.md#a-changes-spec-is-a-document-on-its-item)
says.

**The need.** Numbered specs described one change each. Later specs amended
earlier ones without rewriting their bodies, so a reader had to assemble the
current behaviour from several files. The owner wanted specs to explain human
intent, with the code as the source of truth.

**Decision.** Each part has a folder under `docs/spec/` with four
present-tense documents for its philosophy, design patterns, modules and
claims. Brigade has two parts. The service has its own folder, and the panel,
mod and pane share another. The [spec index](../spec/README.md) lists the parts
and gives the shape.

**What it costs.** Readers can go to one folder for the intent of a part, but
going back to an earlier design means reading Git history and ADRs. Migrate
one part at a time. Verify the current documents against the code and tests,
keep decisions still worth knowing in ADRs, and update or drop old citations
before deleting their numbered specs. A spec spanning parts stays until its
last part migrates. The spec index records the last commit that held the
numbered specs when their removal is complete.

**Alternatives.** An archive would keep stale specs in the tree and in agents'
search results. Git already keeps them. A check that requires a spec edit for
each code change would invite filler. The check only verifies that an explicit
claim citation names an existing ID. The pact's own “Specs in the tree” rule
belongs in the-pact.
