// Wisp itself: its body, its drawing, how it goes from place to place on the page, and its tail that comes to the
// reader's hand. The skin is grimoire's creature, copied into vendor/wisp/skin.js.
//
// One rule holds throughout: it belongs to a place on the page. It never follows the reader or crosses the window; it
// sinks where it is and comes up somewhere else. Only its tail slides, between controls close together.
//
// The pact's site and grimoire's carry the same file (the-pact, site/src/scripts/wisp/creature.mts; grimoire, branch
// site, src/scripts/wisp/creature.mts): change both. What a site has of its own, the part it plays on the banner and
// the work it does down the page, is in that site's wisp.js and the file beside this one.
import { FULL, LUMPS as N, PALETTES, RINGS, brush, clamp, createWhim, inkOf, mix } from '../../../vendor/wisp/skin.js';
import { TALL, ampOf, glowUnder, isNear, lowOn, moveTail, tailAtRest, withTail } from './rules.js';

type Point = { x: number; y: number };
type Rgb = [number, number, number];

/** A place on the page it goes to, and what it does there. */
export interface Goal {
  /** Steers it, `age` seconds after it came up, and answers the age at which it sinks. */
  play(age: number): number;
  /** Where it comes up. */
  from(): Point;
  /** The body it comes up with, from the head back; behind the head when there is none. */
  tail?(): Point[];
  /** Set by the creature: the age at which it sinks. */
  ends?: number;
}

/** The work it does down the page. */
export interface Work {
  /** Where it should be now: a goal, the banner, or nowhere. */
  pick(): Goal | 'home' | null;
  /** Everything it would have drawn is there at once: for less motion, for print, and when the graphics are lost. */
  finish(): void;
}

export interface Part {
  /** Steers it on the banner. */
  banner(dt: number): void;
  /** Sets the banner's part up for one still picture. Answers whether there is one to show. */
  still(): boolean;
  /** The reader has paused the banner. */
  isPaused?(): boolean;
  work: Work;
}

export interface Site {
  /** The banner, where it starts and works. */
  home: Element;
  /** The page's dark part, where it glows under the words, and the softest ink there. */
  night: HTMLElement;
  softest: Rgb;
  /** The banner's own control, which the banner's part already answers. */
  own: string;
}

export type Creature = NonNullable<ReturnType<typeof createCreature>>;

