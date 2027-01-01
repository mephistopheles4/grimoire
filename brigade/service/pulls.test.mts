// The service's one reader of pull requests (docs/spec/brigade-panel/03-modules.md): when it runs `gh`, what it
// asks, and what each lead is told. Most tests give it a GitHub of their own (./fake-github.mts), and a clock.

import { after, afterEach, beforeEach, test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { quickAction } from '../quick.ts';
import type { Card } from '../types';
import { cardPrs, leadRepoOf, prRows, prUrl, pullsSaidBy } from '../view.ts';
import { fakeGithub, pull } from './fake-github.mts';
import type { Broken, Check, Github, Pull } from './fake-github.mts';
import type { DispatchRecord } from './files.ts';
import { openLeads } from './leads.ts';
import { openMembers } from './members.ts';
import type { Adapter } from './members.ts';
import { DEFAULTS } from './names.ts';
import { viewOf } from './panel-view.ts';
import { readPulls } from './pulls-query.ts';
import { openPullRequests } from './pulls.ts';
import type { Reading } from './pulls.ts';
import { run } from './processes.ts';
import { openReports } from './reports.ts';
import { startService } from './service.ts';
import { checkout, endNoted, request, standIn } from './stand-in.mts';
import { HANG_MS, until as wait } from './wait.mts';

const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const B = '0a1b2c3d-0000-4000-8000-00000000000b';
const C = '0a1b2c3d-0000-4000-8000-00000000000c';
const APP = 'c-app';
const MINUTE = 60000;
const PROGRAM = process.platform === 'win32' ? 'gh.exe' : 'gh';
const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbp-')));
const bin = join(work, 'bin');
const open: { close(): unknown }[] = [];
let data: string;
let count = 0;

// The program a test finds as `gh` is Node itself. `gh api` then runs the script `api` of its working folder.
function plantGh(folder: string) {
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

// A service holds its pages, some 3 MB, until it is closed, and the hook `after` runs once every file of this process is done.
afterEach(() => Promise.all(open.splice(0).map(each => each.close())));

after(() => {
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const OWN_ENV = { ...process.env };
/** Gives the service other variables for one test. The other files' tests run in this process too. */
function withEnv(t: TestContext, changes: Record<string, string>) {
  // As the file found it: a test that changes a name twice has it restored in the order of the changes.
  const before = Object.keys(changes).map(name => [name, OWN_ENV[name]] as const);
  Object.assign(process.env, changes);
  t.after(() => {
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

/** Takes out the tokens that this machine may have. */
function withoutTokens(t: TestContext) {
  for (const name of ['GH_TOKEN', 'GITHUB_TOKEN']) {
    withEnv(t, { [name]: '' });
    delete process.env[name];
  }
}

const card = (title: string, fields: Partial<Card> = {}): Card => ({ title, work: 'GRIM-1', settings: 'opus', status: 'working', ...fields });
const record = (fields: Partial<DispatchRecord> = {}) => ({ id: '1'.repeat(32), name: 'm1', harness: 'codex', repository: 'owner/repo', issue: '', state: 'working', stateAt: Date.now(), heartbeat: Date.now(), ...fields }) as DispatchRecord;
const warnings = () => (existsSync(join(data, 'service.log')) ? readFileSync(join(data, 'service.log'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : []);

/** Puts a lead's roster there, and what its `meta.json` says of its repository. */
function plant(lead: string, cards: Card[], meta?: object) {
  const folder = join(data, 'leads', lead);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'roster.json'), JSON.stringify({ cards, todos: [] }));
  if (meta) writeFileSync(join(folder, 'meta.json'), JSON.stringify({ id: lead, createdAt: 1, updatedAt: 1, ...meta }));
}

/** The pull requests of a service whose `gh` answers as `github` would. `ran` is called after each run, with how many there were. */
function opened(t: TestContext, github: Github, of: (connection: string, lead: string) => DispatchRecord[] = () => [], ran: (count: number) => void = () => {}) {
  withoutTokens(t);
  withEnv(t, { PATH: bin });
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  const { runs, asked, repos } = fakeGithub(github);
  const pulls = openPullRequests({
    folder: data, leads: openLeads({ folder: data, prune: () => {} }), members: { of },
    runs: async (argv, options) => {
      const given = await runs(argv, options);
      ran(asked.length);
      return given;
    },
  });
  open.push(pulls);
  const readings: Reading[] = [];
  pulls.onRead(reading => readings.push(reading));
  /** When each run started, in minutes after the first. */
  const minutes = () => asked.map(({ at }) => (at - (asked[0]?.at ?? 0)) / MINUTE);
  return { pulls, asked, repos, readings, minutes };
}

const settled = async () => {
  for (let i = 0; i < 30; i++) await new Promise(done => setImmediate(done));
};

/** Lets time pass a second at a time, with a look each second when `look` is given. */
async function pass(t: TestContext, seconds: number, look: () => unknown = () => {}) {
  for (let i = 0; i < seconds; i++) {
    t.mock.timers.tick(1000);
    look();
    await settled();
  }
}

// --- when gh runs ---

test('claim 10: nothing runs before a panel looks, and a repository is asked once a minute while one does', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' }), card('m2', { pr: '2', repo: 'Owner/Repo' }), card('m3')]);
  const { pulls, asked, minutes } = opened(t, { 'owner/repo': [pull('owner/repo', 1), pull('owner/repo', 2)] });
  await pass(t, 120);
  assert.equal(asked.length, 0);
  await pass(t, 181, () => pulls.look(APP, A));
  assert.deepEqual(minutes(), [0, 1, 2, 3]);
});

// Holds brigade-service C62.
test('C62: one run a minute reads every repository, however many leads and connections look, and however often', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' }), card('m2', { pr: '2', repo: 'owner/repo' })]);
  plant(B, [card('m1', { pr: '1', repo: 'owner/repo' }), card('m3', { pr: '4', repo: 'owner/other' }), card('m4', { pr: '5', repo: 'else/third' })]);
  const { pulls, asked, minutes } = opened(t, { 'owner/repo': [pull('owner/repo', 1), pull('owner/repo', 2)], 'owner/other': [pull('owner/other', 4)], 'else/third': [pull('else/third', 5)] });
  // Both leads look in one turn, so the first pass, which starts with the first look, is let go by.
  pulls.look(APP, A);
  pulls.look(APP, B);
  await pass(t, 59, () => (pulls.look(APP, A), pulls.look(APP, B)));
  const before = asked.length;
  await pass(t, 181, () => {
    for (const connection of [APP, 'c-9']) for (const lead of [A, B]) for (let i = 0; i < 2; i++) pulls.look(connection, lead);
  });
  assert.deepEqual(minutes().slice(before), [1, 2, 3, 4]);
  for (const { pulls: read } of asked.slice(before)) assert.deepEqual([...read].sort(), ['else/third#5', 'owner/other#4', 'owner/repo#1', 'owner/repo#2']);
});

test('claim 10: the polls go on for 2 minutes after the last look, and start again with the next', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' })]);
  const { pulls, asked, minutes } = opened(t, { 'owner/repo': [pull('owner/repo', 1)] });
  pulls.look(APP, A);
  await pass(t, 1);
  pulls.look(APP, A);
  await pass(t, 600);
  assert.deepEqual(minutes(), [0, 1, 2]);
  pulls.look(APP, A);
  await pass(t, 600);
  assert.equal(asked.length, 5);
});

// Holds brigade-service C62.
test('GRIM-455: a pull request nobody has read is read within 10 seconds, alone, and the full pass keeps its minute', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' })]);
  const { pulls, asked, minutes } = opened(t, { 'owner/repo': [pull('owner/repo', 1), pull('owner/repo', 2)], 'owner/other': [pull('owner/other', 3)] });
  const look = () => pulls.look(APP, A);
  await pass(t, 5, look);
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' }), card('m2', { pr: '2', repo: 'owner/repo' }), card('m3', { pr: '3', repo: 'owner/other' })]);
  await pass(t, 56, look);
  assert.deepEqual(minutes(), [0, 1 / 6, 1]);
  assert.deepEqual(asked.map(({ pulls: read }) => read), [['owner/repo#1'], ['owner/other#3', 'owner/repo#2'], ['owner/repo#1', 'owner/repo#2', 'owner/other#3']]);
});

test('GRIM-455: a lead that comes back after its rows were dropped has them within 10 seconds', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' })]);
  plant(B, [card('m2', { pr: '2', repo: 'owner/repo' })]);
  const { pulls } = opened(t, { 'owner/repo': [pull('owner/repo', 1), pull('owner/repo', 2)] });
  await pass(t, 61, () => (pulls.look(APP, A), pulls.look(APP, B)));
  await pass(t, 185, () => pulls.look(APP, A));
  pulls.look(APP, B);
  await pass(t, 10, () => pulls.look(APP, A));
  assert.equal(pulls.look(APP, B).answers.named?.get('owner/repo')?.size, 1);
});

// Holds brigade-service C62.
test('GRIM-455: at most 6 passes start in a minute, however often the rosters change', async t => {
  const { pulls, asked } = opened(t, { 'owner/repo': [] });
  let next = 1;
  await pass(t, 240, () => {
    plant(A, [card('m1', { pr: String(next++), repo: 'owner/repo' })]);
    pulls.look(APP, A);
  });
  assert.ok(asked.length > 6);
  for (const { at } of asked) assert.ok(asked.filter(other => other.at >= at && other.at < at + MINUTE).length <= 6);
});

test('GRIM-455: more than 50 pull requests take a second run in the same pass, and the notes get them all', async t => {
  const numbers = Array.from({ length: 60 }, (_, i) => i + 1);
  const long = `owner/${'r'.repeat(90)}`;
  plant(A, numbers.slice(0, 50).map(number => card(`a${number}`, { pr: String(number), repo: long })));
  plant(B, numbers.slice(50).map(number => card(`b${number}`, { pr: String(number), repo: long })));
  const { pulls, asked, readings } = opened(t, { [long]: numbers.map(number => pull(long, number)) });
  await pass(t, 62, () => (pulls.keep(APP, A), pulls.keep(APP, B)));
  const last = asked.slice(-2);
  assert.equal(last[0]?.at, last[1]?.at);
  assert.deepEqual(last.map(({ pulls: read }) => read.length), [50, 10]);
  const { prs, unread } = readings.at(-1)?.get(long) ?? {};
  assert.deepEqual([prs?.map(({ number }) => number), unread?.size], [numbers, 0]);
  assert.deepEqual([A, B].map(lead => pulls.look(APP, lead).answers.named?.get(long)?.size), [50, 10]);
});

// Holds brigade-service C62.
test('GRIM-455: a pass takes at most 20 runs and a small one 2, and slow repositories don\'t keep the others from their turn', async t => {
  const slow = Array.from({ length: 40 }, (_, i) => `slow/r${i}`);
  const { pulls, asked } = opened(t, { ...Object.fromEntries(slow.map(repo => [repo, { broken: 'late' as const }])), 'owner/fine': [pull('owner/fine', 1)] });
  plant(A, slow.map(repo => card(repo, { pr: '1', repo })));
  plant(B, [card('m1', { pr: '1', repo: 'owner/fine' })]);
  pulls.look(APP, A);
  await settled();
  await pass(t, 239, () => (pulls.look(APP, A), pulls.look(APP, B)));
  const runs = new Map<number, number>();
  for (const { at } of asked) runs.set(at, (runs.get(at) ?? 0) + 1);
  const [first, ...later] = [...runs.values()];
  assert.equal(first, 20);
  assert.ok(later.every(count => count <= 20) && later.filter(count => count > 2).length <= 3, String(later));
  assert.equal(pulls.look(APP, B).answers.named?.get('owner/fine')?.size, 1);
  assert.ok(warnings().some(({ message }) => /more runs than a pass may take/.test(message)), JSON.stringify(warnings()));
});

/** Passes over these repositories, each with one pull request. Each says how many runs it took and whom it read. */
function passesOver(github: Github) {
  const { runs } = fakeGithub(github);
  const apart = new Set<string>();
  return async () => {
    let count = 0;
    const read = await readPulls(Object.keys(github).map(repo => ({ repo, numbers: [1], watched: new Set<number>() })), async question => {
      if (count === 20) return { isSpent: true };
      count++;
      const ran = await runs(['gh', 'api', 'graphql', '--hostname', 'github.com', '--input', '-'], { input: JSON.stringify(question), timeoutMs: 1 });
      // One that hangs ends after all the others.
      if (!ran) await settled();
      return { ran };
    }, apart);
    return { count, read: [...read].filter(([, { rows }]) => rows).map(([repo]) => repo) };
  };
}
const many = (count: number): Github => Object.fromEntries(Array.from({ length: count }, (_, i) => [`owner/r${i}`, [pull(`owner/r${i}`, 1)]]));

test('GRIM-455: one that hangs is asked apart though the others used the last run first, and joins them once it answers', async () => {
  const github = many(25);
  const next = passesOver(github);
  github['owner/r2'] = { broken: 'late' };
  assert.equal((await next()).count, 20);
  const { count, read } = await next();
  assert.deepEqual([count, read.length, read.includes('owner/r2')], [2, 24, false]);
  github['owner/r2'] = [pull('owner/r2', 1)];
  assert.deepEqual([(await next()).read.length, (await next()).count], [25, 1]);
});

test('GRIM-455: after an outage in which one repository answered, the next pass reads them all', async () => {
  const github = many(19);
  const next = passesOver(github);
  for (let i = 1; i < 19; i++) github[`owner/r${i}`] = { broken: 'late' };
  assert.deepEqual((await next()).read, ['owner/r0']);
  Object.assign(github, many(19));
  assert.deepEqual([(await next()).read.length, (await next()).count], [19, 1]);
});

// Holds brigade-panel C163.
test('GRIM-287: a card on another host is named, and never brings that host or the pinned repository to gh', async t => {
  const far = 'gitlab.com/group/sub/app';
  plant(A, [
    card('far', { pr: '1', repo: far }), card('lists', { repo: far, prs: [{ pr: '1' }, { pr: '2', repo: 'ghe.example/o/r' }] }),
    card('member', { pr: '4', bgId: BG }), card('near', { pr: '3', repo: 'owner/other' }),
  ], { pinnedRepo: 'owner/repo' });
  const github = { 'owner/other': [pull('owner/other', 3)], 'owner/repo': [pull('owner/repo', 1), pull('owner/repo', 4)] };
  const { pulls, asked, repos } = opened(t, github, () => [record({ name: 'member', repository: 'gitlab.com/group/member' })]);
  await pass(t, 125, () => pulls.look(APP, A));
  assert.deepEqual([...new Set(repos().flat())], ['owner/other']);
  for (const { argv, options } of asked) assert.doesNotMatch(JSON.stringify([argv, options.env]), /gitlab|ghe\.example/);
  const { cards, answers } = pulls.look(APP, A);
  const { open: rows } = prRows(cards, answers.base, Date.now(), answers.named, answers.pinned);
  assert.deepEqual(rows.map(r => [r.c.title, r.number, r.detail.repo, r.href]), [
    ['far', '1', far, undefined], ['lists', '1', far, undefined], ['lists', '2', 'ghe.example/o/r', undefined], ['member', '4', 'gitlab.com/group/member', undefined], ['near', '3', 'owner/other', 'https://github.com/owner/other/pull/3'],
  ]);
});

test('claim 10: a repository is left alone once each of its pull requests has ended', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' }), card('m2', { pr: '2', repo: 'owner/repo' }), card('m3', { pr: '1', repo: 'owner/other' })]);
  const github: Github = { 'owner/repo': [pull('owner/repo', 1, { state: 'MERGED' }), pull('owner/repo', 2)], 'owner/other': [pull('owner/other', 1, { state: 'CLOSED' })] };
  const { pulls, repos } = opened(t, github);
  await pass(t, 62, () => pulls.look(APP, A));
  assert.deepEqual(repos(), [['owner/repo', 'owner/other'], ['owner/repo']]);
  // One that GitHub shows no more keeps what was last known of it.
  github['owner/repo'] = [pull('owner/repo', 2, { state: 'CLOSED' })];
  await pass(t, 300, () => pulls.look(APP, A));
  assert.equal(repos().length, 3);
  assert.equal(pulls.look(APP, A).answers.named?.get('owner/repo')?.get(1)?.state, 'merged');
});

test('claim 10: one that GitHub does not show has ended when its card says so, once gh has answered', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo', prState: 'merged' }), card('m2', { pr: '2', repo: 'owner/repo', prState: 'closed' })]);
  const github: Github = {};
  const { pulls, asked } = opened(t, github);
  await pass(t, 62, () => pulls.look(APP, A));
  assert.equal(asked.length, 2);
  github['owner/repo'] = [];
  await pass(t, 300, () => pulls.look(APP, A));
  assert.equal(asked.length, 3);
  // One whose card says nothing is asked about, and what GitHub says outranks the card.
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

// --- what each lead is told ---

test('claim 10: a card with no repository takes the lead\'s pinned one, and Merge names it as GitHub does', async t => {
  plant(A, [card('m1', { pr: '1', status: 'done' }), card('m2', { pr: '7', repo: 'owner/other', status: 'done' })], { pinnedRepo: 'owner/repo' });
  const { pulls, repos } = opened(t, { 'owner/repo': [pull('Owner/Repo', 1), pull('Owner/Repo', 2)], 'owner/other': [pull('owner/other', 7)] });
  assert.equal(pulls.look(APP, A).answers.pinned, 'owner/repo');
  await settled();
  assert.deepEqual(repos(), [['owner/repo', 'owner/other']]);
  const { answers, cards } = pulls.look(APP, A);
  assert.equal(answers.pinned, 'Owner/Repo');
  assert.deepEqual([[...answers.base.keys()], [...(answers.named?.keys() ?? [])], [...(answers.named?.get('owner/other')?.keys() ?? [])]], [[1], ['owner/other'], [7]]);
  assert.equal(quickAction(cards[0]!, answers)?.line, 'Merge PR #1 in Owner/Repo.');
  assert.equal(quickAction(cards[1]!, answers), undefined);
});

test('claim 10, GRIM-509 C4: with nothing pinned a card takes the repository of its member, for its row and not for Merge', async t => {
  const cards = [card('m1', { pr: '1', status: 'done' }), card('m2', { pr: '2', status: 'done' })];
  plant(A, cards);
  const seen: string[][] = [];
  const { pulls, repos } = opened(t, { 'owner/repo': [pull('owner/repo', 1), pull('owner/repo', 2)] }, (...of) => (seen.push(of), [record()]));
  pulls.look(APP, A);
  await settled();
  const now = pulls.look(APP, A);
  assert.deepEqual(seen[0], [APP, A]);
  assert.deepEqual(repos(), [['owner/repo']]);
  assert.equal(prRows(now.cards, now.answers.base, Date.now(), now.answers.named).open[0]?.href, 'https://github.com/owner/repo/pull/1');
  assert.deepEqual([now.answers.pinned, now.answers.base.size, now.cards[1]?.repo], [undefined, 0, undefined]);
  assert.deepEqual([...(now.answers.named?.get('owner/repo')?.keys() ?? [])], [1]);
  assert.equal(quickAction(cards[0]!, now.answers), undefined);
});

/** The reports of leads that keep their rosters themselves, with these members. */
const reportsOf = (pullRequests: ReturnType<typeof openPullRequests>, repositoryOf: (folder: string) => Promise<string>, own: DispatchRecord[] = []) =>
  openReports({ members: { of: () => own, leftovers: () => [], figures: () => undefined, rejoins: () => [], terminal: () => ({}), isInVoiceRoom: () => false }, pullRequests, repositoryOf });
const viewNow = (reports: ReturnType<typeof openReports>, who: Parameters<ReturnType<typeof openReports>['of']>[0]) =>
  viewOf({ ...reports.of(who)!.sources, usage: { plans: () => [] } }, who.connection, A, {}, false);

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
  assert.deepEqual(repos().flat().sort(), ['owner/member', 'owner/pinned']);
  assert.deepEqual(now.cards.map(each => each.repo), ['owner/member', undefined]);
  assert.deepEqual([[...now.answers.base.keys()], [...(now.answers.named?.get('owner/member')?.keys() ?? [])]], [[3], [1]]);
  assert.equal(quickAction(now.cards[1]!, now.answers)?.line, 'Merge PR #3 in owner/pinned.');
  assert.equal(prRows(now.cards, now.answers.base, Date.now(), now.answers.named).open[0]?.href, 'https://github.com/owner/member/pull/1');
});

