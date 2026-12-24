// The pull requests of the Brigade panel (docs/spec/brigade-panel/03-modules.md):
// when the service runs `gh`, how, and what each lead is told. Most
// tests give it a runner of their own in place of `gh`, and a clock.

import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { quickAction } from '../quick.ts';
import { GH_ARGV } from '../roster.ts';
import { cardPrs, leadRepoOf, prRows, prRowsOf, pullsSaidBy } from '../view.ts';
import { openLeads } from './leads.ts';
import { openMembers } from './members.ts';
import { DEFAULTS } from './names.ts';
import { viewOf } from './panel-view.ts';
import { openPullRequests } from './pulls.ts';
import { openReports } from './reports.ts';
import { startService } from './service.ts';
import { checkout, request, standIn } from './stand-in.mjs';
import { HANG_MS, until as wait } from './wait.mjs';

const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const B = '0a1b2c3d-0000-4000-8000-00000000000b';
const APP = 'c-app';
const MINUTE = 60000;
const PROGRAM = process.platform === 'win32' ? 'gh.exe' : 'gh';
const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbp-')));
const bin = join(work, 'bin');
const open = [];
let data, count = 0;

// The program a test finds as `gh` is Node itself. `gh pr list` then runs the script `pr` of its working folder.
function plantGh(folder) {
  mkdirSync(folder, { recursive: true });
  try {
    linkSync(process.execPath, join(folder, PROGRAM));
  } catch {
    copyFileSync(process.execPath, join(folder, PROGRAM));
  }
}
plantGh(bin);

beforeEach(() => {
  data = join(work, `data-${count++}`);
  mkdirSync(data);
});

