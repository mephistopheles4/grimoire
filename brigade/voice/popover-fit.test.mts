// The Wisp settings and QR popovers stay inside the window at any width (GRIM-326). Both place their
// `right` by popRight in wisp-settings.js; their width is min(340px, 100vw - 24px) from page.css.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./wisp-settings.js', import.meta.url), 'utf8');
const { popRight } = new Function(`${source}; return { popRight };`)();
const width = (view: number) => Math.min(340, view - 24);

for (const view of [320, 413, 1280]) {
  test(`at ${view} px, a popover by a button anywhere lies inside the window`, () => {
    for (const buttonRight of [40, 120, view / 2, view - 12]) {
      const right = popRight(view, buttonRight, width(view));
      const left = view - right - width(view);
      assert.ok(left >= 0 && right >= 0, `button at ${buttonRight}: left ${left}, right ${right}`);
    }
  });
}

test('with room, the popover stays flush with its button', () => {
  assert.equal(popRight(1280, 1000, 340), 280);
});
