// Tests of scripts/check.mjs: every test a workflow runs has a route through
// an athanor command (GRIM-185). The fixture they share, and why every case
// copies the tree, is in check-fixture.mts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tree, modFile, assertPasses, assertFails } from './check-fixture.mts';

const build = { dockerfile: 'tests/container/Dockerfile', context: 'tests/container' };

// A copy with one workflow and an athanor.json holding these commands.
function withCi(workflow: string, commands: Record<string, unknown>) {
  const dir = tree();
  writeFileSync(join(dir, 'athanor.json'), JSON.stringify({ ...build, commands }));
  modFile(dir, 'tests/container/Dockerfile', 'FROM node:24\n');
  modFile(dir, '.github/workflows/ci.yml', workflow);
  return dir;
}

const steps = (lines: string[]) => ['jobs:', '  test:', '    steps:', ...lines, ''].join('\n');

test('a test CI runs with no athanor route fails the check, each one named', () => {
  const workflow = steps([
    '      # node --test brigade/service/in-a-comment.test.mjs is not a run',
    '      - run: node --test brigade/service/new.test.mjs',
    '      - run: |',
    '          node --test "${{ matrix.file }}"',
    '      - run: claude plugin test .',
    '      - run: node.exe --test other/x.test.mjs # a trailing comment',
    '      - run: node --test brigade/voice/sub/deep.test.mjs',
  ]);
  // The voice glob stays inside its folder, so it does not cover sub/deep.
  const dir = withCi(workflow, { voice: ['sh', '-c', 'node --test brigade/voice/*.test.mjs'] });
  const r = assertFails(dir, /ci\.yml: runs brigade\/service\/new\.test\.mjs, and no command in athanor\.json runs it/);
  assert.match(r.stderr, /runs `claude plugin test \.`, and no command in athanor\.json runs it/);
  assert.match(r.stderr, /runs a test as `\$\{\{ matrix\.file \}\}`, which this rule cannot read as a path/);
  assert.match(r.stderr, /runs other\/x\.test\.mjs, and no command/);
  assert.match(r.stderr, /runs brigade\/voice\/sub\/deep\.test\.mjs, and no command/);
  assert.doesNotMatch(r.stderr, /in-a-comment|runs #|runs a trailing/);
});

test('a test CI runs that an athanor command globs passes', () => {
  // An option's value, `&&` and a continued line are read as the shell reads them.
  const workflow = steps([
    '      - run: node --test brigade/service/new.test.mjs',
    '      - run: |',
    '          node --test --test-reporter spec brigade/voice/other.test.mjs && echo done',
    '          node --test \\',
    '            brigade/service/next.test.mjs',
    '      - run: claude plugin test .',
  ]);
  const dir = withCi(workflow, {
    brigade: ['sh', '-c', 'exec node --test brigade/service/*.test.mjs brigade/voice/*.test.mjs'],
    'plugin-test': ['sh', '-c', 'claude plugin test .'],
  });
  assertPasses(dir);
});