after(async () => {
  await Promise.all(open.map(each => each.close()));
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

/** Gives the service other variables for one test. The other files' tests run in this process too. */
function withEnv(t, changes) {
  const before = Object.keys(changes).map(name => [name, process.env[name]]);
  Object.assign(process.env, changes);
  t.after(() => {
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

const pull = (repo, number, fields) => ({
  number, title: `PR ${number}`, state: 'OPEN', isDraft: false, additions: 1, deletions: 2, updatedAt: '2026-12-01T00:00:00Z',
  url: `https://github.com/${repo}/pull/${number}`, isCrossRepository: false, ...fields,
});
const printed = rows => ({ exitCode: 0, stdout: JSON.stringify(rows), isStdoutTruncated: false });
const card = (title, fields) => ({ title, work: 'GRIM-1', settings: 'opus', status: 'working', ...fields });
const record = fields => ({ id: '1'.repeat(32), name: 'm1', harness: 'codex', repository: 'owner/repo', issue: '', state: 'working', stateAt: Date.now(), heartbeat: Date.now(), ...fields });
const warnings = () => (existsSync(join(data, 'service.log')) ? readFileSync(join(data, 'service.log'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : []);

/** Puts a lead's roster there, and what its `meta.json` says of its repository. */
function plant(lead, cards, meta) {
  const folder = join(data, 'leads', lead);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'roster.json'), JSON.stringify({ cards, todos: [] }));
  if (meta) writeFileSync(join(folder, 'meta.json'), JSON.stringify({ id: lead, createdAt: 1, updatedAt: 1, ...meta }));
}

/** The pull requests of a service whose `gh` prints what `github` has for a repository, by its name in lower case. */
function opened(t, github, of = () => []) {
  withEnv(t, { PATH: bin });
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  const asked = [];
  const runs = async (argv, options) => {
    const repo = options.env.GH_REPO.replace('github.com/', '');
    asked.push({ repo, at: Date.now(), argv, options });
    // A read of one pull request by its number (GRIM-419) prints what `github` has under `owner/name#number`.
    const given = argv[2] === 'view' ? github[`${repo}#${argv[3]}`] : github[repo];
    if (given instanceof Error) throw given;
    return Array.isArray(given) ? printed(given) : given;
  };
  const pulls = openPullRequests({ folder: data, leads: openLeads({ folder: data, prune: () => {} }), members: { of }, runs });
  open.push(pulls);
  return { pulls, asked, repos: () => asked.map(({ repo }) => repo) };
}

const settled = async () => {
  for (let i = 0; i < 30; i++) await new Promise(done => setImmediate(done));
};

/** Lets time pass a second at a time, with a look each second when `look` is given. */
async function pass(t, seconds, look = () => {}) {
  for (let i = 0; i < seconds; i++) {
    t.mock.timers.tick(1000);
    look();
    await settled();
  }
}

// --- when gh runs ---

test('claim 10: nothing runs before a panel looks, and a repository is asked once a minute while one does', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' }), card('m2', { pr: '2', repo: 'Owner/Repo' }), card('m3')]);
  const { pulls, asked } = opened(t, { 'owner/repo': [pull('owner/repo', 1), pull('owner/repo', 2)] });
  await pass(t, 120);
  assert.equal(asked.length, 0);
  await pass(t, 181, () => pulls.look(APP, A));
  assert.deepEqual(asked.map(({ at }) => at - asked[0].at), [0, MINUTE, 2 * MINUTE, 3 * MINUTE]);
});

test('C62: a repository is asked once a minute, however many leads and connections look, and however often', async t => {
  for (const lead of [A, B]) plant(lead, [card('m1', { pr: '1', repo: 'owner/repo' })]);
  const { pulls, asked } = opened(t, { 'owner/repo': [pull('owner/repo', 1)] });
  await pass(t, 181, () => {
    for (const connection of [APP, 'c-9']) for (const lead of [A, B]) for (let i = 0; i < 2; i++) pulls.look(connection, lead);
  });
  assert.deepEqual(asked.map(({ at }) => at - asked[0].at), [0, MINUTE, 2 * MINUTE, 3 * MINUTE]);
});

test('claim 10: the polls go on for 2 minutes after the last look, and start again with the next', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' })]);
  const { pulls, asked } = opened(t, { 'owner/repo': [pull('owner/repo', 1)] });
  pulls.look(APP, A);
  await pass(t, 1);
  pulls.look(APP, A);
  await pass(t, 600);
  assert.deepEqual(asked.map(({ at }) => at - asked[0].at), [0, MINUTE, 2 * MINUTE]);
  pulls.look(APP, A);
  await pass(t, 600);
  assert.equal(asked.length, 5);
});

test('claim 10: at most 6 runs a minute, and more repositories than that take turns', async t => {
  const names = Array.from({ length: 8 }, (_, i) => `owner/r${i}`);
  plant(A, names.map((repo, i) => card(`a${i}`, { pr: '1', repo })));
  const { pulls, asked, repos } = opened(t, Object.fromEntries(names.map(repo => [repo, [pull(repo, 1)]])));
  await pass(t, 240, () => pulls.look(APP, A));
  for (const { at } of asked) assert.ok(asked.filter(other => other.at >= at && other.at < at + MINUTE).length <= 6);
  assert.equal(asked.length, 24);
  for (const name of names) assert.equal(repos().filter(repo => repo === name).length, 3, name);
});

test('GRIM-451: leads take turns before repositories, so each gets an even share of the runs', async t => {
  const named = (by, size) => Array.from({ length: size }, (_, i) => `owner/${by}${i}`);
  const [many, few] = [named('a', 20), named('b', 2)];
  plant(A, many.map((repo, i) => card(`a${i}`, { pr: '1', repo })));
  plant(B, few.map((repo, i) => card(`b${i}`, { pr: '1', repo })));
  const { pulls, asked, repos } = opened(t, Object.fromEntries([...many, ...few].map(repo => [repo, [pull(repo, 1)]])));
  await pass(t, 240, () => (pulls.look(APP, A), pulls.look(APP, B)));
  // The lead with two has each of them asked every minute, and the other has the runs that are left, its repositories in turn.
  assert.equal(asked.length, 24);
  for (const name of few) assert.equal(repos().filter(repo => repo === name).length, 4, name);
  assert.equal(new Set(repos().filter(repo => many.includes(repo))).size, 16);
  // A lead that looks through two connections still has one turn: half the runs, with both leads at 20 repositories.
  plant(B, many.map((_, i) => card(`b${i}`, { pr: '1', repo: `owner/c${i}` })));
  const before = asked.length;
  await pass(t, 240, () => (pulls.look(APP, A), pulls.look('c-9', A), pulls.look(APP, B)));
  const runs = repos().slice(before);
  assert.ok(Math.abs(runs.filter(repo => many.includes(repo)).length * 2 - runs.length) <= 2, runs.join());
});

test('GRIM-451: a lead whose roster names other repositories each minute leaves the others their turns', async t => {
  const github = { 'owner/mine': [pull('owner/mine', 1)] };
  plant(B, [card('b', { pr: '1', repo: 'owner/mine' })]);
  const { pulls, repos } = opened(t, github);
  for (let minute = 0; minute < 4; minute++) {
    const names = Array.from({ length: 8 }, (_, i) => `owner/n${minute}-${i}`);
    for (const name of names) github[name] = [pull(name, 1)];
    plant(A, names.map((repo, i) => card(`a${i}`, { pr: '1', repo })));
    await pass(t, 60, () => (pulls.look(APP, A), pulls.look(APP, B)));
  }
  assert.equal(repos().filter(repo => repo === 'owner/mine').length, 4);
});

test('GRIM-287: a card on another host is named, and never brings that host or the pinned repository to gh', async t => {
  const far = 'gitlab.com/group/sub/app';
  plant(A, [
    card('far', { pr: '1', repo: far }), card('lists', { repo: far, prs: [{ pr: '1' }, { pr: '2', repo: 'ghe.example/o/r' }] }),
    card('member', { pr: '4', bgId: BG }), card('near', { pr: '3', repo: 'owner/other' }),
  ], { pinnedRepo: 'owner/repo' });
  const github = { 'owner/other': [pull('owner/other', 3)], 'owner/repo': [pull('owner/repo', 1), pull('owner/repo', 4)] };
  const { pulls, asked, repos } = opened(t, github, () => [record({ name: 'member', repository: 'gitlab.com/group/member' })]);
  await pass(t, 125, () => pulls.look(APP, A));
  assert.deepEqual([...new Set(repos())], ['owner/other']);
  for (const { argv, options } of asked) assert.doesNotMatch(JSON.stringify([argv, options.env.GH_REPO]), /gitlab|ghe\.example/);
  const { cards, answers } = pulls.look(APP, A);
  const { open: rows } = prRows(cards, new Set(), answers.base, Date.now(), undefined, answers.named, undefined, answers.pinned);
  assert.deepEqual(rows.map(r => [r.c.title, r.number, r.detail.repo, r.href]), [
    ['far', '1', far, undefined], ['lists', '1', far, undefined], ['lists', '2', 'ghe.example/o/r', undefined], ['member', '4', 'gitlab.com/group/member', undefined], ['near', '3', 'owner/other', 'https://github.com/owner/other/pull/3'],
  ]);
});

test('claim 10: a repository is left alone once each of its pull requests has ended', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' }), card('m2', { pr: '2', repo: 'owner/repo' }), card('m3', { pr: '1', repo: 'owner/other' })]);
  const github = { 'owner/repo': [pull('owner/repo', 1, { state: 'MERGED' }), pull('owner/repo', 2)], 'owner/other': [pull('owner/other', 1, { state: 'CLOSED' })] };
  const { pulls, repos } = opened(t, github);
  await pass(t, 62, () => pulls.look(APP, A));
  assert.deepEqual(repos(), ['owner/repo', 'owner/other', 'owner/repo']);
  // The list is the newest 100, so a merged one can leave it. It is still merged.
  github['owner/repo'] = [pull('owner/repo', 2, { state: 'CLOSED' })];
  await pass(t, 300, () => pulls.look(APP, A));
  assert.equal(repos().length, 4);
  assert.equal(pulls.look(APP, A).answers.named.get('owner/repo').get(1).state, 'merged');
});

test('claim 10: one that gh does not list has ended when its card says so, once gh has answered', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo', prState: 'merged' }), card('m2', { pr: '2', repo: 'owner/repo', prState: 'closed' })]);
  const github = {};
  const { pulls, asked } = opened(t, github);
  await pass(t, 62, () => pulls.look(APP, A));
  assert.equal(asked.length, 2);
  github['owner/repo'] = [];
  await pass(t, 300, () => pulls.look(APP, A));
  assert.equal(asked.length, 3);
  // One whose card says nothing is asked about, and what gh lists outranks the card.
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' })]);
  github['owner/repo'] = [pull('owner/repo', 1)];
  await pass(t, 60, () => pulls.look(APP, A));
  assert.equal(asked.length, 4);
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo', prState: 'merged' })]);
  await pass(t, 60, () => pulls.look(APP, A));
  assert.equal(asked.length, 5);
  // After a failure it is asked until gh answers.
  delete github['owner/repo'];
  await pass(t, 60, () => pulls.look(APP, A));
  assert.equal(pulls.look(APP, A).isDown, true);
  plant(A, [card('m2', { pr: '2', repo: 'owner/repo', prState: 'merged' })]);
  github['owner/repo'] = [];
  await pass(t, 300, () => pulls.look(APP, A));
  assert.deepEqual([asked.length, pulls.look(APP, A).isDown], [7, false]);
});

test('GRIM-419: a card\'s pull request older than the 100 newest is read by its number, and once it has ended, no more', async t => {
  plant(A, [card('m1', { pr: '5', repo: 'owner/repo' }), card('m2', { pr: '200', repo: 'owner/repo' })]);
  const github = { 'owner/repo': [pull('owner/repo', 200)], 'owner/repo#5': [pull('owner/repo', 5)] };
  const { pulls, asked } = opened(t, github);
  await pass(t, 2, () => pulls.look(APP, A));
  const views = () => asked.filter(({ argv }) => argv[2] === 'view');
  assert.deepEqual(views().map(({ options }) => [options.env.GH_REPO, options.timeoutMs]), [['github.com/owner/repo', 15000]]);
  // The list's own fields and filter, over the one pull request.
  const list = asked.find(({ argv }) => argv[2] === 'list').argv;
  assert.deepEqual([list.at(-4), list.at(-2), list.at(-1).slice(0, 4)], ['--json', '--jq', '[.[]']);
  assert.deepEqual(views()[0].argv.slice(1), ['pr', 'view', '5', '--json', list.at(-3), '--jq', `[.${list.at(-1).slice(4)}`]);
  assert.deepEqual([...pulls.look(APP, A).answers.named.get('owner/repo').keys()].sort((a, b) => a - b), [5, 200]);
  // Open, it is read again each minute; closed, it is kept and read no more.
  github['owner/repo#5'] = [pull('owner/repo', 5, { state: 'CLOSED' })];
  await pass(t, 60, () => pulls.look(APP, A));
  assert.equal(views().length, 2);
  await pass(t, 180, () => pulls.look(APP, A));
  assert.equal(views().length, 2);
  assert.equal(pulls.look(APP, A).answers.named.get('owner/repo').get(5).state, 'closed');
  // Another repository's answer to the read is no answer.
  plant(A, [card('m3', { pr: '6', repo: 'owner/repo' }), card('m2', { pr: '200', repo: 'owner/repo' })]);
  github['owner/repo#6'] = [pull('evil/repo', 6)];
  await pass(t, 60, () => pulls.look(APP, A));
  assert.equal(pulls.look(APP, A).answers.named.get('owner/repo').has(6), false);
});

// --- what each lead is told ---

test('claim 10: a card with no repository takes the lead\'s pinned one, and Merge names it as GitHub does', async t => {
  plant(A, [card('m1', { pr: '1', status: 'done' }), card('m2', { pr: '7', repo: 'owner/other', status: 'done' })], { pinnedRepo: 'owner/repo' });
  const { pulls, repos } = opened(t, { 'owner/repo': [pull('Owner/Repo', 1), pull('Owner/Repo', 2)], 'owner/other': [pull('owner/other', 7)] });
  assert.equal(pulls.look(APP, A).answers.pinned, 'owner/repo');
  await settled();
  assert.deepEqual(repos(), ['owner/repo', 'owner/other']);
  const { answers, cards } = pulls.look(APP, A);
  assert.equal(answers.pinned, 'Owner/Repo');
  assert.deepEqual([[...answers.base.keys()], [...answers.named.keys()], [...answers.named.get('owner/other').keys()]], [[1], ['owner/other'], [7]]);
  assert.equal(quickAction(cards[0], answers).line, 'Merge PR #1 in Owner/Repo.');
  assert.equal(quickAction(cards[1], answers), undefined);
});

test('claim 10, GRIM-509 C4: with nothing pinned a card takes the repository of its member, for its row and not for Merge', async t => {
  const cards = [card('m1', { pr: '1', status: 'done' }), card('m2', { pr: '2', status: 'done' })];
  plant(A, cards);
  const seen = [];
  const { pulls, repos } = opened(t, { 'owner/repo': [pull('owner/repo', 1), pull('owner/repo', 2)] }, (...of) => (seen.push(of), [record()]));
  pulls.look(APP, A);
  await settled();
  const now = pulls.look(APP, A);
  assert.deepEqual(seen[0], [APP, A]);
  assert.deepEqual(repos(), ['owner/repo']);
  assert.equal(prRows(now.cards, new Set(), now.answers.base, Date.now(), undefined, now.answers.named).open[0].href, 'https://github.com/owner/repo/pull/1');
  assert.deepEqual([now.answers.pinned, now.answers.base.size, now.cards[1].repo], [undefined, 0, undefined]);
  assert.deepEqual([...now.answers.named.get('owner/repo').keys()], [1]);
  assert.equal(quickAction(cards[0], now.answers), undefined);

});

// GRIM-509: a card's member's repository comes before the lead's pinned one.
const BG = '1'.repeat(32);

test('GRIM-509 C1: with a pinned repository, a card with no repository is looked up in its member\'s', async t => {
  // A second card's member works in the pinned repository itself: it stays on the pinned one, and keeps Merge.
  plant(A, [card('x', { pr: '1', bgId: BG }), card('m2', { pr: '3', status: 'done' })], { pinnedRepo: 'owner/pinned' });
  const own = [record({ name: 'x', repository: 'owner/member' }), record({ id: '2'.repeat(32), name: 'm2', repository: 'Owner/Pinned' })];
  const { pulls, repos } = opened(t, { 'owner/member': [pull('owner/member', 1)], 'owner/pinned': [pull('owner/pinned', 1), pull('owner/pinned', 3)] }, () => own);
  pulls.look(APP, A);
  await settled();
  const now = pulls.look(APP, A);
  assert.deepEqual(repos().sort(), ['owner/member', 'owner/pinned']);
  assert.deepEqual(now.cards.map(each => each.repo), ['owner/member', undefined]);
  assert.deepEqual([[...now.answers.base.keys()], [...now.answers.named.get('owner/member').keys()]], [[3], [1]]);
  assert.equal(quickAction(now.cards[1], now.answers).line, 'Merge PR #3 in owner/pinned.');
  assert.equal(prRows(now.cards, new Set(), now.answers.base, Date.now(), undefined, now.answers.named).open[0].href, 'https://github.com/owner/member/pull/1');
});

test('GRIM-509 C2: a repository the card or its pull request names wins over its member\'s', async t => {
  plant(A, [card('x', { pr: '1', bgId: BG, repo: 'owner/c' }), card('y', { bgId: BG, prs: [{ pr: '2', repo: 'owner/c' }] })], { pinnedRepo: 'owner/pinned' });
  const { pulls, repos } = opened(t, { 'owner/c': [pull('owner/c', 1), pull('owner/c', 2)] }, () => [record({ repository: 'owner/member' })]);
  pulls.look(APP, A);
  await settled();
  assert.deepEqual(repos(), ['owner/c']);
  assert.deepEqual([...pulls.look(APP, A).answers.named.get('owner/c').keys()], [1, 2]);
});

test('GRIM-509 C3: a card with no member record, or a Desktop card, still takes the pinned repository', async t => {
  plant(A, [card('x', { pr: '1', bgId: 'f'.repeat(32) }), card('m1', { pr: '2', desktopId: 'd1' })], { pinnedRepo: 'owner/pinned' });
  const { pulls, repos } = opened(t, { 'owner/pinned': [pull('owner/pinned', 1), pull('owner/pinned', 2)] }, () => [record({ repository: 'owner/member' })]);
  pulls.look(APP, A);
  await settled();
  const now = pulls.look(APP, A);
  assert.deepEqual(repos(), ['owner/pinned']);
  assert.deepEqual([now.cards.map(each => each.repo), [...now.answers.base.keys()]], [[undefined, undefined], [1, 2]]);
});

test('claim 10: a lead is told of the pull requests on its own roster alone', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' })]);
  plant(B, [card('m1', { pr: '2', repo: 'owner/repo' }), card('m2', { pr: '3', repo: 'owner/secret' })]);
  const { pulls } = opened(t, { 'owner/repo': [pull('owner/repo', 1), pull('owner/repo', 2)], 'owner/secret': [pull('owner/secret', 3)] });
  pulls.look(APP, A);
  pulls.look(APP, B);
  await settled();
  const { answers } = pulls.look(APP, A);
  assert.deepEqual([...answers.named].map(([repo, rows]) => [repo, [...rows.keys()]]), [['owner/repo', [1]]]);
  assert.equal(answers.base.size, 0);
  assert.equal(pulls.look(APP, B).answers.named.size, 2);
});

