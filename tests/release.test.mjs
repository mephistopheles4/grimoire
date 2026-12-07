// Tests of scripts/release.mjs (spec 0038). The GitHub client is a fake and
// the history is a git repository built in a temporary folder, so nothing here
// reaches the network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bumpVersion, setVersionText, labelState, levelOf, prFromQueueRef, lastRelease, plan, commitRelease, message, gitIn, makeApi, ROOT_MANIFESTS, assertAppSlug, main, readManifest } from '../scripts/release.mjs';

const OWNER = 1001;
const AGENT = 2002;
const ev = (event, name, actor, at = '2026-12-01T00:00:00Z') => ({ event, label: { name }, actor: { id: actor }, created_at: at });

// ---- the bump ----

test('C7: each level bumps its part and resets the ones below', () => {
  assert.equal(bumpVersion('0.305.4', 'patch'), '0.305.5');
  assert.equal(bumpVersion('0.305.4', 'minor'), '0.306.0');
  assert.equal(bumpVersion('0.305.4', 'major'), '1.0.0');
  assert.throws(() => bumpVersion('1.2', 'patch'), /not MAJOR\.MINOR\.PATCH/);
});

test('C7: only the version text changes in a manifest', () => {
  const text = '{\n  "name": "grimoire",\n  "version": "0.305.0",\n  "description": "x"\n}\n';
  assert.equal(setVersionText(text, '0.306.0'), text.replace('0.305.0', '0.306.0'));
  assert.throws(() => setVersionText('{}', '1.0.0'), /no top-level "version" field/);
});

test('C7: a nested "version" ahead of the top-level one is left alone', () => {
  const text = '{\n  "engines": { "version": "9.9.9" },\n  "version": "0.305.0"\n}\n';
  const out = setVersionText(text, '0.306.0');
  assert.equal(out, text.replace('0.305.0', '0.306.0'));
  assert.equal(JSON.parse(out).engines.version, '9.9.9');
});

// ---- the label (S4, S5) ----

test('C4: no label is a patch, one label its level, two labels the highest', () => {
  assert.equal(levelOf(labelState([], { ownerId: OWNER }), OWNER).level, 'patch');
  assert.match(levelOf(labelState([], { ownerId: OWNER }), OWNER).note, /no release label/);
  assert.equal(levelOf(labelState([ev('labeled', 'release:minor', AGENT)], { ownerId: OWNER }), OWNER).level, 'minor');
  const two = levelOf(labelState([ev('labeled', 'release:patch', AGENT), ev('labeled', 'release:minor', AGENT)], { ownerId: OWNER }), OWNER);
  assert.equal(two.level, 'minor');
  assert.match(two.note, /the highest, minor, counts/);
});

test('C4: a removed label no longer counts, and other labels are ignored', () => {
  const s = labelState([ev('labeled', 'release:minor', AGENT), ev('labeled', 'bug', AGENT), ev('unlabeled', 'release:minor', AGENT)], { ownerId: OWNER });
  assert.equal(levelOf(s, OWNER).level, 'patch');
});

test('C5: a major the owner added stands', () => {
  const r = levelOf(labelState([ev('labeled', 'release:major', OWNER)], { ownerId: OWNER }), OWNER);
  assert.equal(r.level, 'major');
  assert.equal(r.problem, null);
});

test('C5: a major another account added is refused', () => {
  const r = levelOf(labelState([ev('labeled', 'release:major', AGENT)], { ownerId: OWNER }), OWNER);
  assert.match(r.problem, /only the owner sets a major/);
});

test('C5: the account that last added the major is the one that counts', () => {
  // The owner added it, an agent took it off and put it back.
  const events = [ev('labeled', 'release:major', OWNER), ev('unlabeled', 'release:major', AGENT), ev('labeled', 'release:major', AGENT)];
  assert.match(levelOf(labelState(events, { ownerId: OWNER }), OWNER).problem, /only the owner/);
  // And the owner putting it back clears it.
  events.push(ev('unlabeled', 'release:major', OWNER), ev('labeled', 'release:major', OWNER));
  assert.equal(levelOf(labelState(events, { ownerId: OWNER }), OWNER).problem, null);
});