test('GRIM-509 C2: a repository the card or its pull request names wins over its member\'s', async t => {
  plant(A, [card('x', { pr: '1', bgId: BG, repo: 'owner/c' }), card('y', { bgId: BG, prs: [{ pr: '2', repo: 'owner/c' }] })], { pinnedRepo: 'owner/pinned' });
  const { pulls, repos } = opened(t, { 'owner/c': [pull('owner/c', 1), pull('owner/c', 2)] }, () => [record({ repository: 'owner/member' })]);
  pulls.look(APP, A);
  await settled();
  assert.deepEqual(repos(), [['owner/c']]);
  assert.deepEqual([...(pulls.look(APP, A).answers.named?.get('owner/c')?.keys() ?? [])], [1, 2]);
});

test('GRIM-509 C3: a card with no member record, or a Desktop card, still takes the pinned repository', async t => {
  plant(A, [card('x', { pr: '1', bgId: 'f'.repeat(32) }), card('m1', { pr: '2', desktopId: 'd1' })], { pinnedRepo: 'owner/pinned' });
  const { pulls, repos } = opened(t, { 'owner/pinned': [pull('owner/pinned', 1), pull('owner/pinned', 2)] }, () => [record({ repository: 'owner/member' })]);
  pulls.look(APP, A);
  await settled();
  const now = pulls.look(APP, A);
  assert.deepEqual(repos(), [['owner/pinned']]);
  assert.deepEqual([now.cards.map(each => each.repo), [...now.answers.base.keys()]], [[undefined, undefined], [1, 2]]);
});

