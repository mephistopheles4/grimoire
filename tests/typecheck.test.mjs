// scripts/typecheck.mjs (GRIM-277): zero TypeScript complaints, with no baseline.
// tsc is faked here; CI runs the real one over the tree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../scripts/typecheck.mjs';

const ARGS = ['--tsc', '/t/tsc', '--types', '/t/types', '--deps', '/t/deps'];
const run = (stdout, status, { engineTypes = true, args = ARGS, exists = () => true } = {}) =>
  check({
    args,
    compile: () => ({ status, stdout, stderr: '' }),
    exists,
    engineTypes,
    importsEngine: file => file.startsWith('brigade/mod'),
  });
const MOD = "brigade/mod.tsx(1,20): error TS2307: Cannot find module 'claude-code' or its corresponding type declarations.";
const OTHER = "brigade/service/x.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'.";

test('no complaint passes, and one complaint fails with the line and a next step', () => {
  assert.equal(run('', 0).ok, true);
  const r = run(`${OTHER}\n`, 2);
  assert.equal(r.ok, false);
  assert.ok(r.lines.includes(`  ${OTHER}`));
  assert.match(r.lines.at(-2), /^NEXT: /);
});

test("without the engine's types the files that import claude-code are left out and named; every other file still counts", () => {
  const without = run(`${MOD}\n`, 2, { engineTypes: false });
  assert.equal(without.ok, true);
  assert.match(without.lines[0], /^note: .*not counted: brigade\/mod\.tsx\.$/);
  assert.equal(run(`${MOD}\n${OTHER}\n`, 2, { engineTypes: false }).ok, false);
  // With them, a mod file's complaint counts like any other.
  assert.equal(run(`${MOD}\n`, 2).ok, false);
});

test('output the check cannot read, or a tsc that did not finish, fails', () => {
  assert.equal(run('error TS5058: The specified path does not exist.\n', 1).ok, false);
  assert.equal(run('', 1).ok, false);
  assert.equal(check({ args: ARGS, compile: () => ({ status: null, signal: 'SIGKILL', stdout: '' }), exists: () => true, engineTypes: true, importsEngine: () => false }).ok, false);
});

test('a missing option or tool is refused with a next step, before tsc runs', () => {
  const noDeps = run('', 0, { exists: p => !/node_modules$/.test(p) });
  assert.match(noDeps.lines[0], /^No node_modules\/ in the folder --deps names\.$/);
  for (const r of [run('', 0, { args: ['--tsc', '/t/tsc'] }), run('', 0, { args: ARGS.slice(0, 4) }), run('', 0, { args: [...ARGS, '--x'] }), run('', 0, { exists: () => false }), noDeps]) {
    assert.equal(r.ok, false);
    assert.match(r.lines.at(-2), /^NEXT: \S/);
  }
});
