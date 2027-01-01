# Checks and release philosophy

What grimoire ships is prose that an agent obeys and code that runs on other
people's machines, with no build step between a release and an installer. The
checks stand in that gap, for anyone who sends a patch: one command that says
whether the tree keeps its contract, on their own machine, before a push. The
release then costs one merge.

The driver is the owner's: releases often, with little of their time spent on
each, and a tool that already exists over one of our own.

- **One command is the contract.** `node scripts/check.mjs` needs Node and
  nothing else, and CI runs the same one.
  [How to run it](../../../CONTRIBUTING.md#the-short-version)
- **The evidence is CI's.** A local run saves a cycle. Where the two differ, CI
  decides.
- **Local runs don't break each other.** athanor runs each check in a fresh
  container and caps how many go at once. With Docker down, an
  agent waits for it or leaves the run to CI; a person may run on the host.
- **A test must be able to fail.** Speed comes from fewer processes, fewer
  copies and waiting on a state, never from a weaker assertion.
- **A pull request leaves the version alone.** Only the release pull request
  moves it, so two open pull requests no longer clash on that line.
  [The decision](../../adr/0055-a-pull-request-leaves-the-version-alone.md)
- **Nothing stored can publish.** The release runs on the workflow's own token,
  and a release reaches `main` only as a pull request that someone merges.
  [release-please](../../adr/0023-releases-come-from-conventional-titles.md)
- **A plugin install gets a release.** The listing names the latest release's
  tag and not `main`, so a merge reaches people when it is released.
  [The decision](../../adr/0082-installs-follow-the-latest-release.md)

**Limits the owner relies on.** The release merge and the repository's settings
are the owner's. The title check tells accounts apart and not people. A pull
request that edits the checks themselves gets past them, so review guards
those. [Merges and acts](../../security/threat-model.md#merges-and-acts)
