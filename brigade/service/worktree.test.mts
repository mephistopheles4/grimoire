// GRIM-533: a worktree an unlock left locked says why, for the service log. A scripted git stands in for the real one,
// so each failure comes when the test says, on every system, and each test checks the git calls made, in order.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unlockWith } from './worktree.ts';

const ID = 'a'.repeat(32);
const LIST = ['worktree', 'list', '--porcelain'];
const unlock = path => ['worktree', 'unlock', path];
const ok = (stdout = '') => ({ exitCode: 0, stdout, stderr: '' });
const refused = stderr => ({ exitCode: 128, stdout: '', stderr });
/** What `git worktree list --porcelain` writes, each path locked under this member's id or another's. */
const porcelain = locks => ['worktree /repo', ...locks.map(([path, id]) => `worktree ${path}\nHEAD 0\nbranch b\nlocked grimoire-brigade member ${id}`)].join('\n\n') + '\n';

/** Unlocks with a git that answers each call from `answers`, in order. Answers the calls git got and what was logged. */
async function unlocked(answers) {
  const calls = [];
  const logged = [];
  await unlockWith(async args => (calls.push(args), answers[calls.length - 1]), ID, problem => logged.push({ message: problem.message, output: problem.output }));
  assert.equal(calls.length, answers.length, 'every scripted answer was asked for');
  return { calls, logged };
}

test('GRIM-533 C1: a failed list is logged with git\'s words, and nothing is unlocked', async () => {
  const { calls, logged } = await unlocked([refused('fatal: not a git repository')]);
  assert.deepEqual(calls, [LIST]);
  assert.deepEqual(logged, [{ message: 'worktree list failed', output: 'fatal: not a git repository' }]);
});

test('GRIM-533 C2: a failed unlock that left the lock on is logged, and the next worktree is still unlocked', async () => {
  const locks = porcelain([['/w/one', ID], ['/w/two', ID]]);
  const { calls, logged } = await unlocked([ok(locks), refused('error: unable to unlink'), ok(locks), ok()]);
  assert.deepEqual(calls, [LIST, unlock('/w/one'), LIST, unlock('/w/two')]);
  assert.deepEqual(logged, [{ message: 'worktree unlock failed', output: 'error: unable to unlink' }]);
  // A list after it that fails too cannot show the lock gone, so the unlock is still logged.
  const unseen = await unlocked([ok(porcelain([['/w/one', ID]])), refused('error: unable to unlink'), refused('fatal: index locked')]);
  assert.deepEqual(unseen.logged, [{ message: 'worktree unlock failed', output: 'error: unable to unlink' }]);
});

test('GRIM-533 C3: a failed unlock whose lock another release took off logs nothing', async () => {
  const { calls, logged } = await unlocked([ok(porcelain([['/w/one', ID]])), refused('fatal: \'/w/one\' is not locked'), ok(porcelain([]))]);
  assert.deepEqual(calls, [LIST, unlock('/w/one'), LIST]);
  assert.deepEqual(logged, []);
});

test('GRIM-533 C4: git that gave no exit code is logged as such, with no output, and a refusal with no words is not', async () => {
  const { logged } = await unlocked([undefined]);
  assert.deepEqual(logged, [{ message: 'worktree list failed (no exit code)', output: undefined }]);
  // The unlock's own answer names the failure, not the list after it.
  const again = await unlocked([ok(porcelain([['/w/one', ID]])), undefined, ok(porcelain([['/w/one', ID]]))]);
  assert.deepEqual(again.logged, [{ message: 'worktree unlock failed (no exit code)', output: undefined }]);
  const wordless = await unlocked([refused('')]);
  assert.deepEqual(wordless.logged, [{ message: 'worktree list failed', output: undefined }]);
});

test('GRIM-533 C5: an unlock that works logs nothing, and runs one list and one unlock a worktree of its own', async () => {
  const locks = porcelain([['/w/one', ID], ['/w/other', 'b'.repeat(32)], ['/w/two', ID]]);
  const { calls, logged } = await unlocked([ok(locks), ok(), ok()]);
  assert.deepEqual(calls, [LIST, unlock('/w/one'), unlock('/w/two')]);
  assert.deepEqual(logged, []);
});
