// The preflight a build runs before any install (spec S3.5, claim 8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { preflight } from './preflight.mjs';

const GOOD = {
  lockfileVersion: 3,
  packages: {
    '': { name: 'x' },
    'node_modules/a': { resolved: 'https://registry.npmjs.org/a/-/a-1.0.0.tgz', integrity: 'sha512-AAAA' },
  },
};

const OFF = { ASTRO_TELEMETRY_DISABLED: '1', CF_SEND_TELEMETRY: 'false' };

function project(lock = GOOD) {
  const dir = mkdtempSync(join(tmpdir(), 'preflight-'));
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(lock));
  return dir;
}

test('a clean project passes', () => {
  assert.equal(preflight(project(), OFF).ok, true);
});

test('an .npmrc or an .env file anywhere fails, named by path and never read', () => {
  for (const name of ['.npmrc', '.env', '.env.local']) {
    const dir = project();
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'src', name), 'SECRET_VALUE_1234');
    const { ok, out } = preflight(dir, OFF);
    assert.equal(ok, false, name);
    assert.ok(out.some(l => l.includes(`src/${name}`)), name);
    assert.ok(!out.join('\n').includes('SECRET_VALUE_1234'), name);
  }
});

test('an npm-shrinkwrap.json, or a node_modules folder before the install, fails', () => {
  const shrink = project();
  writeFileSync(join(shrink, 'npm-shrinkwrap.json'), '{}');
  assert.equal(preflight(shrink, OFF).ok, false);
  const installed = project();
  mkdirSync(join(installed, 'node_modules'));
  const { ok, out } = preflight(installed, OFF);
  assert.equal(ok, false);
  assert.ok(out.some(l => l.includes('node_modules/')));
});

test('a lock entry from another host fails, and its address is not printed', () => {
  const lock = structuredClone(GOOD);
  lock.packages['node_modules/a'].resolved = 'https://user:tok3n@evil.example/a.tgz';
  const { ok, out } = preflight(project(lock), OFF);
  assert.equal(ok, false);
  assert.ok(out.some(l => l.includes('node_modules/a: resolved from another host')));
  assert.ok(!out.join('\n').includes('tok3n'));
});

test('CLOUDFLARE_* variables are named, never their values', () => {
  const env = { ...OFF, CLOUDFLARE_API_TOKEN: 'v4lue-one', CLOUDFLARE_ACCOUNT_ID: 'v4lue-two', PATH: '/bin' };
  const text = preflight(project(), env).out.join('\n');
  assert.match(text, /CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN/);
  assert.ok(!/v4lue/.test(text));
  assert.match(preflight(project(), { ...OFF, PATH: '/bin' }).out.join('\n'), /can see: none/);
});

test('a build with either telemetry flag missing or on fails', () => {
  for (const env of [{}, { ...OFF, ASTRO_TELEMETRY_DISABLED: '0' }, { ...OFF, CF_SEND_TELEMETRY: 'true' }]) {
    assert.equal(preflight(project(), env).ok, false, JSON.stringify(env));
  }
});
