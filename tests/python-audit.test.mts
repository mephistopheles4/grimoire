// scripts/python-audit.mts, the Python audit's verdict (GRIM-571), fed
// OSV-Scanner reports by hand. It never runs Docker or reaches the network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { readIgnores } from '../scripts/npm-audit.mts';
import type { Ignore } from '../scripts/npm-audit.mts';
import { ADVISORY_ID, lockfiles, pinsOf, reportOf, verdict } from '../scripts/python-audit.mts';

type Vulnerability = { id: string; summary?: string; database_specific?: { severity?: string } };
type Group = { ids: string[]; aliases?: string[]; max_severity: string };

const root = join(import.meta.dirname, '..');
const TODAY = '2026-12-21';
const PINS = { 'lock-a.txt': ['types_Pkg==1.0'] };
const vuln = (id: string, label?: string) => ({ id, summary: `hole ${id}`, ...(label && { database_specific: { severity: label } }) });
const report = (vulnerabilities: Vulnerability[], groups: Group[] | undefined) => ({ results: [{ source: { path: '/src/lock-a.txt', type: 'lockfile' }, packages: [{ package: { name: 'types-pkg', version: '1.0', ecosystem: 'PyPI' }, vulnerabilities, groups }] }] });
const blocked = (vulns: Vulnerability[], groups: Group[], ignores: Partial<Ignore>[] = [], today = TODAY) => verdict(report(vulns, groups), PINS, ignores as Ignore[], today).blocking.map(f => `${f.id} ${f.severity}`);

test('GitHub\'s label sets the bar, the score only where there is none, and neither blocks', () => {
  const one = (label: string | undefined, score: string) => blocked([vuln('GHSA-aaaa-bbbb-cccc', label)], [{ ids: ['GHSA-aaaa-bbbb-cccc'], max_severity: score }]);
  assert.deepEqual(one('HIGH', '5.0'), ['GHSA-aaaa-bbbb-cccc high']);
  assert.deepEqual(one('CRITICAL', ''), ['GHSA-aaaa-bbbb-cccc critical']);
  assert.deepEqual(one('MODERATE', '7.3'), [], 'as npm audit takes it');
  assert.deepEqual(one(undefined, '7.0'), ['GHSA-aaaa-bbbb-cccc high']);
  assert.deepEqual(one(undefined, '6.9'), []);
  assert.deepEqual(one(undefined, ''), ['GHSA-aaaa-bbbb-cccc unscored']);
  assert.deepEqual(blocked([vuln('GHSA-aaaa-bbbb-cccc', 'MODERATE'), vuln('PYSEC-2026-2')], [{ ids: ['GHSA-aaaa-bbbb-cccc'], max_severity: '5.0' }, { ids: ['PYSEC-2026-2'], max_severity: '9.8' }]), ['PYSEC-2026-2 critical'], 'one advisory\'s label says nothing of another');
});

test('one advisory under two ids is one finding, and either id can be ignored until its date', () => {
  const vulns = [vuln('PYSEC-2026-1'), vuln('GHSA-aaaa-bbbb-cccc', 'HIGH')];
  const groups = [{ ids: ['PYSEC-2026-1', 'GHSA-aaaa-bbbb-cccc'], aliases: ['CVE-2026-1'], max_severity: '7.5' }];
  assert.deepEqual(blocked(vulns, groups), ['GHSA-aaaa-bbbb-cccc high']);
  const ignoring = (id: string) => [{ id, reason: 'not reachable', until: TODAY }];
  assert.deepEqual(blocked(vulns, groups, ignoring('PYSEC-2026-1')), []);
  assert.deepEqual(blocked(vulns, groups, ignoring('GHSA-aaaa-bbbb-cccc')), []);
  assert.deepEqual(blocked(vulns, groups, ignoring('CVE-2026-1')), []);
  assert.deepEqual(blocked(vulns, groups, ignoring('GHSA-aaaa-bbbb-cccc'), '2026-12-22'), ['GHSA-aaaa-bbbb-cccc high']);
});

test('a scan that failed, or left out a lock file, a package or an advisory, fails rather than passing empty', () => {
  assert.deepEqual(blocked([], []), []);
  assert.throws(() => verdict({ results: [] }, PINS, [], TODAY), /did not read types_Pkg==1\.0 in lock-a\.txt/);
  assert.throws(() => verdict(report([], []), { 'lock-a.txt': ['types-pkg==1.0', 'numpy==2.0'] }, [], TODAY), /did not read numpy==2\.0/);
  assert.throws(() => verdict(report([], []), { 'lock-a.txt': [] }, [], TODAY), /any package/);
  assert.throws(() => verdict(report([], []), { ...PINS, 'lock-b.txt': PINS['lock-a.txt'] }, [], TODAY), /in lock-b\.txt/);
  assert.throws(() => verdict(report([vuln('GHSA-aaaa-bbbb-cccc', 'CRITICAL')], undefined), PINS, [], TODAY), /in no group/);
  const stdout = JSON.stringify(report([], []));
  assert.deepEqual(reportOf({ status: 1, stdout, stderr: '' }), report([], []));
  assert.throws(() => reportOf({ status: 127, stdout, stderr: 'no answer from osv.dev\n' }), /exit 127.*no answer from osv\.dev/);
  assert.throws(() => reportOf({ error: new Error('ENOENT'), status: null } as Parameters<typeof reportOf>[0]), /did not start/);
  assert.throws(() => reportOf({ status: 0, stdout: '', stderr: '' }), /no report/);
});

test('the voice\'s lock files, the added languages\' included, and the scanner\'s list are found, and every pin in them is one the audit looks for', () => {
  const files = lockfiles();
  const names = files.map(path => basename(path));
  assert.equal(names.filter(name => /^lock-.*\.txt$/.test(name)).length, 9);
  assert.deepEqual(names.filter(name => !name.startsWith('lock-')), ['skillspector-deps.txt']);
  for (const path of files) {
    const text = readFileSync(path, 'utf8');
    // A pinned package is a line that starts neither a comment nor an indent.
    const lines = text.split(/\r?\n/).filter(line => /^[^\s#]/.test(line));
    assert.ok(lines.length > 0);
    assert.equal(pinsOf(text).length, lines.length, path);
  }
  // PyTorch on Linux is named by its address, and still looked up by its version, the one the other systems have.
  const torch = (system: string) => pinsOf(readFileSync(files.find(path => basename(path) === `lock-pocket-${system}.txt`)!, 'utf8')).find(pin => pin.startsWith('torch=='));
  assert.ok(torch('darwin-arm64'));
  assert.equal(torch('linux-x64'), torch('darwin-arm64'));
});

test('the ignore list reads, and an entry with no advisory id is refused', () => {
  assert.doesNotThrow(() => readIgnores(readFileSync(join(root, 'scripts', 'python-audit-ignore.json'), 'utf8'), 'id', ADVISORY_ID));
  assert.throws(() => readIgnores('{"ignore":[{"ghsa":"GHSA-aaaa-bbbb-cccc","reason":"x","until":"2027-01-01"}]}', 'id', ADVISORY_ID), /no advisory id/);
  assert.equal(readIgnores('{"ignore":[{"id":"CVE-2026-1","reason":"x","until":"2027-01-01"}]}', 'id', ADVISORY_ID).length, 1);
});