test("GRIM-443: a Claude Code lead's pull requests are those of its reported cards, and a card that names no repository means the origin of the lead's folder", async t => {
  const { pulls, repos } = opened(t, { 'owner/repo': [pull('Owner/Repo', 7)], 'owner/other': [pull('owner/other', 7, { title: 'The other 7' })] });
  const asked = [];
  const reports = openReports({ members: { of: () => [], leftovers: () => [], figures: () => undefined, rejoins: () => [], terminal: () => ({}), isInVoiceRoom: () => false }, pullRequests: pulls, repositoryOf: async folder => (asked.push(folder), 'owner/repo') });
  const who = { connection: 'c-claude', isOpen: true, folder: '/srv/harbour' };
  const tell = cards => assert.ok(reports.keep(who, JSON.stringify({
    session: A, name: 'lead', roster: { cards, todos: [] }, ticks: { ticking: [], done: [] }, level: { level: 1, setAt: 0 }, log: null, marks: { kind: 'marks', v: 1, marks: [] },
  })));
  const view = () => viewOf({ ...reports.of(who).sources, usage: { plans: () => [] } }, who.connection, A, {}, false);
  const drawn = () => view().pullRequests.open.map(({ cardTitle, title, repo }) => [cardTitle, title, repo]);
  // The roster that the service keeps for an app's chat of the same id is not this lead's.
  plant(A, [card('not mine', { pr: '1', repo: 'owner/third' })]);
  tell([card('one', { status: 'done', pr: '7' }), card('two', { prs: [{ pr: '7', repo: 'owner/other' }] })]);
  await settled();
  // Nothing is asked of gh before the snapshot is looked at.
  assert.deepEqual([repos(), asked], [[], ['/srv/harbour']]);
  view();
  await settled();
  assert.deepEqual(repos().sort(), ['owner/other', 'owner/repo']);
  assert.deepEqual(drawn(), [['one', 'PR 7', 'Owner/Repo'], ['two', 'The other 7', 'owner/other']]);
  // Merge is offered for the folder's own repository alone, by the name GitHub gives it.
  assert.deepEqual(view().cards.map(({ quickAction: quick }) => quick?.line), ['Merge PR #7 in Owner/Repo.', undefined]);
  tell([card('one', { pr: '7' })]);
  assert.deepEqual([drawn(), asked.length], [[['one', 'PR 7', 'Owner/Repo']], 1]);
});

