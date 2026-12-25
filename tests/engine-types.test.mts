// scripts/engine-types.mts (GRIM-740): Claude Code is played here by a function; CI and `athanor run typecheck` start the real one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ENGINE_TYPES, writeEngineTypes } from '../scripts/engine-types.mts';

/** A Claude Code that unpacks its skill into each of `folders`. */
const unpacks = (...folders: string[]) => (_config: string, tmp: string) => {
  for (const folder of folders) {
    const types = join(tmp, folder, 'plugin-authoring', 'types');
    mkdirSync(types, { recursive: true });
    writeFileSync(join(types, 'claude-code.d.ts'), `// from ${folder}`);
  }
  return undefined;
};

test("GRIM-740: the engine's types go where the type check reads them, and none or two is a refusal with a next step that writes nothing", t => {
  const root = mkdtempSync(join(tmpdir(), 'grimoire-engine-types-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [start, what] of [
    [unpacks(), /^Claude Code left no claude-code\.d\.ts/],
    [unpacks('one', 'two'), /^Claude Code left 2 claude-code\.d\.ts/],
    [() => 'spawn claude ENOENT', /\(spawn claude ENOENT\)\.$/],
  ] as const) {
    const { ok, lines } = writeEngineTypes(root, start);
    assert.equal(ok, false);
    assert.match(lines[0], what);
    assert.match(lines[1], /^NEXT: \S/);
    assert.equal(existsSync(join(root, ENGINE_TYPES)), false);
  }
  assert.equal(writeEngineTypes(root, unpacks('a/deep')).ok, true);
  assert.equal(readFileSync(join(root, ENGINE_TYPES), 'utf8'), '// from a/deep');
});
