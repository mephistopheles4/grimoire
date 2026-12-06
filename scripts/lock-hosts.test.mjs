import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lockProblems } from './lock-hosts.mjs';

const ok = { resolved: 'https://registry.npmjs.org/a/-/a-1.0.0.tgz', integrity: 'sha512-AAAA' };
const lock = packages => ({ lockfileVersion: 3, packages: { '': { name: 'site' }, ...packages } });

test('the script exits 1 on a lock from another host', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lock-hosts-'));
  const file = join(dir, 'package-lock.json');
  writeFileSync(file, JSON.stringify(lock({ 'node_modules/a': { ...ok, resolved: 'https://evil.example/a-1.0.0.tgz' } })));
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('./lock-hosts.mjs', import.meta.url)), file], { encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /evil\.example/);
});

test('a registry entry with sha512 passes', () => {
  assert.deepEqual(lockProblems(lock({ 'node_modules/a': ok })), []);
});

test('each way out of the registry is refused', () => {
  const cases = {
    'another host': { ...ok, resolved: 'https://evil.example/a-1.0.0.tgz' },
    'a look-alike host': { ...ok, resolved: 'https://registry.npmjs.org.evil.example/a.tgz' },
    'a git dependency': { ...ok, resolved: 'git+ssh://git@github.com/x/a.git#abc' },
    'a file dependency': { ...ok, resolved: 'file:../a' },
    'a link': { resolved: '../a', link: true },
    'no resolved': { integrity: ok.integrity },
    'a sha1 integrity': { ...ok, integrity: 'sha1-AAAA' },
    'no integrity': { resolved: ok.resolved },
  };
  for (const [name, entry] of Object.entries(cases)) {
    assert.equal(lockProblems(lock({ 'node_modules/a': entry })).length > 0, true, name);
  }
});

test('an old lock format is refused', () => {
  assert.notDeepEqual(lockProblems({ lockfileVersion: 2, packages: {} }), []);
});
