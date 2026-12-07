// What the pane takes from the service's list of what waits on the owner (brigade/owner-waits.ts,
// docs/spec/0033-brigade-permission-policy.md, S5.2), and the ids of its own members (GRIM-292).

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { waitsOf } = await import('../brigade/owner-waits.ts');

test('GRIM-292: the list keeps the ids of its own members that have the shape of an id, and an older service\'s list has none', () => {
  const id = 'a'.repeat(32);
  assert.deepEqual(waitsOf(JSON.stringify({ hasKey: false, items: [], own: [id, 'B'.repeat(32), 'x', 5, '0'.repeat(65)] }))?.own, [id]);
  assert.equal(waitsOf(JSON.stringify({ hasKey: false, items: [] }))?.own, undefined);
  assert.equal(waitsOf(JSON.stringify({ hasKey: false, items: [], own: 'a' }))?.own, undefined);
});