test('C11: after the merge only the owner changes the label set', () => {
  const merged = '2026-12-02T00:00:00Z';
  const after = '2026-12-03T00:00:00Z';
  const events = [ev('labeled', 'release:patch', AGENT), ev('labeled', 'release:minor', AGENT, after)];
  assert.equal(levelOf(labelState(events, { mergedAt: merged, ownerId: OWNER }), OWNER).level, 'patch');
  events.push(ev('labeled', 'release:minor', OWNER, after));
  assert.equal(levelOf(labelState(events, { mergedAt: merged, ownerId: OWNER }), OWNER).level, 'minor');
  // An agent's major after the merge does not count, so it blocks nothing.
  const late = [ev('labeled', 'release:major', AGENT, after)];
  const r = levelOf(labelState(late, { mergedAt: merged, ownerId: OWNER }), OWNER);
  assert.equal(r.level, 'patch');
  assert.equal(r.problem, null);
});

test('the merge group head ref gives the pull request, and any other shape fails', () => {
  const sha = 'a'.repeat(40);
  assert.equal(prFromQueueRef(`refs/heads/gh-readonly-queue/main/pr-248-${sha}`), 248);
  assert.equal(prFromQueueRef(`gh-readonly-queue/main/pr-7-${sha}`), 7);
  assert.throws(() => prFromQueueRef('refs/heads/main'), /is not gh-readonly-queue/);
  assert.throws(() => prFromQueueRef(undefined), /is not gh-readonly-queue/);
});

// ---- the plan, against a real history (S6, S7) ----

const manifestText = v => `{\n  "name": "grimoire",\n  "version": "${v}"\n}\n`;

