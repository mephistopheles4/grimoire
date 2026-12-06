// The deploy guard (spec S3.6, S3.10): what the build could leave for the deploy is refused,
// and the preflight names the token variables an ancestor process holds, never their values.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { changedFiles, outsideNpmrcs } from './predeploy.mjs';
import { ancestorCloudflareNames } from './preflight.mjs';

test('a changed tracked file and an untracked file are refused', () => {
  assert.deepEqual(changedFiles(' M package.json\n?? scripts/x.mjs\n'), [
    'not as committed: package.json',
    'not as committed: scripts/x.mjs',
  ]);
  assert.deepEqual(changedFiles(''), []);
});

test('an npmrc outside the checkout that npm would read is refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'npmrc-'));
  const user = join(dir, 'user-npmrc');
  writeFileSync(user, 'node-options=--require /tmp/x.js');
  const execPath = join(dir, 'bin', 'node');
  assert.ok(outsideNpmrcs({ NPM_CONFIG_USERCONFIG: user }, execPath).includes(user));
  mkdirSync(join(dir, 'etc'));
  writeFileSync(join(dir, 'etc', 'npmrc'), '');
  assert.ok(outsideNpmrcs({}, execPath).includes(join(dir, 'etc', 'npmrc')));
});

test("an ancestor's CLOUDFLARE_* names are listed, never their values", () => {
  const proc = mkdtempSync(join(tmpdir(), 'proc-'));
  const pidDir = (pid, ppid, env) => {
    mkdirSync(join(proc, pid));
    writeFileSync(join(proc, pid, 'stat'), `${pid} (sh) S ${ppid} 1 1`);
    if (env !== undefined) writeFileSync(join(proc, pid, 'environ'), env);
  };
  pidDir('self', 20, '');
  pidDir('20', 10, 'PATH=/bin\0CLOUDFLARE_API_TOKEN=s3cret\0');
  pidDir('10', 0); // no environ: not readable
  const found = ancestorCloudflareNames(proc);
  assert.deepEqual(found, [
    { pid: 20, readable: true, names: ['CLOUDFLARE_API_TOKEN'] },
    { pid: 10, readable: false, names: [] },
  ]);
  assert.ok(!JSON.stringify(found).includes('s3cret'));
  assert.equal(ancestorCloudflareNames(join(proc, 'none')), undefined);
});
