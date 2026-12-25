// How Wisp draws a skill's mark, and that every skill's mark can be drawn.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { isDue, strokesAt } from '../src/scripts/wisp/ink.mts';

test('it draws one stroke after another, and all of them by the end', () => {
  assert.deepEqual(strokesAt([10, 30], 0), { drawn: [0, 0], pen: 0 });
  assert.deepEqual(strokesAt([10, 30], 0.125), { drawn: [5, 0], pen: 0 });
  assert.deepEqual(strokesAt([10, 30], 0.5), { drawn: [10, 10], pen: 1 });
  assert.deepEqual(strokesAt([10, 30], 1), { drawn: [10, 30], pen: 1 });
});

test('a mark is due once it is wholly on screen and off the bottom edge, or has been in view for half a second', () => {
  const at = (top, seconds) => isDue({ top, bottom: top + 56 }, 800, seconds);
  assert.equal(at(456, 0), true);
  assert.equal(at(700, 0), false, 'too near the bottom edge');
  assert.equal(at(700, 0.5), true);
  assert.equal(at(780, 0.5), true, 'half in view');
  assert.equal(at(-20, 0), false, 'half gone at the top');
  assert.equal(at(801, 9), false, 'below the window');
  assert.equal(at(-56, 9), false, 'above the window');
});

test('the mark of every skill has strokes to draw', () => {
  const marks = new URL('../src/marks/', import.meta.url);
  // grimoire's own mark is a filled one, and stands by no skill.
  const files = readdirSync(marks).filter(f => f.endsWith('.svg') && f !== 'grimoire.svg');
  assert.ok(files.length >= 7);
  for (const f of files) assert.match(readFileSync(new URL(f, marks), 'utf8'), /\bstroke="(?!none)/, f);
});
