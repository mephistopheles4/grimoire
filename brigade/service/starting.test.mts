// Tests of what the service keeps of the start that a press asked for (incantation C199).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openStarting } from './starting.ts';

const CHAT = '0b8f2c1e-0000-4000-8000-000000000001';
const MINUTE = 60_000;

/** A start pressed at 1000, on a clock of its own. */
function pressed() {
  const clock = { now: 1000 };
  const starting = openStarting(() => clock.now);
  starting.pressed(CHAT, 1000, true);
  const tell = (is: string, connection = 'window 1', more = {}) => starting.told(connection, { session: CHAT, at: 1000, is, ...more });
  return { clock, starting, tell, step: () => starting.now()?.step };
}

// Holds incantation C199.
test('a chat that says nothing for as long as a press counts is silent, a word that comes later still counts, and the failure goes after 5 minutes', () => {
  const { clock, tell, step } = pressed();
  clock.now = 10_999;
  assert.equal(step(), 'asked');
  clock.now = 11_000;
  assert.equal(step(), 'silent');
  assert.equal(tell('taken'), true);
  assert.equal(step(), 'taken');
  const other = pressed();
  other.clock.now = 11_000 + 5 * MINUTE - 1;
  assert.equal(other.step(), 'silent');
  other.clock.now++;
  assert.equal(other.step(), undefined);
});

// Holds incantation C202.
test('a press counts for 10 seconds, and one that failed is over', () => {
  const late = pressed();
  late.clock.now = 11_001;
  assert.equal(late.starting.stands('window 1', { session: CHAT, at: 1000, take: true }), false);
  const { starting, tell } = pressed();
  assert.equal(starting.stands('window 1', { session: CHAT, at: 1000, take: true }), true);
  tell('failed');
  assert.equal(starting.stands('window 1', { session: CHAT, at: 1000 }), false);
});

// Holds incantation C199.
test('a chat that told a step may take as long as it needs, and nothing is told after it failed', () => {
  const { clock, tell, step, starting } = pressed();
  tell('busy');
  clock.now += 60 * MINUTE;
  assert.equal(step(), 'busy');
  tell('failed');
  assert.deepEqual([tell('taken'), starting.left('window 1'), step()], [false, false, 'failed']);
  clock.now += 5 * MINUTE;
  assert.equal(step(), undefined);
});

// Holds incantation C202.
test('a chat that reloads keeps its press, which no window can take a second time, and its open mic is not forgotten', () => {
  const { tell, starting } = pressed();
  const asks = (connection: string, more = {}) => starting.stands(connection, { session: CHAT, at: 1000, ...more });
  assert.equal(starting.now()?.canCancel, true);
  assert.equal(asks('window 1', { take: true }), true);
  tell('busy', 'window 1', { isOpen: true });
  starting.left('window 1');
  starting.voiceCameOn();
  assert.deepEqual([starting.now()?.step, starting.now()?.isOpen], ['lost', true]);
  assert.equal(asks('window 2', { take: true }), false);
  assert.equal(asks('window 3'), true);
  assert.equal(asks('window 2'), false);
  tell('taken', 'window 3', { isOpen: true });
  assert.deepEqual([starting.now()?.step, starting.now()?.canCancel], ['taken', true]);
});

// Holds incantation C202.
test('a start of a chat with an older mod, which takes no press, cannot be taken back once the chat is at it', () => {
  const { tell, starting } = pressed();
  tell('busy');
  assert.equal(starting.now()?.canCancel, undefined);
});

// Holds incantation C199.
test('a chat that lost its connection goes on with its steps on the next one, and another window of it leaves without a trace', () => {
  const { tell, step, starting } = pressed();
  tell('taken');
  assert.deepEqual([starting.left('window 2'), step()], [false, 'taken']);
  assert.deepEqual([starting.left('window 1'), step()], [true, 'lost']);
  assert.equal(tell('starting', 'window 3'), true);
  assert.equal(step(), 'starting');
});
