// Where a page's popover stands. This file keeps the rules of view-model.mjs, so that panel/assemble.ts can put it into a
// page's script: it imports nothing, touches no DOM and no Node, and exports only `export const` and `export function` at
// the start of a line.

/**
 * The CSS `right` of a popover by its button: flush with the button's right edge when there is room, and
 * else moved right so its left edge stays 12 px inside the window (GRIM-326). The voice pages' popovers use it, and the
 * phone room's on the Brigade page.
 * @param {number} viewWidth
 * @param {number} buttonRight
 * @param {number} popWidth
 */
export function popRight(viewWidth, buttonRight, popWidth) {
  return Math.max(12, Math.min(viewWidth - buttonRight, viewWidth - popWidth - 12));
}
