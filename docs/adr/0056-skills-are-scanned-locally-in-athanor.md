# Skills are scanned locally, in athanor only

Recorded in GRIM-381 from spec 0015 (GRIM-28), still in force.

**The need.** Only CI ran SkillSpector, so each red cost a push and a CI cycle.

**Decision.** `athanor run scan` runs the scanner in athanor's image, with CI's
pin, baselines and gate. The image installs the scanner's packages from a
committed list, by hash, in a step with no network. CI's `scan` stays the
evidence when the two differ.

The owner accepted on 2026-12-03 that Python comes from Debian's archive, as git
does, that the list's packages come from PyPI, and that an agent reads the
scanner's output.

**What it costs.** A generated list of about 1,600 lines moves with each scanner
bump, the image grows by about 500 MB, and local package versions can differ from
CI's, which resolves them fresh. The scanner's arguments are written in two
places.

**What was not chosen:**

- **Running it with `uvx` on the person's machine.** The scanner and freshly
  resolved packages would run beside the person's files and environment.
- **A second image.** athanor takes one Dockerfile.
- **Moving CI's required job onto the local script.** It is a larger change to a
  merge gate, for less duplication.
