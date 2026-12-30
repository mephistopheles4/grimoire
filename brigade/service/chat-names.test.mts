// What a page calls a chat (./chat-names.ts), from the apps' own files in made-up folders.

import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openChatNames } from './chat-names.ts';
import type { ChatAt, ChatFacts } from './chat-names.ts';
import { until } from './wait.mts';

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gcn-')));
const S1 = '11111111-0000-4000-8000-000000000001';
const S2 = '22222222-0000-4000-8000-000000000002';
const S3 = '33333333-0000-4000-8000-000000000003';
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
  const chats = [{ session: S1 }, { session: S2 }];
  assert.deepEqual(await named(names, chats, ([one]) => one!.title !== undefined), [
    { title: 'Checkout redesign', folder: 'storefront', activeAt: CHANGED, startedAt: STARTED, isWorking: true },
    { title: 'Fix the slow search', folder: 'storefront', activeAt: CHANGED, startedAt: STARTED },
  ]);
  plant(2, S2, { name: 'Search in one second' });
  await named(names, chats, ([, two]) => two!.title === 'Search in one second');
});

test('C202: a chat that the files do not name, or whose file is broken, keeps the folder its connection gave and has no title', async () => {
  plant(1, S1, { name: 'Checkout redesign' });
  writeFileSync(join(config, 'sessions', '2.json'), '{');
  const [, broken, antigravity] = await named(open(), [{ session: S1 }, { session: S2, folder: '/src/recipes' }, { session: S3, app: 'antigravity', folder: '/src/harbour/' }], ([one]) => one!.title !== undefined);
  assert.deepEqual([broken, antigravity], [{ folder: 'recipes' }, { folder: 'harbour' }]);
});

test('C202: a Codex chat has the newest name of its thread, and a half-written line costs nothing', async () => {
  index({ id: S1, thread_name: 'Old name' }, { id: S1, thread_name: 'Tide\ntables' }, '{"id":"');
  const names = open();
  const chats: ChatAt[] = [{ session: S1, app: 'codex', folder: '/src/harbour' }, { session: S1 }];
  assert.deepEqual(await named(names, chats, ([one]) => one!.title !== undefined), [{ title: 'Tide tables', folder: 'harbour' }, {}], 'and only in Codex');
  rmSync(join(codex, 'session_index.jsonl'));
  await named(names, chats, ([one]) => one!.title === undefined);
});

test('C202: only chats of the same title and folder show the start of their ids', async () => {
  plant(1, S1, { name: 'Tidy up' });
  plant(2, S2, { name: 'Tidy up', statusUpdatedAt: CHANGED + 1 });
  plant(3, S3, { name: 'Tidy up', cwd: '/src/recipes' });
  const facts = await named(open(), [{ session: S1 }, { session: S2 }, { session: S3 }, { session: S1 }], ([one]) => one!.title !== undefined);
  assert.deepEqual(facts.map(({ shortId }) => shortId), ['11111111', '22222222', undefined, '11111111']);
});

test('C202: the home folder is "home", since its own name is often the person\'s, and a folder in it has its own name', () => {
  const names = openChatNames({ config, codex, home: 'D:\\homes\\Sam' });
  const folders = ['D:\\homes\\Sam', 'd:/homes/sam/', 'D:\\homes\\Sam\\.claude\\worktrees\\tidy', 'D:\\homes\\Sam\\recipes', 'E:\\Sam'];
  assert.deepEqual(names.of(folders.map((folder, n) => ({ session: `${n}${S1.slice(1)}`, folder }))).map(({ folder }) => folder), ['home', 'home', 'home', 'recipes', 'Sam']);
});
