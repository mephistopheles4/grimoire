// Every test file under brigade/ runs in CI (GRIM-653). The check runs the files of tests/ alone, so one under brigade/ runs
// there only when a file of tests/ imports it; two had been left out, and nothing said so.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './helpers.mjs';

test('every *.test.mjs under brigade/ is imported by a test file of tests/, which the check and CI run', () => {
  const names = folder => readdirSync(join(root, folder), { recursive: true }).map(name => name.replaceAll('\\', '/')).filter(name => name.endsWith('.test.mjs'));
  const imported = new Set(
    names('tests').flatMap(name => [...readFileSync(join(root, 'tests', name), 'utf8').matchAll(/^import '\.\.\/(brigade\/[^']+\.test\.mjs)';$/gm)].map(([, path]) => path)),
  );
  const held = names('brigade').filter(name => !name.includes('node_modules/')).map(name => `brigade/${name}`);
  assert.ok(held.length > 40, `found only ${held.length}`);
  assert.deepEqual(held.filter(path => !imported.has(path)), [], 'NEXT: import each of these in a tests/brigade-*.test.mjs file, and name it in the macOS and Windows jobs of check.yml');
});
