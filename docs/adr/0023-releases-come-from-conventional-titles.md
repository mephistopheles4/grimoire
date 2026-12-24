# Releases come from Conventional Commit titles, through release-please

**The need.** Pull requests don't move the version
([ADR 0055](0055-a-pull-request-leaves-the-version-alone.md)), so something on
`main` has to choose the next one and open the release pull request. The owner's
words, 2026-12-07:

> why reinvent the wheel if something exactly doing what we want already exists?

> on my stacks repo, I already use conventional commits and conventional pull
> request titles. So I wouldn't mind switching to that and making it a check.
> Then we could use release please.

**Decision.** googleapis/release-please-action, on the workflow's own token,
keeps one release pull request open and tags each release. Every pull request
title is a Conventional Commit subject, and the squash merge makes it the subject
release-please reads. By convention the issue key is its scope, such as
`fix(GRIM-295): ...`; the check does not ask for one.

A required check, `pr-title`, fails any other title, and a `!` the owner's account
did not set. It also fails a pull request whose body or commits carry what
release-please would read as an instruction, such as a `BREAKING CHANGE` or
`Release-As` footer, and one that moves the version itself, unless it is
release-please's own. That check is the only part of this our own code keeps. The
checks on the release pull request start by themselves, and GitHub holds them until
the owner approves the run (ADR 0055).

**What it costs.** A third-party action holds the release job's write token;
it is pinned by commit.

**What was not chosen:**

- **Our own release job, with `release:` labels.** It worked, but it was code we
  kept for a job a maintained tool does.
- **Labels with release-please.** release-please reads no labels; the bump
  would need a footer that nothing checks.
- **A commit-message check on every commit in place of the title's.** The squash
  makes the title the only subject `main` sees, as on the owner's stacks
  repository.

## How this was decided

- **2026-12-07.** GRIM-295 took release-please in place of our own script and labels.
- **2026-12-07.** Pull request 911 dropped our second job, which started the checks
  on the release pull request.
- **2026-12-23.** GRIM-614 rewrote the page to what holds, and wrote down that the
  check does not ask for the issue key.