test('claim 10: a lead is told of the pull requests on its own roster alone', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' })]);
  plant(B, [card('m1', { pr: '2', repo: 'owner/repo' }), card('m2', { pr: '3', repo: 'owner/secret' })]);
  const { pulls } = opened(t, { 'owner/repo': [pull('owner/repo', 1), pull('owner/repo', 2)], 'owner/secret': [pull('owner/secret', 3)] });
  await pass(t, 11, () => (pulls.look(APP, A), pulls.look(APP, B)));
  const { answers } = pulls.look(APP, A);
  assert.deepEqual([...(answers.named ?? [])].map(([repo, rows]) => [repo, [...rows.keys()]]), [['owner/repo', [1]]]);
  assert.equal(answers.base.size, 0);
  assert.equal(pulls.look(APP, B).answers.named?.size, 2);
});

// Holds brigade-service C62.
test("GRIM-443: a Claude Code lead's pull requests are those of its reported cards, and a card that names no repository means the origin of the lead's folder", async t => {
  const { pulls, repos } = opened(t, { 'owner/repo': [pull('Owner/Repo', 7)], 'owner/other': [pull('owner/other', 7, { title: 'The other 7' })] });
  const asked: string[] = [];
  const reports = reportsOf(pulls, async folder => (asked.push(folder), 'owner/repo'));
  const who = { connection: 'c-claude', isOpen: true, isStranger: false, folder: '/srv/harbour' };
  const tell = (cards: Card[]) => assert.ok(reports.keep(who, JSON.stringify({
    session: A, name: 'lead', roster: { cards, todos: [] }, ticks: { ticking: [], done: [] }, level: { level: 1, setAt: 0 }, log: null, marks: { kind: 'marks', v: 1, marks: [] },
  })));
  const view = () => viewNow(reports, who);
  const drawn = () => view().pullRequests.open.map(({ cardTitle, title, repo }) => [cardTitle, title, repo]);
  // The roster that the service keeps for an app's chat of the same id is not this lead's.
  plant(A, [card('not mine', { pr: '1', repo: 'owner/third' })]);
  tell([card('one', { status: 'done', pr: '7' }), card('two', { prs: [{ pr: '7', repo: 'owner/other' }] })]);
  await settled();
  // Nothing is asked of gh before the snapshot is looked at.
  assert.deepEqual([repos(), asked], [[], ['/srv/harbour']]);
  view();
  await settled();
  assert.deepEqual(repos().flat().sort(), ['owner/other', 'owner/repo']);
  assert.deepEqual(drawn(), [['one', 'PR 7', 'Owner/Repo'], ['two', 'The other 7', 'owner/other']]);
  // Merge is offered for the folder's own repository alone, by the name GitHub gives it.
  assert.deepEqual(view().cards.map(({ quickAction: quick }) => quick?.line), ['Merge PR #7 in Owner/Repo.', undefined]);
  tell([card('one', { pr: '7' })]);
  assert.deepEqual([drawn(), asked.length], [[['one', 'PR 7', 'Owner/Repo']], 1]);
});