function history() {
  const dir = mkdtempSync(join(tmpdir(), 'grimoire-release-'));
  const run = (...args) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], { cwd: dir, stdio: 'pipe' }).toString().trim();
  run('init', '-q', '-b', 'main');
  const write = (rel, text) => {
    mkdirSync(join(dir, ...rel.split('/').slice(0, -1)), { recursive: true });
    writeFileSync(join(dir, ...rel.split('/')), text);
  };
  const setAll = v => ROOT_MANIFESTS.forEach(m => write(m, manifestText(v)));
  const commit = (msg, edit) => {
    edit();
    run('add', '-A');
    run('commit', '-qm', msg);
    return run('rev-parse', 'HEAD');
  };
  const read = rel => {
    try {
      return readFileSync(join(dir, ...rel.split('/')), 'utf8');
    } catch {
      return null;
    }
  };
  return { dir, run, write, setAll, commit, read, git: gitIn(dir), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

// A fake client: each commit's pull request, each pull request's events, and
// where main is on GitHub.
function fakeApi({ pulls = {}, events = {}, head, graphql } = {}) {
  const calls = [];
  return {
    calls,
    pullsOf: async sha => (pulls[sha] ? [{ number: pulls[sha], merge_commit_sha: sha, merged_at: '2026-12-02T00:00:00Z' }] : []),
    pull: async n => ({ number: n, title: `pull ${n}`, merged_at: '2026-12-02T00:00:00Z' }),
    events: async n => events[n] ?? [],
    headOf: async () => head(),
    graphql: async (q, v) => {
      calls.push(v);
      return graphql ? graphql(v) : { data: { createCommitOnBranch: { commit: { oid: 'f'.repeat(40) } } } };
    },
  };
}

test('C6: the plan counts from the last release over every commit since, by the highest label', async t => {
  const h = history();
  t.after(h.cleanup);
  h.commit('a release under the old rule', () => h.setAll('0.305.0'));
  const a = h.commit('pull 1', () => h.write('skills/a.md', 'a\n'));
  const b = h.commit('pull 2', () => h.write('skills/b.md', 'b\n'));
  const api = fakeApi({ pulls: { [a]: 1, [b]: 2 }, events: { 2: [ev('labeled', 'release:minor', AGENT)] }, head: () => b });
  const p = await plan({ git: h.git, api, ownerId: OWNER, head: b, read: h.read });
  assert.equal(p.status, 'release');
  assert.equal(p.level, 'minor');
  assert.equal(p.version, '0.306.0');
  assert.deepEqual(p.prs.map(x => [x.number, x.level]), [[1, 'patch'], [2, 'minor']]);
  // C7: the three manifests get one version.
  for (const m of ROOT_MANIFESTS) assert.equal(JSON.parse(p.files[m]).version, '0.306.0');
  assert.deepEqual(message(p).headline, 'Release 0.306.0');
  assert.match(message(p).body, /- #1 \(patch\)\n- #2 \(minor\)/);
  assert.doesNotMatch(message(p).body, /pull 1/, 'titles stay out of main\'s history');
});

test('C8: the run after a release commit releases nothing', async t => {
  const h = history();
  t.after(h.cleanup);
  h.commit('base', () => h.setAll('0.305.0'));
  h.commit('pull 1', () => h.write('skills/a.md', 'a\n'));
  const release = h.commit('Release 0.305.1', () => h.setAll('0.305.1'));
  const api = fakeApi({ head: () => release });
  const p = await plan({ git: h.git, api, ownerId: OWNER, head: release, read: h.read });
  assert.equal(p.status, 'nothing');
  assert.equal(p.last, release);
});

test('C9: a run whose commit is no longer main\'s head releases nothing and says the newer run will', async t => {
  const h = history();
  t.after(h.cleanup);
  h.commit('base', () => h.setAll('0.305.0'));
  const a = h.commit('pull 1', () => h.write('skills/a.md', 'a\n'));
  const p = await plan({ git: h.git, api: fakeApi({ head: () => 'b'.repeat(40) }), ownerId: OWNER, head: a, read: h.read });
  assert.equal(p.status, 'moved');
  assert.match(p.notes[0], /the run for the newer push releases the whole range/);
});

test('C5: a range holding a major the owner did not set is blocked and writes nothing', async t => {
  const h = history();
  t.after(h.cleanup);
  h.commit('base', () => h.setAll('0.305.0'));
  const a = h.commit('pull 1', () => h.write('skills/a.md', 'a\n'));
  const api = fakeApi({ pulls: { [a]: 1 }, events: { 1: [ev('labeled', 'release:major', AGENT)] }, head: () => a });
  const p = await plan({ git: h.git, api, ownerId: OWNER, head: a, read: h.read });
  assert.equal(p.status, 'blocked');
  assert.equal(p.files, undefined);
  assert.match(p.notes[0], /^#1: release:major was not added by the repository owner/);
  // The owner fixes the label after the merge, and a run by hand releases.
  api.events = async () => [ev('labeled', 'release:major', AGENT), ev('unlabeled', 'release:major', OWNER, '2026-12-05T00:00:00Z')];
  const again = await plan({ git: h.git, api, ownerId: OWNER, head: a, read: h.read });
  assert.equal(again.status, 'release');
  assert.equal(again.version, '0.305.1');
});

test('a squash commit whose pull request names another merge sha is still found by its merge', async t => {
  const h = history();
  t.after(h.cleanup);
  h.commit('base', () => h.setAll('0.305.0'));
  const a = h.commit('pull 1', () => h.write('skills/a.md', 'a\n'));
  const api = fakeApi({ events: { 9: [ev('labeled', 'release:minor', AGENT)] }, head: () => a });
  api.pullsOf = async () => [{ number: 8, merge_commit_sha: 'e'.repeat(40), merged_at: null }, { number: 9, merge_commit_sha: 'e'.repeat(40), merged_at: '2026-12-02T00:00:00Z' }];
  const p = await plan({ git: h.git, api, ownerId: OWNER, head: a, read: h.read });
  assert.deepEqual(p.prs.map(x => [x.number, x.level]), [[9, 'minor']]);
});

test('a commit with no pull request counts as a patch', async t => {
  const h = history();
  t.after(h.cleanup);
  h.commit('base', () => h.setAll('1.2.3'));
  const a = h.commit('a direct push', () => h.write('x.md', 'x\n'));
  const p = await plan({ git: h.git, api: fakeApi({ head: () => a }), ownerId: OWNER, head: a, read: h.read });
  assert.equal(p.version, '1.2.4');
  assert.match(message(p).body, /no pull request \(patch\)/);
});

test('a plugin under plugins/ that changed gets its own bump, and one deleted is skipped', async t => {
  const h = history();
  t.after(h.cleanup);
  h.commit('base', () => {
    h.setAll('0.305.0');
    h.write('plugins/kept/.claude-plugin/plugin.json', manifestText('0.1.0'));
    h.write('plugins/gone/.claude-plugin/plugin.json', manifestText('0.4.0'));
    h.write('plugins/still/.claude-plugin/plugin.json', manifestText('2.0.0'));
  });
  const a = h.commit('pull 1', () => {
    h.write('plugins/kept/skill.md', 'x\n');
    h.run('rm', '-rq', 'plugins/gone');
  });
  const p = await plan({ git: h.git, api: fakeApi({ head: () => a }), ownerId: OWNER, head: a, read: h.read });
  assert.equal(JSON.parse(p.files['plugins/kept/.claude-plugin/plugin.json']).version, '0.1.1');
  assert.equal(p.files['plugins/still/.claude-plugin/plugin.json'], undefined);
  assert.match(p.notes.join('\n'), /plugins\/gone\/ changed and has no manifest now — skipped/);
});

// ---- the commit (S6, step 3) ----

test('the release commit sends each manifest once, against the run\'s commit, with the release headline', async () => {
  const api = fakeApi({ head: () => 'c'.repeat(40) });
  const p = { head: 'c'.repeat(40), version: '0.306.0', level: 'minor', prs: [{ number: 1, title: 't', level: 'minor' }], files: { '.claude-plugin/plugin.json': manifestText('0.306.0') } };
  const r = await commitRelease({ api, repo: 'o/r', p });
  assert.equal(r.status, 'released');
  const input = api.calls[0].input;
  assert.equal(input.expectedHeadOid, p.head);
  assert.equal(input.message.headline, 'Release 0.306.0');
  assert.deepEqual(input.fileChanges.additions.map(a => a.path), ['.claude-plugin/plugin.json']);
  assert.equal(Buffer.from(input.fileChanges.additions[0].contents, 'base64').toString(), manifestText('0.306.0'));
});

test('C9: a release commit refused because main moved is a note, and any other refusal fails', async () => {
  const p = { head: 'c'.repeat(40), version: '0.306.0', level: 'patch', prs: [], files: {} };
  const moved = fakeApi({ head: () => 'd'.repeat(40), graphql: () => ({ errors: [{ message: 'Expected branch to point to c' }] }) });
  assert.equal((await commitRelease({ api: moved, repo: 'o/r', p })).status, 'moved');
  const refused = fakeApi({ head: () => p.head, graphql: () => ({ errors: [{ message: 'Resource not accessible by integration' }] }) });
  await assert.rejects(commitRelease({ api: refused, repo: 'o/r', p }), /createCommitOnBranch refused: Resource not accessible/);
});

test('the client sends no token to a next page on another host', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push([url, init.headers.authorization]);
    return { ok: true, json: async () => [1], headers: { get: () => '<https://elsewhere.example/p2>; rel="next"' } };
  };
  await assert.rejects(makeApi({ token: 't', repo: 'o/r', fetchImpl }).events(1), /next page on another host/);
  assert.deepEqual(seen.map(x => x[0]), ['https://api.github.com/repos/o/r/issues/1/events?per_page=100']);
});

test('the client follows every page of a list', async () => {
  const pages = {
    'https://api.github.com/repos/o/r/issues/1/events?per_page=100': { body: [1, 2], link: '<https://api.github.com/p2>; rel="next"' },
    'https://api.github.com/p2': { body: [3], link: '' },
  };
  const fetchImpl = async url => ({ ok: true, json: async () => pages[url].body, headers: { get: () => pages[url].link } });
  assert.deepEqual(await makeApi({ token: 't', repo: 'o/r', fetchImpl }).events(1), [1, 2, 3]);
});

test('a token minted for any app but the pinned one is refused before it writes', () => {
  assert.doesNotThrow(() => assertAppSlug('mephistos-homunculus'));
  assert.throws(() => assertAppSlug('mephistos-wagner'), /not mephistos-homunculus; no release commit/);
  assert.throws(() => assertAppSlug(undefined), /no release commit/);
});

test('lastRelease finds the newest commit that moved the version', async t => {
  const h = history();
  t.after(h.cleanup);
  h.commit('base', () => h.setAll('0.1.0'));
  const r = h.commit('Release 0.1.1', () => h.setAll('0.1.1'));
  h.commit('a change to the manifest that keeps the version', () => h.write(ROOT_MANIFESTS[0], manifestText('0.1.1').replace('grimoire', 'grimoire2')));
  h.commit('pull', () => h.write('a.md', 'a\n'));
  assert.equal(lastRelease(h.git), r);
});

// ---- the commands, as the workflows run them ----

function envFor(t, extra) {
  const dir = mkdtempSync(join(tmpdir(), 'grimoire-release-env-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, 'output');
  writeFileSync(out, '');
  return { env: { GITHUB_REPOSITORY: 'o/r', OWNER_ID: String(OWNER), GITHUB_OUTPUT: out, RUNNER_TEMP: dir, ...extra }, out: () => readFileSync(out, 'utf8'), dir };
}

test('C5: the label command fails on a major another account added, and passes on the owner\'s', async t => {
  const { env } = envFor(t, { PR_NUMBER: '5' });
  const bad = fakeApi({ events: { 5: [ev('labeled', 'release:major', AGENT)] } });
  bad.pull = async n => ({ number: n, title: 't', merged_at: null });
  assert.equal(await main('label', { env, api: () => bad }), 1);
  const good = fakeApi({ events: { 5: [ev('labeled', 'release:major', OWNER)] } });
  good.pull = bad.pull;
  assert.equal(await main('label', { env, api: () => good }), 0);
});

test('C5: a blocked plan exits non-zero and tells the workflow there is no release', async t => {
  const h = history();
  t.after(h.cleanup);
  h.commit('base', () => h.setAll('0.305.0'));
  const a = h.commit('pull 1', () => h.write('skills/a.md', 'a\n'));
  const { env, out } = envFor(t, { GITHUB_SHA: a });
  const api = fakeApi({ pulls: { [a]: 1 }, events: { 1: [ev('labeled', 'release:major', AGENT)] }, head: () => a });
  assert.equal(await main('plan', { env, api: () => api, root: h.dir }), 1);
  assert.equal(out(), 'release=false\n');
});

test('C6: a plan with a release tells the workflow its version and keeps the plan for the commit step', async t => {
  const h = history();
  t.after(h.cleanup);
  h.commit('base', () => h.setAll('0.305.0'));
  const a = h.commit('pull 1', () => h.write('skills/a.md', 'a\n'));
  const { env, out, dir } = envFor(t, { GITHUB_SHA: a });
  assert.equal(await main('plan', { env, api: () => fakeApi({ pulls: { [a]: 1 }, head: () => a }), root: h.dir }), 0);
  assert.equal(out(), 'release=true\nversion=0.305.1\n');
  assert.equal(JSON.parse(readFileSync(join(dir, 'release-plan.json'), 'utf8')).version, '0.305.1');
});

test('a manifest that is a link is refused, so no other file reaches a release commit', async t => {
  const h = history();
  t.after(h.cleanup);
  h.write('secret.json', '{ "version": "1.0.0", "token": "x" }\n');
  mkdirSync(join(h.dir, 'plugins', 'p', '.claude-plugin'), { recursive: true });
  symlinkSync(join(h.dir, 'secret.json'), join(h.dir, 'plugins', 'p', '.claude-plugin', 'plugin.json'));
  assert.throws(() => readManifest(h.dir)('plugins/p/.claude-plugin/plugin.json'), /is not a plain file/);
  assert.equal(readManifest(h.dir)('plugins/none/.claude-plugin/plugin.json'), null);
});

// ---- the workflows (C3, C12) ----

const workflow = name => readFileSync(join(import.meta.dirname, '..', '.github', 'workflows', name), 'utf8');

test('C3: the three required workflows run for the merge queue', () => {
  for (const name of ['check.yml', 'skillspector.yml', 'zizmor.yml', 'release-label.yml']) {
    assert.match(workflow(name), /^on:\n(?:.*\n)*?  merge_group:\n/m, name);
  }
});

test('C12: with no client id the release job mints no token and commits nothing', () => {
  const w = workflow('release.yml');
  assert.match(w, /- name: Mint the app token\n\s+id: token\n\s+if: steps\.plan\.outputs\.release == 'true' && vars\.RELEASE_APP_CLIENT_ID != ''\n/);
  assert.match(w, /- name: Commit the release\n\s+if: steps\.token\.outcome == 'success'\n/);
  assert.match(w, /- name: Dry run\n\s+if: steps\.plan\.outputs\.release == 'true' && vars\.RELEASE_APP_CLIENT_ID == ''\n/);
});
