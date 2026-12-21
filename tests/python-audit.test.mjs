// scripts/python-audit.mjs, the Python audit's verdict (GRIM-571), fed
// OSV-Scanner reports by hand. It never runs Docker or reaches the network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readIgnores } from '../scripts/npm-audit.mjs';
import { lockfiles, pinsOf, verdict } from '../scripts/python-audit.mjs';

const root = join(import.meta.dirname, '..');
const runtime = join(root, 'skills', 'incantation', 'scripts', 'runtime');
const TODAY = '2026-12-21';
const PINS = { 'lock-a.txt': ['types_Pkg==1.0'] };
const vuln = (id, label) => ({ id, summary: `hole ${id}`, ...(label && { database_specific: { severity: label } }) });
const report = (vulnerabilities, groups) => ({ results: [{ source: { path: '/src/lock-a.txt', type: 'lockfile' }, packages: [{ package: { name: 'types-pkg', version: '1.0', ecosystem: 'PyPI' }, vulnerabilities, groups }] }] });
const blocked = (vulns, groups, ignores = [], today = TODAY) => verdict(report(vulns, groups), PINS, ignores, today).blocking.map(f => `${f.id} ${f.severity}`);

test('GitHub\'s label sets the bar, the score only where there is none, and neither blocks', () => {
  const one = (label, score) => blocked([vuln('GHSA-aaaa-bbbb-cccc', label)], [{ ids: ['GHSA-aaaa-bbbb-cccc'], max_severity: score }]);
  assert.deepEqual(one('HIGH', '5.0'), ['GHSA-aaaa-bbbb-cccc high']);
  assert.deepEqual(one('CRITICAL', ''), ['GHSA-aaaa-bbbb-cccc critical']);
  assert.deepEqual(one('MODERATE', '7.3'), [], 'as npm audit takes it');
  assert.deepEqual(one(undefined, '7.0'), ['GHSA-aaaa-bbbb-cccc high']);
  assert.deepEqual(one(undefined, '6.9'), []);
  assert.deepEqual(one(undefined, ''), ['GHSA-aaaa-bbbb-cccc unscored']);
});

test('one advisory under two ids is one finding, and either id can be ignored until its date', () => {
  const vulns = [vuln('PYSEC-2026-1'), vuln('GHSA-aaaa-bbbb-cccc', 'HIGH')];
  const groups = [{ ids: ['PYSEC-2026-1', 'GHSA-aaaa-bbbb-cccc'], aliases: ['CVE-2026-1'], max_severity: '7.5' }];
  assert.deepEqual(blocked(vulns, groups), ['GHSA-aaaa-bbbb-cccc high']);
  const ignoring = id => [{ id, reason: 'not reachable', until: TODAY }];
  assert.deepEqual(blocked(vulns, groups, ignoring('PYSEC-2026-1')), []);
  assert.deepEqual(blocked(vulns, groups, ignoring('GHSA-aaaa-bbbb-cccc')), []);
  assert.deepEqual(blocked(vulns, groups, ignoring('GHSA-aaaa-bbbb-cccc'), '2026-12-22'), ['GHSA-aaaa-bbbb-cccc high']);
});

test('a lock file or a package the scanner did not read fails rather than passing empty', () => {
  assert.deepEqual(blocked([], []), []);
  assert.throws(() => verdict({ results: [] }, PINS, [], TODAY), /did not read types_Pkg==1\.0 in lock-a\.txt/);
  assert.throws(() => verdict(report([], []), { 'lock-a.txt': ['types-pkg==1.0', 'numpy==2.0'] }, [], TODAY), /did not read numpy==2\.0/);
  assert.throws(() => verdict(report([], []), { 'lock-a.txt': [] }, [], TODAY), /any package/);
});

test('the five lock files are found, and every pin in them is one the audit looks for', () => {
  const files = lockfiles();
  assert.equal(files.length, 5);
  for (const name of files) {
    const text = readFileSync(join(runtime, name), 'utf8');
    // A pinned package is a line that starts neither a comment nor an indent.
    const lines = text.split(/\r?\n/).filter(line => /^[^\s#]/.test(line));
    assert.ok(lines.length > 0);
    assert.equal(pinsOf(text).length, lines.length, name);
  }
});

test('the ignore list reads, and an entry with no advisory id is refused', () => {
  const shape = /^(GHSA|PYSEC|CVE)-[\w-]+$/;
  assert.doesNotThrow(() => readIgnores(readFileSync(join(root, 'scripts', 'python-audit-ignore.json'), 'utf8'), 'id', shape));
  assert.throws(() => readIgnores('{"ignore":[{"ghsa":"GHSA-aaaa-bbbb-cccc","reason":"x","until":"2027-01-01"}]}', 'id', shape), /no advisory id/);
});
