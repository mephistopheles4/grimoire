// What an unlock reads and runs, and what it says when a worktree stays locked, for the service log (GRIM-533). In the first
// tests the lock files are real and a scripted git stands in for the real one, so each failure comes when the test says.
// The last tests ask the real git whose checkout a folder is. What the service does with the answer is tested on
// GIT_BY_FILES of ./stand-in.mts.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setGitHome } from './member-git.ts';
import { repositoryBy } from './reports.ts';
import { checkout } from './stand-in.mts';
import { HANG_MS } from './wait.mts';
import { lockWorktree, unlockWith, unlockWorktree, WORKTREES } from './worktree.ts';

const ID = 'a'.repeat(32);
const unlock = (path: string) => ['worktree', 'unlock', path];
const ok = { exitCode: 0, stdout: '', stderr: '' };
const refused = (stderr: string) => ({ exitCode: 128, stdout: '', stderr });

/** A folder of the test's own, with its links followed. */
function place(t: TestContext) {
  const made = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbw-')));
  t.after(() => rmSync(made, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  return made;
}

/** A git folder as git keeps it, with a worktree a name, each locked under the id given with it. */
function recorded(t: TestContext, locks: Record<string, string>) {
  const main = place(t);
  const at = (name: string) => join(main, 'w', name);
  const lock = (name: string) => join(main, '.git', 'worktrees', name, 'locked');
  for (const [name, id] of Object.entries(locks)) {
    mkdirSync(join(main, '.git', 'worktrees', name), { recursive: true });
    writeFileSync(join(main, '.git', 'worktrees', name, 'gitdir'), `${join(at(name), '.git').replaceAll('\\', '/')}\n`);
    writeFileSync(lock(name), `grimoire-brigade member ${id}\n`);
  }
  return { main, at, lock };
}

/** Unlocks with a git that does each of `answers` in order. Answers the calls git got and what was logged. */
async function unlocked(main: string, answers: (() => any)[]) {
  const calls: string[][] = [];
  const logged: any[] = [];
  await unlockWith(async args => (calls.push(args), answers[calls.length - 1]()), main, ID, problem => logged.push({ message: problem.message, output: (problem as { output?: unknown }).output }));
  assert.equal(calls.length, answers.length, 'every scripted answer was asked for');
  return { calls, logged };
}

test('GRIM-533 C1: a lock that cannot be read is logged, when no other is the member\'s own', async t => {
  const { main, lock } = recorded(t, { one: ID });
  rmSync(lock('one'));
  mkdirSync(lock('one'));
  const { calls, logged } = await unlocked(main, []);
  assert.deepEqual(calls, []);
  assert.equal(logged.length, 1);
  assert.match(logged[0].message, /^worktree lock unread \(one: E[A-Z]+\)$/);
});

test('GRIM-533 C1: a member\'s own lock whose record names no worktree is logged', async t => {
  const { main } = recorded(t, { one: ID });
  rmSync(join(main, '.git', 'worktrees', 'one', 'gitdir'));
  assert.deepEqual(await unlocked(main, []), { calls: [], logged: [{ message: 'worktree lock unread (one: no worktree named)', output: undefined }] });
});

test('GRIM-533 C2: a failed unlock that left the lock on is logged, and the next worktree is still unlocked', async t => {
  const { main, at } = recorded(t, { one: ID, two: ID });
  const { calls, logged } = await unlocked(main, [() => refused('error: unable to unlink'), () => ok]);
  assert.deepEqual(calls, [unlock(at('one')), unlock(at('two'))]);
  assert.deepEqual(logged, [{ message: 'worktree unlock failed', output: 'error: unable to unlink' }]);
});

test('GRIM-533 C2: a failed unlock is logged too when the lock cannot be read after it', async t => {
  const { main, lock } = recorded(t, { one: ID });
  const { logged } = await unlocked(main, [() => (rmSync(lock('one')), mkdirSync(lock('one')), refused('error: unable to unlink'))]);
  assert.deepEqual(logged, [{ message: 'worktree unlock failed', output: 'error: unable to unlink' }]);
});

test('GRIM-533 C3: a failed unlock whose lock another release took off logs nothing', async t => {
  const { main, at, lock } = recorded(t, { one: ID });
  const { calls, logged } = await unlocked(main, [() => (rmSync(lock('one')), refused('fatal: \'one\' is not locked'))]);
  assert.deepEqual(calls, [unlock(at('one'))]);
  assert.deepEqual(logged, []);
});

test('GRIM-533 C4: git that gave no exit code is logged as such, and a refusal with no words has no output', async t => {
  const { main } = recorded(t, { one: ID, two: ID });
  const { logged } = await unlocked(main, [() => undefined, () => refused('')]);
  assert.deepEqual(logged, [
    { message: 'worktree unlock failed (no exit code)', output: undefined },
    { message: 'worktree unlock failed', output: undefined },
  ]);
});

test('GRIM-533 C5: an unlock that works logs nothing, and runs one unlock a worktree of its own', async t => {
  const { main, at } = recorded(t, { one: ID, other: 'b'.repeat(32), two: ID });
  const { calls, logged } = await unlocked(main, [() => ok, () => ok]);
  assert.deepEqual(calls, [unlock(at('one')), unlock(at('two'))]);
  assert.deepEqual(logged, []);
});

test('a worktree is unlocked when its checkout is reached through a link', async t => {
  const { main, at } = recorded(t, { one: ID });
  const link = join(place(t), 'link');
  symlinkSync(main, link, 'junction');
  assert.deepEqual(await unlocked(link, [() => ok]), { calls: [unlock(at('one'))], logged: [] });
});

test('a record that is a link to another folder is not unlocked', async t => {
  const { main } = recorded(t, { other: 'b'.repeat(32) });
  const elsewhere = recorded(t, { one: ID });
  symlinkSync(join(elsewhere.main, '.git', 'worktrees', 'one'), join(main, '.git', 'worktrees', 'one'), 'junction');
  assert.deepEqual(await unlocked(main, []), { calls: [], logged: [] });
});

test('an unlock in a checkout that never had a worktree runs no git and logs nothing', async t => {
  assert.deepEqual(await unlocked(place(t), []), { calls: [], logged: [] });
});

/** A main checkout with one worktree a name, each locked under the id given with it, and with a lock of `another`'s, the first by name, that nobody can read. */
function checkoutWith(t: TestContext, locks: Record<string, string>) {
  const main = place(t);
  const git = (...args: string[]) => execFileSync('git', ['-C', main, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { stdio: 'pipe', timeout: HANG_MS });
  git('init', '--quiet');
  git('commit', '--quiet', '--allow-empty', '-m', 'first');
  for (const [name, id] of Object.entries(locks)) git('worktree', 'add', '--quiet', '--lock', '--reason', `grimoire-brigade member ${id}`, join(main, 'w', name));
  const lock = (name: string) => join(main, '.git', 'worktrees', name, 'locked');
  // What git meets when a lock goes away as it reads: it finds the file, and cannot read it.
  rmSync(lock('another'));
  mkdirSync(lock('another'));
  assert.throws(() => git('worktree', 'list', '--porcelain'));
  return { main, lock };
}

test('GRIM-665: a member\'s worktree is unlocked while another worktree\'s lock cannot be read', async t => {
  const { main, lock } = checkoutWith(t, { another: 'b'.repeat(32), mine: ID, third: 'c'.repeat(32) });
  const logged: string[] = [];
  await unlockWorktree(main, ID, problem => logged.push(problem.message));
  assert.deepEqual([existsSync(lock('mine')), existsSync(lock('third')), logged], [false, true, []]);
});

test('GRIM-665: a resume finds its own lock still on while another worktree\'s lock cannot be read', async t => {
  const { main } = checkoutWith(t, { another: 'b'.repeat(32), mine: ID, third: 'c'.repeat(32) });
  assert.equal(await lockWorktree(main, join(main, 'w', 'mine'), ID), true);
  assert.equal(await lockWorktree(main, join(main, 'w', 'third'), ID), false);
});

/** A checkout of `owner/repo`, and below it a folder whose `.git` holds no repository, a checkout of its own, and a link to the first. */
function checkouts(t: TestContext) {
  const work = place(t);
  const folder = checkout(join(work, 'repo'));
  const hollow = join(folder, 'hollow');
  mkdirSync(join(hollow, '.git'), { recursive: true });
  const link = join(work, 'link');
  symlinkSync(folder, link, 'junction');
  return { work, folder, hollow, link, inner: checkout(join(folder, 'inner')), other: checkout(join(work, 'other'), 'git@github.com:Other/other.repo.git') };
}

// Holds brigade-service C12.
test('GRIM-631: a member may start from a checkout, also from one below another repository, and git answers for no other folder', async t => {
  const { folder, hollow, link, inner, other } = checkouts(t);
  const asked = async (at: string) => (await WORKTREES.checkoutRefusal(at, 'owner/repo')) ?? 'may start';
  assert.deepEqual([await asked(folder), await asked(inner)], ['may start', 'may start']);
  assert.match(await asked(hollow), /^folder: the checkout could not be read/);
  assert.match(await asked(link), /^folder: not a main checkout of this repository/);
  assert.match(await asked(other), /^folder: its origin names another repository/);
});

// Claim 5 is spec 0020's, as in ./leads.test.mts.
test('claim 5: the repository of a folder is that of its own origin, whatever the session that started the service set for git', async t => {
  const { work, folder, hollow, link, other } = checkouts(t);
  const { originRepository } = WORKTREES;
  // As the service does at its start: without it no git is asked.
  setGitHome(work);
  const elsewhere = checkout(join(work, 'elsewhere'), 'https://example.com/owner/repo.git');
  const inside = join(folder, 'inside');
  mkdirSync(inside);
  for (const none of [inside, hollow, link, join(work, 'missing'), elsewhere]) assert.equal(await originRepository(none), undefined, none);
  assert.equal(await originRepository(other), 'Other/other.repo');
  // A lead of Claude Code may be opened below its checkout.
  assert.equal(await repositoryBy(originRepository)(inside), 'owner/repo');
  process.env.GIT_DIR = join(other, '.git');
  t.after(() => delete process.env.GIT_DIR);
  assert.equal(await originRepository(folder), 'owner/repo');
});