/** Answers null where the browser has no graphics to draw it with. */
export function createCreature(site: Site) {
  const UNIT = 0.8;
  const STEP = 1 / 120;
  /** Its strength under text, as on the owner's own website; and in its own place, behind a drawing. */
  const OUT = 0.39;
  const IN = 0.6;
  const RING_LIFE = 1.8;
  /** How big it is against the creature's own size. */
  const SIZE = 1.8;
  /* Its own cobalt when it is free; grimoire's working, thinking and hearing skins while it works, waits and is done, on
     the banner and down the page. */
  const PAL: Record<string, number[]> = { free: PALETTES.listening, work: PALETTES.working, gate: PALETTES.thinking, done: PALETTES.hearing };
  const PALS = Object.keys(PAL);

  const { sin, cos, exp, hypot, min, max, random, sqrt } = Math;
  const between = (a: number, b: number) => a + random() * (b - a);
  /** A swell that peaks `at` seconds after it starts and dies away. */
  const swellOf = (s: number, at = 0.26) => (s < 0 ? 0 : (s / at) * exp(1 - s / at));
  const centre = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

  const whims = {
    x: createWhim(1.4, 4.5, 1.3), y: createWhim(1.2, 4, 1.3), spin: createWhim(1, 4, 1.8), mood: createWhim(0.8, 4.5, 2.4),
    out: Array.from({ length: N }, () => createWhim(0.5, 2.2, 3)), fat: Array.from({ length: N }, () => createWhim(0.5, 2.4, 2.6)),
  };

  const sheet = (name: string, parent: Element) => {
    const c = document.createElement('canvas');
    c.className = name;
    c.setAttribute('aria-hidden', 'true');
    c.hidden = true;
    parent.append(c);
    return c;
  };
  // On paper it lies over the page and darkens it; on the dark part a second sheet lies under the words and glows.
  const canvas = sheet('wisp', document.body);
  let paint = brush(canvas);
  if (!paint) { canvas.remove(); return null; }
  const nightCanvas = sheet('wisp wisp-night', site.night);
  let nightPaint = brush(nightCanvas);
  const nightInk = inkOf(getComputedStyle(site.night).backgroundColor);
  const NIGHT = glowUnder(site.softest, nightInk, Object.values(PAL));
  const hide = () => { canvas.hidden = true; nightCanvas.hidden = true; };

  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- the body: a head on a spring, and fourteen lumps that either trail it or gather round a point ---------- */
  const body: any = {
    head: { x: innerWidth / 2, y: innerHeight / 2 }, v: { x: 0, y: 0 }, trail: [],
    gather: 1, girth: 36, pinch: 1, swell: 0, squash: 1, amp: 0, heat: 0.2,
    focus: { x: innerWidth / 2, y: innerHeight / 2 }, lungs: 0, beat: 0, whirl: 0, seed: between(0, 20),
    pal: { free: 1, work: 0, gate: 0, done: 0 }, rings: [],
  };
  /** What the banner's part or the goal wants this frame. `home` is a box where it may be drawn stronger, behind a drawing. */
  const want: any = {
    aim: null, stiff: 10, gather: 1, girth: 36, squash: 1, heat: 0.2, amp: 0, ampRate: 3, pal: 'free',
    home: null, pinch: null, swell: 0, lift: 0, focus: null,
  };

  function appear(x: number, y: number) {
    body.head = { x, y };
    body.v = { x: 0, y: 0 };
    body.trail = Array.from({ length: 60 }, (_, i) => ({ x: x - i * 6, y }));
  }
  appear(innerWidth / 2, innerHeight / 2);

  function behind(distance: number) {
    let from = body.head;
    for (const to of body.trail) {
      const step = hypot(to.x - from.x, to.y - from.y);
      if (step > 0 && step >= distance) return { x: from.x + ((to.x - from.x) * distance) / step, y: from.y + ((to.y - from.y) * distance) / step };
      distance -= step;
      from = to;
    }
    return from;
  }
  /** The page has moved under it, and it goes along. */
  function shift(dy: number) {
    body.head.y += dy;
    body.focus.y += dy;
    tail.y += dy;
    if (want.home) want.home = { ...want.home, top: want.home.top + dy, bottom: want.home.bottom + dy };
    for (const p of body.trail) p.y += dy;
  }

  function step(dt: number) {
    const w = want;
    for (const one of [whims.x, whims.y, whims.spin, whims.mood, ...whims.out, ...whims.fat]) one.step(dt);
    body.lungs += dt * 1.5 * (1 + 0.4 * whims.mood.value);
    body.beat += dt * 5 * (1 + 0.4 * whims.mood.value);
    body.whirl += dt * (0.35 + 1.4 * whims.spin.value);
    const k = (r: number) => 1 - exp(-dt * r);
    body.gather += (w.gather - body.gather) * k(3.2);
    body.girth += (w.girth - body.girth) * k(3);
    body.squash += (w.squash - body.squash) * k(4);
    body.heat += (w.heat - body.heat) * k(w.heat > body.heat ? 6 : 2.5);
    body.amp += (w.amp - body.amp) * k(w.amp > body.amp ? 3.5 : w.ampRate);
    body.swell = w.swell;
    body.pinch = w.pinch ?? body.pinch + (1 - body.pinch) * k(8);
    let total = 0;
    for (const p of PALS) total += body.pal[p] += (Number(p === w.pal) - body.pal[p]) * k(2.6);
    for (const p of PALS) body.pal[p] /= total;

    if (w.aim) {
      const s = w.stiff;
      body.v.x += ((w.aim.x - body.head.x) * s * s - 2 * s * body.v.x) * dt;
      body.v.y += ((w.aim.y - body.head.y) * s * s - 2 * s * body.v.y) * dt;
      body.head.x += body.v.x * dt;
      body.head.y += body.v.y * dt;
    }
    const first = body.trail[0];
    if (!first || hypot(first.x - body.head.x, first.y - body.head.y) > 5) body.trail = [{ ...body.head }, ...body.trail.slice(0, 139)];
    if (w.focus) {
      body.focus.x += (w.focus.x - body.focus.x) * k(9);
      body.focus.y += (w.focus.y + w.lift - body.focus.y) * k(9);
    } else body.focus = { ...body.head };
  }

  function lumps() {
    const g = body.girth * SIZE * body.pinch * (1 + body.swell);
    const gap = max(body.girth * SIZE * 0.55, 8) * body.pinch;
    const sq = body.squash;
    const fx = body.focus.x + whims.x.value * body.girth * SIZE * 0.18;
    const fy = body.focus.y + whims.y.value * body.girth * SIZE * 0.12;
    const out = [];
    for (let i = 0; i < N; i++) {
      const f = i / (N - 1);
      const at = behind(i * gap);
      const pre = behind(max(0, i - 1) * gap), post = behind((i + 1) * gap);
      const dx = pre.x - post.x, dy = pre.y - post.y, far = hypot(dx, dy) || 1;
      const wag = sin(body.beat - i * 0.62) * g * 0.3 * f;
      const rw = g * mix(1, 0.42, f ** 1.2) * (1 + 0.09 * sin(body.lungs - i * 0.8)) * (1 + 0.16 * whims.fat[i].value);
      const a = i * 2.4 + body.whirl;
      const o = g * 0.27 * sqrt(i) * (1 + 0.45 * whims.out[i].value);
      const rc = g * mix(0.95, 0.6, f) * (1 + 0.18 * whims.fat[i].value) * (1 + 0.07 * sin(body.lungs * 1.3 - i * 0.5));
      const c = body.gather;
      out.push({
        x: mix(at.x - (dy / far) * wag, fx + cos(a) * o * sq, c),
        y: mix(at.y + (dx / far) * wag, fy + (sin(a) * o) / sqrt(sq), c),
        rx: mix(rw, rc * sqrt(sq), c),
        ry: mix(rw, rc / sqrt(sq), c),
        hot: body.heat * mix(1 - 0.6 * f, 1, c),
      });
    }
    return out;
  }

  function ring(x: number, y: number, force: number, reach = 140) {
    body.rings = [...body.rings.slice(1 - RINGS), { x, y: y + scrollY, start: clock, force, reach }];
  }

  /* ---------- drawing ---------- */
  let W = 0, H = 0, ratio = 1;
  function measure() {
    W = innerWidth;
    H = innerHeight;
    ratio = min(1.5, devicePixelRatio || 1, sqrt(2.5e6 / (W * H)));
    const size = [Math.round(W * ratio), Math.round(H * ratio)];
    for (const c of [canvas, nightCanvas]) if (c.width !== size[0] || c.height !== size[1]) [c.width, c.height] = size;
  }
  const lumps4 = new Float32Array(N * 4), charge1 = new Float32Array(N), rings4 = new Float32Array(RINGS * 4), pal3 = new Float32Array(12);
  function draw() {
    if (!paint || paint.gl.isContextLost()) return;
    measure();
    const ls = withTail(lumps(), tail, { amp: body.amp, size: SIZE, pinch: tailPinch(), clock });
    ls.forEach((l: any, i: number) => {
      lumps4.set([l.x / UNIT, l.y / UNIT, (l.rx * FULL) / UNIT, (l.ry * FULL) / UNIT], i * 4);
      charge1[i] = clamp(l.hot, 0, 1);
    });
    rings4.fill(0);
    const rs = body.rings.filter((r: any) => clock - r.start < RING_LIFE).map((r: any) => {
      const age = (clock - r.start) / RING_LIFE;
      return { x: r.x, y: r.y - scrollY, r: body.girth * 0.6 + r.reach * (1 - exp(-age * 3.4)), w: r.force * (1 - age) ** 1.4 };
    });
    rs.forEach((r: any, i: number) => rings4.set([r.x / UNIT, r.y / UNIT, r.r / UNIT, r.w], i * 4));
    pal3.fill(0);
    for (const p of PALS) PAL[p].forEach((v: number, i: number) => (pal3[i] += v * body.pal[p]));

    // Only the part it touches is worked out.
    const reach = [...ls.map(l => ({ x: l.x, y: l.y, r: max(l.rx, l.ry) * 2.6 + 60 })), ...rs.map(r => ({ x: r.x, y: r.y, r: r.r + 120 }))];
    const box = {
      left: clamp(min(...reach.map(a => a.x - a.r)), 0, W), right: clamp(max(...reach.map(a => a.x + a.r)), 0, W),
      top: clamp(min(...reach.map(a => a.y - a.r)), 0, H), bottom: clamp(max(...reach.map(a => a.y + a.r)), 0, H),
    };
    const h = want.home ?? { left: -9e3, top: -9e3, right: -8e3, bottom: -8e3 };
    const one = (target: any, c: HTMLCanvasElement, dark: number, ground: number[], inside: number, outside: number, clip: any) => {
      const { gl, at } = target;
      const L = max(box.left, clip.left), R = min(box.right, clip.right), T = max(box.top, clip.top), B = min(box.bottom, clip.bottom);
      gl.viewport(0, 0, c.width, c.height);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(...ground, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      c.hidden = false;
      if (R <= L || B <= T) return;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(Math.floor(L * ratio), Math.floor((H - B) * ratio), Math.ceil((R - L) * ratio), Math.ceil((B - T) * ratio));
      gl.uniform2f(at.res, c.width, c.height);
      gl.uniform1f(at.ratio, ratio);
      gl.uniform1f(at.unit, UNIT);
      gl.uniform1f(at.time, clock % 600);
      gl.uniform1f(at.amp, ampOf(body.amp, tail) * (0.93 + 0.07 * sin(clock * 2.1)));
      gl.uniform1f(at.seed, body.seed);
      gl.uniform1f(at.inside, inside);
      gl.uniform1f(at.outside, outside);
      gl.uniform1f(at.dark, dark);
      gl.uniform3fv(at.ground, ground);
      gl.uniform3fv(at.pal, pal3);
      gl.uniform4f(at.home, h.left, h.top, h.right, h.bottom);
      gl.uniform4fv(at.lumps, lumps4);
      gl.uniform1fv(at.charge, charge1);
      gl.uniform4fv(at.rings, rings4);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    one(paint, canvas, 0, [1, 1, 1], want.home ? IN : OUT, OUT, { left: 0, top: 0, right: W, bottom: H });
    if (nightPaint && !nightPaint.gl.isContextLost()) {
      const t = site.night.getBoundingClientRect();
      if (t.bottom > 0 && t.top < H) one(nightPaint, nightCanvas, 1, nightInk, NIGHT, NIGHT, t);
      else nightCanvas.hidden = true;
    }
  }

  /* ---------- where it is: the banner, a goal down the page, or nowhere ---------- */
  let part: Part;
  let clock = 0, lastScroll = scrollY, scrolledAt = -1e9;
  let goal: Goal | 'home' | null = 'home', since = 0, isArriving = false;
  let once = new Set<string>();
  /** Seconds since the reader last scrolled. */
  const quiet = () => (performance.now() - scrolledAt) / 1000;
  const age = () => clock - since;
  /** Does something once in a goal's life. */
  const first = (key: string, then: () => void) => { if (!once.has(key)) { once.add(key); then(); } };
  const isHomeNear = () => isNear(site.home.getBoundingClientRect().bottom, innerHeight);

  /** What a goal wants: these, and whatever it says itself. */
  const pose = (extra: object) => Object.assign(want, {
    stiff: 8, gather: 1, girth: 30, squash: 1, lift: 0, pinch: null, swell: 0, heat: 0.4, amp: 1, ampRate: 2.2,
    pal: 'free', home: null, focus: null, aim: null,
  }, extra);
  const at = (x: number, y: number, extra: object) => pose({ aim: { x, y }, focus: { x, y }, ...extra });
  const sink = (rate = 4.5) => Object.assign(want, { aim: null, focus: { ...body.focus }, amp: 0, ampRate: rate, swell: 0, pinch: null, lift: 0, home: null });

  /** Comes up somewhere else, small and out of sight. */
  function settle(next: Goal | 'home' | null) {
    goal = next;
    since = clock;
    once = new Set();
    isArriving = next === 'home';
    if (!next || next === 'home') return;
    const p = next.from();
    appear(p.x, p.y);
    if (next.tail) body.trail = next.tail();
    body.focus = { ...p };
    body.gather = 0;
    body.girth = 14;
    body.pinch = 1;
    body.seed = between(0, 20);
    next.ends = Infinity;
  }

  function direct(dt: number) {
    const next = part.work.pick();
    if (next !== goal) {
      if (body.amp > 0.03) return sink();
      settle(next);
    }
    if (goal === 'home') {
      part.banner(dt);
      // Back on the banner it comes up where it works, not on its way there.
      if (isArriving && want.aim) { appear(want.aim.x, want.aim.y); body.focus = { ...(want.focus ?? want.aim) }; }
      if (body.amp > 0.03) isArriving = false;
      return;
    }
    if (!goal) return sink();
    if (age() > goal.ends!) return sink(1.8);
    goal.ends = goal.play(age());
  }

  /* ---------- the reader's hand: its tail comes to the control the pointer rests on ---------- */
  const CONTROL = 'a[href],button,label,summary,[role=button]';
  let tail = tailAtRest();
  let hand: Element | null = null, over: Element | null = null;
  let resting = 0, letGo = 0, pressed = -9, kind = 'mouse';
  /** A link that is a picture, and not a line of words with a small mark in it. */
  const isPicture = (el: Element) => el.matches('a[href]') && el.getBoundingClientRect().height > TALL && !!el.querySelector('img,svg');
  /** Where a control is seen: low on a picture; a button's whole face; and only the words of a link whose box runs wider
      than they do. */
  function faceOf(el: Element) {
    let r = el.getBoundingClientRect();
    if (isPicture(el)) return lowOn(r, innerHeight);
    if (!el.matches('button,.btn')) {
      const words = document.createRange();
      words.selectNodeContents(el);
      const w = words.getBoundingClientRect();
      if (w.width) r = w;
    }
    return { ...centre(r), w: r.width / 2, h: r.height / 2 };
  }
  /** The control under this, if it answers there: the banner's own has an answer already. */
  const controlAt = (target: EventTarget | null) => {
    const el = (target as Element | null)?.closest?.(CONTROL) ?? null;
    return el && !el.closest(site.own) && (el.getBoundingClientRect().height <= TALL || isPicture(el)) ? el : null;
  };
  const called = () => {
    const r = hand?.getBoundingClientRect();
    return r && r.width > 0 && r.bottom > 0 && r.top < innerHeight ? hand : null;
  };
  function take(el: Element | null) {
    clearTimeout(letGo);
    if (el) hand = el;
    else letGo = window.setTimeout(() => { hand = null; wake(); }, 180);
    wake();
  }
  /** The pointer has come to `el`, or left. The tail is sent only once the pointer has stayed a tenth of a second and the
      page has stopped scrolling. */
  function rest(el: Element | null) {
    clearTimeout(resting);
    over = el;
    if (!el || el === hand) return take(el);
    take(null);
    const check = () => {
      if (over !== el || !el.matches(':hover')) return;
      if (quiet() < 0.15) resting = window.setTimeout(check, 100);
      else take(el);
    };
    resting = window.setTimeout(check, 100);
  }
  /** Pressed, it draws in and springs back. */
  function tailPinch() {
    const u = clock - pressed;
    if (u < 0.13) return mix(1, 0.45, u / 0.13);
    return u < 1.2 ? 1 - 0.55 * exp(-(u - 0.13) * 6) * cos((u - 0.13) * 12) : 1;
  }
  function listenToHand() {
    // Where nothing can hover, a browser may still answer a tap as if a mouse had come to it.
    const canHover = matchMedia('(any-hover: hover)');
    addEventListener('pointerover', e => { if (e.pointerType !== 'touch' && canHover.matches) rest(controlAt(e.target)); }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => rest(null));
    addEventListener('focusin', e => { const el = controlAt(e.target); if (el?.matches(':focus-visible')) take(el); });
    addEventListener('focusout', () => take(null));
    addEventListener('pointerdown', e => {
      kind = e.pointerType;
      const el = controlAt(e.target);
      if (kind === 'touch' || !el) return;
      pressed = clock;
      if (!calm.matches) ring(e.clientX, e.clientY, 0.9, 160);
      take(el);
    }, { passive: true });
    // A tap gives a ring and no more: there is no hand resting on a phone. A click from the keyboard has no place.
    addEventListener('click', e => {
      if (kind !== 'touch' || !e.detail || calm.matches || !controlAt(e.target)) return;
      ring(e.clientX, e.clientY, 0.9, 150);
      wake();
    });
  }

  /* ---------- running ---------- */
  let frame = 0, last = 0, owed = 0;
  function tick(time: number) {
    frame = 0;
    // About sixty pictures a second, whatever the screen's rate; but every one while the page scrolls, or it would shake
    // against the page.
    if (time - last < 15 && quiet() > 0.15) { frame = requestAnimationFrame(tick); return; }
    const dt = clamp(time - last, 0, 100) / 1000;
    last = time;
    clock += dt;
    if (scrollY !== lastScroll) shift(lastScroll - scrollY);
    lastScroll = scrollY;
    // The banner's Pause holds it where it is and calls its tail back; whatever ends the pause wakes it. Back from further
    // down the page, it comes up first.
    const isHeld = goal === 'home' && body.amp > 0.9 && isHomeNear() && !!part.isPaused?.();
    tail = moveTail(tail, isHeld ? null : called(), faceOf, dt);
    if (!isHeld) {
      direct(dt);
      owed += dt;
      for (; owed >= STEP; owed -= STEP) step(STEP);
    }
    body.rings = body.rings.filter((r: any) => clock - r.start < RING_LIFE);
    // Out of sight, nothing is drawn.
    if (ampOf(body.amp, tail) < 0.004 && !body.rings.length) hide();
    else draw();
    const isResting = want.amp === 0 && body.amp < 0.012 && !tail.on && !hand && !body.rings.length && quiet() > 1.2;
    if (isResting) return hide();
    if (isHeld && !tail.on && !body.rings.length) return;
    if (!document.hidden && !calm.matches) frame = requestAnimationFrame(tick);
  }
  function wake() {
    if (!paint || !part) return;
    if (calm.matches) return still();
    if (!frame && !document.hidden) { last = performance.now(); frame = requestAnimationFrame(tick); }
  }

  /** Less motion: one still picture, under the control the hand is on or else at work on the banner. It is worked out once
      for each place, and then only goes with the page. */
  let drawnAt: Element | null = null;
  function still() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (!paint) return;
    const h = site.home.getBoundingClientRect();
    const place = called() ?? (h.bottom > 0 && h.top < innerHeight ? site.home : null);
    if (place && place === drawnAt) shift(lastScroll - scrollY);
    else {
      drawnAt = null;
      if (place && place !== site.home) under(place);
      else if (!place || !part.still()) return hide();
      goal = 'home';
      tail = tailAtRest();
      body.amp = 1;
      body.gather = 1;
      body.rings = [];
      if (want.focus) { appear(want.focus.x, want.focus.y); body.focus = { ...want.focus }; }
      for (let i = 0; i < 300; i++) step(STEP);
      drawnAt = place;
    }
    lastScroll = scrollY;
    draw();
  }
  /** Gathered under a control, as wide as it is; smaller on a picture, about as large as the tail that moves there. */
  function under(el: Element) {
    const { x, y, w, h } = faceOf(el);
    const squash = clamp(sqrt(w / max(h, 10)) * 0.9, 1, 2.3);
    at(x, y, { squash, girth: clamp((w + 16) / (2 * squash), 11, isPicture(el) ? 30 : 46), heat: 0.55, pal: el.matches('.btn') ? 'gate' : 'free' });
  }
  /** What it stands on has changed: a still picture is worked out again. */
  function refresh() {
    drawnAt = null;
    wake();
  }

  function start(own: Part) {
    part = own;
    if (calm.matches) part.work.finish();
    listenToHand();
    addEventListener('scroll', () => {
      scrolledAt = performance.now();
      if (calm.matches) requestAnimationFrame(still);
      else wake();
    }, { passive: true });
    addEventListener('resize', refresh);
    document.addEventListener('visibilitychange', wake);
    calm.addEventListener('change', () => {
      if (calm.matches) part.work.finish();
      refresh();
    });
    addEventListener('beforeprint', () => part.work.finish());
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      paint = null;
      cancelAnimationFrame(frame);
      frame = 0;
      hide();
      part.work.finish();
    });
    canvas.addEventListener('webglcontextrestored', () => { paint = brush(canvas); wake(); });
    nightCanvas.addEventListener('webglcontextlost', e => { e.preventDefault(); nightPaint = null; nightCanvas.hidden = true; });
    nightCanvas.addEventListener('webglcontextrestored', () => { nightPaint = brush(nightCanvas); wake(); });
    wake();
  }

  return { body, want, calm, appear, ring, pose, at, first, isHomeNear, swellOf, wake, refresh, start, time: () => clock, age, goal: () => goal };
}
