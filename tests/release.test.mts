// Tests of scripts/release.mjs (checks-and-release C14 to C18, and C23): the pull request
// title and ticket check, the version move, and the shape of the release workflow.
// The GitHub client is a fake, so nothing here reaches the network.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bumpVersion, parseTitle, titleSetBy, judge, versionMoveProblem, makeApi, main, readManifest, ROOT_MANIFESTS, RELEASE_CHECKS, RELEASE_BRANCH_PREFIX, TYPES } from '../scripts/release.mjs';

const OWNER = 1001;
const AGENT = 2002;
const RP = `${RELEASE_BRANCH_PREFIX}`;
const manifestText = (v: string) => `{\n  "name": "grimoire",\n  "version": "${v}"\n}\n`;
const base = (rel: string) => (rel === ROOT_MANIFESTS[0] ? manifestText('0.305.0') : null);
const H = 'h'.repeat(40);

type FakeParts = { pull?: object; events?: object[]; commits?: object[]; files?: string[]; fileAt?: Record<string, string> };
// A fake client: one pull request, its events, commits, files and head files.
function fakeApi({ pull = {}, events = [], commits = [], files = [], fileAt = {} }: FakeParts = {}) {
  return {
    pull: async (n: number) => ({ number: n, title: 'fix(GRIM-1): a thing', body: 'Closes GRIM-1, GRIM-5', user: { id: AGENT }, head: { ref: 'fix/1-a-thing', sha: H, repo: { full_name: 'o/r' } }, ...pull }),
    events: async () => events,
    commits: async () => commits,
    files: async () => files.map(filename => ({ filename })),
    fileAt: async (path: string, sha: string) => fileAt[`${sha}:${path}`] ?? null,
    pullsOf: async (): Promise<object[]> => [],
  };
}

// ---- the title ----

test('a Conventional Commit title is read for its type, scope and major', () => {
  assert.deepEqual(parseTitle('fix(GRIM-295): the release job'), { type: 'fix', scope: 'GRIM-295', major: false });
  assert.deepEqual(parseTitle('feat: no scope'), { type: 'feat', scope: null, major: false });
  assert.deepEqual(parseTitle('feat(GRIM-1)!: a break'), { type: 'feat', scope: 'GRIM-1', major: true });
  assert.equal(parseTitle('chore(main): release 0.309.0')!.type, 'chore');
  for (const t of TYPES) assert.ok(parseTitle(`${t}: x`), t);
});

test('a title that is no Conventional Commit subject is refused', async () => {
  for (const title of ['GRIM-285: npm-installed claude works', 'Fix: capital type', 'feat(GRIM-1):no space', 'feature: not a type', 'fix(): empty scope', '']) {
    assert.equal(parseTitle(title), null, title);
    const r = await judge({ api: fakeApi({ pull: { title } }), repo: 'o/r', number: 5, ownerId: OWNER, read: base });
    assert.match(r.problems[0], /no Conventional Commit subject/, title);
  }
});

// ---- the major ----

const renamed = (to: string, actor: number) => ({ event: 'renamed', rename: { from: 'x', to }, actor: { id: actor } });

test('a "!" the owner set stands, as author or by a rename', async () => {
  const title = 'feat(GRIM-1)!: a break';
  assert.deepEqual((await judge({ api: fakeApi({ pull: { title, user: { id: OWNER } } }), repo: 'o/r', number: 5, ownerId: OWNER, read: base })).problems, []);
  assert.deepEqual((await judge({ api: fakeApi({ pull: { title }, events: [renamed(title, OWNER)] }), repo: 'o/r', number: 5, ownerId: OWNER, read: base })).problems, []);
});

test('a "!" another account set is refused, the last rename to this title counting', async () => {
  const title = 'feat(GRIM-1)!: a break';
  const r = await judge({ api: fakeApi({ pull: { title } }), repo: 'o/r', number: 5, ownerId: OWNER, read: base });
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /\(checks-and-release C15\)/);
  // The owner renamed it, an agent renamed it away and back.
  const events = [renamed(title, OWNER), renamed('feat(GRIM-1): no break', AGENT), renamed(title, AGENT)];
  assert.equal(titleSetBy({ title, user: { id: OWNER } }, events), AGENT);
  const byRename = (await judge({ api: fakeApi({ pull: { title, user: { id: OWNER } }, events }), repo: 'o/r', number: 5, ownerId: OWNER, read: base })).problems;
  assert.equal(byRename.length, 1);
  assert.match(byRename[0], /\(checks-and-release C15\)/);
});

