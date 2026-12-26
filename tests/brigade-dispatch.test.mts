// The dispatch records as the Brigade pane reads them (brigade-panel C34),
// tested at their own seam: brigade/dispatch.ts has no engine import. The records
// here are written by the service's own brigade/service/files.ts, so a change to one
// without the other fails. The cards themselves are drawn in brigade/pane-decisions.test.ts.

import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Card } from '../brigade/types/index.d.ts';
import type { DispatchRecord } from '../brigade/service/files.ts';

const { chatLink, liveOf, memberCards, memberOf, memberWord, readMembers, recordsFolder, scopedMembers } = await import('../brigade/dispatch.ts');
const { openFiles } = await import('../brigade/service/files.ts');

const NOW = Date.now();
const MINUTE = 60000;
const DAY = 24 * 60 * MINUTE;
const SECRET = 'what the member asks';

let folder: string, files: any, count: number, reads;
beforeEach(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'dispatch-')));
  files = openFiles(folder);
  count = 0;
  reads = [];
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const kindOf = (s: any) => (s.isDirectory() ? 'dir' : 'file');
const io = {
  stat: async (path: string) => ({ kind: kindOf(statSync(path)), size: statSync(path).size, isLink: false, realPath: realpathSync(path) }),
  list: async (path: string) => readdirSync(path).map(name => ({ name, kind: kindOf(statSync(join(path, name))), isLink: false, size: statSync(join(path, name)).size, mtimeMs: statSync(join(path, name)).mtimeMs })),
  read: async (path: string) => {
    reads.push(path);
    return readFileSync(path, 'utf8');
  },
};

const save = (over?: Partial<Record<keyof DispatchRecord, unknown>>) => {
  const record = {
    id: String(++count).padStart(32, '0'), name: 'worker', harness: 'antigravity', repository: 'o/r', worktree: SECRET, issue: '7', starter: SECRET, lead: SECRET,
    leadGone: false, depth: 1, child: { pid: 7, startedAt: 1, program: SECRET }, state: 'working', stateAt: NOW, heartbeat: NOW, answered: [],
    request: { id: 'a', kind: SECRET, title: SECRET, input: SECRET, inputLength: 9, options: [SECRET] }, ...over,
  };
  assert.ok(files.save(record as unknown as DispatchRecord));
  return record as unknown as DispatchRecord;
};
const load = async (memory = new Map(), more = {}) => readMembers(join(folder, 'records'), { ...io, ...more }, memory);

test('claim 19: a record the service wrote is read whole but for what the member or a session said, and only again once it changed', async () => {
  const record = save({ job: 'ab12cd34' });
  const memory = new Map();
  const { id, name, harness, repository, issue, state, stateAt, heartbeat, job } = record;
  const wanted = { members: [{ id, name, harness, repository, issue, state, stateAt, heartbeat, job }], complete: true };
  assert.deepEqual(await load(memory), wanted);
  assert.deepEqual(await load(memory), wanted);
  assert.equal(reads.length, 1);
  files.save({ ...record, state: 'waiting' });
  // A coarse file clock can give both writes one time.
  utimesSync(join(folder, 'records', `${id}.json`), NOW / 1000 + 5, NOW / 1000 + 5);
  assert.equal((await load(memory)).members[0].state, 'waiting');
  // One caught half-written is the last one read, until the next poll.
  const path = join(folder, 'records', `${id}.json`);
  const text = readFileSync(path, 'utf8');
  writeFileSync(path, text.slice(0, 30));
  assert.equal((await load(memory)).members[0].state, 'waiting');
  writeFileSync(path, text);
  assert.equal((await load(memory)).members[0].state, 'waiting');
});

test('a record with no issue is read, with no issue key; an issue that is not text leaves the record unread', async () => {
  const { id } = save({ issue: undefined, name: 'no-issue' });
  const member = (await load()).members.find(m => m.id === id);
  assert.ok(member, 'a record with no issue is read');
  assert.ok(!('issue' in member));
  const bad = save({ issue: 7, name: 'number-issue' });
  const read = await load();
  assert.equal(read.members.find(m => m.id === bad.id), undefined);
  assert.equal(read.complete, false);
  rmSync(join(folder, 'records', `${bad.id}.json`));
});

