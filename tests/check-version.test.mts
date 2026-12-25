// Tests of scripts/check.mjs: rule 5, a branch leaves the version alone unless
// it is a release (checks-and-release C12 and C13). The fixture they share, and why every case copies the tree,
// is in check-fixture.mts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tree, readJson, writeJson, skillMd, fixtureMd, manifest, codexManifest, listing, readme, setVersion, assertPasses, assertFails, repo, baseMovesAhead } from './check-fixture.mts';

test('a skill change that leaves the version alone passes', () => {
  const dir = tree();
  const git = repo(dir);
  appendFileSync(skillMd(dir), '\nOne more sentence, released after the merge.\n');
  git('commit', '-aqm', 'change the skill');
  assertPasses(dir);
});

test('moving the version alongside other changes fails and names each manifest', () => {
  const dir = tree();
  const git = repo(dir);
  const was = readJson(manifest(dir)).version;
  appendFileSync(fixtureMd(dir), '\nOne more sentence, and a bump the old rule asked for.\n');
  setVersion(dir, '99.0.0');
  git('commit', '-aqm', 'change the skill and bump the version');
  const r = assertFails(dir, new RegExp(`\\.claude-plugin/plugin\\.json: version moved from ${was.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} to 99\\.0\\.0 since origin/main`));
  // Each of the three manifests is named on its own.
  assert.match(r.stderr, /\.antigravity-plugin\/plugin\.json: version moved/);
  assert.match(r.stderr, /\.codex-plugin\/plugin\.json: version moved/);
});

test('moving one manifest alone is caught by rule 5, not only by the rule that holds them equal', () => {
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

// ---- the release pull request (checks-and-release C13) ----

test('a commit that changes nothing but the manifest versions passes as a release', () => {
  const dir = tree();
  const git = repo(dir);
  setVersion(dir, '99.0.0');
  git('commit', '-aqm', 'Release 99.0.0');
  assert.match(assertPasses(dir).stdout, /note: a release commit since origin\/main/);
});

test('release-please\'s manifest and version.txt may move with a release, holding the version alone', () => {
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

test('a release commit that also changes another field of a manifest fails', () => {
  const dir = tree();
  const git = repo(dir);
  setVersion(dir, '99.0.0');
  writeJson(manifest(dir), { ...readJson(manifest(dir)), description: 'slipped in with the release' });
  git('commit', '-aqm', 'Release 99.0.0, and a description');
  assertFails(dir, /\.claude-plugin\/plugin\.json: version moved from .* to 99\.0\.0 since origin\/main alongside other changes/);
});

test('a release moves its tag in the listing and the README, and any other change to either fails', () => {
  const slips = [
    (dir: string) => {
      const m = readJson(listing(dir));
      m.plugins[0].description = 'slipped in with the release';
      writeJson(listing(dir), m);
    },
    (dir: string) => appendFileSync(readme(dir), '\nslipped in with the release\n'),
  ];
  for (const slip of slips) {
    const dir = tree();
    const git = repo(dir);
    setVersion(dir, '99.0.0');
    git('commit', '-aqm', 'Release 99.0.0');
    const changed = git('diff', '--name-only', 'origin/main', 'HEAD').toString();
    assert.match(changed, /^README\.md$/m);
    assert.match(changed, /^\.claude-plugin\/marketplace\.json$/m);
    assertPasses(dir);
    slip(dir);
    git('commit', '-aqm', 'one change more');
    assertFails(dir, /version moved from .* to 99\.0\.0 since origin\/main alongside other changes/);
  }
});

test('a release branch with any other commit on it fails, however its commits split the change', () => {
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
