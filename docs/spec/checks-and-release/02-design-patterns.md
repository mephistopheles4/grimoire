# Checks and release design patterns

## A numbered rule, and a fixture that breaks it

Each rule of the check has a number in the head comment of
`scripts/check.mjs`. Its test copies a small tree, breaks one thing and expects
the rule's own message. A check that had nothing to compare says that it
skipped, so it is never read as a pass.

## One home for a rule, several callers

The walk, the registry, the claims rule and the CI routes live in
`scripts/lib/`, so the check, the site build and the tests read the same one.
A file only counts as checked when git tracks it and the walk reads it.

## Local runs match CI, and CI decides

Each test that CI runs has a route through an athanor command, and the check
fails when one has none. The scanner's commit has one pin file that the
workflow and the image both read. Its arguments are written in both the
workflow and the local script, so a change to one is a change to both.
[Local scan decision](../../adr/0056-skills-are-scanned-locally-in-athanor.md)

## Two tiers, one name that counts

A draft pull request gets the fast tier and one that is ready gets the full
one. Only the full tier's gate is called `check`, which the ruleset requires.
[How a pull request lands](../../../CONTRIBUTING.md#the-short-version)

## The title is the release

A pull request is squashed to its title, so the title is what release-please
reads. The title check runs the base's script, and it looks past the title at
everything else that release-please would read: the body, the commits and the
release config.
[release-please](../../adr/0023-releases-come-from-conventional-titles.md)

## Wait for a state

A test waits until the thing it needs is true, through the shared wait helpers, which
hold the one limit. It never sleeps, times itself or sets a deadline of its own, and no
comment lets it. To show that something does *not* happen, it makes a later event arrive
on the same path with nothing before it. The product's own times run on a mocked clock.

## A refusal names the next step

The agent guard, the title check, the version rule, the claims rule and the
skill scripts print what failed and then a `NEXT:` line.
[The rule](../../../AGENTS.md#refusals)
