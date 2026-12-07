// Tests of scripts/check.mjs: rule 5, a branch leaves the version alone unless
// it is a release (spec 0040, S2). The fixture they share, and why every case copies the tree,
// is in check-fixture.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tree, readJson, writeJson, skillMd, fixtureMd, manifest, codexManifest, setVersion, assertPasses, assertFails, repo, baseMovesAhead } from './check-fixture.mjs';

test('C1: a skill change that leaves the version alone passes', () => {
  const dir = tree();
  const git = repo(dir);
  appendFileSync(skillMd(dir), '\nOne more sentence, released after the merge.\n');
  git('commit', '-aqm', 'change the skill');
  assertPasses(dir);
});

test('C2: moving the version alongside other changes fails, names the manifest and says only the release pull request moves it', () => {
  const dir = tree();
  const git = repo(dir);
  const was = readJson(manifest(dir)).version;
  appendFileSync(fixtureMd(dir), '\nOne more sentence, and a bump the old rule asked for.\n');
  setVersion(dir, '99.0.0');
  git('commit', '-aqm', 'change the skill and bump the version');
  const r = assertFails(dir, new RegExp(`\\.claude-plugin/plugin\\.json: version moved from ${was.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} to 99\\.0\\.0 since origin/main`));
  assert.match(r.stderr, /only the release pull request, which changes nothing but manifest versions, moves it/);
  assert.match(r.stderr, /feat\(GRIM-<n>\): for a minor; only the owner marks a major with !/);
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

// ---- the release pull request (spec 0040, S2 and S6) ----

test('C17: a commit that changes nothing but the manifest versions passes as a release', () => {
  const dir = tree();
  const git = repo(dir);
  setVersion(dir, '99.0.0');
  git('commit', '-aqm', 'Release 99.0.0');
  assert.match(assertPasses(dir).stdout, /note: a release commit since origin\/main/);
});

test('C17: release-please\'s manifest and version.txt may move with a release, holding the version alone', () => {
  const dir = tree();
  const git = repo(dir);
  setVersion(dir, '99.0.0');
  writeFileSync(join(dir, '.release-please-manifest.json'), '{\n  ".": "99.0.0"\n}\n');
  writeFileSync(join(dir, 'version.txt'), '99.0.0\n');
  git('add', '-A');
  git('commit', '-qm', 'chore(main): release 99.0.0');
  assertPasses(dir);
  // Anything else in either file is no release.
  writeFileSync(join(dir, 'version.txt'), '99.0.0\nand a line more\n');
  git('commit', '-aqm', 'more');
  assertFails(dir, /alongside other changes/);
  writeFileSync(join(dir, 'version.txt'), '99.0.0\n');
  writeFileSync(join(dir, '.release-please-manifest.json'), '{\n  ".": "99.0.0",\n  "other": "1.0.0"\n}\n');
  git('commit', '-aqm', 'one more key');
  assertFails(dir, /alongside other changes/);
});

test('C17: a release commit that also changes another field of a manifest fails', () => {
  const dir = tree();
  const git = repo(dir);
  setVersion(dir, '99.0.0');
  writeJson(manifest(dir), { ...readJson(manifest(dir)), description: 'slipped in with the release' });
  git('commit', '-aqm', 'Release 99.0.0, and a description');
  assertFails(dir, /\.claude-plugin\/plugin\.json: version moved from .* to 99\.0\.0 since origin\/main alongside other changes/);
});

test('C17: in a merge group, a pull request behind the release that moves the version again fails', () => {
  const dir = tree();
  const git = repo(dir);
  setVersion(dir, '99.0.0');
  git('commit', '-aqm', 'Release 99.0.0');
  appendFileSync(skillMd(dir), '\nOne more sentence, with a second bump.\n');
  setVersion(dir, '99.0.1');
  git('commit', '-aqm', 'change the skill and bump again');
  assertFails(dir, /version moved from 99\.0\.0 to 99\.0\.1/, { GITHUB_EVENT_NAME: 'merge_group' });
});

test('C17: in a merge group, a pull request queued behind the release passes', () => {
  // The release pull request squashed, then another one that leaves the
  // version alone, each its own first-parent commit.
  const dir = tree();
  const git = repo(dir);
  setVersion(dir, '99.0.0');
  git('commit', '-aqm', 'Release 99.0.0');
  appendFileSync(skillMd(dir), '\nOne more sentence, queued behind the release.\n');
  git('commit', '-aqm', 'change the skill');
  assertPasses(dir, { GITHUB_EVENT_NAME: 'merge_group' });
});

test('C17: a release branch with any other commit on it fails, however its commits split the change', () => {
  // The same two commits on one branch, as a pull request or a run by hand on
  // release-please's branch judges them: one branch, taken whole, is no release.
  const dir = tree();
  const git = repo(dir);
  setVersion(dir, '99.0.0');
  git('commit', '-aqm', 'Release 99.0.0');
  appendFileSync(skillMd(dir), '\nOne more sentence, pushed onto the release branch.\n');
  git('commit', '-aqm', 'change the skill');
  assertFails(dir, /version moved from .* to 99\.0\.0 since origin\/main alongside other changes/);
});
