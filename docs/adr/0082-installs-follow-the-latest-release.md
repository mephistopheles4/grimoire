# Installs follow the latest release

Accepted as built in GRIM-463. It adds to
[ADR 0023](0023-releases-come-from-conventional-titles.md) and
[ADR 0055](0055-a-pull-request-leaves-the-version-alone.md), which stay in force.

**The need.** The marketplace listing named its own folder, `"./"`, so a new
install took whatever was on `main`. An existing Claude Code install waits for
the version to move, but a new one could get work that no release had let out.
Codex, by its code, installs again after any change to the marketplace.

**Decision.** The listing names this repository at the latest release's tag, as
a `url` source with a `ref`. Antigravity reads no listing, so the README's
install command and the Brigade service's update message name the tag
themselves. release-please moves the tag in the listing and in the README in
its release pull request. The check fails when either names another version.

**What it costs.**

- A fix reaches people at the next release and not at its merge.
- The release pull request lands before its tag exists. In the last ten
  releases the tag followed within 12 to 20 seconds. A new install in that gap
  fails, and if the release job fails, new installs fail until it is run again.
  An existing install keeps its version. Claude Code's next update brings the
  release. Codex 0.173.0 then calls the marketplace up to date and keeps the old
  version until the next merge to `main`, or until `codex plugin add` is run
  again.
- Installs now trust a tag. A ruleset on `v*` tags blocks moving and deleting
  one, for every account but an admin's. See
  [Merges and acts](../security/threat-model.md#merges-and-acts).
- `npx skills` and a plain `git clone` still take `main`.

**What was not chosen:**

- **A `stable` branch that moves at each release.** The release job's own token
  probably could not move it when a release changes a workflow file, and a
  stored key was already refused in ADR 0055.
- **A `github` source.** Claude Code reads it, but Codex 0.173.0 found no plugin
  behind it.
- **A commit in place of the tag.** A commit cannot be moved, but the release
  pull request cannot name the commit that its own merge makes.
