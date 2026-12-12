# Releases come from Conventional Commit titles, through release-please

Accepted when the owner merges GRIM-295, from
[spec 0040, revision 3](https://github.com/mephistopheles4/grimoire/blob/7b4db86e/docs/spec/0040-release-after-the-merge.md).

**The need.** Pull requests stopped moving the version (spec 0040), so
something on `main` has to choose the next one and open the release pull
request. Revision 2 did that with our own script, `release:` labels and a
branch `release/next`. The owner's words, 2026-12-07:

> why reinvent the wheel if something exactly doing what we want already exists?

> on my stacks repo, I already use conventional commits and conventional pull
> request titles. So I wouldn't mind switching to that and making it a check.
> Then we could use release please.

**Decision.** googleapis/release-please-action, on the workflow's own token,
keeps one release pull request open and tags each release. Every pull request
title is a Conventional Commit subject with the issue key as its scope, such as
`fix(GRIM-295): ...`, and the squash merge makes it the subject release-please
reads. A required check, `pr-title`, fails any other title, a `!` the owner's
account did not set, and a `BREAKING CHANGE` or `Release-As` footer. Our own
code keeps only what release-please does not do: that check, and starting the
required checks on its pull request, which the workflow's token cannot start by
pushing. That second job is gone since: GitHub holds those checks until the
owner approves the run
([ADR 0055](0055-a-pull-request-leaves-the-version-alone.md)).

**What it costs.** A third-party action holds the release job's write token;
it is pinned by commit. Every session's title form changes from
`GRIM-<n>: ...` to `<type>(GRIM-<n>): ...`.

**What was not chosen:**

- **Revision 2's own job and labels.** It worked, but it was code we kept for a
  job a maintained tool does.
- **Labels with release-please.** release-please reads no labels; the bump
  would need a footer that nothing checks.
- **A commit-message check on every commit.** The squash makes the title the
  only subject `main` sees, as on the owner's stacks repository.
