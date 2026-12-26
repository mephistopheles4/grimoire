// Who leads whom (./leadership.ts): the lead key and the one query for a lead's members
// (docs/spec/brigade-service/04-claims.md, C63).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOnConnection, isSameLead, leadKeyOf, membersOfLead, parseLeadKey } from './leadership.ts';
import type { DispatchRecord } from './files.ts';

const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const B = '0a1b2c3d-0000-4000-8000-00000000000b';
const NOW = 1_000_000;

const record = (name: string, lead: string, fields?: Partial<Record<keyof DispatchRecord, unknown>>) => ({ id: name, name, lead, leadGone: false, harness: 'codex', repository: 'owner/repo', state: 'working', stateAt: NOW, heartbeat: NOW, ...fields });
const names = (records: ReturnType<typeof record>[], asked: Partial<Parameters<typeof membersOfLead>[1]>) => membersOfLead(records as unknown as DispatchRecord[], { now: NOW, ...asked } as Parameters<typeof membersOfLead>[1]).map(({ name }) => name);

test('a lead key is its connection, and its conversation when it names one, the same in any case', () => {
  assert.equal(leadKeyOf('c-1'), 'c-1');
  assert.equal(leadKeyOf('c-1', A.toUpperCase()), `c-1:${A}`);
  assert.deepEqual(parseLeadKey('c-1'), { connection: 'c-1' });
  assert.deepEqual(parseLeadKey(`c-1:${A.toUpperCase()}`), { connection: 'c-1', conversation: A });
  assert.ok(isSameLead(`c-1:${A.toUpperCase()}`, `c-1:${A}`));
  assert.ok(!isSameLead(`c-1:${A}`, `c-2:${A}`) && !isSameLead(`c-1:${A}`, 'c-1'));
  assert.ok(isOnConnection('c-1', 'c-1') && isOnConnection(`c-1:${A}`, 'c-1') && !isOnConnection('c-11', 'c-1'));
});

// Holds brigade-service C63.
test('C63: a conversation has its own members on this connection and those it left on any, its id in any case', () => {
  const records = [
    record('own', `c-1:${A}`),
    record('old-case', `c-1:${A.toUpperCase()}`),
    record('left', `c-0:${A}`, { leadGone: true }),
    record('left-old-case', `c-0:${A.toUpperCase()}`, { leadGone: true }),
    record('elsewhere', `c-2:${A}`),
    record('other', `c-1:${B}`),
    record('other-left', `c-0:${B}`, { leadGone: true }),
    record('plain', 'c-1'),
  ];
  const mine = ['own', 'old-case', 'left', 'left-old-case'];
  assert.deepEqual(names(records, { connection: 'c-1', conversation: A }), mine);
  assert.deepEqual(names(records, { connection: 'c-1', conversation: A.toUpperCase() }), mine);
});

// Holds brigade-service C63.
test('C63: a lead with no conversation has its connection\'s members, and one left behind only when a card is about it', () => {
  const records = [record('own', 'c-1'), record('in-a-chat', `c-1:${A}`), record('left', 'c-0', { leadGone: true }), record('left-too', 'c-0', { leadGone: true })];
  assert.deepEqual(names(records, { connection: 'c-1' }), ['own']);
  assert.deepEqual(names(records, { connection: 'c-1', cards: [{ title: 'left' }] }), ['own', 'left']);
  // A card that its own member answers to brings back none that was left.
  assert.deepEqual(names([...records, record('own', 'c-0', { id: 'gone', leadGone: true })], { connection: 'c-1', cards: [{ title: 'own' }] }), ['own']);
});
