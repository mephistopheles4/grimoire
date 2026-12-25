// Tests of scripts/check.mjs: the test step. The fixture they share, and why
// every case copies the tree, is in check-fixture.mts.

import { test } from 'node:test';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { run } from './helpers.mts';
import { tree, checkIn } from './check-fixture.mts';

test('a failing test file fails the whole check', () => {
  // The gate has to bite. Without this, "check.mjs runs the tests" could be
  // true and worthless.
  //
  // Safe to clear the recursion guard here, because the copy carries only the
  // one test file written below, and that file spawns nothing.
  const dir = tree();
  mkdirSync(join(dir, 'tests'));
  writeFileSync(
    join(dir, 'tests', 'red.test.mts'),
    "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nconst two: number = 2;\ntest('deliberately red', () => assert.equal(1, two));\n",
  );
  const r = run(checkIn(dir), [], { cwd: dir, env: { GRIMOIRE_IN_TEST: null } });
  assert.equal(r.code, 1, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /running 1 test file\(s\)/);
  assert.match(r.stderr, /the test suite failed/);
});

test('a passing test file passes the whole check', () => {
  const dir = tree();
  mkdirSync(join(dir, 'tests'));
  writeFileSync(
    join(dir, 'tests', 'green.test.mjs'),
    "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('deliberately green', () => assert.equal(1, 1));\n",
  );
  const r = run(checkIn(dir), [], { cwd: dir, env: { GRIMOIRE_IN_TEST: null } });
  assert.equal(r.code, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /running 1 test file\(s\)/);
});

test('an empty tests directory says so rather than passing in silence', () => {
  const dir = tree();
  mkdirSync(join(dir, 'tests'));
  const r = run(checkIn(dir), [], { cwd: dir, env: { GRIMOIRE_IN_TEST: null } });
  assert.equal(r.code, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /tests\/ holds no \*\.test\.mjs or \*\.test\.mts file/);
});

test('a tree with no tests directory says so instead of failing', () => {
  // A copy of this repository without tests/ is a real state — tree() makes
  // one — and the check has to survive it with a word rather than a crash.
  //
  // This is the one place the recursion guard is cleared, so the test step
  // actually runs. It is safe here and nowhere else: the copy has no tests/,
  // so there is nothing for the child to start.
  const dir = tree();
  const r = run(checkIn(dir), [], { cwd: dir, env: { GRIMOIRE_IN_TEST: null } });
  assert.equal(r.code, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /no tests\//);
});

test('GRIM-468: run() fails fast when a child script outlasts its timeout', t => {
  // What Node answers when it has ended a child at its timeout.
  const spawned = t.mock.method(childProcess, 'spawnSync', () => ({ error: Object.assign(new Error('spawnSync node ETIMEDOUT'), { code: 'ETIMEDOUT' }) }));
  syncBuiltinESMExports();
  try {
    assert.throws(() => run('any.mjs'), /timed out after 60000ms/);
  } finally {
    spawned.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(spawned.mock.calls[0].arguments[2]!.timeout, 60_000, 'every child has a timeout');
});

test('GRIM-373: GRIMOIRE_TEST_CONCURRENCY runs the test step cleanly', () => {
  const dir = tree();
  mkdirSync(join(dir, 'tests'));
  writeFileSync(
    join(dir, 'tests', 'green.test.mjs'),
    "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('green', () => assert.equal(1, 1));\n",
  );
  const r = run(checkIn(dir), [], { cwd: dir, env: { GRIMOIRE_IN_TEST: null, GRIMOIRE_TEST_CONCURRENCY: '2' } });
  assert.equal(r.code, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /running 1 test file\(s\)/);
});