test('what release-please reads past the title, in a commit\'s body or the pull request\'s, is refused', async () => {
  const markers = [
    ['BREAKING CHANGE: gone', /a BREAKING CHANGE note/],
    ['BREAKING-CHANGE: gone', /a BREAKING CHANGE note/],
    ['This is not a BREAKING-CHANGE: really', /a BREAKING CHANGE note/],
    ['Release-As: 9.0.0', /a Release-As footer/],
    ['BEGIN_COMMIT_OVERRIDE\nfix: x\nEND_COMMIT_OVERRIDE', /a BEGIN_COMMIT_OVERRIDE block/],
    ['BEGIN_NESTED_COMMIT\nfix: x\nEND_NESTED_COMMIT', /a BEGIN_NESTED_COMMIT block/],
    ['feat(GRIM-2)!: a second subject', /a line marked with "!"/],
  ] satisfies [string, RegExp][];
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

// ---- only release-please's pull request moves the version (checks-and-release C16) ----

const at = (v: string) => ({ [`${H}:${ROOT_MANIFESTS[0]}`]: manifestText(v) });
const pr = (ref: string, full = 'o/r') => ({ number: 9, head: { ref, sha: H, repo: { full_name: full } } });

test('a pull request that moves the version from any branch but release-please\'s is refused', async () => {
  const api = fakeApi({ files: ROOT_MANIFESTS, fileAt: at('9.0.0') });
  assert.match((await versionMoveProblem({ api, repo: 'o/r', pull: pr('fix/1-x'), read: base }))!, /moves the version in \.claude-plugin\/plugin\.json from 0\.305\.0 to 9\.0\.0, and only release-please's pull request/);
  assert.match((await versionMoveProblem({ api, repo: 'o/r', pull: pr(RP, 'fork/r'), read: base }))!, /only release-please's pull request/);
  assert.match((await versionMoveProblem({ api, repo: 'o/r', pull: pr(`${RP}-mine`), read: base }))!, /only release-please's pull request/);
  assert.equal(await versionMoveProblem({ api: fakeApi({ files: ROOT_MANIFESTS, fileAt: at('0.305.1') }), repo: 'o/r', pull: pr(`${RP}--components--grimoire`), read: base }), null);
});

test('release-please\'s record, or one other root manifest, moved alone is a move too', async () => {
  const rec = '.release-please-manifest.json';
  const readAll = (rel: string) => (rel === rec ? '{ ".": "0.305.0" }\n' : rel.endsWith('plugin.json') ? manifestText('0.305.0') : null);
  // Only the record moves; every manifest stays at the base's version.
  const record = fakeApi({ files: [rec], fileAt: { [`${H}:${rec}`]: '{ ".": "9.0.0" }\n' } });
  assert.match((await versionMoveProblem({ api: record, repo: 'o/r', pull: pr('fix/1-x'), read: readAll }))!, /in \.release-please-manifest\.json from 0\.305\.0 to 9\.0\.0, and only release-please's/);
  // A version that is no MAJOR.MINOR.PATCH is not echoed, nor a file that is not JSON.
  const spoof = fakeApi({ files: [rec], fileAt: { [`${H}:${rec}`]: '{ ".": "1.0.0\\n::error::spoofed" }\n' } });
  const said = await versionMoveProblem({ api: spoof, repo: 'o/r', pull: pr('fix/1-x'), read: readAll });
  assert.match(said!, /to a version that is no MAJOR\.MINOR\.PATCH/);
  assert.doesNotMatch(said!, /spoofed/);
  const broken = fakeApi({ files: [rec], fileAt: { [`${H}:${rec}`]: '{ "spoofed' } });
  assert.equal(await versionMoveProblem({ api: broken, repo: 'o/r', pull: pr('fix/1-x'), read: readAll }), ".release-please-manifest.json at the pull request's head is not JSON (checks-and-release C16)");
  const codex = fakeApi({ files: [ROOT_MANIFESTS[2]], fileAt: { [`${H}:${ROOT_MANIFESTS[2]}`]: manifestText('9.0.0') } });
  assert.match((await versionMoveProblem({ api: codex, repo: 'o/r', pull: pr('fix/1-x'), read: readAll }))!, /in \.codex-plugin\/plugin\.json from 0\.305\.0 to 9\.0\.0/);
});

test('release-please\'s pull request moves the version by one step, and no more', async () => {
  assert.equal(await versionMoveProblem({ api: fakeApi({ files: ROOT_MANIFESTS, fileAt: at('0.305.1') }), repo: 'o/r', pull: pr(RP), read: base }), null);
  assert.match((await versionMoveProblem({ api: fakeApi({ files: ROOT_MANIFESTS, fileAt: at('0.305.7') }), repo: 'o/r', pull: pr(RP), read: base }))!, /no one patch, minor or major step/);
});

test('a pull request that leaves the version alone is not judged by it', async () => {
  assert.equal(await versionMoveProblem({ api: fakeApi({ files: ['skills/a.md'] }), repo: 'o/r', pull: pr('fix/1-x'), read: base }), null);
  assert.equal(await versionMoveProblem({ api: fakeApi({ files: [ROOT_MANIFESTS[0]], fileAt: at('0.305.0') }), repo: 'o/r', pull: pr('fix/1-x'), read: base }), null);
});

test('release-please\'s own pull request passes with its title, and gets no pass for a "!"', async () => {
  const head = { ref: RP, sha: H, repo: { full_name: 'o/r' } };
  assert.deepEqual((await judge({ api: fakeApi({ pull: { title: 'chore(main): release 1.0.0', head }, files: ROOT_MANIFESTS, fileAt: at('1.0.0') }), repo: 'o/r', number: 9, ownerId: OWNER, read: base })).problems, []);
  assert.match((await judge({ api: fakeApi({ pull: { title: 'feat(GRIM-9)!: x', head } }), repo: 'o/r', number: 9, ownerId: OWNER, read: base })).problems[0], /only the repository owner/);
});

// ---- the commands, as the workflows run them ----

function envFor(t: TestContext, extra: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'grimoire-release-env-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, '.claude-plugin'));
  writeFileSync(join(dir, ROOT_MANIFESTS[0]), manifestText('0.305.0'));
  return { env: { GITHUB_REPOSITORY: 'o/r', OWNER_ID: String(OWNER), ...extra }, dir };
}

test('the title command fails a bad title and passes a good one', async t => {
  const { env, dir } = envFor(t, { PR_NUMBER: '5' });
  assert.equal(await main('title', { env, api: () => fakeApi({ pull: { title: 'GRIM-5: old form' } }), root: dir }), 1);
  assert.equal(await main('title', { env, api: () => fakeApi({ pull: { title: 'fix(GRIM-5): new form' } }), root: dir }), 0);
});

test('bad case: a worked-on ticket the body neither closes nor keeps open is refused, with both lines ready to paste', async t => {
  const { env, dir } = envFor(t, { PR_NUMBER: '5' });
  const said = t.mock.method(console, 'log', () => {});
  const commits = ['fix(GRIM-8): one', 'test(GRIM-7): two', 'GRIM-9: take in main', 'docs: a slip\n\nfix(GRIM-10): quoted'].map(message => ({ sha: 'c'.repeat(40), commit: { message } }));
  const run = async (body: string, pull = {}) => {
    said.mock.resetCalls();
    const code = await main('title', { env, api: () => fakeApi({ pull: { title: 'fix(GRIM-7): two small ones', body, ...pull }, commits }), root: dir });
    return { code, text: said.mock.calls.map(c => c.arguments[0]).join('\n') };
  };
  for (const [body, left] of [
    ['', 'GRIM-7, GRIM-8'],
    ['Closes GRIM-7', 'GRIM-8'],
    ['Closes GRIM-7\nPart of GRIM-8, which stays open: <why>', 'GRIM-8'],
    ['Closes GRIM-7\nPart of GRIM-8', 'GRIM-8'],
    ['Closes GRIM-7\nPart of GRIM-8, which stays open: ', 'GRIM-8'],
    ['Closes GRIM-7\nThis never closes GRIM-8', 'GRIM-8'],
    ['Closes GRIM-7, GRIM-80', 'GRIM-8'],
  ] satisfies [string, string][]) {
    const r = await run(body);
    assert.equal(r.code, 1, body);
    assert.ok(r.text.includes(`nor keeps open ${left} (checks`), r.text);
    assert.ok(r.text.includes(`NEXT: start a line of the pull request body with "Closes ${left}"`) && r.text.includes(`"Part of ${left}, which stays open: <why>"`), r.text);
  }
  // A ticket later in the title counts too.
  assert.match((await run('Closes GRIM-7, GRIM-8', { title: 'fix(GRIM-7): two small ones (grim-11)' })).text, /nor keeps open GRIM-11 \(checks/);
  for (const body of ['Closes GRIM-7 and grim-8.\nFollows GRIM-12.', '- Closes GRIM-8\r\n- Part of GRIM-7, which stays open: one more to come']) assert.equal((await run(body)).code, 0, body);
  const head = { ref: RP, sha: H, repo: { full_name: 'o/r' } };
  for (const pull of [{ draft: true }, { head }, { user: { id: AGENT, login: 'dependabot[bot]' } }]) assert.equal((await run('', pull)).code, 0, JSON.stringify(pull));
  assert.equal((await run('', { head: { ...head, repo: { full_name: 'fork/r' } } })).code, 1, 'a fork with the release branch name');
  assert.match((await run('', { draft: true, title: 'two small ones' })).text, /no Conventional Commit subject/, 'a draft still faces the title rule');
});

test('started by hand, the title command judges each open pull request whose head is the commit, and only those', async t => {
  const sha = 'b'.repeat(40);
  const { env, dir } = envFor(t, { DISPATCH_SHA: sha });
  const api = fakeApi({ pull: { title: 'not conventional' } });
  api.pullsOf = async () => [{ number: 5, state: 'open', head: { sha } }, { number: 6, state: 'open', head: { sha: 'e'.repeat(40) } }];
  assert.equal(await main('title', { env, api: () => api, root: dir }), 1, 'the open pull request at this head is judged');
  api.pullsOf = async () => [{ number: 6, state: 'open', head: { sha: 'e'.repeat(40) } }, { number: 5, state: 'closed', head: { sha } }];
  assert.equal(await main('title', { env, api: () => api, root: dir }), 0, 'one at another head, or closed, is not');
});

test('through the command, the owner\'s "!" stands and another account\'s fails', async t => {
  const title = 'feat(GRIM-5)!: a break';
  const { env, dir } = envFor(t, { PR_NUMBER: '5' });
  assert.equal(await main('title', { env, api: () => fakeApi({ pull: { title, user: { id: OWNER } } }), root: dir }), 0);
  assert.equal(await main('title', { env, api: () => fakeApi({ pull: { title } }), root: dir }), 1);
});

test('each level bumps its part and resets the ones below', () => {
  assert.equal(bumpVersion('0.305.4', 'patch'), '0.305.5');
  assert.equal(bumpVersion('0.305.4', 'minor'), '0.306.0');
  assert.equal(bumpVersion('0.305.4', 'major'), '1.0.0');
});

// ---- the client ----

test('the client puts GitHub\'s status and words on its error, finds a missing file, and sends no token to another host', async () => {
  let status: number | string = 404;
  const seen: [string, string | undefined][] = [];
  const fetchImpl = async (url: string, init: { headers: { authorization?: string } }) => {
    seen.push([url, init.headers.authorization]);
    if (status === 'page') return { ok: true, json: async () => [1], headers: { get: () => '<https://elsewhere.example/p2>; rel="next"' } };
    return { ok: false, status, json: async () => ({ message: status === 404 ? 'Not Found' : 'boom' }), headers: { get: () => '' } };
  };
  const api = makeApi({ token: 't', repo: 'o/r', fetchImpl: fetchImpl as unknown as typeof fetch });
  assert.equal(await api.fileAt(ROOT_MANIFESTS[0], H), null);
  status = 500;
  await assert.rejects(api.fileAt(ROOT_MANIFESTS[0], H), (e: any) => e.status === 500 && /boom/.test(e.message));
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

// ---- the workflows (checks-and-release C17 and C18) ----

const workflow = (name: string) => readFileSync(join(import.meta.dirname, '..', '.github', 'workflows', name), 'utf8');

test('the required workflows can be started by hand', () => {
  for (const name of RELEASE_CHECKS) assert.match(workflow(name), /^on:\n(?:.*\n)*?  workflow_dispatch:\n/m, name);
  assert.match(workflow('pr-title.yml'), /types: \[opened, edited, synchronize, reopened, ready_for_review\]/, 'an edit, or a draft marked ready, runs the check again');
});

test('the release workflow holds no secret, variable, environment or app token, and pins release-please', () => {
  const w = workflow('release.yml');
  assert.doesNotMatch(w, /\bsecrets\b/);
  assert.doesNotMatch(w, /\bvars\b/);
  assert.doesNotMatch(w, /^\s+environment:/m);
  assert.doesNotMatch(w, /create-github-app-token/);
  assert.match(w, /googleapis\/release-please-action@[0-9a-f]{40} # v5\.\d+\.\d+/);
  assert.match(w, /token: \$\{\{ github\.token \}\}/);
});

test('the release workflow starts no other workflow: the release pull request\'s own pull_request runs are its checks', () => {
  const w = workflow('release.yml');
  // One job, release, whose only step is the pinned release-please action.
  const jobs = w.slice(w.search(/^jobs:\n/m));
  assert.deepEqual([...jobs.matchAll(/^ {2}([\w-]+):\s*$/gm)].map(m => m[1]), ['release']);
  assert.deepEqual([...w.matchAll(/uses:\s*(\S+)/g)].map(m => m[1].split('@')[0]), ['googleapis/release-please-action']);
  assert.doesNotMatch(w, /\brun:/);
  assert.doesNotMatch(w, /write-all|actions:\s*["']?write/);
  // The workflows whose jobs the ruleset requires, each started by a pull request.
  assert.deepEqual(RELEASE_CHECKS, ['check.yml', 'skillspector.yml', 'zizmor.yml', 'pr-title.yml']);
  for (const name of RELEASE_CHECKS) assert.match(workflow(name), /^on:\n(?:.*\n)*?  pull_request:\n/m, name);
});

test('release-please bumps the three root manifests from one record of the version', () => {
  const root = join(import.meta.dirname, '..');
  const config = JSON.parse(readFileSync(join(root, 'release-please-config.json'), 'utf8'));
  const pkg = config.packages['.'];
  assert.deepEqual(pkg['extra-files'].slice(0, 3).map((f: { path: string; jsonpath: string }) => [f.path, f.jsonpath]), ROOT_MANIFESTS.map(m => [m, '$.version']));
  const record = JSON.parse(readFileSync(join(root, '.release-please-manifest.json'), 'utf8'));
  assert.equal(record['.'], JSON.parse(readFileSync(join(root, ROOT_MANIFESTS[0]), 'utf8')).version);
});

test('release-please moves the release tag in the listing and in the README\'s Antigravity command, and nothing else there', () => {
  const root = join(import.meta.dirname, '..');
  const config = JSON.parse(readFileSync(join(root, 'release-please-config.json'), 'utf8'));
  assert.deepEqual(config.packages['.']['extra-files'].slice(3), [
    { type: 'json', path: '.claude-plugin/marketplace.json', jsonpath: '$.plugins[0].source.ref' },
    { type: 'generic', path: 'README.md' },
  ]);
  // It writes a JSON file anew, so one that is not laid out its way would change past the tag.
  const listing = readFileSync(join(root, '.claude-plugin', 'marketplace.json'), 'utf8').replaceAll('\r\n', '\n');
  assert.equal(listing, `${JSON.stringify(JSON.parse(listing), null, 2)}\n`);
  // In a text file it changes the first version on each line of a marked block, and on a line that holds a mark.
  const lines = readFileSync(join(root, 'README.md'), 'utf8').split(/\r?\n/);
  const start = lines.findIndex(l => l.includes('x-release-please-start-version'));
  const end = lines.findIndex(l => l.includes('x-release-please-end'));
  assert.ok(start >= 0 && end > start, 'the README has one marked block');
  assert.equal(lines.filter(l => l.includes('x-release-please-')).length, 2);
  const moved = lines.slice(start + 1, end).filter(l => /\d+\.\d+\.\d+/.test(l));
  assert.equal(moved.length, 1);
  assert.match(moved[0], /^agy plugin install https:\/\/github\.com\/mephistopheles4\/grimoire\/tree\/v\d+\.\d+\.\d+$/);
});