test("581 C7, C9: a Claude Code lead's reported entries are drawn, and a card that carries one wins", async t => {
  const { pulls } = opened(t, { 'owner/repo': [pull('owner/repo', 7)], 'owner/other': [pull('owner/other', 9)] });
  const reports = openReports({ members: { of: () => [], leftovers: () => [], figures: () => undefined, rejoins: () => [], terminal: () => ({}), isInVoiceRoom: () => false }, pullRequests: pulls, repositoryOf: async () => 'owner/repo' });
  const who = { connection: 'c-claude', isOpen: true, folder: '/srv/harbour' };
  const state = { session: A, name: 'lead', roster: { cards: [card('one', { pr: '7', repo: 'owner/repo' })], todos: [] }, prs: [{ repo: 'Owner/Repo', pr: '7' }, { repo: 'owner/other', pr: '9' }], ticks: { ticking: [], done: [] }, level: { level: 1, setAt: 0 }, log: null, marks: { kind: 'marks', v: 1, marks: [] } };
  assert.ok(reports.keep(who, JSON.stringify(state)));
  const view = () => viewOf({ ...reports.of(who).sources, usage: { plans: () => [] } }, who.connection, A, {}, false);
  view();
  await settled();
  assert.deepEqual(view().pullRequests.open.map(({ cardTitle, number, repo }) => [cardTitle, number, repo]), [['one', '7', 'owner/repo'], ['', '9', 'owner/other']]);
});

