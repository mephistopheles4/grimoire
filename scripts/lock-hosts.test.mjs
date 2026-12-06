import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lockProblems } from './lock-hosts.mjs';

const ok = { resolved: 'https://registry.npmjs.org/a/-/a-1.0.0.tgz', integrity: 'sha512-AAAA' };
const lock = packages => ({ lockfileVersion: 3, packages: { '': { name: 'site' }, ...packages } });

test('the committed lock file passes', () => {
  assert.deepEqual(lockProblems(JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'))), []);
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
