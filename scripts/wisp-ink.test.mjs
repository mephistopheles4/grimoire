// How Wisp draws a skill's mark, and that every skill's mark can be drawn.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { strokesAt } from '../src/scripts/wisp/ink.mts';

test('it draws one stroke after another, and all of them by the end', () => {
  assert.deepEqual(strokesAt([10, 30], 0), { drawn: [0, 0], pen: 0 });
  assert.deepEqual(strokesAt([10, 30], 0.125), { drawn: [5, 0], pen: 0 });
  assert.deepEqual(strokesAt([10, 30], 0.5), { drawn: [10, 10], pen: 1 });
  assert.deepEqual(strokesAt([10, 30], 1), { drawn: [10, 30], pen: 1 });
});

test('the mark of every skill has strokes to draw', () => {
  const marks = new URL('../src/marks/', import.meta.url);
  // grimoire's own mark is a filled one, and stands by no skill.
  const files = readdirSync(marks).filter(f => f.endsWith('.svg') && f !== 'grimoire.svg');
  assert.ok(files.length >= 7);
  for (const f of files) assert.match(readFileSync(new URL(f, marks), 'utf8'), /\bstroke="(?!none)/, f);
});