test("GRIM-443, GRIM-509 C5: a Claude Code lead's card takes its member's repository, and one with no member has none until the folder's is known", async t => {
  const own = [{ id: 'a'.repeat(32), name: 'one', harness: 'stand-in', repository: 'owner/other', state: 'working', stateAt: 0, heartbeat: 1_800_000_000_000 }];
  const { pulls, repos } = opened(t, { 'owner/repo': [pull('owner/repo', 7)], 'owner/other': [pull('owner/other', 7)] }, () => own);
  let tellOrigin;
  const reports = openReports({ members: { of: () => own, leftovers: () => [], figures: () => undefined, rejoins: () => [], terminal: () => ({}), isInVoiceRoom: () => false }, pullRequests: pulls, repositoryOf: () => new Promise(done => (tellOrigin = done)) });
  const who = { connection: 'c-claude', isOpen: true, folder: '/srv/harbour' };
  const state = { session: A, name: 'lead', roster: { cards: [card('one', { pr: '7' }), card('two', { pr: '8' })], todos: [] }, ticks: { ticking: [], done: [] }, level: { level: 1, setAt: 0 }, log: null, marks: { kind: 'marks', v: 1, marks: [] } };
  assert.ok(reports.keep(who, JSON.stringify(state)));
  const drawn = () => viewOf({ ...reports.of(who).sources, usage: { plans: () => [] } }, who.connection, A, {}, false).pullRequests.open.map(({ cardTitle, repo }) => [cardTitle, repo]);
  assert.deepEqual(drawn(), [['one', 'owner/other'], ['two', undefined]]);
  await settled();
  assert.deepEqual(repos(), ['owner/other']);
  // An ask for the snapshot waits for this.
  const known = reports.settled(who);
  tellOrigin('owner/repo');
  await known;
  assert.deepEqual(drawn(), [['one', 'owner/other'], ['two', 'owner/repo']]);
  await settled();
  assert.deepEqual([...new Set(repos())].sort(), ['owner/other', 'owner/repo']);
});