test("GRIM-159 claim 1: a Codex member's session gives the link of its chat when it has the form of a chat's id, and no other session does", async () => {
  const session = '0A1B2C3D-0000-4000-8000-00000000000a';
  const link = 'codex://threads/0a1b2c3d-0000-4000-8000-00000000000a';
  for (const [over, wanted] of [
    [{ harness: 'codex', session }, link],
    [{ harness: 'codex', session, state: 'done' }, link],
    [{ harness: 'codex' }, undefined],
    [{ harness: 'codex', session: `${session}/x` }, undefined],
    [{ harness: 'antigravity', session }, undefined],
  ] satisfies [{ harness: string; session: string; } | { harness: string; session: string; state: string; } | { harness: string; }, string | undefined][]) {
    const record = save(over);
    assert.equal(chatLink(record), wanted);
    assert.equal((await load()).members.find(({ id }) => id === record.id)!.chat, wanted);
  }
});

test('a records folder that is not there has no members, and one that cannot be read, a file that is no record or one at another place says so', async () => {
  assert.deepEqual(await readMembers(join(folder, 'none'), { ...io, stat: async () => Promise.reject(new Error('ENOENT: no such file')) }, new Map()), { members: [], complete: true });
  assert.deepEqual(await load(new Map(), { list: async () => Promise.reject(new Error('EACCES')) }), { members: [], complete: false });
  const { id } = save();
  const path = join(folder, 'records', `${id}.json`);
  const elsewhere = async (at: string) => ({ ...(await io.stat(at)), ...(at === path ? { realPath: join(folder, 'other.json') } : {}) });
  assert.deepEqual(await load(new Map(), { stat: elsewhere }), { members: [], complete: false });
  writeFileSync(path, JSON.stringify({ id, name: 'worker' }));
  assert.deepEqual(await load(), { members: [], complete: false });
});

test('the records are under the home folder of the host the config folder is on', () => {
  const env = { profile: 'C:\\Users\\a', home: '/home/a' };
  assert.equal(recordsFolder('C:\\Users\\a\\.claude', env), 'C:\\Users\\a\\.grimoire\\brigade-service\\records');
  assert.equal(recordsFolder('/home/a/.claude', env), '/home/a/.grimoire/brigade-service/records');
  for (const home of [undefined, '', 'a', '/a\nb']) assert.equal(recordsFolder('/home/a/.claude', { home } as Parameters<typeof recordsFolder>[1]), undefined);
});

test('a roster card is matched to its member by its job, else by its title, a live one before an ended one', async () => {
  const ended = save({ state: 'done', stateAt: NOW + 1 });
  const live = save();
  const claude = save({ harness: 'claude-code', job: 'ab12cd34' , name: 'other' });
  save({ name: 'again', state: 'done', stateAt: NOW - DAY });
  const { members } = await load();
  const match = (card: Partial<Card>) => memberOf({ title: 'worker', ...card }, members, NOW)?.id;
  assert.equal(match({}), live.id);
  assert.equal(match({ title: 'renamed', bgId: 'ab12cd34' }), claude.id);
  assert.equal(match({ bgId: '99999999' }), undefined);
  assert.equal(match({ desktopId: 'local_1' }), undefined);
  // An old member's name may be a new card's title.
  assert.equal(match({ title: 'again' }), undefined);
  assert.notEqual(match({}), ended.id);
});

test('GRIM-298: a card is matched to its member by the member id its bgId holds, whatever its title or age', async () => {
  const ended = save({ name: 'gone', state: 'done', stateAt: NOW - 3 * DAY });
  const live = save({ name: 'other' });
  save();
  const { members } = await load();
  const match = (card: Partial<Card>) => memberOf({ title: 'worker', ...card }, members, NOW)?.id;
  assert.equal(match({ bgId: live.id }), live.id);
  assert.equal(match({ title: 'renamed', bgId: ended.id }), ended.id);
  assert.equal(match({ bgId: live.id, desktopId: 'local_1' }), undefined);
});

