# The background start fetches origin first

Status: Draft — in force when the owner merges it. Revision 4.

Base: `c1dcf73b`. Request: GRIM-89.

Tier: Standard (set by the lead). Not on the sensitive route: the lead's
call, under the owner's words on revision 3. The start gains a send off the
machine under the owner's GitHub credential; S1 names what that leaves open.
Test offers `adversarial-lens` and `data-lens` once on the diff, because the
fetch sends the owner's credential. S8 lists what only the owner does.

<!-- toc -->

- [S1. Objective, driver and trade-offs](#s1-objective-driver-and-trade-offs)
- [S2. The fetch](#s2-the-fetch)
- [S3. The base commit](#s3-the-base-commit)
- [S4. The answer](#s4-the-answer)
- [S5. Text and tests that change with it](#s5-text-and-tests-that-change-with-it)
- [S6. Claims](#s6-claims)
- [S7. Out of scope](#s7-out-of-scope)
- [S8. Needs the owner](#s8-needs-the-owner)

<!-- /toc -->

## S1. Objective, driver and trade-offs

The item's three bullets, and nothing more:

1. Run `git fetch origin` in the folder before `claude --bg`, with no shell,
   like the tool's other calls.
2. If the fetch fails, say so in the start answer and go on: a stale base is
   better than no session.
3. Name the commit the session started from in the start answer.

Done when a session started right after a push to main starts from that push.

Facts this rests on:

- `claude --bg -w <name>` makes the worktree from the checkout's copy of
  origin's default branch, and runs no fetch (GRIM-89). With Claude Code's
  `worktree.baseRef` set to `head` it uses local `HEAD`, and a fetch moves
  nothing; claim 7 reads the setting first.
- The start already runs git in the folder before `claude --bg`: the origin
  read, `git -C <folder> config --local --get-all remote.origin.url`, step (6)
  of `startRun` in `brigade/register.tsx`.

**Driver.** `AGENTS.md` names none; the lead's words for the owner: the
checkout is the owner's own, as the start tool already treats it, and the
start adds no trust check of its own.

**Trade-offs.**

- *Security against Functional suitability.* Taken: no check of the
  checkout's git settings or files before the fetch. Revision 3's key
  allowlist, alternates check and URL re-check are dropped, on the owner's
  words as the lead relayed them. What that leaves, before the harness's
  folder-trust gate and with no prompt: unlike today's config read, a fetch
  runs what git config names for it (the owner's credential helper and ssh,
  and also any `core.sshCommand`, `credential.helper`, hook, `insteadOf`
  rewrite, proxy or alternates file in the checkout's own `.git`), with the
  lead's whole environment, and sends the owner's GitHub credential to where
  the config points. Revision 3's S1 and its two spec rounds on GRIM-89 hold
  the full list. The owner accepts this in their own words at the merge
  decision (S8); until then it is pending, and the merge waits.
- *Functional suitability against Performance.* The fetch sits in the start's
  queue turn and adds up to 30 s; a second start waits for it. The base read
  adds 5 s after the queue turn.
- *Reliability against Functional suitability.* A fetch that fails or times
  out still starts the member, from the last fetch, and the answer says so
  (bullet 2).

## S2. The fetch

In `startRun`, between step (6), the origin read and its match, and step (7),
the `abandoned` check before the start run:

```text
(6)  origin read, originMatch     refuse on mismatch, as today
(6b) the fetch                    new; never refuses
(7)  abandoned? → attempted.add → progress.ran → start run
```

The run, through `$.process.run`, with `git` the program step (5) found, no
shell and no working folder (git keeps `-C`, as the origin read does):

```text
fetchArgv(git, folder) = [git, '-C', folder, 'fetch', '--quiet', 'origin']
```

with `FETCH_INIT`, exactly `{ env: { GIT_TERMINAL_PROMPT: '0',
GCM_INTERACTIVE: 'never' }, timeoutMs: FETCH_TIMEOUT_MS }` (30000), the pair
the install's wrapper already sets. `$.process.run` merges `env` over the
session's environment (ADR 0014 M2), so git keeps the owner's own settings.
The pair stops git's terminal prompt and Git Credential Manager's sign-in
window, so a fetch that needs one fails instead of waiting; an ssh prompt
still waits, at most until the 30 s limit. These stop prompts; they are not
trust checks. Exit 0 is `fetched`; anything else (another exit, a timeout, a
reject, a throw) is `failed`. Nothing of its output is shown. Whether git is
still running after the limit is not relied on: S3 reads the base from the
worktree itself, so the named commit stays true either way.

The outcome never refuses or stops the start, and changes neither step (6)
nor step (7). It travels with the `Started` answer to `installAfter` in the
`install` object: `install: { input: i, platform, ran, fetched }`, `fetched`
a boolean.

`fetchArgv`, `FETCH_TIMEOUT_MS`, `FETCH_INIT`, `fetchSentence(fetched)`,
`baseOf(ran)` and `baseSentence(base)` are pure exports of
`brigade/start.ts`, beside `originArgv`.

## S3. The base commit

In `installAfterStart`, right after spec 0008's S3.3 finds the worktree
ready and before its S3.4: `[git, '-C', <worktree>, 'rev-parse', '--verify',
'HEAD']`, 5 s, with the `git` it already found. It runs there, before the
install, so the member's own commits cannot move it.

`baseOf(ran)`: read when the run exits 0, its output is not cut, and its
output, with one trailing line ending removed, is 40 or 64 lower-case hex
digits and nothing else; the answer shows the first 12. Every other case is
not read: a reject, a worktree not ready, no `git`, an abandoned call, a
throw.

`installAfterStart` returns `{ base: string | undefined; sentence: string }`,
`sentence` exactly as spec 0008 gives it today, at each of its returns. The
install never depends on the base.

## S4. The answer

The `Started` answer gains two sentences before the install's:

`Started <name>: job <id>. Folder: <folder>. Branch: <branch>. <fetch> <base> <install> Write its card with set_roster; the tool wrote none.`

| Case | Sentence |
| --- | --- |
| fetched | `Fetched origin.` |
| failed | `Not fetched: the fetch failed or ran out of time. The member may start behind origin.` |
| base read | `Base: <12 hex>.` |
| base not read | `Base: not read.` |

`installAfter` joins the three with single spaces and passes them as
`startAnswer`'s one extra-text parameter. A throw in `installAfter` keeps the
fetch sentence and gives `Base: not read.` with the existing install
sentence. No sentence quotes a path, an error or a run's output. `Not
started` and every refusal are unchanged.

## S5. Text and tests that change with it

- `DESCRIPTION` in `brigade/start.ts`: insert, right before `It writes no
  card`, the sentence `Before the start it fetches origin in the folder, and
  its answer says whether it fetched and names the commit the member starts
  from.` Update the C11 test in `tests/brigade-start.test.mjs` that pins the
  whole string.
- The head-chef contract `skills/head-chef/references/CONTRACT.md`, its
  `Starting a session` schedule, and its copy in
  `skills/head-chef/references/starting.md` (the `Started` answer line): the
  fetch and base sentences, given word for word in the start report. Raise
  the contract's `Version:` and add a changelog line.
- `docs/security/brigade.md`: the `start_background_session` tool row names
  the fetch before the start run, and S1's first trade-off as its residual,
  pending the owner's words at the merge decision; the `$.process.run` and
  `$.process.spawn` row for the start names the fetch (argv, env, 30 s) and
  the base read (5 s), and rewords its two sentences "No run is given an
  `env`" and "The mod sets no variable beyond the wrapper's six fixed values"
  to name the fetch's two values; the answer's row names the two sentences.
  At base the file has 36219 words against its 36460 budget
  (`tests/doc-budget.test.mjs`): keep the additions within that; a raise
  needs the owner's yes (S8).
- `docs/security/threat-model.md`: in "Data off the machine"'s **Crosses:**
  line, spec 0008's clause becomes `the start's install requests and fetch of
  origin (specs 0008, 0010, pending the owner's words)`. Nothing else there.
  (Built so: a separate clause put the file over its 3150-word cap.)
- `.claude-plugin/plugin.json`: bump `version`.
- `docs/spec/0010-start-fetches-origin.md`: this spec, its line at the top of
  "All specs" in `docs/spec/README.md`; run `node scripts/toc.mjs`. The
  number is 0010, not the README's next free 0009: GRIM-27's spec, in flight,
  holds 0009.
- `tests/brigade-stop.test.mjs`: the order list gains `fetchArgv(git.value`
  between `originArgv(git.value` and `attempted.add(`; the pinned line after
  the `Started` gate becomes `return { result, install: { input: i, platform,
  ran, fetched } }`, the gate itself unchanged; the pinned `startAnswer(...)`
  line in `installAfter` changes to the new form.
- `brigade/set-roster.test.ts`: the expected runs and `Started` texts gain
  the fetch, the base read and the two sentences; `procHook` answers `fetch`
  and `rev-parse`.
- `tests/brigade-start.test.mjs`: the existing `installAfterStart` tests read
  `.sentence`.

**Rollback.** Reverting the change and its plugin version restores today's
start. Fetched refs stay fetched, as after any `git fetch`.

## S6. Claims

1. `fetchArgv('G', 'F')` is exactly `['G', '-C', 'F', 'fetch', '--quiet',
   'origin']`; `FETCH_TIMEOUT_MS` is 30000; `FETCH_INIT` is exactly
   `{ env: { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }, timeoutMs:
   30000 }`, and the fetch run in `startRun` is given it (the inits list in
   `brigade/set-roster.test.ts`).
2. Through `startRun` (`brigade/set-roster.test.ts`): after the origin
   matches, the fetch runs once, before the start run; a refusal before it,
   the origin mismatch included, runs no fetch; an aborted signal before the
   start run is refused `abandoned` at step (7) as today.
3. A fetch that exits other than 0, rejects or throws gives the `failed`
   sentence in a `Started` answer, and the start run still runs
   (`brigade/set-roster.test.ts`).
4. In `startRun` the fetch sits after the origin match and before the
   `abandoned` check, `attempted.add` and the start run (the order test).
5. `installAfterStart` on a ready worktree runs `rev-parse --verify HEAD`
   there before any install step and returns the base's first 12 hex digits;
   output of another shape, cut output, a non-zero exit, a reject, and each
   not-read case give `undefined`; `sentence` is as spec 0008 gives it.
6. `startAnswer` with the three sentences gives the S4 text in that order;
   without extra text, today's. No S4 sentence holds a path, an error or a
   run's output.
7. On the day this merges, on the owner's host, the lead, on the owner's
   word: updates the plugin and starts a new lead session; reads
   `worktree.baseRef` in Claude Code's user, project, local and managed
   settings, and finds it unset or `fresh`; records `git -C <checkout>
   rev-parse origin/main` for the owner's grimoire main checkout and that it
   differs from the merge commit; starts one member there, named
   `fetch-check-89`, on GRIM-89. The answer says `Fetched origin.`, its
   `Base:` is the merge commit's first 12, and the member's worktree holds
   it. If `worktree.baseRef` is `head`, or `origin/main` already equals the
   merge commit, stop and report to the owner; change no setting. Afterwards
   the lead stops the member with `stop_background_session` and removes its
   worktree through the owner's cleaner (a checkpoint).
8. The check passes in athanor.

Claims 1 (its pure part), 5 and 6 are tested in
`tests/brigade-start.test.mjs`; 1 (the init given), 2 and 3 in
`brigade/set-roster.test.ts`; 4 on the source; 7 by hand.

## S7. Out of scope

- Any check of the checkout's git settings or files before the fetch
  (revision 3's S3.2 to S3.3), and any flag that turns off a setting for the
  fetch.
- Fetching anything but origin, or a submodule.
- A Desktop start: Desktop makes its own worktrees.
- Whether the base equals origin's default branch beyond claim 7: with
  `worktree.baseRef` set to `head` it will not.

## S8. Needs the owner

| Step | When |
| --- | --- |
| Accept S1's first trade-off in their own words (relayed words do not count) | At the merge decision, before the merge; with no yes, the merge waits |
| Take or decline the security pair's one offer at Test | When the diff reaches Test |
| A `brigade.md` budget raise, only if S5's additions do not fit | Before the merge |
| The merge | After the above |
| The plugin update and claim 7's start | On the day of the merge, on the owner's word |