// GRIM-646: what the pane finds in the snapshot for a card that names no repository, whose member works in another one.
for (const [elsewhere, age] of [['owner/other', 0], ['gitlab.com/g/a', 0], ['owner/other', 48 * 60 * MINUTE]]) {
  for (const order of [['near', 'far'], ['far', 'near']]) {
    test(`GRIM-646: a card whose member worked in ${elsewhere}, and ended ${age / MINUTE} minutes ago, never takes the lead's pull request of its number: ${order.join(', ')}`, async t => {
      const own = [record({ name: 'near' }), record({ id: '2'.repeat(32), name: 'far', repository: elsewhere, state: 'done', stateAt: 1_800_000_000_000 - age })];
      const { pulls } = opened(t, { 'owner/repo': [pull('owner/repo', 7), pull('owner/repo', 8)], 'owner/other': [] }, () => own);
      const reports = openReports({ members: { of: () => own, leftovers: () => [], figures: () => undefined, rejoins: () => [], terminal: () => ({}), isInVoiceRoom: () => false }, pullRequests: pulls, repositoryOf: async () => 'owner/repo' });
      const who = { connection: 'c-claude', isOpen: true, folder: '/srv/harbour' };
      const given = { near: card('near', { prs: [{ pr: '8' }, { pr: '7' }] }), far: card('far', { pr: '7', status: 'done' }) };
      const cards = order.map(title => given[title]);
      assert.ok(reports.keep(who, JSON.stringify({ session: A, name: 'lead', roster: { cards, todos: [] }, ticks: { ticking: [], done: [] }, level: { level: 1, setAt: 0 }, log: null, marks: { kind: 'marks', v: 1, marks: [] } })));
      const look = () => viewOf({ ...reports.of(who).sources, usage: { plans: () => [] } }, who.connection, A, {}, false);
      await settled();
      look();
      await settled();
      const view = look();
      const isFar = row => row.cardTitle === 'far';
      const served = view.pullRequests.open.find(isFar);
      const saidOf = pullsSaidBy(view);
      const drawn = prRowsOf(cards, new Set(), undefined, new Set(), saidOf).open.find(({ detail }) => isFar(detail));
      assert.equal(served.repo, elsewhere);
      assert.deepEqual([drawn.detail.repo, drawn.href], [served.repo, served.url]);
      assert.equal(leadRepoOf(view), 'owner/repo');
      assert.deepEqual(cardPrs(given.near).map((p, k) => saidOf(given.near, p, k).repo), ['owner/repo', 'owner/repo']);
      // Merge would name the lead's own #7.
      assert.equal(view.cards.find(({ title }) => title === 'far').quickAction, undefined);
    });
  }
}