// Holds brigade-panel C34.
test('claim 19: a member with no roster card has a card while it lives and for a day after it ended by itself', async () => {
  for (const [name, over] of Object.entries({
    starting: { state: 'starting' }, waiting: { state: 'waiting' }, done: { state: 'done' }, failed: { state: 'failed', reason: 'turn' },
    long: { state: 'working', stateAt: NOW - 3 * DAY }, old: { state: 'done', stateAt: NOW - DAY }, stopped: { state: 'stopped' }, carded: {},
  })) save({ name, ...over });
  const { members } = await load();
  const drawn = memberCards([{ title: 'carded' }], members, NOW).map(({ member, status }) => [member.name, status]);
  assert.deepEqual(drawn, [['starting', 'working'], ['waiting', 'idle'], ['long', 'working'], ['done', 'done'], ['failed', 'stopped']]);
});

test("a roster card takes its member's state when no session file can give one, a Claude Code member's too, and a member whose service went silent says so", async () => {
  save({ state: 'waiting' });
  save({ name: 'silent', heartbeat: NOW - 3 * MINUTE });
  save({ name: 'claude', harness: 'claude-code', heartbeat: NOW - 3 * MINUTE });
  const { members } = await load();
  const said = (title: string, status: Card['status'] = 'working') => liveOf({ title, status }, members, NOW);
  assert.deepEqual(said('worker'), { value: 'waiting', move: 'waiting' });
  assert.deepEqual(said('worker', 'done'), { value: 'waiting' });
  assert.deepEqual(said('silent'), { value: 'not answering' });
  // The service runs a Claude Code member as any other (brigade-panel C34).
  assert.deepEqual(said('claude'), { value: 'not answering' });
  assert.equal(memberWord(members.find(m => m.name === 'claude')!, NOW), 'not answering');
});

test('GRIM-292: a working or idle card whose member ended moves to that end, as the panel groups it (brigade-panel C41)', async () => {
  save({ name: 'ended', state: 'done' });
  save({ name: 'halted', state: 'stopped' });
  const { members } = await load();
  const said = (title: string, status: Card['status']) => liveOf({ title, status }, members, NOW);
  assert.deepEqual(said('ended', 'working'), { value: 'done', move: 'done' });
  assert.deepEqual(said('ended', 'idle'), { value: 'done', move: 'done' });
  assert.deepEqual(said('halted', 'idle'), { value: 'stopped', move: 'stopped' });
  // A card already finished keeps its own status.
  assert.deepEqual(said('ended', 'done'), { value: 'done' });
  assert.deepEqual(said('halted', 'done'), { value: 'stopped' });
});

test('GRIM-292: the pane keeps the members the panel keeps: its own, and one left behind that a card is about; with no list yet, all', async () => {
  const mine = save({ name: 'mine' });
  save({ name: 'other', lead: 'c-other' });
  const left = save({ name: 'carded', leadGone: true, state: 'done' });
  save({ name: 'stray', leadGone: true, state: 'done' });
  const { members } = await load();
  assert.equal(members.find(m => m.name === 'carded')!.leadGone, true);
  assert.equal('leadGone' in members.find(m => m.name === 'mine')!, false);
  const cards = [{ title: 'carded' }];
  assert.deepEqual(scopedMembers(cards, members, new Set([mine.id]), NOW).map(m => m.id), [mine.id, left.id]);
  assert.equal(scopedMembers(cards, members, undefined, NOW), members);
  // What the pane then draws: the two counts the panel draws, not the other lead's or the stray.
  const scoped = scopedMembers(cards, members, new Set([mine.id]), NOW);
  assert.deepEqual(memberCards(cards, scoped, NOW).map(({ member }) => member.name), ['mine']);
  assert.deepEqual(liveOf({ title: 'carded', status: 'idle' }, scoped, NOW), { value: 'done', move: 'done' });
});
