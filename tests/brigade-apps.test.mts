// Tests of brigade/apps.mjs, the one table of what each app can do (GRIM-655).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameOf, pageOf, viewOf } from '../brigade/apps.mjs';

test('an app that is not in the table, none, and a name that every object has get no page and no name', () => {
  for (const app of [undefined, null, '', 'gemini', 'Codex', 'constructor', '__proto__', 'toString', ['codex'], 7]) {
    assert.deepEqual([pageOf(app), nameOf(app), viewOf(app)], [undefined, undefined, undefined], String(app));
  }
});
