// What the prompt box shows after /brigade (GRIM-172): the gray hint, and the
// rows offered while the owner types. brigade/command-hint.ts takes plain
// values and no engine import, so these run under `node --test`. That the mod
// hands both to the engine is tested in brigade/pane-levels.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { HINT, ROWS, brigadeRows } = await import('../brigade/command-hint.ts');
const { MODES, parseLevelCommand } = await import('../brigade/decisions.ts');
const { isAllowCommand, isBrowserCommand } = await import('../brigade/browser-panel.ts');

// The box with `|` at the cursor, as the engine describes it: the token is the
// run of characters that ends at the cursor and holds no whitespace.
const box = (drawn: string) => {
  const cursor = drawn.indexOf('|');
  const text = drawn.slice(0, cursor) + drawn.slice(cursor + 1);
  const token = /\S*$/.exec(text.slice(0, cursor))![0];
  return { text, cursor, token, start: cursor - token.length };
};
const offered = (drawn: string) => brigadeRows(box(drawn)).map(r => r.text);

test('the hint and the rows name the words /brigade reads, and no other', () => {
  const words = ROWS.map(r => r.text);
  assert.deepEqual(words, [...MODES, 'browser', 'allow']);
  assert.ok(isBrowserCommand('browser'));
  assert.ok(isAllowCommand('allow'));
  // The hint says of each mode what the command does with a goal: none, one it
  // can do without, or one it needs.
  const part = (mode: string) => {
    if (!('level' in parseLevelCommand(`${mode} a goal`)!)) return mode;
    return 'level' in parseLevelCommand(mode)! ? `${mode} [goal]` : `${mode} <goal>`;
  };
  assert.equal(HINT, `[${[...MODES.map(part), 'browser', 'allow'].join(' | ')}]`);
  for (const row of ROWS) assert.ok(row.description.length > 0, row.text);
});

test('/brigade t offers turbo, and each word is offered from its first letter, in either case', () => {
  assert.deepEqual(offered('/brigade t|'), ['turbo']);
  assert.deepEqual(offered('/brigade T|'), ['turbo']);
  assert.deepEqual(offered('/brigade m|'), ['manual']);
  assert.deepEqual(offered('/brigade  au|'), ['auto']);
  assert.deepEqual(offered('/brigade b|'), ['browser']);
});

test('nothing is offered for other text, for a whole word, or past the first word', () => {
  for (const drawn of [
    't|', 'brigade t|', '/brigade|', '/brigadet|', '/brigades t|', '/head-chef t|', 'say /brigade t|', 'x\n/brigade t|',
    '/brigade x|', '/brigade turbo|', '/brigade turbo b|', '/brigade auto m|',
    // The cursor is inside a word: taking a row would leave the rest of it behind.
    '/brigade t|urbo',
  ]) assert.deepEqual(offered(drawn), [], drawn);
});
