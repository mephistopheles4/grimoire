// No test file is left out of every runner (GRIM-653, GRIM-652). The check runs the files of tests/ alone, so one under
// brigade/ runs there only when a file of tests/ imports it; two had been left out, and nothing said so. And each runner
// takes its files by their names, so one with another ending or in another folder would be taken by none. The macOS and
// Windows jobs name each file they run, and twelve had been left out of both (GRIM-660).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './helpers.mts';
import { testsRunBy } from '../scripts/lib/ci-routes.mts';

const names = (folder: string) => (readdirSync(join(root, folder), { recursive: true }) as string[]).map(name => `${folder}/${name.replaceAll('\\', '/')}`).filter(name => !name.includes('/node_modules/'));
/** The folder and the ending of each test pattern in athanor's commands, such as tests/*.test.mts. */
const PATTERNS = [...readFileSync(join(root, 'athanor.json'), 'utf8').matchAll(/([\w/-]+)\/\*(\.test\.\w+)/g)].map(([, folder, ending]) => ({ folder, ending }));
/** The files named as tests that neither athanor's patterns nor the mod's runner takes. */
const untaken = (files: string[]) =>
  files.filter((path: string) => {
    const [, folder, ending] = /^(.*)\/[^/]*?(\.test\..*)$/.exec(path) ?? [];
    return ending && !/^\.test\.tsx?$/.test(ending) && !PATTERNS.some(one => one.folder === folder && one.ending === ending);
  });

const isNodeTest = (path: string) => /\.test\.m[jt]s$/.test(path);
/** The files of `held` that the job `job` of a workflow's text names in no step, or only in one with an `if:`, which can be skipped. */
const unnamed = (workflow: string, job: string, held: string[]) => {
  const [, body = ''] = workflow.split(new RegExp(`^  ${job}:$`, 'm'));
  const steps = body.split(/^  [\w-]+:$/m)[0].split(/^      - /m).filter((step: string) => !/^(?:        )?if:/m.test(step));
  const named = new Set(steps.flatMap((step: string) => testsRunBy(step).tests.map(one => one.path)));
  return held.filter((path: string) => !named.has(path));
};

test('every Node test file under brigade/ is imported by a test file of tests/, which the check and CI run', () => {
  const imported = new Set(
    names('tests').filter(isNodeTest).flatMap(path => [...readFileSync(join(root, path), 'utf8').matchAll(/^import '\.\.\/(brigade\/[^']+\.test\.m[jt]s)';$/gm)].map(([, one]) => one)),
  );
  const held = names('brigade').filter(isNodeTest);
  assert.ok(held.length > 40, `found only ${held.length}`);
  assert.deepEqual(held.filter(path => !imported.has(path)), [], 'NEXT: import each of these in a tests/brigade-*.test.mts file');
});

test('every Node test file under brigade/ is named in the macOS and the Windows job of check.yml', () => {
  const workflow = readFileSync(join(root, '.github', 'workflows', 'check.yml'), 'utf8');
  const held = names('brigade').filter(isNodeTest);
  const missing = Object.fromEntries(['macos', 'windows-service'].map(job => [job, unnamed(workflow, job, held)]));
  assert.deepEqual(missing, { macos: [], 'windows-service': [] }, `${JSON.stringify(missing)}\nNEXT: name each of these in the Brigade test step of its job in check.yml`);
  // There each file runs alone, so there an unused line of program-files.txt shows (GRIM-874).
  const steps = workflow.split(/^      - /m).filter(step => testsRunBy(step).tests.some(one => one.path === 'brigade/service/service.test.mts'));
  assert.equal(steps.length, 2);
  for (const step of steps) assert.match(step, /^          GRIMOIRE_TEST_FULL: '1'$/m, "NEXT: give the step GRIMOIRE_TEST_FULL: '1'");
});

test('every test file that check.yml names exists, for node --test runs the others and says nothing of one that is gone', () => {
  const { tests } = testsRunBy(readFileSync(join(root, '.github', 'workflows', 'check.yml'), 'utf8'));
  assert.ok(tests.some(({ path }) => path.startsWith('tests/')) && tests.some(({ path }) => path.startsWith('brigade/')), 'the names are read');
  const gone = tests.map(({ path }) => path).filter(path => !existsSync(join(root, path)));
  assert.deepEqual(gone, [], `${gone}\nNEXT: correct or remove each of these names in check.yml`);
});

test('bad case: a file that only another job, a comment or a step with a condition names is left out of its job', () => {
  const workflow = ['jobs:', '  macos:', '    steps:', '      # node --test brigade/c.test.mjs', '      - run: node --test brigade/a.test.mjs', '      - name: d', '        if: false', '        run: node --test brigade/d.test.mjs', '      - if: false', '        run: node --test brigade/d.test.mjs', '  windows-service:', '    steps:', '      - run: node --test brigade/a.test.mjs brigade/b.test.mjs', ''].join('\n');
  const held = ['brigade/a.test.mjs', 'brigade/b.test.mjs', 'brigade/c.test.mjs', 'brigade/d.test.mjs'];
  assert.deepEqual(unnamed(workflow, 'macos', held), held.slice(1));
  assert.deepEqual(unnamed(workflow, 'windows-service', held), held.slice(2));
  assert.deepEqual(unnamed(workflow, 'renamed', held), held);
});

test('every *.test.* file under tests/ and brigade/ has a name that a runner takes', () => {
  assert.deepEqual(untaken([...names('tests'), ...names('brigade')]), [], "NEXT: name each of these *.test.mts, in tests/, brigade/service/ or brigade/voice/; one for the mod's own runner is *.test.ts or *.test.tsx");
});

test('bad case: a test file with an ending or in a folder that no runner takes is named', () => {
  const lost = ['tests/a.test.js', 'tests/sub/a.test.mts', 'brigade/a.test.mts', 'brigade/panel/a.test.mjs', 'brigade/service/a.test.cts', 'brigade/voice/a.test.cjs'];
  const taken = ['tests/a.test.mjs', 'tests/a.test.mts', 'brigade/a.test.ts', 'brigade/a.test.tsx', 'brigade/service/a.test.mts', 'brigade/voice/a.test.mts', 'tests/helpers.mts'];
  assert.deepEqual(untaken([...lost, ...taken]), lost);
});
