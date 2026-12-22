// The motion layer. `fill` in draw.js tells it what came, went and changed; `render` in panel.js tells it when a
// drawing starts and ends. Between the two it measures, and then it moves what moved from where it was seen.
const motion = (() => {
  const EASES = { soft: 'cubic-bezier(0.16, 1, 0.3, 1)', crisp: 'cubic-bezier(0.2, 0, 0, 1)', even: 'cubic-bezier(0.4, 0, 0.2, 1)' };
  const DEFAULTS = {
    isOn: true, isReduced: matchMedia('(prefers-reduced-motion: reduce)').matches, slow: 1, ease: 'soft', travel: 8, bar: 'track',
    kinds: {
      arrive: { on: true, ms: 320 }, leave: { on: true, ms: 260 }, state: { on: true, ms: 320 }, fold: { on: true, ms: 280 },
      chat: { on: true, ms: 280 }, message: { on: true, ms: 320 }, now: { on: true, ms: 240 }, tick: { on: true, ms: 200 },
    },
  };
  const set = structuredClone(DEFAULTS);
  // What can be pushed from its place.
  const MOVERS = 'main .view > *, main .view > section > *, main .rows > li, main .card > .grow > *, main .entry > .grow > *, main .conversation > *, main .conversation > ul > li';
  const ZERO = { x: 0, y: 0 };

  const isActive = kind => set.isOn && set.kinds[kind].on;
  const lasts = kind => set.kinds[kind].ms * set.slow;
  const timing = duration => ({ duration, easing: EASES[set.ease] });
  /** How far a running animation has come, from 0 to 1, with its easing. */
  const cameTo = animation => animation?.effect?.getComputedTiming().progress ?? 1;

  let isDrawing = false;
  let was = new Map();
  let visible = new Set();
  let entered = [];
  let left = [];
  let changed = [];
  let swapped = [];
  let causes = new Set();
  const ghosts = new Map(); // what has left and is still seen, by element
  const gliding = new WeakMap();
  const entering = new WeakMap();
  const skins = new Map();

  function kindOf(node, parent, isLeaving) {
    if (node.nodeType !== 1) return undefined;
    if (node.matches('main')) return node.matches('.views') && [...parent.children].some(one => one !== node && one.matches('main.views') && !ghosts.has(one)) || (isLeaving && node.matches('.views')) ? 'chat' : undefined;
    if (!parent.closest('main') || parent.closest('[data-ghost]')) return undefined;
    if (node.matches('.chat-view, section.chat')) return 'chat';
    const view = parent.closest('.view');
    if (view && (view.hidden || !visible.has(view))) return undefined;
    if (node.matches('li')) {
      if (parent.matches('.rows')) return isLeaving ? 'leave' : 'arrive';
      return parent.parentElement?.matches('.conversation') ? 'message' : undefined;
    }
    if (node.matches('.chat-now')) return 'now';
    if (parent.closest('.chat')) return undefined;
    if (node.matches('section')) return isLeaving ? 'leave' : 'arrive';
    return ['DIV', 'P', 'UL', 'DL', 'ARTICLE'].includes(node.tagName) ? 'fold' : undefined;
  }

  function before(root) {
    isDrawing = set.isOn;
    was = new Map();
    visible = new Set();
    causes = new Set();
    entered = [];
    left = [];
    changed = [];
    swapped = [];
    if (!isDrawing) return;
    for (const el of root.querySelectorAll(MOVERS)) if (!el.closest('[data-ghost]')) was.set(el, { r: el.getBoundingClientRect(), isPicked: el.classList.contains('picked') });
    for (const view of root.querySelectorAll('.view:not([hidden])')) visible.add(view);
  }

  function enter(node, parent, name) {
    if (!isDrawing) return;
    const kind = kindOf(node, parent, false);
    if (!kind) return;
    causes.add(kind);
    // The same part still leaving: it turns round from where it is.
    let shown = 0;
    for (const [el, one] of ghosts) {
      if (one.parent !== parent || one.name !== name) continue;
      shown = 1 - cameTo(one.animation);
      bury(el);
    }
    entered.push({ node, kind, shown });
  }

  function bury(el) {
    const one = ghosts.get(el);
    if (!one) return;
    ghosts.delete(el);
    el.remove();
    if (![...ghosts.values()].some(({ parent }) => parent === one.parent)) one.parent.style.removeProperty('position');
  }

  /** Takes a part out of the page's flow, where it was seen. */
  function freeze(el, r, isTall) {
    const look = getComputedStyle(el);
    const kept = { padding: look.padding, borderTopWidth: look.borderTopWidth, borderTopColor: look.borderTopColor };
    Object.assign(el.style, kept, {
      position: 'absolute', margin: '0', left: '0', top: '0', right: 'auto', bottom: 'auto', width: `${r.width}px`,
      height: `${isTall ? Math.min(r.height, Math.max(0, innerHeight - r.top)) : r.height}px`, ...(isTall ? { overflow: 'hidden' } : {}),
    });
    el.inert = true;
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('data-ghost', '');
    for (const one of [el, ...el.querySelectorAll('[id], [data-request]')]) {
      one.removeAttribute('id');
      one.removeAttribute('data-request');
    }
  }

  /** Says whether the part stays for a while to be seen going. */
  function leave(node, parent, name) {
    if (!isDrawing) return false;
    const kind = kindOf(node, parent, true);
    if (!kind) return false;
    causes.add(kind);
    if (!isActive(kind) || set.isReduced) return false;
    const r = was.get(node)?.r ?? node.getBoundingClientRect();
    if (r.height === 0 || r.bottom < 0 || r.top > innerHeight) return false;
    const shown = entering.has(node) ? cameTo(entering.get(node)) : 1;
    const isWhole = kind === 'chat';
    freeze(node, r, isWhole);
    if (parent.lastChild !== node) parent.append(node);
    ghosts.set(node, { parent, name });
    left.push({ el: node, parent, r, kind, shown });
    return true;
  }

  /** A short text that is about to change: the old words stay a moment as the new ones come. */
  function text(node) {
    const el = node.parentElement;
    if (!isDrawing || !el?.matches('.chat-now-label, .chat-stage > .clip') || el.closest('[data-ghost]')) return;
    causes.add('now');
    if (!isActive('now')) return;
    swapped.push(el);
    if (set.isReduced) return;
    const old = el.cloneNode(true);
    const r = el.getBoundingClientRect();
    el.parentElement.append(old);
    freeze(old, r);
    ghosts.set(old, { parent: el.parentElement, name: undefined });
    left.push({ el: old, parent: el.parentElement, r, kind: 'now', shown: 1, isSwap: true });
  }

  function state(node) {
    if (!isDrawing) return;
    causes.add('state');
    changed.push(node);
  }

  const next = node => {
    while (node && (ghosts.has(node) || skins.has(node))) node = node.nextSibling;
    return node;
  };

  let settling;
  function after(root) {
    if (!isDrawing) return;
    isDrawing = false;
    const cause = causes.size === 0 ? 'state' : [...causes].find(isActive);
    const glide = cause && isActive(cause) && !set.isReduced ? lasts(cause) : 0;

    // Read everything first, then write.
    const movers = [...was].filter(([el]) => el.isConnected && !el.closest('[data-ghost]')).map(([el, old]) => ({ el, old, r: el.getBoundingClientRect() }));
    const seen = new Map(); // how far from its new place each is seen at the start
    const around = el => {
      for (let up = el.parentElement; up && up !== root; up = up.parentElement) if (seen.has(up)) return seen.get(up);
      return ZERO;
    };
    const moves = [];
    const isInSight = r => r.bottom > -60 && r.top < innerHeight + 60;
    for (const { el, old, r } of movers) {
      const base = around(el);
      const far = { x: 0, y: old.r.y - r.y }; // The lists run down the page, so nothing glides sideways.
      const own = { x: far.x - base.x, y: far.y - base.y };
      const isMoved = Math.abs(own.x) > 0.5 || Math.abs(own.y) > 0.5;
      if (glide === 0 || !isMoved || r.width === 0 || old.r.width === 0 || Math.abs(own.y) > innerHeight || !(isInSight(r) || isInSight(old.r))) {
        seen.set(el, base);
        continue;
      }
      seen.set(el, far);
      const flying = gliding.get(el);
      const at = flying?.playState === 'running' ? new DOMMatrixReadOnly(getComputedStyle(el).transform) : { e: 0, f: 0 };
      moves.push({ el, flying, x: own.x + at.e, y: own.y + at.f });
    }
    const isTalkUp = [...seen].some(([el, { y }]) => Math.abs(y) > 0.5 && el.matches('.conversation > ul, .conversation > ul > li'));
    const comes = entered.filter(({ node, kind }) => node.isConnected && isActive(kind)).map(one => ({ ...one, height: one.node.offsetHeight }));
    const goes = left.filter(({ el }) => ghosts.has(el)).map(one => {
      if (getComputedStyle(one.parent).position === 'static') one.parent.style.position = 'relative';
      const base = around(one.el);
      const at = one.el.getBoundingClientRect();
      return { ...one, x: one.r.x - at.x - base.x, y: one.r.y - at.y - base.y };
    });
    const cards = set.isReduced || !isActive('fold') ? [] : movers.filter(({ el, old, r }) => {
      const isPicked = el.classList.contains('picked');
      return el.matches('.card') && (isPicked || old.isPicked) && (isPicked !== old.isPicked || Math.abs(old.r.height - r.height) > 0.5);
    });

    for (const { el, flying, x, y } of moves) {
      gliding.set(el, el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], timing(glide)));
      flying?.cancel();
    }

    const cut = (side, by) => (side === 'top' ? `inset(${by}px -12px -12px -12px)` : `inset(-12px -12px ${by}px -12px)`);
    for (const { node, kind, shown, height } of comes) {
      const from = { opacity: shown };
      const to = { opacity: 1 };
      if (!set.isReduced && kind === 'chat') {
        const way = node.matches('section.chat') ? 0 : node.matches('.talking, .chat-view') ? 1 : -1;
        Object.assign(from, { transform: `translateX(${way * set.travel * 3 * (1 - shown)}px)` });
        to.transform = 'none';
      } else if (!set.isReduced) {
        const side = isTalkUp && node.closest('.conversation') ? 'top' : 'bottom';
        const rise = { arrive: 1, message: 1, now: 0.5 }[kind] ?? 0;
        Object.assign(from, { clipPath: cut(side, (1 - shown) * height), transform: `translateY(${rise * set.travel * (1 - shown)}px)` });
        Object.assign(to, { clipPath: cut(side, -12), transform: 'none' });
      }
      entering.set(node, node.animate([from, to], timing(lasts(kind))));
    }
    // The views that come back as a chat closes beside the list.
    if (causes.has('chat') && isActive('chat')) for (const view of root.querySelectorAll('.view:not([hidden]):not(.chat-view)')) if (visible.size > 0 && !visible.has(view) && !comes.some(({ node }) => node.contains(view))) view.animate([{ opacity: 0 }, { opacity: 1 }], timing(lasts('chat')));

    for (const { el, kind, shown, x, y, r, isSwap } of goes) {
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      const isTop = isTalkUp && el.closest('.conversation');
      const frames = kind === 'chat'
        ? [{ opacity: shown, offset: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 0, offset: 1 }]
        : isSwap
          ? [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateY(${-set.travel / 2}px)` }]
          : [{ opacity: shown, clipPath: cut(isTop ? 'top' : 'bottom', (1 - shown) * r.height) }, { opacity: 0, clipPath: cut(isTop ? 'top' : 'bottom', r.height) }];
      const animation = el.animate(frames, { ...timing(glide > 0 && kind !== 'now' ? glide : lasts(kind)), fill: 'forwards' });
      ghosts.get(el).animation = animation;
      animation.onfinish = () => bury(el);
    }

    // The fill of an opened card grows and shrinks with it.
    for (const { el, old, r } of cards) {
      const isPicked = el.classList.contains('picked');
      const known = [...skins].find(([, card]) => card === el)?.[0];
      const look = known && getComputedStyle(known);
      const start = { height: look ? look.height : `${old.r.height}px`, opacity: look ? look.opacity : old.isPicked ? 1 : 0 };
      known?.remove();
      skins.delete(known);
      const skin = document.createElement('span');
      skin.className = 'skin';
      if (!isPicked) skin.style.insetInline = '-8px';
      el.append(skin);
      el.setAttribute('data-skinned', '');
      skins.set(skin, el);
      skin.animate([start, { height: `${r.height}px`, opacity: isPicked ? 1 : 0 }], { ...timing(glide || lasts('fold')), fill: 'forwards' }).onfinish = () => {
        if (!skins.delete(skin)) return;
        skin.remove();
        el.removeAttribute('data-skinned');
      };
    }

    if (isActive('state')) for (const card of changed) for (const one of card.querySelectorAll('.sign, .facts > span:first-child')) one.animate([{ opacity: 0, offset: 0 }], timing(lasts('state')));
    for (const el of swapped) el.animate([{ opacity: 0, transform: set.isReduced ? 'none' : `translateY(${set.travel / 2}px)` }, { opacity: 1, transform: 'none' }], timing(lasts('now')));

    // A request's buttons count as still from the drawing that sees them in their place (P3).
    if (moves.length > 0 || comes.length > 0) {
      clearTimeout(settling);
      settling = setTimeout(() => root.querySelector('[data-request]') && api.panel?.render(), Math.max(glide, ...comes.map(({ kind }) => lasts(kind))) + 30);
    }
  }

  function apply() {
    const panel = document.getElementById('panel');
    for (const kind of ['tick', 'state', 'fold']) panel.style.setProperty(`--m-${kind}`, `${isActive(kind) ? lasts(kind) : 0}ms`);
    panel.style.setProperty('--m-ease', EASES[set.ease]);
    panel.toggleAttribute('data-reduced', set.isReduced);
    document.documentElement.setAttribute('data-bar', set.bar);
  }

  const api = { DEFAULTS, set, before, after, enter, leave, text, state, next, apply, panel: undefined };
  return api;
})();
