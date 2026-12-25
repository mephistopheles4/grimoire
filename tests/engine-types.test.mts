// scripts/engine-types.mts (GRIM-740): Claude Code is played here by a function; CI and `athanor run typecheck` start the real one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ENGINE_TYPES, writeEngineTypes } from '../scripts/engine-types.mts';

/** A Claude Code that unpacks its skill into each of `folders`. */
const unpacks = (...folders: string[]) => ({ env }: { env: NodeJS.ProcessEnv }) => {
  for (const folder of folders) {
    const types = join(env.CLAUDE_CODE_TMPDIR!, folder, 'plugin-authoring', 'types');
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

test("GRIM-740: Claude Code starts in an empty folder with an empty config folder and none of the person's keys, providers or settings, and what cannot start it exits 1", t => {
  const yours = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CONFIG_DIR'];
  const before = yours.map(name => process.env[name]);
  t.after(() => yours.forEach((name, i) => { if (before[i] === undefined) delete process.env[name]; else process.env[name] = before[i]; }));
  for (const name of yours) process.env[name] = 'planted';
  let isAsked = false;
  writeEngineTypes(tmpdir(), ({ cwd, env }) => {
    isAsked = true;
    assert.deepEqual(Object.keys(env).filter(name => env[name] === 'planted'), []);
    assert.deepEqual([cwd, env.CLAUDE_CONFIG_DIR!, env.ANTHROPIC_CONFIG_DIR!].map(folder => readdirSync(folder)), [[], [], []]);
    assert.deepEqual([env.DISABLE_AUTOUPDATER, env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC], ['1', '1']);
    return undefined;
  });
  assert.equal(isAsked, true);
  const { status, stdout } = spawnSync(process.execPath, [join(import.meta.dirname, '..', 'scripts', 'engine-types.mts')], { env: { PATH: '' }, encoding: 'utf8', timeout: 60_000 });
  assert.equal(status, 1);
  assert.match(stdout, /ENOENT[^\n]*\nNEXT: \S/);
});