test('claim 10: a fork\'s pull request and another repository\'s are never shown', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' })]);
  plant(B, [card('m2', { pr: '2', repo: 'owner/other' })]);
  const { pulls } = opened(t, { 'owner/repo': [pull('owner/repo', 1, { isCrossRepository: true })], 'owner/other': [pull('someone/else', 2)] });
  const look = () => [pulls.look(APP, A), pulls.look(APP, B)];
  look();
  await settled();
  assert.deepEqual(look().map(({ answers, isDown }) => [answers.named.size, isDown]), [[0, false], [0, true]]);
});

test('claim 10: a run that fails keeps what was known, says so, and is logged once', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' })]);
  plant(B, [card('m1', { pr: '1', repo: 'owner/fine' })]);
  const github = { 'owner/repo': [pull('owner/repo', 1)], 'owner/fine': [pull('owner/fine', 1)] };
  const { pulls } = opened(t, github);
  const look = () => [pulls.look(APP, A), pulls.look(APP, B)];
  assert.deepEqual(look().map(({ isDown }) => isDown), [false, false]);
  await settled();
  const refused = { exitCode: 4, stdout: 'secret', isStdoutTruncated: false };
  for (const broken of [Object.assign(new Error('why'), { code: 'ETXTBSY' }), refused, undefined, { exitCode: 0, stdout: 'secret', isStdoutTruncated: false }]) {
    github['owner/repo'] = broken;
    await pass(t, 60, look);
    const [now, other] = look();
    assert.deepEqual([now.isDown, other.isDown, now.answers.named.get('owner/repo').get(1).title], [true, false, 'PR 1']);
  }
  assert.deepEqual(warnings().map(({ what, message, code }) => [what, message, code]), [['pull-requests', 'why', 'ETXTBSY']]);
  github['owner/repo'] = [pull('owner/repo', 1)];
  await pass(t, 60, look);
  assert.equal(look()[0].isDown, false);
  github['owner/repo'] = refused;
  await pass(t, 60, look);
  assert.deepEqual(warnings().map(({ code }) => code), ['ETXTBSY', 4]);
});

test('claim 10: a conversation\'s members are its own and those it left behind', async () => {
  const folder = checkout(join(work, 'repo'));
  const members = openMembers({ folder: data, settings: DEFAULTS, harnesses: new Map([['stand-in', standIn()]]), changed: () => {} });
  const [gone, app] = [members.caller({ folder }), members.caller({ folder })];
  const start = (who, lead, name) => members.call('start', who, request({ folder, name }), new AbortController().signal, { 'antigravity.google/conversation_id': lead });
  await start(gone, A, 'left');
  await start(gone, B, 'other-left');
  await start(app, A, 'own');
  await start(app, B, 'other');
  const names = () => members.of(app.connection, A).map(({ name }) => name).sort();
  assert.deepEqual(names(), ['own']);
  members.left(gone);
  assert.deepEqual(names(), ['left', 'own']);
  await members.close();
});

// --- how gh runs ---

