# The snapshot's shape lives in code, and changes by major

Decided in GRIM-426, and built in GRIM-437.

**The need.** The snapshot is read by the mod, by a page and by the lead's model, and the
service can be a version behind the mod. A newer mod talks to an older service while members
live, because the service restarts only on the owner's word. Every reader needs one written
shape, and a rule for how it changes.

**Decision.** The shape lives in `brigade/view-shape.mjs`, beside `view-model.mjs` and built
like it: it imports nothing, the mod and the service import it, and the page gets it wrapped
as a script. It exports the schema name, the caps and `checkView`, which keeps the known
fields of a snapshot or names the first field that fails. Its types sit beside it. The
service checks each snapshot it builds, and each adapter checks each one it gets; a section
that fails is told of in its own tab.

There is one major today, `brigade.view/1`, and `checkView` reads that one alone.

- **Same major:** an optional field or section is added. Readers ignore what they do not
  know.
- **New major:** removing or renaming a field, changing its type or meaning, or adding one
  that every reader must have.
- **When versions differ:** an adapter that gets a major it does not read draws one fixed
  line, that the service is another version and restarts when no member is live, and no lead
  data. Still to build, in the change that brings a second major: the service answers in the
  newest one both know, and keeps the previous major's builder for one release.

**What it costs.** The service would carry two builders for one release after a change of
major.

**Alternatives.** A JSON Schema file would be a second source of truth beside the code. An
unversioned shape leaves a mod and an older service to misread each other in silence.

## How this was decided

- **GRIM-426.** The shape and the rule. GRIM-437 built the shape.
- **2026-12-23.** GRIM-613 rewrote the page to what holds. It dropped a second reason
  against a JSON Schema file, that the repository adds no dependency, which [ADR
  0088](0088-packages-are-the-default.md) ended, and says that no second major exists.
