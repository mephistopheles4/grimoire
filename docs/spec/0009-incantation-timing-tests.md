# Incantation: timing tests that measure the event, not the wall clock

Status: Draft — in force when the owner merges it.

Tier: Standard, non-sensitive route (the session's pick, not yet the
owner's; see S8). Written from `c1dcf73b`. It changes two test files, adds
this spec and its README line. No shipped file changes, so no plugin version
is bumped. Checks run through athanor, with `AGENTS.md`'s host fallback only
as S5's stop rule says.

<!-- toc -->

- [S1. Objective and driver](#s1-objective-and-driver)
- [S2. What the code does now](#s2-what-the-code-does-now)
- [S3. The listener test](#s3-the-listener-test)
- [S4. The guard deadline test](#s4-the-guard-deadline-test)
- [S5. Build order](#s5-build-order)
- [S6. Acceptance claims](#s6-acceptance-claims)
- [S7. Trade-off points](#s7-trade-off-points)
- [S8. Needs a human](#s8-needs-a-human)
- [S9. Not in this spec](#s9-not-in-this-spec)

<!-- /toc -->

## S1. Objective and driver

The owner reported two Incantation tests that bound a wall-clock time, so they
pass or fail on how busy the machine is, not on what the code does. One has
since been removed, and nothing now tests the deadline path it covered (S2).
The owner asked that a test "measures what it means to ... without a bound
that sits on the edge of normal run time, e.g. a margin, or a fake clock", and
to fix both in one change.

After this change, neither the listener test nor the new guard test reads the
wall clock to decide a pass. Each checks the event it means: the listener ends on its first parent check after
the parent goes, and the guard gives its fixed `late` line when its deadline
passes with a check still hung.

**Driver.** `AGENTS.md` names no business driver. Open choices lean to what is
cheaper to reverse: test files only, no shipped code.

## S2. What the code does now

- **The guard test is gone.** "it finishes within 2 s with every port timing
  out" probed TCP ports. #700 (spec 0003 C4) removed the guard's TCP
  reach check and that test with it, so its flake cannot recur. The guard
  still races its checks against a 2,000 ms deadline (`DEADLINE_MS` and
  `LINES.late` in `skills/incantation/scripts/guard.mjs`), and no test now
  reaches that path.
- **The listener test is still there.** In
  `tests/incantation-listen.test.mjs`, "it ends within 1 s of the parent
  ending, or of its ppid changing, with a waiter connected, and drops its
  queue". It flips the fake parent, then asserts `Date.now() - began < 1000`
  once `l.done` resolves.
- **What sets the listener's time.** `startListener` polls every
  `knobs.parentPollMs` (`skills/incantation/scripts/listen.mjs`, near the end
  of `startListener`): `currentPpid() !== parentPid || !parentAlive(parentPid)`
  calls `finish('ended')`. `finish` clears the poll timer before its first
  `await`, then awaits `stopRecorder` (the rig's fake recorder exits 40 ms
  after its kill). The rig (`tests/incantation-listen-fixture.mjs`) sets
  `parentPollMs: 20`; the shipped value is 500 (`KNOBS` in
  `skills/incantation/scripts/gate.mjs`), and `startListener` takes its knobs
  from `KNOBS`. The measured span is normally about 60 ms. A failure means
  the process stalled for most of a second, which says nothing about the
  listener.
- **Reproduction on `c1dcf73b`,** in athanor's container (32 CPUs): the test
  alone, 30 runs, 30 passes; the fast tier's files (1,987 tests), 6 runs,
  6 passes, the whole two-case test taking 329 to 367 ms. The flake did not
  reproduce. The owner saw one failure on PR 626's branch, with a heavier
  suite and no listener change. Because the stall cannot be summoned on
  demand, C4 injects one (S6).

## S3. The listener test

Rewrite only this one test in `tests/incantation-listen.test.mjs`. Keep its
name, its two cases (`parentAlive` false; `ppid` changed) and every other
assertion. Replace the wall-clock assertion with four:

1. **It ends on the first check that sees the parent gone.** Wrap the `ppid`
   function the test passes to `rig` so it counts its calls, and set the
   count to 0 on the same line as `alive = false`. `ppid` is called on every
   poll in both cases, because it comes first in the `||`, and nowhere else.
   Once `l.done` resolves, assert the count is exactly 1. A listener that
   ended on a later poll gives 2 or more; one that ended some other way
   first gives 0.
2. **A backstop, not a bound.** Await `l.done` through the fixture's
   `within(l.done, 5000, 'late')` and assert it equals `'ended'`. Five
   seconds is about 80 times the normal span; it catches a hang, never a
   busy machine.
3. **The shipped poll keeps the 1 s promise.** Import `KNOBS` from
   `../skills/incantation/scripts/gate.mjs` and assert
   `KNOBS.parentPollMs <= 500`, with the message "the listener ends within
   1 s of its parent; the poll is at most half of that".
4. **The poll runs at the rig's interval.** Just before the count is reset,
   assert it is at least 1. The rig polls every 20 ms and the test has waited
   over 100 ms by then, so a listener that polls on a far longer interval
   gives 0, which the other three assertions would pass. A stalled machine
   cannot fail it: the poll's timer is due before the test's own waits end.

Remove `began` and its `Date.now()` line. No other test in the file changes.

## S4. The guard deadline test

Add one test to `tests/incantation-guard.test.mjs`, directly after "each
check fails with its fixed line and no value, including pre-retirement
settings": "it gives the late line when a check is still running at its
deadline". It uses node:test's fake clock, `t.mock.timers`, so nothing waits
2 s and nothing reads the wall clock.

1. Make the fixture with the file's `fixture()` and `t.after(f.remove)`.
   Then `t.mock.timers.enable({ apis: ['setTimeout'] })`, before `runGuard`
   is called. Only `setTimeout` (with `clearTimeout`) is mocked, so
   `setImmediate` still drains.
2. Call `guard(f, { engine: engine({ health: () => new Promise(() => {}) }) })`
   and keep the promise; attach `.then` that sets a `settled` flag and keeps
   the line. Every check before `engine.health()` is synchronous or injected,
   so the guard is parked on the hung health check.
3. `t.mock.timers.tick(1999)`, then `await new Promise(setImmediate)`, and
   assert `settled` is false.
4. `t.mock.timers.tick(1)`, then `await new Promise(setImmediate)`, and
   assert `settled` is true. Only then assert the line equals `LINES.late`
   and passes the file's `noValues`. The test never awaits the guard's
   promise directly, so a guard that never settles fails on the flag, not by
   hanging.

The deadline is not exported. The test writes 1999 and 1 beside a comment
naming `DEADLINE_MS` in `guard.mjs`; do not export it, so no shipped file
changes. If the deadline later moves, this test fails, which is wanted.

## S5. Build order

**Stop rule.** A failed run, other than the probe (S5.2, which has its own
fallback) and C4's mutations (which are meant to fail), stops the build, and
so does a C4 mutation that passes: report it on the PR with its output, and
do not rerun to get a pass. An athanor run that exits 124, 125 or 137 gives
no result: for the check (S5.6), follow `AGENTS.md`'s host fallback and say
so on the PR; for the repeat runs (C5), skip them and say so on the PR. A
sha512 mismatch in the image build stops the build; tell the owner.

1. **Bring the spec in.** Take this file and its README line from the work's
   item (or the branch it names) and commit both before running anything.
   The line, at the top of "All specs" in `docs/spec/README.md`:

   `- [0009-incantation-timing-tests](0009-incantation-timing-tests.md) — a draft: two Incantation timing tests check the event they mean, on a poll count and a fake clock, instead of a wall-clock bound`

   If another spec has taken 0009 on `main` by then, use the next free
   number in the file name, the line and this file's links.
2. **Probe the fake clock.** Write S4's test first and run it once (the
   commands are in step 5). It passes, or the probe fails. On failure, drop
   S4 and C3, ship S3 alone, and say so on the PR; do not add a wall-clock
   margin. The spec's author probed the same shape (a hung promise raced
   against an unref'd 2,000 ms `setTimeout`) on the host's Node 24:
   unsettled after `tick(1999)` and a `setImmediate` flush, `late` after
   `tick(1)`.
3. **The base stall, then S3.** Before rewriting the listener test, add C4's
   1,200 ms busy-wait to the test as it stands at base and run the
   `listener` command once (step 5); it fails. Remove the busy-wait. Then
   write S3, and run C4's other mutations one at a time on the working tree,
   each through the `listener` or `guard` command once and reverted before
   the next. The rewritten test's stall run comes last.
4. **The repeat runs (C5).**
5. **Commands,** in athanor's container by CONTRIBUTING's `athanor run --`
   route (the spec's author ran this route at base and it passed):

   - `listener` (30 runs; for a single run, `seq 1 1`):

     ```sh
     athanor run -- sh -c "for i in \$(seq 1 30); do node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test --test-name-pattern='it ends within 1 s of the parent' tests/incantation-listen.test.mjs || exit 1; done"
     ```

   - `guard`:

     ```sh
     athanor run -- node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test --test-name-pattern="late line" tests/incantation-guard.test.mjs
     ```

   - the fast tier: the repo's own `athanor run fast`, run 3 times.
6. **The check.** `git fetch origin`, confirm
   `git diff --name-only origin/main` lists only `tests/incantation-listen.test.mjs`,
   `tests/incantation-guard.test.mjs`, `docs/spec/README.md` and this spec,
   then `athanor run check`.

## S6. Acceptance claims

- **C1.** The listener test S3 rewrites and the guard test S4 adds read no
  `Date.now()`, `performance.now()` or `process.hrtime`. Other tests in the
  two files are untouched (S9).
- **C2.** The listener test asserts exactly one parent check after the
  parent goes, in both cases, plus at least one check before it goes, the
  5 s backstop and `KNOBS.parentPollMs <= 500` (S3); its other assertions are
  unchanged.
- **C3.** The guard test gets `LINES.late` at the deadline and nothing one
  millisecond before it, on the fake clock (S4).
- **C4.** Each new assertion can fail, and the fix survives the stall the
  flake came from. On the working tree, each change reverted before commit,
  the builder records each result on the PR:
  - **a stall:** a synchronous busy-wait of 1,200 ms in the test, right
    after `alive = false`. The test at base (`c1dcf73b`, its `Date.now()`
    assertion) fails; the rewritten test passes.
  - the listener's poll calling `finish` only once it has seen the parent
    gone twice fails C2's count;
  - `parentPollMs: 1500` in `KNOBS` fails the knob assertion;
  - the listener's poll armed at 2,000 ms fails S3's fourth assertion;
  - `DEADLINE_MS = 1000` fails S4's step 3, and a `runGuard` that awaits
    `check(options)` with no race fails S4's step 4 on the `settled` flag.
- **C5.** In athanor: the `listener` command (30 runs) passes; the `guard`
  command passes; `athanor run fast` passes 3 of 3. This is a smoke check:
  the base passed it too, so C4's stall is the evidence.
- **C6.** `athanor run check` passes, and `git diff --name-only origin/main`
  lists only the four files S5.6 names.

Rollback: revert the PR.

## S7. Trade-off points

- **Fidelity against steadiness.** A wall-clock bound measures the promise
  as a user feels it; a poll count measures the mechanism. The count wins,
  driven by the owner's ask: when the end is noticed is held by S3's knob
  check, the count and the earlier check, not by timing a loaded test
  machine. How long the shutdown then takes is bounded only by the 5 s
  backstop.
- **Scope.** The guard test S4 adds goes past "fix the flaky test", since that
  test no longer exists. It is in because the owner wanted the timeout path
  measured, and nothing measures it today. It is cheap to drop (S8).
- **Fake clock against a margin for S4.** A real 2 s wait with a margin would
  add 2 s to the suite and still read the wall clock. If the probe (S5.2)
  fails, S4 is dropped, not given a margin.

## S8. Needs a human

The owner decides the tier and S4 at spec sign-off, before the build starts,
and the merge after the PR review:

- **The tier.** Standard is the session's pick: the work needed a short
  spec. It is test files only and cheap to revert, so Quick is the
  alternative.
- **S4 in or out.** The session's pick is in (S7). Out means deleting S4, C3
  and C4's last bullet before the build.
- **The merge,** after the PR review. Nothing here is hard to undo.

No sensitive work (auth, crypto, data migration) and no shipped file is
touched, so no security review is due.

## S9. Not in this spec

- The other wall-clock reads in the two files: the levels test's stamp check
  (`Math.abs(Number(m[1]) - Date.now()) < 5000`, which checks that a stamp
  is wall time, not how fast anything runs) and the short `within(...)`
  races of 300 to 500 ms elsewhere in `tests/incantation-listen.test.mjs`.
  None is reported flaky; a sweep belongs with spec 0004.
- Other suites' wall-time bounds, for example the 200,000-option case in
  `tests/brigade-decisions.test.mjs`.
- The listener's real end time when a recorder ignores SIGTERM
  (`stopRecorder`'s 2 s grace). That is product behaviour, not a test fault.
- Any change to `listen.mjs`, `guard.mjs`, `gate.mjs` or the fixture.
