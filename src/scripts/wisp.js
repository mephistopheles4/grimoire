// Wisp on the home page (GRIM-215, step 3), ported from the pact's site (mephistopheles4/the-pact, site/, commit
// abc0ccfd), so it is the same creature and acts the same way. The skin is grimoire's own creature, copied into
// vendor/wisp/skin.js; the body, the drawing, the follower and the passes are the pact's lines, unchanged. Only the
// banner's part is grimoire's: the pact's route and gate become the install band, and Wisp reads the band and
// changes none of it.
//
//   band    it works behind each command as the band types it, waits behind the commands and pulses with the
//           caret, and implodes into one ring when a command is copied
//   crawl   once the reader scrolls on, it leaves the band and crawls after the pointer
//   hover   it hovers where it caught up, then fades into the page
//   idle    from then on it passes by now and then; a new scroll brings it back to the pointer
import { FULL, LUMPS as N, PALETTES, RINGS, brush, clamp, createWhim, ease, inkOf, mix } from '../../vendor/wisp/skin.js';
import { PASSES, follow as track, glowUnder, isBackDue, isLeaving, isPassDue, within } from './wisp/rules.js';

const band = document.querySelector('.band');

if (band?.querySelector('.cmd')) start();

function start() {
  const UNIT = 0.8;
  const STEP = 1 / 120;
  /** Its strength under text, the website's; and in its own place, behind a drawing. */
  const OUT = 0.39;
  const IN = 0.6;
  const RING_LIFE = 1.8;
  /** How big it is against the creature's own size. */
  const SIZE = 1.2;
  /** While it follows the pointer it is half as big again as on the banner. Its girth springs to the new size, so it
      grows over about a second as it leaves the banner. */
  const FOLLOW = 1.5;

  /* Its own cobalt when it is free; grimoire's working, thinking and hearing skins for the band's typing, its wait
     behind the commands and a copy, as on the pact for its route, its gate and its done. */
  const PAL = { free: PALETTES.listening, work: PALETTES.working, gate: PALETTES.thinking, done: PALETTES.hearing };
  const PALS = Object.keys(PAL);

  const { sin, cos, exp, hypot, min, max, random, PI, sqrt } = Math;
  const between = (a, b) => a + random() * (b - a);
  /** A swell that peaks `at` seconds after it starts and dies away. */
  const swellOf = (s, at = 0.26) => (s < 0 ? 0 : (s / at) * exp(1 - s / at));
  const centre = r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

  const whims = {
    x: createWhim(1.4, 4.5, 1.3), y: createWhim(1.2, 4, 1.3), spin: createWhim(1, 4, 1.8), mood: createWhim(0.8, 4.5, 2.4),
    out: Array.from({ length: N }, () => createWhim(0.5, 2.2, 3)), fat: Array.from({ length: N }, () => createWhim(0.5, 2.4, 2.6)),
  };

  const sheet = (name, parent) => {
    const c = document.createElement('canvas');
    c.className = name;
    c.setAttribute('aria-hidden', 'true');
    c.hidden = true;
    parent.append(c);
    return c;
  };
  // On the paper it lies over the page and darkens it, the commands' light box too; on the band's dark ground a second
  // sheet lies under the words and glows, as under the pact's dark conversation.
  const canvas = sheet('wisp', document.body);
  let paint = brush(canvas);
  if (!paint) { canvas.remove(); return; }
  const nightCanvas = sheet('wisp wisp-night', band);
  let nightPaint = brush(nightCanvas);
  const nightInk = inkOf(getComputedStyle(band).backgroundColor);
  // The band's softest words are the CHECK badges, its ink at 70%: the glow is held to what leaves them readable.
  const bandInk = inkOf(getComputedStyle(band).color);
  const softest = bandInk.map((p, i) => mix(nightInk[i], p, 0.7));
  const NIGHT = glowUnder(softest, nightInk, Object.values(PAL));

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');

  /* ---------- the body: a head on a spring, and fourteen lumps that either trail it or gather round a point ---------- */
  const body = {
    head: { x: innerWidth / 2, y: innerHeight / 2 }, v: { x: 0, y: 0 }, heading: 0, trail: [],
    gather: 1, girth: 36, pinch: 1, swell: 0, squash: 1, amp: 0, heat: 0.2,
    focus: { x: innerWidth / 2, y: innerHeight / 2 }, lungs: 0, beat: 0, whirl: 0, seed: between(0, 20),
    pal: { free: 1, work: 0, gate: 0, done: 0 }, rings: [],
  };
  /** What the director wants this frame. */
  const want = {
    aim: null, stiff: 10, crawl: false, gather: 1, girth: 36, squash: 1, heat: 0.2, amp: 0, ampRate: 3, pal: 'free',
    home: null, pinch: null, swell: 0, lift: 0, focus: null,
  };

  function appear(x, y, angle = 0) {
    body.head = { x, y };
    body.v = { x: 0, y: 0 };
    body.heading = angle;
    body.trail = Array.from({ length: 60 }, (_, i) => ({ x: x - cos(angle) * i * 6, y: y - sin(angle) * i * 6 }));
  }
  appear(innerWidth / 2, innerHeight / 2);

  function behind(distance) {
    let from = body.head;
    for (const to of body.trail) {
      const step = hypot(to.x - from.x, to.y - from.y);
      if (step > 0 && step >= distance) return { x: from.x + ((to.x - from.x) * distance) / step, y: from.y + ((to.y - from.y) * distance) / step };
      distance -= step;
      from = to;
    }
    return from;
  }
  function shift(dy) {
    body.head.y += dy;
    body.focus.y += dy;
    for (const p of body.trail) p.y += dy;
  }

  function step(dt, t) {
    const w = want;
    for (const one of [whims.x, whims.y, whims.spin, whims.mood, ...whims.out, ...whims.fat]) one.step(dt);
    body.lungs += dt * 1.5 * (1 + 0.4 * whims.mood.value);
    body.beat += dt * 5 * (1 + 0.4 * whims.mood.value);
    body.whirl += dt * (0.35 + 1.4 * whims.spin.value);
    const k = r => 1 - exp(-dt * r);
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

    if (w.crawl && w.aim) {
      // It crawls: it surges and rests, turns no faster than it can, and slows as it nears.
      const dx = w.aim.x - body.head.x, dy = w.aim.y - body.head.y, far = hypot(dx, dy);
      const off = Math.atan2(dy, dx) - body.heading;
      body.heading += clamp(Math.atan2(sin(off), cos(off)), -1, 1) * 2.4 * dt + whims.x.value * 0.5 * dt;
      const surge = 0.25 + 0.75 * (0.5 + 0.5 * sin(t * 4.4)) ** 2;
      const speed = min(far * 1.1, 90 + 0.3 * far) * surge;
      body.head.x += cos(body.heading) * speed * dt;
      body.head.y += sin(body.heading) * speed * dt;
      body.v = { x: cos(body.heading) * speed, y: sin(body.heading) * speed };
    } else if (w.aim) {
      const s = w.stiff;
      body.v.x += ((w.aim.x - body.head.x) * s * s - 2 * s * body.v.x) * dt;
      body.v.y += ((w.aim.y - body.head.y) * s * s - 2 * s * body.v.y) * dt;
      body.head.x += body.v.x * dt;
      body.head.y += body.v.y * dt;
      if (hypot(body.v.x, body.v.y) > 20) body.heading = Math.atan2(body.v.y, body.v.x);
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

  function ring(x, y, force, reach = 140) {
    body.rings = [...body.rings.slice(1 - RINGS), { x, y: y + scrollY, start: clock, force, reach }];
  }

  /* ---------- drawing ---------- */
  let W = 0, H = 0, ratio = 1;
  function measure() {
    W = innerWidth;
    H = innerHeight;
    ratio = min(1.5, devicePixelRatio || 1, sqrt(2.5e6 / (W * H)));
    const size = [Math.round(W * ratio), Math.round(H * ratio)];
    for (const c of [canvas, nightCanvas]) if (c && (c.width !== size[0] || c.height !== size[1])) [c.width, c.height] = size;
  }
  const lumps4 = new Float32Array(N * 4), charge1 = new Float32Array(N), rings4 = new Float32Array(RINGS * 4), pal3 = new Float32Array(12);
  function draw() {
    if (!paint || paint.gl.isContextLost()) return;
    measure();
    const ls = lumps();
    ls.forEach((l, i) => {
      lumps4.set([l.x / UNIT, l.y / UNIT, (l.rx * FULL) / UNIT, (l.ry * FULL) / UNIT], i * 4);
      charge1[i] = clamp(l.hot, 0, 1);
    });
    rings4.fill(0);
    const rs = body.rings.filter(r => clock - r.start < RING_LIFE).map(r => {
      const age = (clock - r.start) / RING_LIFE;
      return { x: r.x, y: r.y - scrollY, r: body.girth * 0.6 + r.reach * (1 - exp(-age * 3.4)), w: r.force * (1 - age) ** 1.4 };
    });
    rs.forEach((r, i) => rings4.set([r.x / UNIT, r.y / UNIT, r.r / UNIT, r.w], i * 4));
    pal3.fill(0);
    for (const p of PALS) PAL[p].forEach((v, i) => (pal3[i] += v * body.pal[p]));

    // Only the part it touches is worked out.
    const reach = [...ls.map(l => ({ x: l.x, y: l.y, r: max(l.rx, l.ry) * 2.6 + 60 })), ...rs.map(r => ({ x: r.x, y: r.y, r: r.r + 120 }))];
    const box = {
      left: clamp(min(...reach.map(a => a.x - a.r)), 0, W), right: clamp(max(...reach.map(a => a.x + a.r)), 0, W),
      top: clamp(min(...reach.map(a => a.y - a.r)), 0, H), bottom: clamp(max(...reach.map(a => a.y + a.r)), 0, H),
    };
    const h = want.home ?? { left: -9e3, top: -9e3, right: -8e3, bottom: -8e3 };
    const one = (target, c, dark, ground, inside, outside, clip) => {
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
      gl.uniform1f(at.amp, body.amp * (0.93 + 0.07 * sin(clock * 2.1)));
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
      const t = band.getBoundingClientRect();
      if (t.bottom > 0 && t.top < H) one(nightPaint, nightCanvas, 1, nightInk, NIGHT, NIGHT, t);
      else nightCanvas.hidden = true;
    }
  }

  /* ---------- the director ---------- */
  let phase = 'band';
  let follower = { phase: 'crawl', restAt: null, since: 0 };
  let scrolledAgain = false;
  let clock = 0;
  let scrollOrigin = scrollY;
  let lastScroll = scrollY;
  let pointer = null;
  let lastRing = 0;
  let copiedAt = null;
  let caretIter = null;
  let heartAt = 0;
  let visit = null;
  let typedLine = null;
  /** The last scroll, and the wait for a touch reader to stop scrolling. */
  let scrollMs = 0, backTimer = 0;
  const isInstallSeen = () => { const r = band.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };
  let visitTimer = 0;
  let imploded = false;

  const padded = (r, p) => ({ left: r.left - p, top: r.top - p, right: r.right + p, bottom: r.bottom + p });

  /** The band as it stands: the commands shown for the picked agent, and where the typing has got to. */
  function readBand() {
    const out = [...band.querySelectorAll('.out')].find(o => o.getBoundingClientRect().width > 0);
    if (!out) return null;
    const box = out.querySelector('.cmd').getBoundingClientRect();
    const lines = [...out.querySelectorAll('.ln')];
    const running = out.getAnimations({ subtree: true });
    const caret = running.find(a => a.animationName === 'mo-caret');
    // The line being typed now, or the next one waiting to be: its place, and how far the ink has gone along it.
    let typing = null;
    for (const a of running.filter(a => a.animationName === 'mo-ink')) {
      const line = a.effect.target;
      const { delay } = a.effect.getTiming();
      const p = (a.currentTime ?? 0) < delay ? 0 : a.effect.getComputedTiming().progress ?? 1;
      if (!typing || p > 0) typing = { line, p, rect: line.getBoundingClientRect(), text: line.querySelector('.c')?.getBoundingClientRect() };
      if (p > 0) break;
    }
    return { out, box, lines, caret, typing };
  }

  function banner(dt) {
    const now = readBand();
    if (!now) return;
    const { box } = now;
    const g0 = clamp(box.height * 0.45, 24, 46);
    Object.assign(want, { crawl: false, stiff: 10, squash: 1, lift: 0, pinch: null, swell: 0, ampRate: 3, focus: null, home: null });
    want.amp = 1;
    if (body.amp < 0.03 && copiedAt === null) {
      const at = now.lines[0]?.getBoundingClientRect() ?? box;
      appear(at.left + 12, at.top + at.height / 2, 0);
      body.focus = { x: at.left + 12, y: at.top + at.height / 2 };
      body.gather = 1;
    }

    if (copiedAt !== null) {
      if (clock - copiedAt < 1.6) return copied(clock - copiedAt, box, g0);
      copiedAt = null;
    }

    if (now.typing) {
      // Working on one command: it gathers where the ink has got to and gives off rings, as behind each of the
      // pact's steps.
      const { rect, text, p, line } = now.typing;
      const right = text ? min(rect.right, text.right) : rect.right;
      const f = { x: clamp(rect.left + rect.width * p, rect.left + 12, right), y: rect.top + rect.height / 2 };
      Object.assign(want, { aim: f, focus: f, gather: 1, girth: g0 * 0.8, heat: 1, pal: 'work' });
      if (line !== typedLine) { typedLine = line; lastRing = clock; ring(f.x, f.y, 0.55, 120); }
      else if (clock - lastRing > 0.85 && body.amp > 0.5) { lastRing = clock; ring(f.x, f.y, 0.55, 120); }
      return;
    }
    typedLine = null;
    atBox(now, g0);
  }

  /** Waiting behind the commands, as at the pact's gate: it pulses with the caret, then keeps a slower beat. */
  function atBox(now, g0) {
    const { box } = now;
    const f = { x: box.left + box.width / 2, y: box.top + box.height * 0.55 };
    const narrow = W < 600;
    Object.assign(want, { aim: f, focus: f, gather: 1, girth: g0 * (narrow ? 0.8 : 1), squash: narrow ? 1.35 : 1.8, heat: 0.85, pal: 'gate' });
    const timing = now.caret?.effect?.getComputedTiming();
    if (timing && timing.progress !== null) {
      if (timing.currentIteration !== caretIter) {
        caretIter = timing.currentIteration;
        ring(f.x, f.y, 0.8, 170);
        heartAt = clock;
      }
      want.swell = 0.32 * swellOf(clock - heartAt);
    } else {
      caretIter = null;
      if (clock - heartAt > 3.4) { heartAt = clock; ring(f.x, f.y, 0.4, 120); }
      want.swell = 0.16 * swellOf(clock - heartAt, 0.4);
    }
    if (now.out.querySelector('.cmd:hover, .c:focus-visible')) { want.heat = 1; want.swell += 0.08; }
  }

  /** A command copied: it implodes, in on itself and out in one ring, as when the pact's gate is pressed, and glows
      the hearing skin while it settles back. */
  function copied(a, box, g0) {
    const at = { x: box.left + box.width / 2, y: box.top + box.height * 0.55 };
    Object.assign(want, { aim: at, focus: at, gather: 1, girth: g0, squash: 1.8, heat: 1, pal: a < 0.2 ? 'gate' : 'done' });
    if (a < 0.2) { want.pinch = mix(1, 0.3, ease(a, 0, 0.2)); return; }
    if (!imploded) { imploded = true; ring(at.x, at.y, 1.2, 420); }
    const s = a - 0.2;
    want.pinch = 1 - 0.7 * exp(-s * 6) * cos(s * 11);
    want.heat = mix(1, 0.85, ease(a, 0.4, 1.6));
  }

  /** After the band: crawl to the pointer, hover and fade where it caught up, then pass by now and then. */
  function afterBanner() {
    const to = pointer ?? { x: W * 0.62, y: H * 0.56 };
    const was = follower.phase;
    if (scrolledAgain && (was === 'fade' || was === 'idle')) comeBack(to);
    follower = track(follower, { head: body.head, pointer: to, girth: body.girth, amp: body.amp, now: clock, scrolled: scrolledAgain });
    scrolledAgain = false;
    if (follower.phase === 'idle' && was !== 'idle') later(within(PASSES.first, random()));
    const free = { focus: null, home: null, swell: 0, pinch: null, lift: 0, squash: 1, pal: 'free' };
    if (follower.phase === 'crawl') Object.assign(want, free, { aim: follower.aim, crawl: true, gather: 0, girth: 26 * FOLLOW, heat: 0.25, amp: 1 });
    else if (follower.phase === 'hover') Object.assign(want, free, { aim: follower.aim, crawl: false, stiff: 2.4, gather: 0.85, girth: 24 * FOLLOW, heat: 0.3, amp: 1 });
    else if (follower.phase === 'fade') Object.assign(want, free, { aim: follower.aim, crawl: false, stiff: 1.6, gather: 1, girth: 18 * FOLLOW, amp: 0, ampRate: 1.4, heat: 0.15 });
    else idle();
  }

  /** A new scroll after it has faded, or while it fades or passes by: it comes back, a little way off if it had gone. */
  function comeBack(to) {
    visit = null;
    clearTimeout(visitTimer);
    if (body.amp < 0.15) {
      const a = between(0, 2 * PI);
      const d = between(220, 320);
      const x = clamp(to.x + cos(a) * d, 40, W - 40), y = clamp(to.y + sin(a) * d, 40, H - 40);
      appear(x, y, Math.atan2(to.y - y, to.x - x));
      body.gather = 0;
      body.seed = between(0, 20);
    }
    body.heading = Math.atan2(to.y - body.head.y, to.x - body.head.x);
  }

  function later(seconds) {
    clearTimeout(visitTimer);
    visitTimer = setTimeout(pass, seconds * 1000);
  }

  /** The website's pass: once across the window, slowly, and never darting. */
  function pass() {
    if (phase !== 'after' || follower.phase !== 'idle' || calm.matches) return;
    if (document.hidden) return later(4);
    // Over the install band it waits; otherwise it passes by for as long as the page is open.
    if (!isPassDue(isInstallSeen())) return later(4);
    const scale = min(1, 0.5 + innerWidth / 2600);
    body.seed = between(0, 20);
    visit = {
      x: between(0.2, 0.8) * innerWidth, y: between(0.28, 0.72) * innerHeight, start: clock,
      angle: between(0, 2 * PI), phase: between(0, 2 * PI), sway: scale * between(70, 130), length: scale * between(520, 820),
      lasts: within(PASSES.lasts, random()), scale,
    };
    wake();
  }

  function idle() {
    Object.assign(want, { crawl: false, focus: null, gather: 0, squash: 1, heat: 0.2, pal: 'free', home: null, swell: 0, pinch: null, lift: 0, ampRate: 2 });
    if (!visit) {
      Object.assign(want, { amp: 0, aim: null });
      return;
    }
    const v = visit;
    const u = clock - v.start;
    const f = u / v.lasts;
    if (f >= 1) {
      visit = null;
      later(within(PASSES.between, random()));
      return idle();
    }
    const along = (f - 0.5 + 0.035 * sin(u * 1.5)) * v.length + v.sway;
    const aside = v.sway * sin(along / 150 + v.phase + u * 0.35);
    const to = { x: v.x + cos(v.angle) * along - sin(v.angle) * aside, y: v.y + sin(v.angle) * along + cos(v.angle) * aside };
    if (f < 0.02 && body.amp < 0.03) appear(to.x, to.y, v.angle);
    let a = sin(PI * f) ** 2;
    a *= 2 - a;
    Object.assign(want, { aim: to, stiff: 4, girth: 48 * v.scale, amp: a });
  }

  function direct(dt) {
    if (phase === 'band' && !calm.matches && body.amp > 0.05 && isLeaving(band.getBoundingClientRect(), H, fine.matches, scrollY - scrollOrigin)) {
      phase = 'after';
      follower = { phase: 'crawl', restAt: null, since: clock };
      scrolledAgain = false;
      body.heading = Math.atan2((pointer?.y ?? H / 2) - body.head.y, (pointer?.x ?? W / 2) - body.head.x);
      body.head.y = clamp(body.head.y, -body.girth, H + body.girth);
    }
    if (phase === 'after') afterBanner();
    else banner(dt);
  }

  /* ---------- running ---------- */
  let frame = 0, last = 0, owed = 0;
  function tick(time) {
    frame = 0;
    // At most about sixty pictures a second, whatever the screen's rate.
    if (time - last < 15) { frame = requestAnimationFrame(tick); return; }
    const dt = clamp(time - last, 0, 100) / 1000;
    last = time;
    clock += dt;
    measure();
    const dy = scrollY - lastScroll;
    lastScroll = scrollY;
    // On the band it lies under the page and goes with it; once it has left, it keeps its place in the window.
    if (dy && phase !== 'after') shift(-dy);
    direct(dt);
    owed += dt;
    for (; owed >= STEP; owed -= STEP) step(STEP, clock);
    body.rings = body.rings.filter(r => clock - r.start < RING_LIFE);
    draw();
    const resting = phase === 'after' && follower.phase === 'idle' && !visit && body.amp < 0.01 && !body.rings.length;
    if (resting) { canvas.hidden = true; nightCanvas.hidden = true; return; }
    if (!document.hidden && !calm.matches) frame = requestAnimationFrame(tick);
  }
  function wake() {
    if (!paint) return;
    if (calm.matches) return still();
    if (!frame && !document.hidden) { last = performance.now(); frame = requestAnimationFrame(tick); }
  }

  /** Reduced motion: one still picture where it waits behind the commands, worked out in one go. */
  function still() {
    cancelAnimationFrame(frame);
    frame = 0;
    clearTimeout(visitTimer);
    visit = null;
    if (!paint) return;
    measure();
    const r = band.getBoundingClientRect();
    if (r.bottom < 0 || r.top > H) { canvas.hidden = true; nightCanvas.hidden = true; return; }
    phase = 'band';
    copiedAt = null;
    body.rings = [];
    if (!readBand()) return;
    direct(0);
    body.amp = 1;
    body.gather = 1;
    if (want.focus) { body.focus = { ...want.focus }; appear(want.focus.x, want.focus.y); }
    for (let i = 0; i < 240; i++) step(STEP, clock + i * STEP);
    body.rings = [];
    draw();
  }

  /** Back to the band, wherever it has got to: a new agent picked while the band is on screen. */
  function backToBand() {
    if (phase !== 'after' || !isInstallSeen()) return;
    visit = null;
    clearTimeout(visitTimer);
    copiedAt = null;
    phase = 'band';
    scrollOrigin = scrollY;
  }

  addEventListener('pointermove', e => { if (e.pointerType !== 'touch') pointer = { x: e.clientX, y: e.clientY }; }, { passive: true });
  addEventListener('pointerdown', e => { pointer = { x: e.clientX, y: e.clientY }; }, { passive: true });
  addEventListener('scroll', () => {
    if (calm.matches) return requestAnimationFrame(still);
    if (phase === 'after') {
      scrollMs = performance.now();
      clearTimeout(backTimer);
      if (isBackDue(fine.matches, 0)) scrolledAgain = true;
      else backTimer = setTimeout(() => { if (isBackDue(false, (performance.now() - scrollMs) / 1000)) { scrolledAgain = true; wake(); } }, 1000);
      // On touch the wait wakes it, not the scroll.
      if (!scrolledAgain) return;
    }
    wake();
  }, { passive: true });
  addEventListener('resize', () => (calm.matches ? still() : wake()));
  document.addEventListener('visibilitychange', wake);
  calm.addEventListener('change', () => {
    if (!calm.matches) { phase = 'band'; scrollOrigin = scrollY; }
    wake();
  });
  // A pick types the commands again, and Wisp comes back to them; a copy makes it implode. It reads the band's own
  // radio buttons and its "Copied" status, and changes neither.
  band.addEventListener('change', () => { backToBand(); requestAnimationFrame(() => (calm.matches ? still() : wake())); });
  new MutationObserver(() => {
    if (!band.querySelector('.copied:not(:empty)') || calm.matches) return;
    backToBand();
    if (phase !== 'band') return;
    copiedAt = clock;
    imploded = false;
    wake();
  }).observe(band, { subtree: true, childList: true, characterData: true });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); paint = null; canvas.hidden = true; cancelAnimationFrame(frame); frame = 0; });
  canvas.addEventListener('webglcontextrestored', () => { paint = brush(canvas); wake(); });
  nightCanvas.addEventListener('webglcontextlost', e => { e.preventDefault(); nightPaint = null; nightCanvas.hidden = true; });
  nightCanvas.addEventListener('webglcontextrestored', () => { nightPaint = brush(nightCanvas); wake(); });

  wake();
}