test("581 C7, C9: a Claude Code lead's reported entries are drawn, and a card that carries one wins", async t => {
  const { pulls } = opened(t, { 'owner/repo': [pull('owner/repo', 7)], 'owner/other': [pull('owner/other', 9)] });
  const reports = reportsOf(pulls, async () => 'owner/repo');
  const who = { connection: 'c-claude', isOpen: true, isStranger: false, folder: '/srv/harbour' };
  const state = { session: A, name: 'lead', roster: { cards: [card('one', { pr: '7', repo: 'owner/repo' })], todos: [] }, prs: [{ repo: 'Owner/Repo', pr: '7' }, { repo: 'owner/other', pr: '9' }], ticks: { ticking: [], done: [] }, level: { level: 1, setAt: 0 }, log: null, marks: { kind: 'marks', v: 1, marks: [] } };
  assert.ok(reports.keep(who, JSON.stringify(state)));
  const view = () => viewNow(reports, who);
  view();
  await settled();
  assert.deepEqual(view().pullRequests.open.map(({ cardTitle, number, repo }) => [cardTitle, number, repo]), [['one', '7', 'owner/repo'], ['', '9', 'owner/other']]);
});

// Holds brigade-service C81.
test("GRIM-443, GRIM-509 C5: a Claude Code lead's card takes its member's repository, and one with no member has none until the folder's is known", async t => {
  const own = [record({ id: 'a'.repeat(32), name: 'one', repository: 'owner/other', stateAt: 0, heartbeat: 1_800_000_000_000 })];
  const { pulls, repos } = opened(t, { 'owner/repo': [pull('owner/repo', 7)], 'owner/other': [pull('owner/other', 7)] }, () => own);
  const origin = Promise.withResolvers<string>();
  const reports = reportsOf(pulls, () => origin.promise, own);
  const who = { connection: 'c-claude', isOpen: true, isStranger: false, folder: '/srv/harbour' };
  const state = { session: A, name: 'lead', roster: { cards: [card('one', { pr: '7' }), card('two', { pr: '8' })], todos: [] }, ticks: { ticking: [], done: [] }, level: { level: 1, setAt: 0 }, log: null, marks: { kind: 'marks', v: 1, marks: [] } };
  assert.ok(reports.keep(who, JSON.stringify(state)));
  const drawn = () => viewNow(reports, who).pullRequests.open.map(({ cardTitle, repo }) => [cardTitle, repo]);
  assert.deepEqual(drawn(), [['one', 'owner/other'], ['two', undefined]]);
  await settled();
  assert.deepEqual(repos(), [['owner/other']]);
  // An ask for the snapshot waits for this.
  const known = reports.settled(who);
  origin.resolve('owner/repo');
  await known;
  assert.deepEqual(drawn(), [['one', 'owner/other'], ['two', 'owner/repo']]);
  await pass(t, 10, drawn);
  assert.deepEqual([...new Set(repos().flat())].sort(), ['owner/other', 'owner/repo']);
});

// GRIM-646: what the pane finds in the snapshot for a card that names no repository, whose member works in another one.
for (const [elsewhere, age] of [['owner/other', 48 * 60 * MINUTE], ['gitlab.com/g/a', 0]] as const) {
  // Holds brigade-panel C164.
  test(`GRIM-646: a card whose member worked in ${elsewhere}, and ended ${age / MINUTE} minutes ago, never takes the lead's pull request of its number`, async t => {
    const own = [record({ name: 'near' }), record({ id: '2'.repeat(32), name: 'far', repository: elsewhere, state: 'done', stateAt: 1_800_000_000_000 - age })];
    const { pulls } = opened(t, { 'owner/repo': [pull('owner/repo', 7), pull('owner/repo', 8)], 'owner/other': [] }, () => own);
    const reports = reportsOf(pulls, async () => 'owner/repo', own);
    const who = { connection: 'c-claude', isOpen: true, isStranger: false, folder: '/srv/harbour' };
    const given = { near: card('near', { prs: [{ pr: '8' }, { pr: '7' }] }), far: card('far', { pr: '7', status: 'done' }) };
    const cards = [given.far, given.near];
    assert.ok(reports.keep(who, JSON.stringify({ session: A, name: 'lead', roster: { cards, todos: [] }, ticks: { ticking: [], done: [] }, level: { level: 1, setAt: 0 }, log: null, marks: { kind: 'marks', v: 1, marks: [] } })));
    const look = () => viewNow(reports, who);
    await settled();
    look();
    await settled();
    const view = look();
    const isFar = (row: { cardTitle: string }) => row.cardTitle === 'far';
    const served = view.pullRequests.open.find(isFar);
    const saidOf = pullsSaidBy(view);
    const said = cardPrs(given.far).map((p, k) => saidOf(given.far, p, k));
    // The page links to the member's repository or, on another host, to nothing.
    assert.deepEqual([served?.repo, served?.url], [elsewhere, prUrl(elsewhere, '7')]);
    assert.deepEqual(said.map(one => one?.repo), [elsewhere]);
    assert.equal(leadRepoOf(view), 'owner/repo');
    assert.deepEqual(cardPrs(given.near).map((p, k) => saidOf(given.near, p, k)?.repo), ['owner/repo', 'owner/repo']);
    // Merge would name the lead's own #7.
    assert.equal(view.cards.find(({ title }) => title === 'far')?.quickAction, undefined);
  });
}

test('claim 10: a fork\'s pull request and another repository\'s are never shown', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' })]);
  plant(B, [card('m2', { pr: '2', repo: 'owner/other' })]);
  const { pulls } = opened(t, { 'owner/repo': [pull('owner/repo', 1, { isCrossRepository: true })], 'owner/other': [pull('someone/else', 2)] });
  const look = () => [pulls.look(APP, A), pulls.look(APP, B)];
  await pass(t, 11, look);
  assert.deepEqual(look().map(({ answers, isDown }) => [answers.named?.size, isDown]), [[0, false], [0, true]]);
});

test('GRIM-455: a row has what the panel draws, and no login, branch name or review text', async t => {
  plant(A, [card('m1', { pr: '2', repo: 'owner/repo' })]);
  const reviews = [{ id: 'r1', state: 'CHANGES_REQUESTED', as: 'MEMBER', by: 'alice' }, { id: 'r2', state: 'APPROVED', as: 'OWNER', by: 'carol' }];
  // The one below is on no roster, and is found by its branch.
  const { pulls, asked } = opened(t, { 'owner/repo': [pull('owner/repo', 1, { head: 'lower' }), pull('owner/repo', 2, { base: 'lower', isDraft: true, reviews }), pull('owner/repo', 3, { head: 'lower', isCrossRepository: true })] });
  pulls.look(APP, A);
  await settled();
  assert.deepEqual(asked.map(({ pulls: read }) => read), [['owner/repo#2']]);
  assert.deepEqual([asked[0]?.options.timeoutMs, asked[0]?.options.maxBytes], [15_000, 8 * 1024 * 1024]);
  assert.deepEqual([...(pulls.look(APP, A).answers.named?.get('owner/repo') ?? [])], [
    [2, { number: 2, title: 'PR 2', state: 'draft', additions: 1, deletions: 2, updatedAt: Date.parse('2026-12-01T00:00:00Z'), repo: 'owner/repo', review: 'owner', below: 1 }],
  ]);
});

