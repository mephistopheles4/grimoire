// What a hosted skill page decides, asked directly. `skill-pages-browser.test.mts` holds that the page asks it (GRIM-748).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterSend, schemeOf } from '../brigade/pages/page-decisions.mjs';

test('a page says that its send is in the chat only when it was taken, and else why not and what to do', () => {
  assert.deepEqual(afterSend({ ok: true }), { notice: 'Sent to chat.', isTaken: true, isKept: false });
  const refused = { ok: false, error: 'The chat refused it.', next: 'Send it again.' };
  assert.deepEqual(afterSend(refused), { notice: 'The chat refused it. NEXT: Send it again.', isTaken: false, isKept: false });
  assert.deepEqual(afterSend({ ok: false }), { notice: 'The send was refused, and no reason was given. NEXT: Send it again. If that fails too, tell the agent in the chat.', isTaken: false, isKept: false });
});

test('a refused send counts as kept only when the answer says so', () => {
  assert.equal(afterSend({ ok: false, error: 'No.', isKept: true }).isKept, true);
  assert.equal(afterSend({ ok: false, error: 'No.' }).isKept, false);
});

const FREE = { isChosen: false, hasOwnLook: false, appTheme: '', isSystemDark: false };

test("a page is in the app's theme whatever the system's is, and in the system's when the app names none", () => {
  for (const isSystemDark of [false, true]) {
    assert.equal(schemeOf({ ...FREE, appTheme: 'dark', isSystemDark }), 'dark');
    assert.equal(schemeOf({ ...FREE, appTheme: 'light', isSystemDark }), 'light');
    assert.equal(schemeOf({ ...FREE, isSystemDark }), isSystemDark ? 'dark' : 'light');
    assert.equal(schemeOf({ ...FREE, appTheme: 'sepia', isSystemDark }), isSystemDark ? 'dark' : 'light');
  }
});

test('a page keeps the scheme that the person chose, and one with a look of its own keeps that', () => {
  for (const kept of [{ isChosen: true }, { hasOwnLook: true }]) {
    for (const appTheme of ['', 'light', 'dark']) assert.equal(schemeOf({ ...FREE, ...kept, appTheme, isSystemDark: true }), undefined);
  }
});
