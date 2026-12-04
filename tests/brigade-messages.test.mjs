// What the Brigade pane shows of the messages a member wrote (docs/spec/0026-brigade-member-messages.md,
// S5), at its own seam: brigade/messages.ts has no engine import. The files here are written by
// the service's own brigade/service/files.ts, so a change to one without the other fails. The
// button and the drawing are in brigade/set-roster.test.ts.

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
