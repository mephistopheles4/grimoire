# A pull request leaves the version alone

Recorded in GRIM-381 from spec 0040 (GRIM-248, GRIM-295 and GRIM-331), still in
force. [ADR 0023](0023-releases-come-from-conventional-titles.md) has the tool
that moves the version instead.

**The need.** The check made each pull request bump the version in the three
plugin manifests. Every merge then left every other open pull request in
conflict on that line, and each one took in `main` and ran CI again.

**Decision.** The check fails a pull request that moves the version beside any
other change. One release pull request moves it, and merging that is the
release. It is made with the workflow's own token, and no key, app or ruleset
bypass is stored. Approved pull requests are batched into one GitHub stack and
merged in turn.

**What it costs.** Release-please updates its pull request after every merge, so
its checks run again each time, and GitHub holds them until the owner approves
the run. The setting that lets Actions open a pull request also lets any
workflow with that write permission open or approve one. That opens no gate:
the ruleset asks for the code owner's approval and for no other, and a workflow
is no code owner. Turn the setting off before the ruleset ever counts anyone
else's approval.

**What was not chosen:**

- **An app with its own key, allowed past the ruleset.** The owner: "I didn't
  want tokens in the repository secrets that could leak."
- **A merge queue.** GitHub offers none to a repository on a personal account,
  and the owner later dropped the idea: "We should remove the merge queue idea
  completely. But I think the tiering idea still stands."
- **Starting the release pull request's checks by hand from the workflow.** The
  runs never showed on the pull request, and needed one more write permission.