test('GRIM-455: the one below is found among more than 100 open pull requests', async t => {
  plant(A, [card('m1', { pr: '200', repo: 'owner/repo' })]);
  const others = Array.from({ length: 120 }, (_, i) => pull('owner/repo', i + 10));
  const { pulls, asked } = opened(t, { 'owner/repo': [pull('owner/repo', 1, { head: 'lower' }), pull('owner/repo', 200, { base: 'lower' }), ...others] });
  pulls.look(APP, A);
  await settled();
  assert.deepEqual(asked.map(({ pages }) => pages), [[], ['owner/repo open']]);
  assert.equal(pulls.look(APP, A).answers.named?.get('owner/repo')?.get(200)?.below, 1);
});

/** Two leads with a repository each, both read, and what each is told. */
async function twoRead(t: TestContext) {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' })]);
  plant(B, [card('m1', { pr: '1', repo: 'owner/fine' })]);
  const github: Github = { 'owner/repo': [pull('owner/repo', 1)], 'owner/fine': [pull('owner/fine', 1)] };
  const { pulls, asked } = opened(t, github);
  const look = () => [pulls.look(APP, A), pulls.look(APP, B)] as const;
  await pass(t, 59, look);
  assert.deepEqual(look().map(({ isDown }) => isDown), [false, false]);
  asked.length = 0;
  return { github, asked, look, titles: () => [look()[0].answers.named?.get('owner/repo')?.get(1)?.title, look()[1].answers.named?.get('owner/fine')?.get(1)?.title] };
}

// Holds brigade-service C95.
test('claim 10: a repository that fails keeps what was known, says so alone, and is logged once', async t => {
  const { github, asked, look, titles } = await twoRead(t);
  let runs = 0;
  /** What one more pass gives, with this answer for the one and a fresh one for the other. */
  async function next(given: Github[string]) {
    github['owner/repo'] = given;
    github['owner/fine'] = [pull('owner/fine', 1, { title: 'fine' + asked.length })];
    const before: number = asked.length;
    await pass(t, 60, look);
    runs = asked.length - before;
    assert.equal(titles()[1], 'fine' + before, 'the other one is fresh');
    return look().map(({ isDown }) => isDown);
  }
  // What GitHub leaves out of a heavy query is asked for alone too.
  assert.deepEqual([await next({ fault: 'RESOURCE_LIMITS_EXCEEDED' }), runs], [[true, false], 2]);
  assert.deepEqual(await next([pull('owner/repo', 1)]), [false, false]);
  for (const given of [{ fault: 'FORBIDDEN' }, [pull('owner/repo', 1, { title: 'PR 1b', faults: { latestReviews: 'INTERNAL' } })], [pull('someone/else', 1)]]) {
    assert.deepEqual([await next(given), titles()[0], runs], [[true, false], 'PR 1', 1], JSON.stringify(given));
  }
  assert.deepEqual(warnings().map(({ what, code }) => [what, code]), [['pull-requests', 'RESOURCE_LIMITS_EXCEEDED'], ['pull-requests', 'FORBIDDEN']]);
  // A run that says nothing is asked again at once, a repository at a time, and the slow one is asked apart from then on.
  for (const broken of ['late', { exitCode: 1, stdout: 'secret', stderr: 'secret' }, { exitCode: 0, stdout: 'secret' }, refusal({ message: 'secret', status: '502' })] satisfies Broken[]) {
    assert.deepEqual(await next([pull('owner/repo', 1)]), [false, false]);
    for (const expected of [3, 2]) assert.deepEqual([await next({ broken }), titles()[0], runs], [[true, false], 'PR 1', expected], JSON.stringify(broken));
  }
  assert.deepEqual(warnings().map(({ code }) => code), ['RESOURCE_LIMITS_EXCEEDED', 'FORBIDDEN', undefined, 1, undefined, 1]);
  assert.doesNotMatch(JSON.stringify(warnings()), /secret|owner/);
});

test('GRIM-455: while GitHub answers nobody, no repository counts as the slow one', async t => {
  const { github, asked, look } = await twoRead(t);
  const fine = { ...github };
  for (const repo of Object.keys(github)) github[repo] = { broken: 'late' };
  await pass(t, 120, look);
  assert.equal(asked.length, 6);
  Object.assign(github, fine);
  await pass(t, 60, look);
  assert.deepEqual([asked.length, look().map(({ isDown }) => isDown)], [7, [false, false]]);
});

const refusal = (body: object): Broken => ({ exitCode: 1, stdout: JSON.stringify(body), stderr: 'secret' });
for (const [why, broken, code] of [
  ['gh cannot be started', Object.assign(new Error('why'), { code: 'ETXTBSY' }), 'ETXTBSY'],
  ['gh has no sign-in', { exitCode: 4, stdout: '', stderr: 'secret' }, 4],
  ['GitHub refuses the sign-in', refusal({ message: 'secret', status: '401' }), 1],
  ['the points are spent', refusal({ errors: [{ type: 'RATE_LIMITED', message: 'secret' }] }), 1],
] satisfies [string, Broken, string | number][]) {
  test(`GRIM-455: when ${why}, each repository is down after one run, and what was known stays`, async t => {
    const { github, asked, look, titles } = await twoRead(t);
    github['owner/repo'] = { broken };
    await pass(t, 60, look);
    assert.deepEqual([asked.length, look().map(({ isDown }) => isDown), titles()], [1, [true, true], ['PR 1', 'PR 1']]);
    assert.ok(warnings().length > 0 && warnings().every(line => line.what === 'pull-requests' && line.code === code), JSON.stringify(warnings()));
    assert.doesNotMatch(JSON.stringify(warnings()), /secret/);
  });
}

// --- what the wake notes are given ---

const words = (reading: Reading | undefined, repo = 'owner/repo') => {
  const { prs = [], unread } = reading?.get(repo) ?? {};
  return { unread: unread && [...unread], prs: prs.map(({ number, standing }) => [number, ...[...standing].flatMap(([word, stands]) => (stands ? [word] : []))]) };
};
const green = { mergeStateStatus: 'CLEAN' };

test('GRIM-455: checks and reviews are read for an attached panel alone, in the same run as the rows, once each minute', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' })]);
  plant(B, [card('m2', { pr: '2', repo: 'owner/repo' })]);
  const { pulls, asked, readings, minutes } = opened(t, { 'owner/repo': [pull('owner/repo', 1, green), pull('owner/repo', 2, green)] });
  pulls.keep(APP, A);
  await pass(t, 61, () => (pulls.look(APP, A), pulls.look(APP, B)));
  assert.deepEqual(asked.map(({ pulls: read }) => read), [['owner/repo#1!'], ['owner/repo#2'], ['owner/repo#1!', 'owner/repo#2']]);
  assert.deepEqual(minutes(), [0, 1 / 6, 1]);
  assert.deepEqual(readings.map(reading => words(reading)), Array(2).fill({ unread: [], prs: [[1, 'is ready to merge']] }));
  // A panel that went away is read for no more.
  pulls.drop(APP, A);
  await pass(t, 60, () => pulls.look(APP, B));
  assert.deepEqual([asked.at(-1)?.pulls, readings.length], [['owner/repo#2'], 2]);
});

// Holds brigade-panel C186.
test('GRIM-840: a card whose open pull request has checks running is one that waits on them, until a pass reads their end, and with no read of its own', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' }), card('m2', { pr: '2', repo: 'owner/repo' })]);
  const github = { 'owner/repo': [pull('owner/repo', 1, green), pull('owner/repo', 2, { ...green, checks: [{ name: 'test', conclusion: '' }] })] };
  const { pulls, asked } = opened(t, github);
  pulls.keep(APP, A);
  const waits = () => [...pulls.look(APP, A).checking!];
  await pass(t, 1, waits);
  assert.deepEqual(waits(), [1]);
  const reads = asked.length;
  waits();
  await settled();
  assert.equal(asked.length, reads, 'a look asks GitHub nothing more');
  // Its card can say that it was merged before a pass reads that.
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' }), card('m2', { pr: '2', repo: 'owner/repo', prState: 'merged' })]);
  assert.deepEqual(waits(), []);
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' }), card('m2', { pr: '2', repo: 'owner/repo' })]);
  assert.deepEqual(waits(), [1]);
  // After a while with nobody looking, what was read is too old to say.
  await pass(t, 300);
  assert.deepEqual(waits(), []);
  pulls.keep(APP, A);
  await pass(t, 61, waits);
  assert.deepEqual(waits(), [1]);
  github['owner/repo'][1] = pull('owner/repo', 2, green);
  await pass(t, 61, waits);
  assert.deepEqual(waits(), []);
});

