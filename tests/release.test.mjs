// Tests of scripts/release.mjs (spec 0040, revision 3): the pull request title
// check and the start of the required checks on release-please's pull request.
// The GitHub client is a fake, so nothing here reaches the network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bumpVersion, parseTitle, titleSetBy, prFromQueueRef, judge, versionMoveProblem, dispatchChecks, makeApi, main, readManifest, ROOT_MANIFESTS, RELEASE_CHECKS, RELEASE_BRANCH_PREFIX, TYPES } from '../scripts/release.mjs';

const OWNER = 1001;
const AGENT = 2002;
const RP = `${RELEASE_BRANCH_PREFIX}`;
const manifestText = v => `{\n  "name": "grimoire",\n  "version": "${v}"\n}\n`;
const base = rel => (rel === ROOT_MANIFESTS[0] ? manifestText('0.305.0') : null);
const H = 'h'.repeat(40);

// A fake client: one pull request, its events, commits, files and head files.
function fakeApi({ pull = {}, events = [], commits = [], files = [], fileAt = {}, open = [], landing = '' } = {}) {
  const calls = [];
  return {
    calls,
    pull: async n => ({ number: n, title: 'fix(GRIM-1): a thing', body: '', user: { id: AGENT }, head: { ref: 'fix/1-a-thing', sha: H, repo: { full_name: 'o/r' } }, ...pull }),
    events: async () => events,
    commits: async () => commits,
    files: async () => files.map(filename => ({ filename })),
    fileAt: async (path, sha) => fileAt[`${sha}:${path}`] ?? null,
    pullsOf: async () => [],
    openPulls: async () => open,
    commit: async () => ({ commit: { message: landing } }),
    dispatch: async (w, ref) => calls.push(['dispatch', w, ref]),
  };
}

// ---- the title (S4) ----

test('C4: a Conventional Commit title is read for its type, scope and major', () => {
  assert.deepEqual(parseTitle('fix(GRIM-295): the release job'), { type: 'fix', scope: 'GRIM-295', major: false });
  assert.deepEqual(parseTitle('feat: no scope'), { type: 'feat', scope: null, major: false });
  assert.deepEqual(parseTitle('feat(GRIM-1)!: a break'), { type: 'feat', scope: 'GRIM-1', major: true });
  assert.equal(parseTitle('chore(main): release 0.309.0').type, 'chore');
  for (const t of TYPES) assert.ok(parseTitle(`${t}: x`), t);
});

test('C4: a title that is no Conventional Commit subject is refused', async () => {
  for (const title of ['GRIM-285: npm-installed claude works', 'Fix: capital type', 'feat(GRIM-1):no space', 'feature: not a type', 'fix(): empty scope', '']) {
    assert.equal(parseTitle(title), null, title);
    const r = await judge({ api: fakeApi({ pull: { title } }), repo: 'o/r', number: 5, ownerId: OWNER, read: base });
    assert.match(r.problems[0], /no Conventional Commit subject/, title);
  }
});

// ---- the major (S5) ----

const renamed = (to, actor) => ({ event: 'renamed', rename: { from: 'x', to }, actor: { id: actor } });

test('C5: a "!" the owner set stands, as author or by a rename', async () => {
  const title = 'feat(GRIM-1)!: a break';
  assert.deepEqual((await judge({ api: fakeApi({ pull: { title, user: { id: OWNER } } }), repo: 'o/r', number: 5, ownerId: OWNER, read: base })).problems, []);
  assert.deepEqual((await judge({ api: fakeApi({ pull: { title }, events: [renamed(title, OWNER)] }), repo: 'o/r', number: 5, ownerId: OWNER, read: base })).problems, []);
});

