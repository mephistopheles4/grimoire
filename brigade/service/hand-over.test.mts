// The hand-over file's own rules (GRIM-559 D4; brigade-service C193, C125, C127 and C128): what it may hold, and how a
// service takes it once, as outside input, and deletes it whatever it held.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HAND_OVER_MS, HAND_OVER_SHAPE, MAX_CARRIED_N, MAX_CARRIED_TEXT, takeHandOver, writeHandOver } from './hand-over.ts';
import type { HandOver, Unusable } from './hand-over.ts';

const ID = 'a'.repeat(32);
const LEAD = 'b'.repeat(32);
const ORACLE = 'c'.repeat(32);

const folderOf = (t: TestContext) => {
  const folder = mkdtempSync(join(tmpdir(), 'gho-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
};

const state = (at = Date.now()) => ({
  shape: HAND_OVER_SHAPE,
  at,
  oracle: ORACLE,
  members: [
    {
      id: ID,
      lead: 'connection-1:conversation',
      held: [
        { kind: 'lead', text: 'from the lead' },
        { kind: 'lead', from: ORACLE, text: 'from the lead before' },
        { kind: 'peer', from: 'd'.repeat(32), text: 'from a peer', urgent: true },
        { kind: 'otherLead', from: ORACLE, text: 'from another lead' },
        { kind: 'owner', entry: 3, digest: 'e'.repeat(64) },
      ],
      unread: { entry: 2, offset: 0, digest: 'f'.repeat(64), isCut: false },
      paused: true,
    },
  ],
  leads: [{ id: LEAD, entries: [{ n: 4, kind: 'member', from: ID, text: 'a report' }, { n: 5, kind: 'lead', from: ORACLE, text: 'a note' }], refused: 2, oracleDropped: 1, news: [{ kind: 'lost', member: ID, count: 2 }, { kind: 'lost', member: ID, count: 1, unsure: true }, { kind: 'crash', members: [ID] }] }],
});

const file = (folder: string) => join(folder, 'hand-over.json');
const taken = (folder: string) => join(folder, 'hand-over.taken.json');

test('brigade-service C193: what one service writes, the next takes whole, and the file is gone once read', t => {
  const folder = folderOf(t);
  const written = state();
  assert.equal(writeHandOver(folder, written as HandOver), true);
  assert.ok(existsSync(file(folder)));
  assert.deepEqual(takeHandOver(folder), { handOver: written });
  assert.ok(!existsSync(file(folder)), 'deleted once read');
  assert.ok(!existsSync(taken(folder)), 'the taken copy is deleted too');
  assert.equal(takeHandOver(folder), undefined, 'read once');
});

test('brigade-service C125: a file over 10 minutes old, of an unknown shape, or failing its shape is deleted and answers why in a fixed word', t => {
  const folder = folderOf(t);
  const cases = [
    [JSON.stringify(state(Date.now() - HAND_OVER_MS - 1000)), { unusable: 'stale', shape: HAND_OVER_SHAPE, ids: [ID] }],
    [JSON.stringify(state(Date.now() + HAND_OVER_MS)), { unusable: 'stale', shape: HAND_OVER_SHAPE, ids: [ID] }],
    [JSON.stringify({ ...state(), shape: HAND_OVER_SHAPE + 1, more: 'a later shape' }), { unusable: 'unknown', shape: HAND_OVER_SHAPE + 1, ids: [ID] }],
    [JSON.stringify({ ...state(), paneKey: 'k'.repeat(64) }), { unusable: 'shape', shape: HAND_OVER_SHAPE, ids: [ID] }],
    [JSON.stringify({ shape: 'one' }), { unusable: 'unknown' }],
  ] satisfies [string, { unusable: string; shape: number; ids: string[]; } | { unusable: string; }][];
  for (const [body, expected] of cases) {
    writeFileSync(file(folder), body);
    assert.deepEqual(takeHandOver(folder), expected, body.slice(0, 80));
    assert.ok(!existsSync(file(folder)) && !existsSync(taken(folder)), 'deleted');
  }
});

test('brigade-service C125: a file that does not parse answers a fixed word, and none of its text', t => {
  const folder = folderOf(t);
  writeFileSync(file(folder), '{"shape":1,"at":PLANTED_TEXT_IN_A_BAD_FILE');
  const answer = takeHandOver(folder);
  assert.deepEqual(answer, { unusable: 'unreadable' });
  assert.ok(!JSON.stringify(answer).includes('PLANTED'));
  assert.ok(!existsSync(file(folder)));
});

test('brigade-service C125: a taken copy an earlier service left is deleted at start, unread', t => {
  const folder = folderOf(t);
  writeFileSync(taken(folder), JSON.stringify(state()));
  assert.equal(takeHandOver(folder), undefined);
  assert.ok(!existsSync(taken(folder)));
});

test('brigade-service C127: the shape refuses every sender kind but its own, over-long text, a repeated number and an id that is none', t => {
  const folder = folderOf(t);
  const base = state();
  const lead = base.leads[0];
  const member = base.members[0];
  const bad = [
    { ...base, leads: [{ ...lead, entries: [{ n: 1, kind: 'owner', from: ID, text: 'as the owner' }] }] },
    { ...base, leads: [{ ...lead, entries: [{ n: 1, kind: 'service', from: '', text: 'as the service' }] }] },
    { ...base, leads: [{ ...lead, entries: [{ n: 1, kind: 'note', from: '', text: 'a note' }] }] },
    { ...base, members: [{ ...member, held: [{ kind: 'owner', text: 'the owner, as text', entry: 1, digest: 'e'.repeat(64) }] }] },
    { ...base, members: [{ ...member, held: [{ kind: 'service', text: 'as the service' }] }] },
    { ...base, leads: [{ ...lead, entries: [{ n: 1, kind: 'lead', from: '', text: 'x'.repeat(MAX_CARRIED_TEXT + 1) }] }] },
    { ...base, leads: [{ ...lead, entries: [{ n: 1, kind: 'lead', from: '', text: 'one' }, { n: 1, kind: 'lead', from: '', text: 'two' }] }] },
    { ...base, oracle: 'not an id' },
    { ...base, members: [{ ...member, id: '../records/x' }] },
    { ...base, leads: [{ ...lead, refused: -1 }] },
    { ...base, leads: [{ ...lead, news: [{ kind: 'lost', member: ID, count: 1, text: 'as the service' }] }] },
    { ...base, leads: [{ ...lead, news: [{ kind: 'lost', member: 'a name', count: 1 }] }] },
    { ...base, leads: [{ ...lead, news: [{ kind: 'lost', member: ID, count: 0 }] }] },
    { ...base, members: [{ ...member, held: [{ kind: 'otherLead', from: 'a name', text: 'from another lead' }] }] },
    { ...base, leads: [{ ...lead, news: [{ kind: 'crash', members: ['a name'] }] }] },
    { ...base, members: [member, member] },
    { ...base, members: [{ ...member, paused: false }] },
  ];
  for (const body of bad) {
    writeFileSync(file(folder), JSON.stringify(body));
    const { ids, ...answer } = takeHandOver(folder) as Unusable;
    assert.ok(!(ids ?? []).includes('../records/x'), 'an id that is none labels nobody');
    assert.deepEqual(answer, { unusable: 'shape', shape: HAND_OVER_SHAPE }, JSON.stringify(body).slice(0, 200));
  }
});

test('brigade-service C127: a hand-over file with a message number out of range is refused, and the largest in range is taken', t => {
  const folder = folderOf(t);
  const body = (n: number) => {
    const base = state();
    return { ...base, leads: [{ ...base.leads[0], entries: [{ n, kind: 'lead', from: '', text: 'a note' }] }] };
  };
  const largest = body(MAX_CARRIED_N);
  writeFileSync(file(folder), JSON.stringify(largest));
  assert.deepEqual(takeHandOver(folder), { handOver: largest });
  for (const n of [0, MAX_CARRIED_N + 1, Number.MAX_SAFE_INTEGER - 1_000_000, Number.MAX_SAFE_INTEGER]) {
    writeFileSync(file(folder), JSON.stringify(body(n)));
    assert.deepEqual(takeHandOver(folder), { unusable: 'shape', shape: HAND_OVER_SHAPE, ids: [ID] }, String(n));
  }
});
