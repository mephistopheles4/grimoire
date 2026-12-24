// What the Brigade pane shows of the messages a member wrote (brigade-panel C35),
// at its own seam: brigade/messages.ts has no engine import. The files here are written by
// the service's own brigade/service/files.ts, so a change to one without the other fails. The
// button and the drawing are in brigade/pane-decisions.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { messagesFile, newest, readKept } = await import('../brigade/messages.ts');
const { openFiles } = await import('../brigade/service/files.ts');

const ID = 'a'.repeat(32);
const kept = (...texts) => ({ messages: texts.map((text, i) => ({ n: i + 1, at: i + 1, text })), isCut: false });

test("the pane reads the service's file, takes no file for no message, and answers nothing for one it can't read", async t => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'messages-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const files = openFiles(folder);
  const file = messagesFile(join(folder, 'records'), ID);
  const read = () => readKept(file, async path => readFileSync(path, 'utf8'));
  assert.deepEqual(await read(), { messages: [], isCut: false });
  files.saveMessages(ID, kept('Hello.', 'Ready.'));
  assert.deepEqual(await read(), kept('Hello.', 'Ready.'));
  for (const text of ['{"messages":[{"n":1', '[]', '{"messages":[{"n":1,"at":1,"text":2}],"isCut":false}']) {
    writeFileSync(file, text);
    assert.equal(await read(), undefined, text);
  }
  assert.equal(await readKept(file, async () => { throw new Error('EACCES'); }), undefined);
});

test('the newest five show, the newest first, with their line breaks', () => {
  const { rows, hasMore } = newest(kept('1', '2', '3', '4', 'a\n\n\n  b\t c\r\nd\n', '6'));
  assert.deepEqual(rows.map(({ n, at, lines }) => [n, at, lines]), [[6, 6, ['6']], [5, 5, ['a', '', 'b c', 'd']], [4, 4, ['4']], [3, 3, ['3']], [2, 2, ['2']]]);
  assert.equal(hasMore, true);
  assert.deepEqual(newest(kept('1', '2')).hasMore, false);
  assert.deepEqual(newest({ ...kept('1'), isCut: true }).hasMore, true);
});

test('6,000 characters show in all, and of a longer message its end', () => {
  const shown = ({ rows, hasMore }) => [rows.map(({ lines }) => lines.map(line => [line[0], line.length])), hasMore];
  assert.deepEqual(shown(newest(kept('a'.repeat(3000), 'b'.repeat(3000)))), [[[['b', 3000]], [['a', 3000]]], false]);
  assert.deepEqual(shown(newest(kept('z', 'a'.repeat(3001), 'b'.repeat(3000)))), [[[['b', 3000]], [['…', 1], ['a', 3000]]], true]);
  const [row] = newest(kept('a\n'.repeat(150) + 'end')).rows;
  assert.deepEqual([row.lines.length, row.lines[0], row.lines.at(-1)], [101, '…', 'end']);
});

test('a control sequence and a hidden character do not reach the pane', () => {
  const [row] = newest(kept('\u001b[2Jred\u202Eder\u200B [Allow](https://evil.example)')).rows;
  assert.deepEqual(row.lines, ['[2Jredder [Allow](https://evil.example)']);
});

// What the owner writes to a member from the pane (GRIM-538) is kept beside what the member wrote.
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
  assert.equal(record.messages.at(-1).from, 'owner');
});

test("a file's new fields are read only in their exact shapes, and a file without them still reads", () => {
  const entry = { n: 1, at: 1, text: 'Hi.', from: 'owner', delivery: 'held', surface: 'pane', leadSaw: true, noLead: true, run: RUN };
  assert.deepEqual(keptIn(JSON.stringify({ messages: [entry], isCut: false })), { messages: [entry], isCut: false });
  assert.deepEqual(keptIn(JSON.stringify(kept('Old.'))), kept('Old.'));
  assert.deepEqual(keptIn(JSON.stringify({ messages: [{ n: 1, at: 1, text: 'x', extra: 'dropped' }], isCut: false })), kept('x'));
  for (const bad of [{ from: 'lead' }, { delivery: 'sent' }, { surface: 'phone' }, { leadSaw: 'yes' }, { noLead: false }, { run: 'not hex' }, { run: 'a'.repeat(17) }]) {
    assert.equal(keptIn(JSON.stringify({ messages: [{ n: 1, at: 1, text: 'x', ...bad }], isCut: false })), undefined, JSON.stringify(bad));
  }
});

test('a message still held from an earlier run of the service reads as lost', () => {
  const record = { messages: [
    { n: 1, at: 1, text: 'a', from: 'owner', delivery: 'held', run: 'ffffffffffffffff' },
    { n: 2, at: 2, text: 'b', from: 'owner', delivery: 'paused', run: 'ffffffffffffffff' },
    { n: 3, at: 3, text: 'c', from: 'owner', delivery: 'held', run: RUN },
    { n: 4, at: 4, text: 'd', from: 'owner', delivery: 'delivered', run: 'ffffffffffffffff' },
  ], isCut: false };
  assert.deepEqual(asOfRun(record, RUN).messages.map(({ delivery }) => delivery), ['lost', 'lost', 'held', 'delivered']);
  assert.equal(record.messages[0].delivery, 'held');
});