test('C5: a "!" another account set is refused, the last rename to this title counting', async () => {
  const title = 'feat(GRIM-1)!: a break';
  const r = await judge({ api: fakeApi({ pull: { title } }), repo: 'o/r', number: 5, ownerId: OWNER, read: base });
  assert.match(r.problems[0], /only the repository owner's account sets that/);
  // The owner renamed it, an agent renamed it away and back.
  const events = [renamed(title, OWNER), renamed('feat(GRIM-1): no break', AGENT), renamed(title, AGENT)];
  assert.equal(titleSetBy({ title, user: { id: OWNER } }, events), AGENT);
  assert.match((await judge({ api: fakeApi({ pull: { title, user: { id: OWNER } }, events }), repo: 'o/r', number: 5, ownerId: OWNER, read: base })).problems[0], /only the repository owner/);
});

test('C5: what release-please reads past the title, in a commit\'s body or the pull request\'s, is refused', async () => {
  const markers = [
    ['BREAKING CHANGE: gone', /a BREAKING CHANGE note/],
    ['BREAKING-CHANGE: gone', /a BREAKING CHANGE note/],
    ['This is not a BREAKING-CHANGE: really', /a BREAKING CHANGE note/],
    ['Release-As: 9.0.0', /a Release-As footer/],
    ['BEGIN_COMMIT_OVERRIDE\nfix: x\nEND_COMMIT_OVERRIDE', /a BEGIN_COMMIT_OVERRIDE block/],
    ['BEGIN_NESTED_COMMIT\nfix: x\nEND_NESTED_COMMIT', /a BEGIN_NESTED_COMMIT block/],
    ['feat(GRIM-2)!: a second subject', /a line marked with "!"/],
  ];
  for (const [text, said] of markers) {
    const c = await judge({ api: fakeApi({ commits: [{ sha: 'c'.repeat(40), commit: { message: `fix: x\n\n${text}` } }] }), repo: 'o/r', number: 5, ownerId: OWNER, read: base });
    assert.match(c.problems[0], said, `commit: ${text}`);
    const b = await judge({ api: fakeApi({ pull: { body: `Notes.\n\n${text}` } }), repo: 'o/r', number: 5, ownerId: OWNER, read: base });
    assert.match(b.problems[0], said, `body: ${text}`);
  }
  // Running text with no marker passes, and a commit's own subject is not its body.
  const prose = await judge({ api: fakeApi({ pull: { body: 'no breaking change here; release as soon as it is green' }, commits: [{ sha: 'c'.repeat(40), commit: { message: 'feat!: a local commit subject\n\nno breaking change here' } }] }), repo: 'o/r', number: 5, ownerId: OWNER, read: base });
  assert.deepEqual(prose.problems, []);
});

test('C5: in the queue, the commit that lands is judged, not the title as it is now', async () => {
  const title = 'feat(GRIM-1): a thing';
  const judged = landing => judge({ api: fakeApi({ pull: { title }, landing }), repo: 'o/r', number: 5, ownerId: OWNER, read: base, landing });
  assert.deepEqual((await judged(`${title} (#5)`)).problems, []);
  assert.match((await judged('feat(GRIM-1)!: a thing (#5)')).problems[0], /the title changed after the queue took it/);
  assert.match((await judged(`${title} (#5)\n\nRelease-As: 9.0.0`)).problems[0], /the merge group's commit carries a Release-As footer/);
});

test('C5: only a pull request the owner\'s account opened changes release-please\'s config', async () => {
  const files = ['release-please-config.json'];
  assert.match((await judge({ api: fakeApi({ files }), repo: 'o/r', number: 5, ownerId: OWNER, read: base })).problems[0], /changes release-please-config\.json/);
  assert.deepEqual((await judge({ api: fakeApi({ files, pull: { user: { id: OWNER } } }), repo: 'o/r', number: 5, ownerId: OWNER, read: base })).problems, []);
});

// ---- only release-please's pull request moves the version (C21) ----

const at = v => ({ [`${H}:${ROOT_MANIFESTS[0]}`]: manifestText(v) });
const pr = (ref, full = 'o/r') => ({ number: 9, head: { ref, sha: H, repo: { full_name: full } } });

test('C21: a pull request that moves the version from any branch but release-please\'s is refused', async () => {
  const api = fakeApi({ files: ROOT_MANIFESTS, fileAt: at('9.0.0') });
  assert.match(await versionMoveProblem({ api, repo: 'o/r', pull: pr('fix/1-x'), read: base }), /moves the version in \.claude-plugin\/plugin\.json from 0\.305\.0 to 9\.0\.0, and only release-please's pull request/);
  assert.match(await versionMoveProblem({ api, repo: 'o/r', pull: pr(RP, 'fork/r'), read: base }), /only release-please's pull request/);
  assert.match(await versionMoveProblem({ api, repo: 'o/r', pull: pr(`${RP}-mine`), read: base }), /only release-please's pull request/);
  assert.equal(await versionMoveProblem({ api: fakeApi({ files: ROOT_MANIFESTS, fileAt: at('0.305.1') }), repo: 'o/r', pull: pr(`${RP}--components--grimoire`), read: base }), null);
});

test('C21: release-please\'s record, or one other root manifest, moved alone is a move too', async () => {
  const rec = '.release-please-manifest.json';
  const readAll = rel => (rel === rec ? '{ ".": "0.305.0" }\n' : rel.endsWith('plugin.json') ? manifestText('0.305.0') : null);
  // Only the record moves; every manifest stays at the base's version.
  const record = fakeApi({ files: [rec], fileAt: { [`${H}:${rec}`]: '{ ".": "9.0.0" }\n' } });
  assert.match(await versionMoveProblem({ api: record, repo: 'o/r', pull: pr('fix/1-x'), read: readAll }), /in \.release-please-manifest\.json from 0\.305\.0 to 9\.0\.0, and only release-please's/);
  // A version that is no MAJOR.MINOR.PATCH is not echoed, nor a file that is not JSON.
  const spoof = fakeApi({ files: [rec], fileAt: { [`${H}:${rec}`]: '{ ".": "1.0.0\\n::error::spoofed" }\n' } });
  const said = await versionMoveProblem({ api: spoof, repo: 'o/r', pull: pr('fix/1-x'), read: readAll });
  assert.match(said, /to a version that is no MAJOR\.MINOR\.PATCH/);
  assert.doesNotMatch(said, /spoofed/);
  const broken = fakeApi({ files: [rec], fileAt: { [`${H}:${rec}`]: '{ "spoofed' } });
  assert.equal(await versionMoveProblem({ api: broken, repo: 'o/r', pull: pr('fix/1-x'), read: readAll }), ".release-please-manifest.json at the pull request's head is not JSON (spec 0040, S4)");
  const codex = fakeApi({ files: [ROOT_MANIFESTS[2]], fileAt: { [`${H}:${ROOT_MANIFESTS[2]}`]: manifestText('9.0.0') } });
  assert.match(await versionMoveProblem({ api: codex, repo: 'o/r', pull: pr('fix/1-x'), read: readAll }), /in \.codex-plugin\/plugin\.json from 0\.305\.0 to 9\.0\.0/);
});

test('C21: release-please\'s pull request moves the version by one step, and no more', async () => {
  assert.equal(await versionMoveProblem({ api: fakeApi({ files: ROOT_MANIFESTS, fileAt: at('0.305.1') }), repo: 'o/r', pull: pr(RP), read: base }), null);
  assert.match(await versionMoveProblem({ api: fakeApi({ files: ROOT_MANIFESTS, fileAt: at('0.305.7') }), repo: 'o/r', pull: pr(RP), read: base }), /no one patch, minor or major step/);
});

test('C21: a pull request that leaves the version alone is not judged by it', async () => {
  assert.equal(await versionMoveProblem({ api: fakeApi({ files: ['skills/a.md'] }), repo: 'o/r', pull: pr('fix/1-x'), read: base }), null);
  assert.equal(await versionMoveProblem({ api: fakeApi({ files: [ROOT_MANIFESTS[0]], fileAt: at('0.305.0') }), repo: 'o/r', pull: pr('fix/1-x'), read: base }), null);
});

test('C5: release-please\'s own pull request passes with its title, and gets no pass for a "!"', async () => {
  const head = { ref: RP, sha: H, repo: { full_name: 'o/r' } };
  assert.deepEqual((await judge({ api: fakeApi({ pull: { title: 'chore(main): release 1.0.0', head }, files: ROOT_MANIFESTS, fileAt: at('1.0.0') }), repo: 'o/r', number: 9, ownerId: OWNER, read: base })).problems, []);
  assert.match((await judge({ api: fakeApi({ pull: { title: 'feat(GRIM-9)!: x', head } }), repo: 'o/r', number: 9, ownerId: OWNER, read: base })).problems[0], /only the repository owner/);
});

// ---- the required checks on the release pull request (S6, C19) ----

test('C19: the required checks start on each open release-please pull request of this repository, and on no other', async () => {
  const api = fakeApi({ open: [{ head: { ref: RP, repo: { full_name: 'o/r' } } }, { head: { ref: 'fix/1-x', repo: { full_name: 'o/r' } } }, { head: { ref: RP, repo: { full_name: 'fork/r' } } }] });
  assert.deepEqual(await dispatchChecks({ api, repo: 'o/r' }), { refs: [RP], failed: [] });
  assert.deepEqual(api.calls, RELEASE_CHECKS.map(w => ['dispatch', w, RP]));
  assert.deepEqual(RELEASE_CHECKS, ['check.yml', 'skillspector.yml', 'zizmor.yml', 'pr-title.yml']);
  // A branch that only starts with release-please's name is not its.
  const other = fakeApi({ open: [{ head: { ref: `${RP}-z`, repo: { full_name: 'o/r' } } }] });
  assert.deepEqual(await dispatchChecks({ api: other, repo: 'o/r' }), { refs: [], failed: [] });
});

test('C19: one refused start does not stop the others, and the command fails naming it', async t => {
  const second = `${RP}--components--grimoire`;
  const api = fakeApi({ open: [{ head: { ref: RP, repo: { full_name: 'o/r' } } }, { head: { ref: second, repo: { full_name: 'o/r' } } }] });
  const started = [];
  api.dispatch = async (w, ref) => {
    if (ref === RP) throw Object.assign(new Error('no'), { status: 422 });
    started.push(w);
  };
  const { env, dir } = envFor(t, { GITHUB_TOKEN: 't' });
  assert.equal(await main('dispatch', { env, api: () => api, root: dir }), 1);
  assert.deepEqual(started, RELEASE_CHECKS);
});

// ---- the commands, as the workflows run them ----

function envFor(t, extra) {
  const dir = mkdtempSync(join(tmpdir(), 'grimoire-release-env-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, '.claude-plugin'));
  writeFileSync(join(dir, ROOT_MANIFESTS[0]), manifestText('0.305.0'));
  return { env: { GITHUB_REPOSITORY: 'o/r', OWNER_ID: String(OWNER), ...extra }, dir };
}

test('C4: the title command fails a bad title and passes a good one', async t => {
  const { env, dir } = envFor(t, { PR_NUMBER: '5' });
  assert.equal(await main('title', { env, api: () => fakeApi({ pull: { title: 'GRIM-5: old form' } }), root: dir }), 1);
  assert.equal(await main('title', { env, api: () => fakeApi({ pull: { title: 'fix(GRIM-5): new form' } }), root: dir }), 0);
});

test('C19: started by hand, the title command judges each open pull request whose head is the commit, and only those', async t => {
  const sha = 'b'.repeat(40);
  const { env, dir } = envFor(t, { DISPATCH_SHA: sha });
  const api = fakeApi({ pull: { title: 'not conventional' } });
  api.pullsOf = async () => [{ number: 5, state: 'open', head: { sha } }, { number: 6, state: 'open', head: { sha: 'e'.repeat(40) } }];
  assert.equal(await main('title', { env, api: () => api, root: dir }), 1, 'the open pull request at this head is judged');
  api.pullsOf = async () => [{ number: 6, state: 'open', head: { sha: 'e'.repeat(40) } }, { number: 5, state: 'closed', head: { sha } }];
  assert.equal(await main('title', { env, api: () => api, root: dir }), 0, 'one at another head, or closed, is not');
});

test('C5: through the command, the owner\'s "!" stands and another account\'s fails', async t => {
  const title = 'feat(GRIM-5)!: a break';
  const { env, dir } = envFor(t, { PR_NUMBER: '5' });
  assert.equal(await main('title', { env, api: () => fakeApi({ pull: { title, user: { id: OWNER } } }), root: dir }), 0);
  assert.equal(await main('title', { env, api: () => fakeApi({ pull: { title } }), root: dir }), 1);
});

test('C14: the merge group head ref gives the pull request the command judges, and any other shape fails', async t => {
  assert.equal(prFromQueueRef(`refs/heads/gh-readonly-queue/main/pr-248-${'a'.repeat(40)}`), 248);
  assert.throws(() => prFromQueueRef('refs/heads/main'), /is not gh-readonly-queue/);
  const { env, dir } = envFor(t, { QUEUE_REF: `refs/heads/gh-readonly-queue/main/pr-248-${'a'.repeat(40)}`, QUEUE_SHA: 'a'.repeat(40) });
  const seen = [];
  const api = fakeApi({ pull: { title: 'not conventional' }, landing: 'not conventional (#248)' });
  const pull = api.pull;
  api.pull = async n => (seen.push(n), pull(n));
  assert.equal(await main('title', { env, api: () => api, root: dir }), 1);
  assert.deepEqual(seen, [248]);
});

test('C7: each level bumps its part and resets the ones below', () => {
  assert.equal(bumpVersion('0.305.4', 'patch'), '0.305.5');
  assert.equal(bumpVersion('0.305.4', 'minor'), '0.306.0');
  assert.equal(bumpVersion('0.305.4', 'major'), '1.0.0');
});

// ---- the client ----

test('the client puts GitHub\'s status and words on its error, finds a missing file, and sends no token to another host', async () => {
  let status = 404;
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push([url, init.headers.authorization]);
    if (status === 'page') return { ok: true, json: async () => [1], headers: { get: () => '<https://elsewhere.example/p2>; rel="next"' } };
    return { ok: false, status, json: async () => ({ message: status === 404 ? 'Not Found' : 'boom' }), headers: { get: () => '' } };
  };
  const api = makeApi({ token: 't', repo: 'o/r', fetchImpl });
  assert.equal(await api.fileAt(ROOT_MANIFESTS[0], H), null);
  status = 500;
  await assert.rejects(api.fileAt(ROOT_MANIFESTS[0], H), e => e.status === 500 && /boom/.test(e.message));
  status = 'page';
  await assert.rejects(api.events(1), /next page on another host/);
  assert.ok(seen.every(([url]) => url.startsWith('https://api.github.com/')));
});

test('a manifest that is a link is refused', t => {
  const dir = mkdtempSync(join(tmpdir(), 'grimoire-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'secret.json'), '{ "version": "1.0.0" }\n');
  mkdirSync(join(dir, '.claude-plugin'));
  symlinkSync(join(dir, 'secret.json'), join(dir, '.claude-plugin', 'plugin.json'));
  assert.throws(() => readManifest(dir)(ROOT_MANIFESTS[0]), /is not a plain file/);
});

// ---- the workflows (C3, C12, C19) ----

const workflow = name => readFileSync(join(import.meta.dirname, '..', '.github', 'workflows', name), 'utf8');

test('C3: the required workflows run for the merge queue, and can be started by hand', () => {
  for (const name of RELEASE_CHECKS) {
    assert.match(workflow(name), /^on:\n(?:.*\n)*?  merge_group:\n/m, name);
    assert.match(workflow(name), /^on:\n(?:.*\n)*?  workflow_dispatch:\n/m, name);
  }
  assert.match(workflow('pr-title.yml'), /types: \[opened, edited, synchronize, reopened\]/, 'a title edit runs the check again');
});

test('C12: the release workflow holds no secret, variable, environment or app token, and pins release-please', () => {
  const w = workflow('release.yml');
  assert.doesNotMatch(w, /\bsecrets\b/);
  assert.doesNotMatch(w, /\bvars\b/);
  assert.doesNotMatch(w, /^\s+environment:/m);
  assert.doesNotMatch(w, /create-github-app-token/);
  assert.match(w, /googleapis\/release-please-action@[0-9a-f]{40} # v5\.0\.0/);
  assert.match(w, /token: \$\{\{ github\.token \}\}/);
  // Only the job that starts the checks holds actions write; it holds no contents write.
  const [rel, checks] = w.split(/^  checks:\n/m);
  assert.doesNotMatch(rel, /actions: write/);
  assert.match(checks, /actions: write/);
  assert.doesNotMatch(checks, /contents: write/);
});

test('C18: release-please bumps the three root manifests from one record of the version', () => {
  const root = join(import.meta.dirname, '..');
  const config = JSON.parse(readFileSync(join(root, 'release-please-config.json'), 'utf8'));
  const pkg = config.packages['.'];
  assert.deepEqual(pkg['extra-files'].map(f => [f.path, f.jsonpath]), ROOT_MANIFESTS.map(m => [m, '$.version']));
  const record = JSON.parse(readFileSync(join(root, '.release-please-manifest.json'), 'utf8'));
  assert.equal(record['.'], JSON.parse(readFileSync(join(root, ROOT_MANIFESTS[0]), 'utf8')).version);
});
