// The panel's motion (DESIGN.md, X6). The page is laid out in its new place at once, and then what changed is
// moved there from where it was seen, down the page only, by transform, opacity and clip alone. The renderer in
// draw.js tells it what comes, goes and changes, and `render` in panel.js when a drawing starts and ends.
// Where nothing can be animated there is no motion, and the page draws as it is.
function movement(root, redraw) {
  'use strict';
  if (!root.animate || !root.getAnimations) return undefined;

  const MS = { arrive: 320, leave: 260, state: 320, fold: 280, chat: 280, message: 320, now: 240 };
  const TRAVEL = 8;
  const EASING = 'cubic-bezier(0.16, 1, 0.3, 1)';
  // What a change can push from its place. In a chat that is its messages, and never its line or its box.
  const MOVERS = 'main .view:not(.chat-view) > *, main .view:not(.chat-view) > section > *, main .rows > li, main .card > .grow > *, main .entry > .grow > *, main .conversation > *, main .conversation > ul > li';
  // The foot stands still, but for a press that opens or closes its Autonomy part (A9).
  const FOOT = 'footer, footer .autonomy > h3';
  const PAGES = 'main.views, .chat-view, section.chat, .autonomy > div';
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  const ghosts = new Map(); // what has left and is still seen, by element
  const skins = new Map(); // the card of each fill that grows or shrinks
  const glides = new WeakMap();
  let isDrawing = false;
  let was = new Map(); // where each part stood before this drawing
  let pages = new Map(); // and each whole page and chat, and the Autonomy levels, which a drawing can move before it is let go
  let views = new Set(); // the views that showed before it
  let wasShut; // whether the Autonomy part was closed before it
  let causes = [];
  let entered = [];
  let left = [];
  let changed = [];
  let swapped = [];

  const isGone = node => !node.isConnected || node.closest('[data-ghost]') !== null;
  const isShut = () => root.querySelector('.autonomy')?.matches('.shut');
  const hasFolded = () => wasShut !== undefined && wasShut !== isShut();
  /** How much of a part is seen now, from 0 to 1. What comes and goes is cut by the same share as it fades. */
  const shownOf = node => Number(getComputedStyle(node).opacity);
  const play = (node, frames, duration, more) => node.animate(frames, { duration, easing: EASING, ...more });

  function kindOf(node, parent, isLeaving) {
    if (node.nodeType !== 1) return undefined;
    // On a narrow page the chat and the list take each other's place. The new one is told of first.
    if (node.matches('main.views')) return (isLeaving ? entered.some(one => one.parent === parent && one.kind === 'chat') : [...parent.children].some(one => one !== node && one.matches('main.views') && !isGone(one))) ? 'chat' : undefined;
    if (parent.matches('.autonomy')) return node.matches('div') && hasFolded() ? 'fold' : undefined;
    if (!parent.closest('main') || isGone(parent)) return undefined;
    if (node.matches('.chat-view, section.chat')) return 'chat';
    const view = parent.closest('.view');
    if (view && (view.hidden || !views.has(view))) return undefined;
    if (node.matches('li')) {
      if (parent.matches('.rows')) return isLeaving ? 'leave' : 'arrive';
      return parent.parentElement.matches('.conversation') ? 'message' : undefined;
    }
    if (node.matches('.chat-now')) return 'now';
    if (parent.closest('.chat')) return undefined;
    if (node.matches('section')) return isLeaving ? 'leave' : 'arrive';
    return node.matches('div, p, ul, dl, article') ? 'fold' : undefined;
  }

  function bury(node) {
    const one = ghosts.get(node);
    if (!one) return;
    ghosts.delete(node);
    node.remove();
    if (![...ghosts.values()].some(({ parent }) => parent === one.parent)) one.parent.style.removeProperty('position');
  }

  /** Takes a part out of the page's flow, as it was seen, and out of the reach of the keyboard, a screen reader and the page's own code. */
  function freeze(node, name, parent, rect, isPage) {
    const { padding, borderTopWidth, borderTopColor } = getComputedStyle(node);
    const height = isPage ? Math.max(0, Math.min(rect.height, Math.min(innerHeight, pages.get(parent)?.bottom ?? innerHeight) - rect.top)) : rect.height;
    Object.assign(node.style, {
      padding, borderTopWidth, borderTopColor, position: 'absolute', margin: '0', inset: '0 auto auto 0', width: `${rect.width}px`, height: `${height}px`,
      // The wide page's chat scrolls in itself, and stays where it was scrolled to.
      ...(isPage && !node.matches('.chat-view') ? { overflow: 'clip' } : {}),
    });
    node.inert = true;
    node.setAttribute('aria-hidden', 'true');
    node.setAttribute('data-ghost', '');
    for (const one of [node, ...node.querySelectorAll('[id], [data-request]')]) {
      one.removeAttribute('id');
      one.removeAttribute('data-request');
    }
    ghosts.set(node, { parent, name });
  }

  function before() {
    isDrawing = !document.hidden;
    was = new Map();
    pages = new Map();
    views = new Set();
    [causes, entered, left, changed, swapped] = [[], [], [], [], []];
    if (!isDrawing) return;
    wasShut = isShut();
    for (const node of root.querySelectorAll(`${MOVERS}, ${FOOT}`)) if (!isGone(node)) was.set(node, { rect: node.getBoundingClientRect(), isPicked: node.matches('.picked') });
    for (const node of root.querySelectorAll(PAGES)) if (!isGone(node)) pages.set(node, node.getBoundingClientRect());
    for (const view of root.querySelectorAll('.view:not([hidden])')) views.add(view);
  }

  function enter(node, parent, name) {
    const kind = isDrawing ? kindOf(node, parent, false) : undefined;
    if (!kind) return;
    causes.push(kind);
    // The same part is still leaving: it turns round from where it is.
    let shown = 0;
    for (const [ghost, one] of [...ghosts]) {
      if (one.parent !== parent || one.name !== name) continue;
      shown = shownOf(ghost);
      bury(ghost);
    }
    entered.push({ node, parent, kind, shown });
  }

  /** Says whether the part stays for a moment, to be seen going. */
  function leave(node, parent, name) {
    const kind = isDrawing ? kindOf(node, parent, true) : undefined;
    if (!kind) return false;
    causes.push(kind);
    if (calm.matches) return false;
    const rect = was.get(node)?.rect ?? pages.get(node) ?? node.getBoundingClientRect();
    if (rect.height === 0 || rect.bottom < 0 || rect.top > innerHeight) return false;
    const shown = shownOf(node);
    freeze(node, name, parent, rect, kind === 'chat');
    if (parent.lastChild !== node) parent.append(node);
    left.push({ node, parent, rect, kind, shown });
    return true;
  }

  /** Some words are about to change: on the "now" line and the stage, the old ones stay a moment as the new ones come. */
  function text(words) {
    const node = words.parentElement;
    if (!isDrawing || !node?.matches('.chat-now-label, .chat-stage > .clip') || isGone(node)) return;
    causes.push('now');
    swapped.push(node);
    if (calm.matches) return;
    const old = node.cloneNode(true);
    const parent = node.parentElement;
    const rect = node.getBoundingClientRect();
    parent.append(old);
    freeze(old, undefined, parent, rect, false);
    left.push({ node: old, parent, rect, kind: 'now', shown: 1, isSwap: true });
  }

  function state(node) {
    if (!isDrawing) return;
    causes.push('state');
    changed.push(node);
  }

  /** The first of a part's children, from `node` on, that the renderer drew and has not let go. */
  function next(node) {
    while (node && (ghosts.has(node) || skins.has(node))) node = node.nextSibling;
    return node;
  }

  /** An opened card's fill grows and shrinks with the card. It is an element of its own, so nothing is laid out again. */
  function fillCard(card, old, rect, duration) {
    const isPicked = card.matches('.picked');
    const known = [...skins].find(([, one]) => one === card)?.[0];
    const { height, opacity } = known ? getComputedStyle(known) : { height: `${old.rect.height}px`, opacity: old.isPicked ? 1 : 0 };
    skins.delete(known);
    known?.remove();
    const skin = document.createElement('span');
    skin.setAttribute('class', isPicked ? 'skin' : 'skin shrinks');
    card.append(skin);
    card.setAttribute('data-skinned', '');
    skins.set(skin, card);
    play(skin, [{ height, opacity }, { height: `${rect.height}px`, opacity: isPicked ? 1 : 0 }], duration, { fill: 'forwards' }).onfinish = () => {
      if (!skins.delete(skin)) return;
      skin.remove();
      card.removeAttribute('data-skinned');
    };
  }

  function after() {
    if (!isDrawing) return;
    isDrawing = false;
    const isCalm = calm.matches;
    const glide = MS[causes[0] ?? 'state'];

    // All is read first, then written.
    const seen = new Map(); // how far from its new place each part is seen at the start
    const around = node => {
      for (let up = node.parentElement; up && up !== root; up = up.parentElement) if (seen.has(up)) return seen.get(up);
      return 0;
    };
    const isFootMoving = hasFolded();
    const isInSight = rect => rect.bottom > -60 && rect.top < innerHeight + 60;
    const moves = [];
    const cards = [];
    for (const [node, old] of isCalm ? [] : was) {
      if (isGone(node) || (!isFootMoving && node.matches(FOOT))) continue;
      const rect = node.getBoundingClientRect();
      const base = around(node);
      const far = old.rect.y - rect.y;
      const own = far - base;
      const isMoved = Math.abs(own) > 0.5 && Math.abs(own) <= innerHeight && rect.width > 0 && old.rect.width > 0 && (isInSight(rect) || isInSight(old.rect));
      seen.set(node, isMoved ? far : base);
      if (isMoved) moves.push({ node, y: own + new DOMMatrixReadOnly(getComputedStyle(node).transform).f });
      const isPicked = node.matches('.picked');
      if (node.matches('.card') && (isPicked !== old.isPicked || (isPicked && Math.abs(old.rect.height - rect.height) > 0.5))) cards.push([node, old, rect]);
    }
    // As older messages glide up, a new one comes into sight from its foot.
    const isTalkUp = [...seen].some(([node, y]) => Math.abs(y) > 0.5 && node.matches('.conversation > ul, .conversation > ul > li'));
    // Only its height is uncovered: a card's buttons start 44 px to the left of the part they come in with (GRIM-787).
    const cut = (node, by) => (isTalkUp && node.closest('.conversation') ? `inset(${by}px -100vw -12px)` : `inset(-12px -100vw ${by}px)`);
    const comes = entered.filter(({ node }) => node.isConnected).map(one => ({ ...one, height: one.node.offsetHeight }));
    const goes = left.filter(({ node }) => ghosts.has(node)).map(one => {
      if (getComputedStyle(one.parent).position === 'static') one.parent.style.position = 'relative';
      const at = one.node.getBoundingClientRect();
      return { ...one, x: one.rect.x - at.x, y: one.rect.y - at.y - around(one.node) };
    });

    const placed = [];
    for (const { node, y } of moves) {
      const old = glides.get(node);
      const glideOf = play(node, [{ transform: `translateY(${y}px)` }, { transform: 'none' }], glide);
      glides.set(node, glideOf);
      placed.push(glideOf);
      old?.cancel();
    }
    for (const { node, kind, shown, height } of comes) {
      const away = 1 - shown;
      const from = { opacity: shown };
      const to = { opacity: 1 };
      if (!isCalm && kind === 'chat') {
        const way = node.matches('section.chat') ? 0 : node.matches('.talking, .chat-view') ? 1 : -1;
        from.transform = `translateX(${way * 3 * TRAVEL * away}px)`;
        to.transform = 'none';
      } else if (!isCalm) {
        const rise = { arrive: 1, message: 1, now: 0.5 }[kind] ?? 0;
        from.transform = `translateY(${rise * TRAVEL * away}px)`;
        to.transform = 'none';
        // The clip is an animation of its own: in one with the rest, many changes in a row crashed the page in Chromium 156.
        placed.push(play(node, [{ clipPath: cut(node, away * height) }, { clipPath: cut(node, -12) }], MS[kind]));
        // A card's buttons stand at its foot, which is uncovered last: they show once nothing cuts them (GRIM-787).
        if (kind === 'fold') for (const acts of node.querySelectorAll('.card-acts')) play(acts, [{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], MS.fold, { easing: 'linear' });
      }
      placed.push(play(node, [from, to], MS[kind]));
    }
    // The views that come back beside the list as a chat closes.
    if (causes.includes('chat')) for (const view of root.querySelectorAll('.view:not([hidden], .chat-view)')) if (views.size > 0 && !views.has(view) && !isGone(view) && !comes.some(({ node }) => node.contains(view))) play(view, [{ opacity: 0 }, { opacity: 1 }], MS.chat);

    for (const { node, kind, shown, x, y, rect, isSwap } of goes) {
      Object.assign(node.style, { left: `${x}px`, top: `${y}px` });
      if (kind !== 'chat') for (const acts of node.querySelectorAll('.card-acts')) acts.style.visibility = 'hidden';
      const frames = kind === 'chat' ? [{ opacity: shown, offset: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 0, offset: 1 }]
        : isSwap ? [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateY(${-TRAVEL / 2}px)` }]
          : [{ opacity: shown, clipPath: cut(node, (1 - shown) * rect.height) }, { opacity: 0, clipPath: cut(node, rect.height) }];
      play(node, frames, kind === 'now' ? MS.now : glide, { fill: 'forwards' }).onfinish = () => bury(node);
    }
    for (const [card, old, rect] of cards) fillCard(card, old, rect, glide);
    for (const card of changed) for (const one of card.querySelectorAll('.sign, .facts > span:first-child')) play(one, [{ opacity: 0, offset: 0 }], MS.state);
    for (const node of swapped) play(node, [{ opacity: 0, transform: isCalm ? 'none' : `translateY(${TRAVEL / 2}px)` }, { opacity: 1, transform: 'none' }], MS.now);

    // A request's buttons count as still where they were last drawn (P3), so the page is drawn once more when they are in their place.
    if (placed.length > 0 && root.querySelector('[data-request]')) Promise.allSettled(placed.map(({ finished }) => finished)).then(() => setTimeout(redraw, 30));
  }

  return { before, after, enter, leave, text, state, next };
}
