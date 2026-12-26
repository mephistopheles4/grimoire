// The Wisp settings and QR popovers stay inside the window at any width (GRIM-326). Both place their
// `right` by popRight in ../popover.mjs, and stand by placeBy; their width is min(340px, 100vw - 24px) from pop.css.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { placeBy, popRight } from '../popover.mjs';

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

/** Where a popover of `tall` px, borders included, stands in a window of 400 by 800 px by a button of 40 px whose top is at `top`. */
function placed(t: TestContext, tall: number, top: number) {
  Object.assign(globalThis, { innerWidth: 400, innerHeight: 800 });
  t.after(() => {
    for (const name of ['innerWidth', 'innerHeight']) delete (globalThis as Record<string, unknown>)[name];
  });
  const pop = { style: {} as Record<string, string>, offsetWidth: 340, scrollHeight: tall - 2, offsetHeight: 102, clientHeight: 100 };
  placeBy(pop, { top, bottom: top + 40, right: 380 });
  return pop.style;
}

for (const [says, tall, top, stands] of [
  ['that fits below its button stands 8 px under it', 600, 60, { top: '108px', bottom: 'auto', maxHeight: '680px' }],
  ['that is too long for below scrolls there while there is room enough', 900, 60, { top: '108px', bottom: 'auto', maxHeight: '680px' }],
  ['that fits only above stands 8 px over its button', 600, 700, { top: 'auto', bottom: '108px', maxHeight: '680px' }],
  ['that fits on neither side stands over the page from its top', 600, 400, { top: '12px', bottom: 'auto', maxHeight: '776px' }],
] as const) {
  test(`a popover ${says}`, t => {
    assert.deepEqual(placed(t, tall, top), { right: '20px', ...stands });
  });
}
