// Where a page's popover stands. This file keeps the rules of view-model.mjs, so that panel/assemble.ts can put it into a
// page's script: it imports nothing, and exports only `export const` and `export function` at the start of a line. `placeBy`
// runs in a page alone.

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

/**
 * Stands the open popover `pop` by its button, whose box is `at`: below it when it fits, else on the side with more room,
 * and else over the page from its top. Its height is read from what it holds, with its limit left on: without the limit it
 * could scroll less far for a moment, and the browser would pull it back from where the reader had scrolled (GRIM-788).
 */
export function placeBy(pop, at) {
  pop.style.right = `${popRight(innerWidth, at.right, pop.offsetWidth)}px`
  const most = innerHeight - 24
  const tall = Math.min(pop.scrollHeight + pop.offsetHeight - pop.clientHeight, most)
  const below = innerHeight - at.bottom - 20
  const above = at.top - 20
  if (below >= tall || (below >= above && below >= 360)) Object.assign(pop.style, { top: `${at.bottom + 8}px`, bottom: 'auto', maxHeight: `${below}px` })
  else if (above >= tall) Object.assign(pop.style, { top: 'auto', bottom: `${innerHeight - at.top + 8}px`, maxHeight: `${above}px` })
  else Object.assign(pop.style, { top: '12px', bottom: 'auto', maxHeight: `${most}px` })
}