// Holds brigade-panel C15.
test("GRIM-691: a Claude Code lead's watch gets what the one pass read of its own pull requests, and no other lead's", async t => {
  const { pulls, asked } = opened(t, { 'owner/repo': [pull('owner/repo', 1, green), pull('owner/repo', 2, green), pull('owner/repo', 3, { ...green, checks: Array.from({ length: 700 }, () => ({ name: 'a', conclusion: 'SUCCESS' })) })], 'owner/other': [pull('owner/other', 4, green)] });
  const reports = reportsOf(pulls, async () => 'Owner/Repo');
  const leadOf = (connection: string, session: string, cards: Card[]) => {
    const who = { connection, isOpen: true, isStranger: false, folder: '/srv/harbour' };
    assert.ok(reports.keep(who, JSON.stringify({ session, name: 'lead', roster: { cards, todos: [] }, ticks: { ticking: [], done: [] }, level: { level: 1, setAt: 0 }, log: null, marks: { kind: 'marks', v: 1, marks: [] } })));
    return { look: () => viewOf({ ...reports.of(who)!.sources, usage: { plans: () => [] } }, connection, session, {}, false), watched: () => pulls.watched(connection, session) };
  };
  const one = leadOf('c-1', A, [card('one', { pr: '1' })]);
  const two = leadOf('c-2', B, [card('two', { pr: '2' }), card('three', { pr: '3' }), card('four', { pr: '4', repo: 'owner/other' })]);
  // Before a look and before a pass there is no reading, and that is no failed one.
  assert.deepEqual(one.watched(), { at: 0, repos: [] });
  await settled();
  const looks = () => (one.look(), two.look());
  await pass(t, 61, looks);
  const said = (watched: ReturnType<typeof one.watched>) => watched.repos.map(({ repo, isOwn, prs, unread }) => [repo, isOwn, prs.map(({ number, stands }) => [number, stands]), unread]);
  const READY = ['is ready to merge'];
  assert.deepEqual(said(one.watched()), [['owner/repo', true, [[1, READY]], []]]);
  assert.deepEqual(said(two.watched()), [['owner/repo', true, [[2, READY]], [3]], ['owner/other', undefined, [[4, READY]], []]]);
  // One reading for each pass, however often it is asked for, and the next pass gives the next.
  const { at } = one.watched();
  await pass(t, 30, looks);
  assert.equal(one.watched().at, at);
  await pass(t, 31, looks);
  assert.equal(one.watched().at, at + MINUTE);
  const full = asked.filter(({ pulls: read }) => read.includes('owner/repo#1!'));
  assert.ok(full.at(-1)!.pulls.includes('owner/other#4!'), 'one query reads both leads\' pull requests');
});

test('GRIM-691: an open pull request that GitHub answers for in another form is unread, not gone', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' }), card('m2', { pr: '2', repo: 'owner/repo' })]);
  const { pulls, readings } = opened(t, { 'owner/repo': [pull('owner/repo', 1, green), pull('owner/repo', 2, { ...green, oid: 5 as unknown as string })] });
  pulls.keep(APP, A);
  await settled();
  assert.deepEqual(words(readings[0]), { unread: [2], prs: [[1, 'is ready to merge']] });
});

test('GRIM-769: a pull request is judged by the newest run of each workflow, where GitHub cancelled its draft run or the twin of one push', async t => {
  plant(A, [1, 2, 3, 4].map(n => card(`m${n}`, { pr: String(n), repo: 'owner/repo' })));
  // As GitHub answered for such a pull request on 2026-12-26: the job was cancelled before its name was filled in.
  const unnamed = "(github.event_name != 'pull_request' || !github.event.pull_request.draft) && 'check' || 'check (fast)'";
  const draftRun: Check[] = [
    { name: 'linux', conclusion: 'CANCELLED', at: '2026-12-26T08:38:53Z' }, { name: 'macos', conclusion: 'SKIPPED', at: '2026-12-26T08:38:51Z' },
    { name: unnamed, conclusion: 'CANCELLED', at: '2026-12-26T08:39:26Z' },
  ].map(one => ({ ...one, workflow: 'check', run: 4444 }));
  const fullRun = (conclusion: string): Check[] => [
    { name: 'linux', conclusion: 'SUCCESS', at: '2026-12-26T08:39:28Z' }, { name: 'macos', conclusion: 'SUCCESS', at: '2026-12-26T08:39:28Z' },
    { name: 'check', conclusion, at: '2026-12-26T08:50:29Z' },
  ].map(one => ({ ...one, workflow: 'check', run: 4445 }));
  const checks = [...draftRun, { name: 'pr-title', conclusion: 'SUCCESS', workflow: 'pr-title', run: 2286 }, ...fullRun('SUCCESS'), { context: 'CodeQL', state: 'SUCCESS' }];
  // Two runs that one push started in the same second.
  const at = '2026-12-26T08:41:22Z';
  const twins: Check[] = [
    { name: 'list the skills', conclusion: 'SUCCESS', run: 3984 }, { name: 'scan', conclusion: 'SUCCESS', run: 3984 },
    { name: 'list the skills', conclusion: 'CANCELLED', run: 3982 }, { name: 'scan ${{ matrix.dir }}', conclusion: 'CANCELLED', run: 3982 }, { name: 'scan', conclusion: 'CANCELLED', run: 3982 },
  ].map(one => ({ ...one, workflow: 'skillspector', at }));
  const { pulls, readings } = opened(t, { 'owner/repo': [
    pull('owner/repo', 1, { ...green, checks }),
    pull('owner/repo', 2, { checks, reviews: [{ id: 'r1', state: 'APPROVED', as: 'OWNER', by: 'carol' }] }),
    pull('owner/repo', 3, { ...green, checks: [...draftRun, ...fullRun('CANCELLED')] }),
    pull('owner/repo', 4, { ...green, checks: twins }),
  ] });
  pulls.keep(APP, A);
  await settled();
  assert.deepEqual(words(readings[0]), { unread: [], prs: [[1, 'is ready to merge'], [2, 'is approved and green, but GitHub blocks its merge'], [3, 'has failed checks'], [4, 'is ready to merge']] });
});

test('GRIM-455: checks and reviews past the first 100 count, and a failed check on the second page says failed', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' }), card('m2', { pr: '2', repo: 'owner/repo' })]);
  const many = Array.from({ length: 100 }, (_, i) => ({ name: `c${i}`, conclusion: 'SUCCESS' }));
  const reviews = Array.from({ length: 101 }, (_, i) => ({ id: `r${i}`, state: 'COMMENTED' }));
  const { pulls, asked, readings } = opened(t, { 'owner/repo': [pull('owner/repo', 1, { ...green, checks: [...many, { name: 'last', conclusion: 'FAILURE' }] }), pull('owner/repo', 2, { ...green, reviews })] });
  pulls.keep(APP, A);
  await settled();
  assert.deepEqual(asked.map(({ pages }) => pages), [[], ['owner/repo#1 checks', 'owner/repo#2 reviews']]);
  assert.deepEqual(words(readings[0]), { unread: [], prs: [[1, 'has failed checks'], [2, 'is ready to merge']] });
  assert.deepEqual(readings[0]?.get('owner/repo')?.prs[1]?.reviews.map(({ id }) => id), reviews.map(({ id }) => id));
});

