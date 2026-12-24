// The mod's tests share one time limit, which brigade/test-kit.ts gives them
// (GRIM-459). A test file that takes `test` from the engine's kit is back on
// the engine's 5 s. A limit of a test's own is not looked for: the kit's `test`
// takes none.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const FOLDER = new URL('../brigade/', import.meta.url);
const files = readdirSync(FOLDER).filter(name => /\.test\.tsx?$/.test(name));

test("every test file of the mod takes test from test-kit.ts, and so its one time limit", () => {
  assert.ok(files.length > 0, 'the mod has test files');
  assert.match(readFileSync(new URL('test-kit.ts', FOLDER), 'utf8'), /engineTest\(name, \{ timeoutMs: LIMIT_MS \}, body\)/, 'the kit gives each test the limit');
  for (const name of files) {
    const text = readFileSync(new URL(name, FOLDER), 'utf8');
    assert.match(text, /^import \{ test \} from '\.\/test-kit\.ts'$/m, `${name} takes test from test-kit.ts`);
    const fromEngine = [...text.matchAll(/^import\s+([^'"]+?)\s+from ['"]claude-code\/testing['"]/gm)].map(found => found[1]);
    for (const names of fromEngine) assert.doesNotMatch(names, /\btest\b|\*/, `${name} takes no test from the engine's kit`);
  }
});