/** A service whose `gh` runs this script, which lies in the service's folder and is found only from there. */
async function serving(t, script) {
  withEnv(t, { PATH: bin });
  writeFileSync(join(data, 'pr'), script);
  const address = process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-brigade-pulls-${process.pid}-${count}` : join(data, 's');
  const service = await startService({ place: { folder: data, address }, version: '1.0.0', settings: DEFAULTS });
  open.push(service);
  return service;
}

const waitFor = isSo => wait(isSo, 'condition holds');

// GRIM-204: an agent identity's gh folder in the session's environment is left out too, so gh reads the owner's own.
test('claim 10: gh runs in the service\'s folder, for one named repository on github.com, without the session\'s variables', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' })]);
  const unwanted = { GH_HOST: 'ghe.example.com', GH_CONFIG_DIR: 'agent-gh-folder', GH_FORCE_TTY: '80', CLICOLOR_FORCE: '1', CLAUDE_CODE_SESSION_ID: 'x', GRIMOIRE_BRIGADE_MEMBER: 'x' };
  withEnv(t, { ...unwanted, GH_REPO: 'someone/else' });
  const rows = JSON.stringify([pull('owner/repo', 1)]);
  const { pullRequests } = await serving(t, `require('node:fs').writeFileSync('got', JSON.stringify({ env: process.env, args: process.argv.slice(2) })); console.log(${JSON.stringify(rows)})`);
  pullRequests.look(APP, A);
  await waitFor(() => pullRequests.look(APP, A).answers.named.size === 1);
  const { env, args } = JSON.parse(readFileSync(join(data, 'got'), 'utf8'));
  assert.equal(env.GH_REPO, 'github.com/owner/repo');
  for (const name of Object.keys(unwanted)) assert.equal(env[name], undefined, name);
  assert.deepEqual(args, GH_ARGV.slice(2));
});

test('claim 10: once it is closed, no run starts', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' }), card('m2', { pr: '1', repo: 'owner/second' })]);
  const { pulls, asked } = opened(t, {});
  pulls.look(APP, A);
  pulls.close();
  await settled();
  pulls.look(APP, A);
  await pass(t, 120);
  assert.equal(asked.length, 1);
});

test('claim 10: a gh under way ends with the service, and that is no failure', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' })]);
  const service = await serving(t, "require('node:fs').appendFileSync('pids', process.pid + ' '); setInterval(() => {}, 1000)");
  const { execFile } = childProcess;
  t.mock.method(childProcess, 'execFile', (file, args, options, done) => execFile(file, args, { ...options, timeout: 10 * HANG_MS }, done));
  syncBuiltinESMExports();
  t.after(() => (childProcess.execFile.mock.restore(), syncBuiltinESMExports()));
  service.pullRequests.look(APP, A);
  const pids = () => (existsSync(join(data, 'pids')) ? readFileSync(join(data, 'pids'), 'utf8').split(' ').filter(Boolean).map(Number) : []);
  const isRunning = () => {
    try {
      return process.kill(pids()[0], 0);
    } catch {
      return false;
    }
  };
  await waitFor(() => pids().length === 1);
  t.after(() => isRunning() && process.kill(pids()[0], 'SIGKILL'));
  assert.ok(isRunning());
  await service.close();
  // Its own limit here is far past the wait's, so nothing but the close ends it in time.
  await waitFor(() => !isRunning());
  assert.deepEqual(warnings(), []);
});

test('GRIM-320: keep(conn, lead, repo) respects MAX_RUNS = 6 per minute and wakes cleanly on drop and close', async t => {
  const cards = Array.from({ length: 7 }, (_, i) => card(`m${i + 1}`, { pr: '1', repo: `owner/r${i + 1}` }));
  plant(A, cards);
  const github = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`owner/r${i + 1}`, [pull(`owner/r${i + 1}`, 1)]]));
  const { pulls, repos } = opened(t, github);

  for (let i = 1; i <= 6; i++) await pulls.keep(APP, A, `owner/r${i}`);
  assert.equal(repos().length, 6);

  // 7th targeted keep waits for the 60s window and cancels cleanly without calling gh when dropped.
  const waitingDrop = pulls.keep(APP, A, 'owner/r7');
  await pass(t, 30);
  assert.equal(repos().length, 6);
  pulls.drop(APP, A);
  await waitingDrop;
  assert.equal(repos().length, 6);

  // Re-attach and wait out the remaining window -> r7 runs once the 6-run minute clears, then saturate 6 fresh slots so close wakes a waiting keep.
  const waitingWindow = pulls.keep(APP, A, 'owner/r7');
  await pass(t, 31);
  await waitingWindow;
  assert.equal(repos().length, 7);
  assert.equal(repos().at(-1), 'owner/r7');

  for (let i = 1; i <= 5; i++) await pulls.keep(APP, A, `owner/r${i}`);
  assert.equal(repos().length, 12);

  const waitingClose = pulls.keep(APP, A, 'owner/r6');
  pulls.close();
  await waitingClose;
  assert.equal(repos().length, 12);
});
