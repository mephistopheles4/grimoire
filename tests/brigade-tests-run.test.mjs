// No test file is left out of every runner (GRIM-653, GRIM-652). The check runs the files of tests/ alone, so one under
// brigade/ runs there only when a file of tests/ imports it; two had been left out, and nothing said so. And each runner
// takes its files by their names, so one with another ending or in another folder would be taken by none.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './helpers.mjs';

const names = folder => readdirSync(join(root, folder), { recursive: true }).map(name => `${folder}/${name.replaceAll('\\', '/')}`).filter(name => !name.includes('/node_modules/'));
/** The folder and the ending of each test pattern in athanor's commands, such as tests/*.test.mjs. */
const PATTERNS = [...readFileSync(join(root, 'athanor.json'), 'utf8').matchAll(/([\w/-]+)\/\*(\.test\.\w+)/g)].map(([, folder, ending]) => ({ folder, ending }));
/** The files named as tests that neither athanor's patterns nor the mod's runner takes. */
const untaken = files =>
  files.filter(path => {
    const [, folder, ending] = /^(.*)\/[^/]*?(\.test\..*)$/.exec(path) ?? [];
    return ending && !/^\.test\.tsx?$/.test(ending) && !PATTERNS.some(one => one.folder === folder && one.ending === ending);
  });

test('every Node test file under brigade/ is imported by a test file of tests/, which the check and CI run', () => {
  const isNodeTest = path => /\.test\.m[jt]s$/.test(path);
  const imported = new Set(
    names('tests').filter(isNodeTest).flatMap(path => [...readFileSync(join(root, path), 'utf8').matchAll(/^import '\.\.\/(brigade\/[^']+\.test\.m[jt]s)';$/gm)].map(([, one]) => one)),
  );
  const held = names('brigade').filter(isNodeTest);
  assert.ok(held.length > 40, `found only ${held.length}`);
  assert.deepEqual(held.filter(path => !imported.has(path)), [], 'NEXT: import each of these in a tests/brigade-*.test.mjs file, and name it in the macOS and Windows jobs of check.yml');
});

test('every *.test.* file under tests/ and brigade/ has a name that a runner takes', () => {
  assert.deepEqual(untaken([...names('tests'), ...names('brigade')]), [], "NEXT: name each of these *.test.mts, in tests/, brigade/service/ or brigade/voice/; one for the mod's own runner is *.test.ts or *.test.tsx");
});

test('bad case: a test file with an ending or in a folder that no runner takes is named', () => {
  const lost = ['tests/a.test.js', 'tests/sub/a.test.mts', 'brigade/a.test.mts', 'brigade/panel/a.test.mjs', 'brigade/service/a.test.cts', 'brigade/voice/a.test.cjs'];
  const taken = ['tests/a.test.mjs', 'tests/a.test.mts', 'brigade/a.test.ts', 'brigade/a.test.tsx', 'brigade/service/a.test.mts', 'brigade/voice/a.test.mts', 'tests/helpers.mjs'];
  assert.deepEqual(untaken([...lost, ...taken]), lost);
});
