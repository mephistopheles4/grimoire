// The messages the service keeps of a member: brigade/messages.ts, at its own seam.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Kept } from '../brigade/messages.ts';

const kept = (...texts: string[]): Kept => ({ messages: texts.map((text, i) => ({ n: i + 1, at: i + 1, text })), isCut: false });

// What the owner writes to a member (GRIM-538) is kept beside what the member wrote.
const { keepOwner, keepPiece, keptIn, asOfRun } = await import('../brigade/messages.ts');
const RUN = '0123456789abcdef';

test("the owner's message is its own entry, and the member's next text starts another", () => {
  const record = kept('Working.');
  const entry = keepOwner(record, 'Keep the 36 px column.', 5, RUN, 'app');
  assert.deepEqual(entry, { n: 2, at: 5, text: 'Keep the 36 px column.', from: 'owner', surface: 'app', run: RUN });
  keepPiece(record, ' Kept it.', false, 6);
  assert.deepEqual(record.messages.map(({ n, text, from }) => [n, text, from]), [[1, 'Working.', undefined], [2, 'Keep the 36 px column.', 'owner'], [3, ' Kept it.', undefined]]);
});

test("the owner's entries count toward the same cap as the member's text", () => {
  const record = kept('a'.repeat(60000));
  keepOwner(record, 'b'.repeat(60000), 2, RUN, 'browser');
  assert.equal(record.isCut, true);
  assert.equal(record.messages.reduce((sum, { text }) => sum + text.length, 0), 100000);
  assert.equal(record.messages.at(-1)!.from, 'owner');
});

test("a file's new fields are read only in their exact shapes, and a file without them still reads", () => {
  const entry = { n: 1, at: 1, text: 'Hi.', from: 'owner', delivery: 'held', surface: 'pane', leadSaw: true, noLead: true, run: RUN };
  assert.deepEqual(keptIn(JSON.stringify({ messages: [entry], isCut: false })), { messages: [entry], isCut: false });
  assert.deepEqual(keptIn(JSON.stringify(kept('Old.'))), kept('Old.'));
  assert.deepEqual(keptIn(JSON.stringify({ messages: [{ n: 1, at: 1, text: 'x', extra: 'dropped' }], isCut: false })), kept('x'));
  for (const text of ['{"messages":[{"n":1', '[]', '{"messages":[{"n":1,"at":1,"text":2}],"isCut":false}']) assert.equal(keptIn(text), undefined, text);
  for (const bad of [{ from: 'lead' }, { delivery: 'sent' }, { surface: 'phone' }, { leadSaw: 'yes' }, { noLead: false }, { run: 'not hex' }, { run: 'a'.repeat(17) }]) {
    assert.equal(keptIn(JSON.stringify({ messages: [{ n: 1, at: 1, text: 'x', ...bad }], isCut: false })), undefined, JSON.stringify(bad));
  }
});

test('a message still held from an earlier run of the service reads as lost', () => {
  const record: Kept = { messages: [
    { n: 1, at: 1, text: 'a', from: 'owner', delivery: 'held', run: 'ffffffffffffffff' },
    { n: 2, at: 2, text: 'b', from: 'owner', delivery: 'paused', run: 'ffffffffffffffff' },
    { n: 3, at: 3, text: 'c', from: 'owner', delivery: 'held', run: RUN },
    { n: 4, at: 4, text: 'd', from: 'owner', delivery: 'delivered', run: 'ffffffffffffffff' },
  ], isCut: false };
  assert.deepEqual(asOfRun(record, RUN).messages.map(({ delivery }) => delivery), ['lost', 'lost', 'held', 'delivered']);
  assert.equal(record.messages[0].delivery, 'held');
});