// Holds brigade-service C95.
test('GRIM-455: one with more checks than a pass reads, pushed to between two pages, or whose further page fails, is not read, and never green', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' }), card('m2', { pr: '2', repo: 'owner/repo' }), card('m3', { pr: '3', repo: 'owner/fine' })]);
  const checks = (count: number) => Array.from({ length: count }, (_, i) => ({ name: `c${i}`, conclusion: 'SUCCESS' }));
  const first = (count: number, oid = 'a'.repeat(40)): Pull[] => [pull('owner/repo', 1, { ...green, checks: checks(count), oid }), pull('owner/repo', 2, green)];
  const github: Github = { 'owner/repo': first(601), 'owner/fine': [pull('owner/fine', 3, { ...green, checks: checks(101) })] };
  let afterFirst: Github[string] | undefined;
  const { pulls, asked, readings } = opened(t, github, undefined, () => {
    if (afterFirst) github['owner/repo'] = afterFirst;
    afterFirst = undefined;
  });
  pulls.keep(APP, A);
  await settled();
  assert.equal(asked.length, 6);
  assert.equal(pulls.look(APP, A).isDown, false);
  assert.equal(warnings().length, 1);
  for (const [later, runs] of [[first(101, 'b'.repeat(40)), 2], [{ broken: 'late' }, 4], [{ fault: 'RESOURCE_LIMITS_EXCEEDED' }, 3]] satisfies [Github[string], number][]) {
    github['owner/repo'] = first(101);
    const before: number = asked.length;
    // It lands after the first run of the pass.
    afterFirst = later;
    await pass(t, 60, () => pulls.keep(APP, A));
    assert.equal(asked.length - before, runs);
  }
  assert.equal(readings.length, 4);
  for (const reading of readings) {
    assert.deepEqual(words(reading), { unread: [1], prs: [[2, 'is ready to merge']] });
    assert.deepEqual(words(reading, 'owner/fine'), { unread: [], prs: [[3, 'is ready to merge']] });
  }
});

test('GRIM-455: a pull request that a pass had no run left for is not read, as its lead is told', async t => {
  const slow = Array.from({ length: 30 }, (_, i) => `slow/r${i}`);
  const numbers = Array.from({ length: 60 }, (_, i) => i + 1);
  plant(A, slow.map(repo => card(repo, { pr: '1', repo })));
  plant(B, numbers.slice(0, 50).map(number => card(`b${number}`, { pr: String(number), repo: 'owner/repo' })));
  plant(C, numbers.slice(50).map(number => card(`c${number}`, { pr: String(number), repo: 'owner/repo' })));
  const { pulls, readings } = opened(t, { ...Object.fromEntries(slow.map(repo => [repo, { broken: 'late' as const }])), 'owner/repo': numbers.map(number => pull('owner/repo', number, green)) });
  await pass(t, 240, () => [A, B, C].forEach(lead => pulls.keep(APP, lead)));
  const partly = readings.flatMap(reading => reading.get('owner/repo') ?? []);
  assert.ok(partly.length > 0);
  for (const { prs, unread } of partly) assert.deepEqual([...prs.map(({ number }) => number), ...unread].sort((a, b) => a - b), numbers);
  assert.ok(partly.some(({ unread }) => unread.size > 0), 'one pass read a part');
});

test('GRIM-455: with more reviews than a pass reads, a failed check is still told, and no approval counts', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' }), card('m2', { pr: '2', repo: 'owner/repo' })]);
  const approval = { id: 'last', state: 'APPROVED', as: 'OWNER', by: 'carol' };
  const reviews = [...Array.from({ length: 700 }, (_, i) => ({ id: `r${i}`, state: 'COMMENTED' })), approval];
  const { pulls, readings } = opened(t, { 'owner/repo': [pull('owner/repo', 1, { reviews, checks: [{ name: 'test', conclusion: 'FAILURE' }] }), pull('owner/repo', 2, { reviews })] });
  pulls.keep(APP, A);
  await settled();
  assert.deepEqual(words(readings[0]), { unread: [1, 2], prs: [[1, 'has failed checks'], [2]] });
  assert.equal(readings[0]?.get('owner/repo')?.prs[1]?.reviews.at(-1)?.id, 'last');
});

test('GRIM-455: no CI run on a head is seen by what the merged ones had, and without those the rows still count', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' })]);
  const github = { 'owner/repo': [pull('owner/repo', 1, { checks: [] }), pull('owner/repo', 2, { state: 'MERGED' })] };
  const { pulls, readings } = opened(t, github);
  pulls.keep(APP, A);
  await settled();
  assert.deepEqual(words(readings[0]), { unread: [], prs: [[1, 'has had no CI run for 5 minutes or more']] });
  github['owner/repo'][1] = pull('owner/repo', 2, { state: 'MERGED', faults: { statusCheckRollup: 'FORBIDDEN' } });
  await pass(t, 60, () => pulls.keep(APP, A));
  assert.deepEqual(words(readings[1]), { unread: [1], prs: [] });
  assert.deepEqual([pulls.look(APP, A).answers.named?.get('owner/repo')?.size, pulls.look(APP, A).isDown], [1, false]);
});

test('GRIM-455: when GitHub gives no checks, the rows still count and the read for the notes does not', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/repo' }), card('m2', { pr: '2', repo: 'owner/repo' }), card('m3', { pr: '3', repo: 'owner/fine' })]);
  const { pulls, readings } = opened(t, { 'owner/repo': [pull('owner/repo', 1, { ...green, faults: { statusCheckRollup: 'FORBIDDEN' } }), pull('owner/repo', 2, green)], 'owner/fine': [pull('owner/fine', 3, green)] });
  pulls.keep(APP, A);
  await settled();
  const { answers, isDown } = pulls.look(APP, A);
  assert.deepEqual([answers.named?.get('owner/repo')?.size, isDown], [2, false]);
  assert.deepEqual([words(readings[0]), words(readings[0], 'owner/fine')], [{ unread: [1], prs: [[2, 'is ready to merge']] }, { unread: [], prs: [[3, 'is ready to merge']] }]);
});

