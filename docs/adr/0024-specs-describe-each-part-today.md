# Specs describe each part today

How a spec is written, stored and changed comes from the configuration a person
runs. This repository keeps where a part's documents live, their four-document
shape and the claim checks. The spec of a change is a Linear document on its item,
as [the issue tracker doc](../agents/issue-tracker.md#a-changes-spec-is-a-document-on-its-item)
says.

**The need.** Numbered specs described one change each. Later specs amended
earlier ones without rewriting their bodies, so a reader had to assemble the
current behaviour from several files. The owner wanted specs to explain human
intent, with the code as the source of truth.

**Decision.** Each part has a folder under `docs/spec/` with four
present-tense documents for its philosophy, design patterns, modules and
claims. Brigade has two parts. The service has its own folder, and the panel,
mod and pane share another. The [spec index](../spec/README.md) lists the parts,
gives the shape, and records the commits that last held the numbered specs.

**What it costs.** Readers can go to one folder for the intent of a part, but
going back to an earlier design means reading Git history and ADRs.

**Alternatives.** An archive would keep stale specs in the tree and in agents'
search results. Git already keeps them. A check that requires a spec edit for
each code change would invite filler. The check holds two things about claims: a
citation names a claim that exists, and a part defines each claim number once.

## How this was decided

- **2026-12-09.** GRIM-360, from the proposal in PR 964.
- **2026-12-11.** GRIM-375 narrowed it to where a part's documents live, their shape
  and the claim checks. The owner asked to "nuke the rules from girmoire that have
  no business there" (relayed by the lead), and for a change's spec: "i want a linear
  document on the issue".
- **2026-12-23.** GRIM-614 took out the steps for moving the numbered specs, which
  are all gone.
