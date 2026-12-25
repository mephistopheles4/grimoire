// scripts/npm-audit.mts, the `npm-audit` job's verdict (GRIM-522), fed npm audit
// reports by hand. It never runs npm or reaches the network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HANG_MS } from '../brigade/service/wait.mts';
import { LOCKFILES, readIgnores, verdict } from '../scripts/npm-audit.mts';
import type { Ignore } from '../scripts/npm-audit.mts';

const root = join(import.meta.dirname, '..');
const advisory = (severity: string, id: string) => ({ source: 1, name: 'pkg', title: `a ${severity} hole`, url: `https://github.com/advisories/${id}`, severity, range: '<2.0.0' });
const report = (...via: ReturnType<typeof advisory>[]) => ({ vulnerabilities: { pkg: { name: 'pkg', severity: 'high', via: [...via, 'other-pkg'] } } });

test('a high or critical advisory blocks; a moderate one does not', () => {
  const r = verdict(report(advisory('high', 'GHSA-aaaa-bbbb-cccc'), advisory('critical', 'GHSA-dddd-eeee-ffff'), advisory('moderate', 'GHSA-1111-2222-3333')), [], '2026-12-18');
  assert.deepEqual(r.blocking.map(f => f.ghsa), ['GHSA-aaaa-bbbb-cccc', 'GHSA-dddd-eeee-ffff']);
  assert.deepEqual(verdict(report(advisory('moderate', 'GHSA-1111-2222-3333')), [], '2026-12-18').blocking, []);
});

test('an ignore entry lets its advisory through until its date, and no longer', () => {
  const ignores = [{ ghsa: 'GHSA-aaaa-bbbb-cccc', reason: 'not reachable', until: '2026-12-18' }] as Ignore[];
  const on = verdict(report(advisory('high', 'GHSA-aaaa-bbbb-cccc')), ignores, '2026-12-18');
  assert.deepEqual([on.blocking.length, on.ignored.length], [0, 1]);
  const after = verdict(report(advisory('high', 'GHSA-aaaa-bbbb-cccc')), ignores, '2026-12-19');
  assert.deepEqual([after.blocking.length, after.ignored.length], [1, 0]);
});

test('a report npm could not make fails rather than passing empty', () => {
  assert.throws(() => verdict({ error: { code: 'ENOAUDIT', summary: 'no registry' } }, [], '2026-12-18'), /no registry/);
});

test('an ignore entry needs a GHSA id, a reason and an until date', () => {
  const read = (list: object[]) => () => readIgnores(JSON.stringify({ ignore: list }));
  assert.throws(read([{ reason: 'x', until: '2027-01-01' }]), /no GHSA id/);
  assert.throws(read([{ ghsa: 'GHSA-aaaa-bbbb-cccc', reason: ' ', until: '2027-01-01' }]), /no reason/);
  assert.throws(read([{ ghsa: 'GHSA-aaaa-bbbb-cccc', reason: 'x' }]), /no until date/);
  assert.throws(() => readIgnores('[]'), /no "ignore" list/);
  assert.doesNotThrow(() => readIgnores(readFileSync(join(root, 'scripts', 'npm-audit-ignore.json'), 'utf8')));
});

test('every lockfile git tracks is one the gate audits', () => {
  const r = spawnSync('git', ['ls-files', '*package-lock.json'], { cwd: root, encoding: 'utf8', timeout: HANG_MS });
  const tracked = r.stdout.split('\n').filter(Boolean);
  assert.ok(tracked.length > 0, 'git listed the lockfiles');
  const audited = LOCKFILES.map(([dir, prefix]) => `${dir}/${prefix}package-lock.json`).sort();
  assert.deepEqual(tracked.sort(), audited);
});