test('claim 10: a conversation\'s members are its own and those it left behind', async () => {
  const folder = checkout(join(work, 'repo'));
  const members = openMembers({ folder: data, version: '1.0.0', settings: DEFAULTS, harnesses: new Map([['stand-in', standIn() as unknown as Adapter]]), changed: () => {} });
  const [gone, app] = [members.caller({ folder }), members.caller({ folder })];
  const start = (who: ReturnType<typeof members.caller>, lead: string, name: string) => members.call('start', who, request({ folder, name }), new AbortController().signal, { 'antigravity.google/conversation_id': lead });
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
async function serving(t: TestContext, script: string) {
  withEnv(t, { PATH: bin });
  writeFileSync(join(data, 'api'), script);
  const address = process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-brigade-pulls-${process.pid}-${count}` : join(data, 's');
  const service = await startService({ place: { folder: data, address }, version: '1.0.0', settings: DEFAULTS });
  assert.ok(service);
  open.push(service);
  return service;
}

const waitFor = (isSo: () => unknown) => wait(isSo, 'condition holds');

// GRIM-204: an agent identity's gh folder in the session's environment is left out too, so gh reads the owner's own.
test('claim 10: gh runs in the service\'s folder, for github.com, without what would change its host, repository, sign-in folder or colours, and asks one fixed query that only reads, on its input', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/secret.name' })]);
  const unwanted = { GH_HOST: 'ghe.example.com', GH_REPO: 'someone/else', GH_CONFIG_DIR: 'agent-gh-folder', GH_FORCE_TTY: '80', CLICOLOR_FORCE: '1' };
  withEnv(t, unwanted);
  const github = { 'owner/secret.name': [pull('owner/secret.name', 1)] } satisfies Record<string, Pull[]>;
  const { pullRequests } = await serving(t, `
    const args = ['api', ...process.argv.slice(2)];
    const input = require('node:fs').readFileSync(0, 'utf8');
    require('node:fs').writeFileSync('got', JSON.stringify({ env: process.env, args, input }));
    import(${JSON.stringify(new URL('./fake-github.mts', import.meta.url).href)})
      .then(({ fakeGithub }) => fakeGithub(${JSON.stringify(github)}).runs(['gh', ...args], { input }))
      .then(({ stdout }) => process.stdout.write(stdout));`);
  pullRequests.keep(APP, A);
  await waitFor(() => pullRequests.look(APP, A).answers.named?.size === 1);
  const { env, args, input } = JSON.parse(readFileSync(join(data, 'got'), 'utf8')) as { env: Record<string, string>; args: string[]; input: string };
  for (const name of Object.keys(unwanted)) assert.equal(env[name], undefined, name);
  // No repository is named where other accounts of the machine can read it.
  assert.deepEqual(args, ['api', 'graphql', '--hostname', 'github.com', '--input', '-']);
  // What comes from a roster is a variable of its own, and never a part of the query.
  const { query, variables } = JSON.parse(input) as { query: string; variables: Record<string, string | number> };
  assert.deepEqual(Object.values(variables).sort(), [1, 'owner', 'secret.name']);
  assert.match(query, /^query\(/);
  assert.doesNotMatch(query, /mutation|secret|\bbody|email/i);
});

/** GitHub's answers to a made-up `gh`: `good` names the sign-ins it takes, a token by its value and the kept one as `kept`. */
async function signedIn(t: TestContext, good: string, tokens: Record<string, string>) {
  plant(A, [card('m1', { pr: '1', repo: 'owner/name' })]);
  withoutTokens(t);
  withEnv(t, tokens);
  const { pullRequests } = await serving(t, `
    const as = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || 'kept';
    require('node:fs').appendFileSync('as', as + ' ');
    const input = require('node:fs').readFileSync(0, 'utf8');
    if (as !== '${good}' && as === 'kept') process.exit(4);
    if (as !== '${good}') {
      process.stdout.write(JSON.stringify({ message: 'Bad credentials', status: '401' }));
      process.exit(1);
    }
    import(${JSON.stringify(new URL('./fake-github.mts', import.meta.url).href)})
      .then(({ fakeGithub }) => fakeGithub(${JSON.stringify({ 'owner/name': [pull('owner/name', 1)] })}).runs(['gh', 'api', ...process.argv.slice(2)], { input }))
      .then(({ stdout }) => process.stdout.write(stdout));`);
  pullRequests.keep(APP, A);
  const looked = () => pullRequests.look(APP, A);
  await waitFor(() => looked().answers.named?.size === 1 || looked().isDown);
  return { isRead: looked().answers.named?.size === 1, as: readFileSync(join(data, 'as'), 'utf8').trim().split(' ') };
}

// Holds brigade-service C182.
test('GRIM-721: where GitHub refuses the token of the chat that started the service, the sign-in that gh keeps reads the pull requests', async t => {
  assert.deepEqual(await signedIn(t, 'kept', { GH_TOKEN: 'made-up-refused', GITHUB_TOKEN: 'made-up-refused-too' }), { isRead: true, as: ['made-up-refused', 'kept'] });
});

test('GRIM-721: a token that GitHub takes is used alone, and a refused one with no kept sign-in reads nothing', async t => {
  assert.deepEqual(await signedIn(t, 'made-up-good', { GH_TOKEN: 'made-up-good' }), { isRead: true, as: ['made-up-good'] });
  data = join(work, `data-${count++}`);
  mkdirSync(data);
  assert.deepEqual(await signedIn(t, 'none', { GH_TOKEN: 'made-up-refused' }), { isRead: false, as: ['made-up-refused', 'kept'] });
  assert.ok(warnings().length > 0);
  assert.doesNotMatch(JSON.stringify(warnings()), /made-up|Bad credentials/);
});

// Holds brigade-service C182.
test('GRIM-721: once the token was refused and the kept sign-in answered, the next reads go without the token', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/name' })]);
  withEnv(t, { PATH: bin, GH_TOKEN: 'made-up-refused' });
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  const github = fakeGithub({ 'owner/name': [pull('owner/name', 1)] });
  const withToken: boolean[] = [];
  const pulls = openPullRequests({
    folder: data, leads: openLeads({ folder: data, prune: () => {} }), members: { of: () => [] },
    runs: async (argv, options) => {
      const isWithout = 'GH_TOKEN' in options.env! && options.env.GH_TOKEN === undefined;
      withToken.push(!isWithout);
      return isWithout ? github.runs(argv, options) : { exitCode: 1, stdout: '{"message":"Bad credentials","status":"401"}', stderr: '', isStdoutTruncated: false };
    },
  });
  open.push(pulls);
  await pass(t, 130, () => pulls.look(APP, A));
  assert.deepEqual(withToken.slice(0, 3), [true, false, false]);
  assert.ok(!withToken.slice(1).includes(true));
});

// Holds brigade-service C182.
test('GRIM-721: where the token is refused, a slow repository does not keep the others from the kept sign-in', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/fine' }), card('m2', { pr: '1', repo: 'owner/slow' })]);
  withEnv(t, { PATH: bin, GH_TOKEN: 'made-up-refused' });
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  const github = fakeGithub({ 'owner/fine': [pull('owner/fine', 1)], 'owner/slow': { broken: 'late' } });
  const pulls = openPullRequests({
    folder: data, leads: openLeads({ folder: data, prune: () => {} }), members: { of: () => [] },
    runs: async (argv, options) => 'GH_TOKEN' in options.env! ? github.runs(argv, options) : { exitCode: 1, stdout: '{"message":"Bad credentials","status":"401"}', stderr: '', isStdoutTruncated: false },
  });
  open.push(pulls);
  await pass(t, 130, () => pulls.look(APP, A));
  assert.equal(pulls.look(APP, A).answers.named?.get('owner/fine')?.size, 1);
});

// Holds brigade-service C182.
test('GRIM-721: only a refused sign-in is asked again: spent points, a 403, a 404, no network and no answer in time keep the token and the first answer, and so does a kept sign-in that fails too', async t => {
  plant(A, [card('m1', { pr: '1', repo: 'owner/name' })]);
  withoutTokens(t);
  withEnv(t, { PATH: bin, GITHUB_TOKEN: 'made-up' });
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  const says = (stdout: string, exitCode = 1) => ({ exitCode, stdout, stderr: '', isStdoutTruncated: false as const });
  const cases = {
    'spent points': says('{"errors":[{"type":"RATE_LIMITED"}]}'), 'a 403': says('{"message":"no","status":"403"}'), 'a 404': says('{"message":"no","status":"404"}'),
    'no network': says(''), 'no answer in time': undefined,
    'a refusal of both': says('{"message":"no","status":"401"}'),
  };
  for (const [name, said] of Object.entries(cases)) {
    let withoutToken = 0;
    let count = 0;
    const pulls = openPullRequests({
      folder: data, leads: openLeads({ folder: data, prune: () => {} }), members: { of: () => [] },
      runs: async (_, { env }) => {
        count++;
        if ('GH_TOKEN' in env!) withoutToken++;
        return said;
      },
    });
    await pass(t, 130, () => pulls.look(APP, A));
    pulls.close();
    assert.ok(count >= 4 || name !== 'a refusal of both' && count >= 2, name);
    assert.equal(withoutToken, name === 'a refusal of both' ? count / 2 : 0, name);
  }
});

test('GRIM-455: a program gets its input, and may print as much as its run allows', async () => {
  const echo = [process.execPath, '-e', 'process.stdin.pipe(process.stdout)'];
  const input = 'x'.repeat(1.5 * 1024 * 1024);
  assert.equal((await run(echo, { timeoutMs: HANG_MS, maxBytes: 2 * 1024 * 1024, input }))?.stdout.length, input.length);
  assert.equal(await run(echo, { timeoutMs: HANG_MS, input }), undefined);
  assert.equal((await run([process.execPath, '-e', 'process.exit(3)'], { timeoutMs: HANG_MS, input }))?.exitCode, 3);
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
  const held = t.mock.method(childProcess, 'execFile', ((file: string, args: string[], options: object, done: () => void) => execFile(file, args, { ...options, timeout: 10 * HANG_MS }, done)) as typeof execFile);
  syncBuiltinESMExports();
  t.after(() => (held.mock.restore(), syncBuiltinESMExports()));
  service.pullRequests.look(APP, A);
  const pids = () => (existsSync(join(data, 'pids')) ? readFileSync(join(data, 'pids'), 'utf8').split(' ').filter(Boolean).map(Number) : []);
  const isRunning = () => {
    try {
      return process.kill(pids()[0]!, 0);
    } catch {
      return false;
    }
  };
  await waitFor(() => pids().length === 1);
  const noted = { pid: pids()[0], at: Date.now() };
  t.after(() => endNoted([noted]));
  assert.ok(isRunning());
  await service.close();
  // Its own limit here is far past the wait's, so nothing but the close ends it in time.
  await waitFor(() => !isRunning());
  assert.deepEqual(warnings(), []);
});
