// scripts/typecheck.mts (GRIM-277): zero TypeScript complaints, outside a list that only shrinks.
// tsc is faked here; CI runs the real one over the tree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../scripts/typecheck.mts';

const ARGS = ['--tsc', '/t/tsc', '--types', '/t/types', '--deps', '/t/deps'];
type RunWith = Partial<Pick<Parameters<typeof check>[0], 'args' | 'exists' | 'engineTypes' | 'unchecked'>>;
const run = (stdout: string, status: number, { engineTypes = true, args = ARGS, exists = () => true, unchecked = '' }: RunWith = {}) =>
  check({
    args,
    compile: () => ({ status, stdout, stderr: '' }),
    exists,
    engineTypes,
    unchecked,
  });
const OTHER = "brigade/service/x.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'.";

test('no complaint passes, and one complaint fails with the line and a next step', () => {
  assert.equal(run('', 0).ok, true);
  const r = run(`${OTHER}\n`, 2);
  assert.equal(r.ok, false);
  assert.ok(r.lines.includes(`  ${OTHER}`));
  assert.match(r.lines.at(-2)!, /^NEXT: /);
});

test("without the engine's types the check fails with a next step, so no file is left out (GRIM-278)", () => {
  const without = run('', 0, { engineTypes: false });
  assert.equal(without.ok, false);
  assert.match(without.lines[0], /^No \.claude-plugin\/types\/claude-code\/index\.d\.ts, /);
  assert.match(without.lines.at(-2)!, /^NEXT: \S/);
});

test('output the check cannot read, or a tsc that did not finish, fails', () => {
  assert.equal(run('error TS5058: The specified path does not exist.\n', 1).ok, false);
  assert.equal(run('', 1).ok, false);
  assert.equal(check({ args: ARGS, compile: () => ({ status: null, signal: 'SIGKILL', stdout: '' }), exists: () => true, engineTypes: true, unchecked: '' }).ok, false);
});

test('a missing option or tool is refused with a next step, before tsc runs', () => {
  const noDeps = run('', 0, { exists: p => !/node_modules$/.test(p) });
  assert.match(noDeps.lines[0], /^No node_modules\/ in the folder --deps names\.$/);
  for (const r of [run('', 0, { args: ['--tsc', '/t/tsc'] }), run('', 0, { args: ARGS.slice(0, 4) }), run('', 0, { args: [...ARGS, '--x'] }), run('', 0, { exists: () => false }), noDeps]) {
    assert.equal(r.ok, false);
    assert.match(r.lines.at(-2)!, /^NEXT: \S/);
  }
});

test("a listed file's complaints are dropped, but not an import that leads to no file, nor another file's; a listed file with none left fails (GRIM-652)", () => {
  const TYPED = "tests/a.test.mts(1,2): error TS7006: Parameter 't' implicitly has an 'any' type.";
  const LOST = "tests/a.test.mts(3,4): error TS2307: Cannot find module './gone.mjs' or its corresponding type declarations.";
  const LOST_BARE = "tests/a.test.mts(5,8): error TS2882: Cannot find module or type declarations for side-effect import of './gone.mjs'.";
  const unchecked = '# why\ntests/a.test.mts\n';
  assert.equal(run(`${TYPED}\n`, 2, { unchecked }).ok, true);
  for (const line of [LOST, LOST_BARE, OTHER]) {
    const r = run(`${TYPED}\n${line}\n`, 2, { unchecked });
    assert.equal(r.ok, false);
    assert.ok(r.lines.includes(`  ${line}`));
    assert.ok(!r.lines.includes(`  ${TYPED}`));
  }
  const stale = run('', 0, { unchecked });
  assert.equal(stale.ok, false);
  assert.ok(stale.lines.includes('  tests/a.test.mts'));
  assert.match(stale.lines.at(-2)!, /^NEXT: \S/);
});
