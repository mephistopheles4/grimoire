// What a page calls a chat (./chat-names.ts), from the apps' own files in made-up folders.

import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openChatNames } from './chat-names.ts';
import type { ChatAt, ChatFacts } from './chat-names.ts';
import { until } from './wait.mts';

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gcn-')));
const S1 = '11111111-0000-4000-8000-000000000001';
const S2 = '22222222-0000-4000-8000-000000000002';
const S3 = '33333333-0000-4000-8000-000000000003';
const S4 = '44444444-0000-4000-8000-000000000004';
const STARTED = Date.parse('2026-12-03T14:00:00Z');
const CHANGED = STARTED + 60_000;
let count = 0;
let config: string;
let codex: string;

after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
beforeEach(() => {
  config = join(work, `c${++count}`);
  codex = join(work, `x${count}`);
  for (const folder of [join(config, 'sessions'), codex]) mkdirSync(folder, { recursive: true });
});

const plant = (pid: number, sessionId: string, more: object) =>
  writeFileSync(join(config, 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId, cwd: '/src/storefront', status: 'idle', startedAt: STARTED, statusUpdatedAt: CHANGED, ...more }));
const index = (...lines: (object | string)[]) => writeFileSync(join(codex, 'session_index.jsonl'), lines.map(line => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n'));
const open = () => openChatNames({ config, codex, everyMs: 0 });
/** Asks until the answer is right, as a page does. */
async function named(names: ReturnType<typeof open>, chats: ChatAt[], is: (facts: ChatFacts[]) => boolean) {
  await until(() => is(names.of(chats)), 'the files were read');
  return names.of(chats);
}

// Holds brigade-service C202.
test('C202: a Claude Code chat has its title, its repository\'s folder and its times, and a changed title comes without a restart', async () => {
  plant(1, S1, { name: 'Checkout redesign', status: 'busy', cwd: 'C:\\src\\storefront\\.claude\\worktrees\\checkout-12' });
  plant(2, S2, { name: 'Fix the slow search', cwd: '/src/storefront' });
  const names = open();
  const chats = [{ session: S1, name: 'worker' }, { session: S2 }];
  assert.deepEqual(await named(names, chats, ([one]) => one!.activeAt !== undefined), [
    { title: 'Checkout redesign', folder: 'storefront', activeAt: CHANGED, startedAt: STARTED, isWorking: true },
    { title: 'Fix the slow search', folder: 'storefront', activeAt: CHANGED, startedAt: STARTED },
  ]);
  plant(2, S2, { name: 'Search in one second' });
  await named(names, chats, ([, two]) => two!.title === 'Search in one second');
});

// Holds brigade-service C202.
test('C202: a chat that the files do not name, or whose file is broken, keeps the folder its connection gave and has no title', async () => {
  plant(1, S1, { name: 'Checkout redesign' });
  writeFileSync(join(config, 'sessions', '2.json'), '{');
  plant(4, S4, {});
  const [, broken, antigravity, unnamed] = await named(open(), [{ session: S1 }, { session: S2, folder: '/src/recipes' }, { session: S3, app: 'antigravity', folder: '/src/harbour/' }, { session: S4 }], ([one]) => one!.title !== undefined);
  assert.deepEqual([broken, antigravity, unnamed], [{ folder: 'recipes' }, { folder: 'harbour' }, { folder: 'storefront', activeAt: CHANGED, startedAt: STARTED }]);
});

// Holds brigade-service C202.
test('C202: a Codex chat has the newest name of its thread, and a half-written line costs nothing', async () => {
  index({ id: S1, thread_name: 'Old name' }, { id: S1, thread_name: 'Tide\n\u202Etables' }, '{"id":"');
  const names = open();
  const chats: ChatAt[] = [{ session: S1, app: 'codex', folder: '/src/harbour' }, { session: S1 }];
  assert.deepEqual(await named(names, chats, ([one]) => one!.title !== undefined), [{ title: 'Tide tables', folder: 'harbour' }, {}], 'and only in Codex');
  index({ id: S1, thread_name: 'Tide tables' }, { id: S1, thread_name: 'Tides by the hour' });
  await named(names, chats, ([one]) => one!.title === 'Tides by the hour');
  index({ id: S1, thread_name: 'Too much' }, 'x'.repeat(8 * 1024 * 1024));
  await named(names, chats, ([one]) => one!.title === undefined);
  index({ id: S1, thread_name: 'Tides again' });
  await named(names, chats, ([one]) => one!.title === 'Tides again');
  rmSync(join(codex, 'session_index.jsonl'));
  await named(names, chats, ([one]) => one!.title === undefined);
});

// Holds brigade-service C202.
test('C202: only chats that read the same on a list show the start of their ids', async () => {
  plant(1, S1, { name: 'Tidy up' });
  plant(2, S2, { name: 'Tidy up', statusUpdatedAt: CHANGED + 1 });
  plant(3, S3, { name: 'Tidy up', cwd: '/src/recipes' });
  const facts = await named(open(), [{ session: S1 }, { session: S2 }, { session: S3 }, { session: S1 }], ([one]) => one!.title !== undefined);
  assert.deepEqual(facts.map(({ shortId }) => shortId), ['11111111', '22222222', undefined, '11111111']);

  const long = 'Work out why the harbour timetable shows the tides of yesterday';
  const ids = (...chats: ChatAt[]) => open().of(chats).map(({ shortId }) => shortId);
  const other = `${S1.slice(0, 9)}1${S1.slice(10)}`;
  assert.deepEqual(ids({ session: S1, name: `${long}, in Ost Harbor` }, { session: S2, name: `${long.toUpperCase()}, in the north` }), ['11111111', '22222222'], 'what is cut off tells nobody anything');
  assert.deepEqual(ids({ session: S1, name: `${long.slice(0, 49)}a` }, { session: S2, name: `${long.slice(0, 49)}b` }), [undefined, undefined], 'these differ where a list still shows it');
  assert.deepEqual(ids({ session: S1 }, { session: S2, name: 'Untitled chat' }), ['11111111', '22222222']);
  assert.deepEqual(ids({ session: S1 }, { session: other }), ['11111111-0', '11111111-1'], 'as Codex\'s of one minute, whose ids start with the time');
});

// Holds brigade-service C202.
test('C202: the home folder is "home", since its own name is often the person\'s, and a folder in it has its own name', () => {
  const names = openChatNames({ config, codex, home: 'D:\\homes\\Sam' });
  const folders = ['D:\\homes\\Sam', 'd:/homes/sam/', 'D:\\homes\\Sam\\.claude\\worktrees\\tidy', 'D:\\homes\\Sam\\recipes', 'E:\\Sam'];
  assert.deepEqual(names.of(folders.map((folder, n) => ({ session: `${n}${S1.slice(1)}`, folder }))).map(({ folder }) => folder), ['home', 'home', 'home', 'recipes', 'Sam']);
});

// Holds brigade-service C202.
test('C202: a home folder reached through a link is "home" by either path', () => {
  const real = join(work, 'homes', 'Sam');
  mkdirSync(real, { recursive: true });
  symlinkSync(join(work, 'homes'), join(work, 'linked'), 'junction');
  const names = openChatNames({ config, codex, home: join(work, 'linked', 'Sam') });
  assert.deepEqual(names.of([{ session: S1, folder: real }, { session: S2, folder: join(work, 'linked', 'Sam') }]).map(({ folder }) => folder), ['home', 'home']);
});

// Holds brigade-service C202.
test('C202: the files are read when a page asks and every 5 seconds at most, and a page can wait for a read that is due', async t => {
  // With its clock stopped the wait ends by the read alone.
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: STARTED });
  plant(1, S1, { name: 'Checkout redesign' });
  const names = openChatNames({ config, codex });
  const title = async () => {
    await names.fresh();
    return names.of([{ session: S1 }])[0]!.title;
  };
  assert.equal(await title(), 'Checkout redesign', 'the first answer has it');
  plant(1, S1, { name: 'Checkout, again' });
  t.mock.timers.tick(4999);
  assert.equal(await title(), 'Checkout redesign');
  t.mock.timers.tick(1);
  assert.equal(await title(), 'Checkout, again');
  plant(1, S1, { name: 'Checkout, a third time' });
  t.mock.timers.tick(20_000);
  // As long as another reader takes for the same files.
  await openChatNames({ config, codex }).fresh();
  assert.equal(names.of([{ session: S1 }])[0]!.title, 'Checkout, again', 'nothing was read before it was asked for');
  assert.equal(await title(), 'Checkout, a third time');
});
