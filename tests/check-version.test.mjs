// Tests of scripts/check.mjs: rule 5, a branch leaves the version alone
// (spec 0038, S2). The fixture they share, and why every case copies the tree,
// is in check-fixture.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tree, readJson, writeJson, skillMd, fixtureMd, manifest, codexManifest, setVersion, assertPasses, assertFails, repo, baseMovesAhead, modFile } from './check-fixture.mjs';

test('C1: a skill change that leaves the version alone passes', () => {
  const dir = tree();
  const git = repo(dir);
  appendFileSync(skillMd(dir), '\nOne more sentence, released after the merge.\n');
  git('commit', '-aqm', 'change the skill');
  assertPasses(dir);
});

test('C1: a change to the mod that leaves the version alone passes', () => {
  const dir = tree();
  const git = repo(dir);
  modFile(dir, 'brigade/hooks/register.tsx', 'export const register = () => {};\n');
  git('add', '-A');
  git('commit', '-qm', 'add a file to the mod');
  assertPasses(dir);
});

test('C2: moving the version fails, names the manifest and says the release job sets it', () => {
  const dir = tree();
  const git = repo(dir);
  const was = readJson(manifest(dir)).version;
  appendFileSync(fixtureMd(dir), '\nOne more sentence, and a bump the old rule asked for.\n');
  setVersion(dir, '99.0.0');
  git('commit', '-aqm', 'change the skill and bump the version');
  const r = assertFails(dir, new RegExp(`\\.claude-plugin/plugin\\.json: version moved from ${was.replace(/\./g, '\\.')} to 99\\.0\\.0 since origin/main`));
  assert.match(r.stderr, /the release job sets it after the merge/);
  assert.match(r.stderr, /release:minor or release:major/);
  // Each of the three manifests is named on its own.
  assert.match(r.stderr, /\.antigravity-plugin\/plugin\.json: version moved/);
  assert.match(r.stderr, /\.codex-plugin\/plugin\.json: version moved/);
});

test('C2: moving one manifest alone is caught by rule 5, not only by the rule that holds them equal', () => {
  const dir = tree();
  const git = repo(dir);
  const file = codexManifest(dir);
  writeJson(file, { ...readJson(file), version: '99.0.0' });
  git('commit', '-aqm', 'move the Codex version');
  const r = assertFails(dir, /\.codex-plugin\/plugin\.json: version moved from .* to 99\.0\.0 since origin\/main/);
  assert.doesNotMatch(r.stderr, /\.claude-plugin\/plugin\.json: version moved/);
});

test('a branch behind a release on main passes: only its own change counts', () => {
  // The release job moved main to 99.0.0 after this branch forked. The branch
  // still carries the old version, which is the version at its merge base, so
  // it moved nothing and merges clean.
  const dir = tree();
  const git = repo(dir);
  baseMovesAhead(git, () => setVersion(dir, '99.0.0'));
  git('checkout', '-q', 'HEAD', '--', '.');
  appendFileSync(skillMd(dir), '\nOne more sentence, on a branch behind the release.\n');
  git('commit', '-aqm', 'change the skill');
  assertPasses(dir);
});

test('a branch with nothing ahead of the base says the version check skipped', () => {
  const dir = tree();
  repo(dir);
  assert.match(assertPasses(dir).stdout, /note: nothing ahead of origin\/main — version check skipped/);
});

test('a manifest the base does not have is skipped with a note', () => {
  // The commit that first adds a manifest has no version to compare with.
  const dir = tree();
  const original = readJson(codexManifest(dir));
  rmSync(join(dir, '.codex-plugin', 'plugin.json'));
  const git = repo(dir);
  writeJson(codexManifest(dir), original);
  git('add', '-A');
  git('commit', '-qm', 'add the Codex manifest');
  const r = assertPasses(dir);
  assert.match(r.stdout, /note: no \.codex-plugin\/plugin\.json at the base commit — version check skipped for it/);
});
