// brigade-service C80: which worktrees of a lead's ended members are listed as left behind.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { leftoversOf } from './leftovers.ts';
import type { DispatchRecord } from './files.ts';

const root = mkdtempSync(join(tmpdir(), 'brigade-leftovers-'));
after(() => rmSync(root, { recursive: true, force: true }));

let made = 0;
const record = (name: string, fields?: Partial<Record<keyof DispatchRecord, unknown>>) => ({ id: String(++made).padStart(32, '0'), name, worktree: join(root, name), state: 'done', stateAt: made, ...fields }) as DispatchRecord;
const named = (records: readonly DispatchRecord[]) => records.map(({ name }) => name);

// Holds brigade-service C80.
test('C80: an ended member whose worktree is there is listed, the last to end first, and is not once the folder is gone', () => {
  const own = ['done', 'stopped', 'failed', 'working', 'idle'].map(state => record(state, { state }));
  for (const { worktree } of own) mkdirSync(worktree);
  const [gone, file] = [record('gone'), record('file')];
  writeFileSync(file.worktree, '');
  const all = [...own, gone, file];
  assert.deepEqual(named(leftoversOf(all, all)), ['failed', 'stopped', 'done']);
  rmSync(own[1].worktree, { recursive: true });
  assert.deepEqual(named(leftoversOf(all, all)), ['failed', 'done']);
});

// Holds brigade-service C80.
test("C80: a folder is the newest member's of its name, so one that a live member, another lead's or a start that was taken back has had since is not listed", () => {
  const before = record('again');
  mkdirSync(before.worktree);
  assert.deepEqual(named(leftoversOf([before], [before])), ['again']);
  for (const since of [record('again', { state: 'working' }), record('again', { lead: 'another' }), record('again', { state: 'failed', isTakenBack: true })]) {
    for (const all of [[since, before], [before, since]]) assert.deepEqual(named(leftoversOf([before], all)), [], since.state);
  }
  // The earlier one's stop can work long after the name was used again.
  const working = record('again', { state: 'working' });
  const late: DispatchRecord = { ...before, state: 'stopped', stateAt: working.stateAt + 1 };
  for (const all of [[working, late], [late, working]]) assert.deepEqual(named(leftoversOf([late], all)), [], 'the live one has it');
  const unstopped = record('again', { state: 'failed', reason: 'stop' });
  assert.deepEqual(named(leftoversOf([unstopped], [unstopped])), [], 'its program may still run');
  const taken = record('again', { state: 'failed', isTakenBack: true });
  assert.deepEqual(named(leftoversOf([taken], [taken])), [], 'the folder the service took back is not there, so this one is not its own');
});
