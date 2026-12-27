// Wisp's rules that need no page: how its tail goes to the reader's hand and comes back, and how strong it may glow
// under words on a dark ground. The pact's site and grimoire's carry the same file (the-pact, site/src/scripts/wisp/;
// grimoire, branch site, src/scripts/wisp/): change both.
import { LUMPS, clamp, light, mix } from '../../../vendor/wisp/skin.js';

/** The lumps from this one on are its tail, the part that comes to the hand. */
export const TAIL = 9;
/** How far, in pixels, the tail slides from one control to the next. Further than this, it sinks and comes up there. */
export const NEAR = 420;
/** Taller than this, in pixels, only a link that is a picture is answered. */
export const TALL = 160;

/** Whether the banner is still near enough for it to stay there: `bottom` is the banner's lower edge in the window. */
export const isNear = (bottom, height) => bottom > height * 0.3;

/**
 * Where the tail lies on a picture, as a centre and half its size: low on it, as large as suits it, and on the part in a
 * window this high while the picture's foot is below the window.
 */
export function lowOn({ left, top, bottom, width }, height) {
  const inset = Math.min(70, (bottom - top) * 0.2);
  return { x: left + width / 2, y: Math.max(Math.min(bottom, height) - inset, top + inset), w: Math.min(150, width * 0.25), h: 34 };
}

/** The tail at rest: `is` goes from 0, part of the one body, to 1, at the control `on`. */
export const tailAtRest = () => ({ is: 0, on: null, x: 0, y: 0, w: 0, h: 0 });

/**
 * The tail a moment later. `called` is the control the hand rests on, or null; `faceOf` answers where a control is seen,
 * as a centre and half its size.
 */
export function moveTail(tail, called, faceOf, dt) {
  const k = rate => 1 - Math.exp(-dt * rate);
  let t = { ...tail };
  if (called && called !== t.on) {
    const to = faceOf(called);
    if (t.is < 0.04) t = { ...tailAtRest(), on: called, x: to.x, y: to.y };
    else if (Math.hypot(to.x - t.x, to.y - t.y) < NEAR) t.on = called;
  }
  if (!t.on) return t;
  const isCalled = called === t.on;
  t.is += (Number(isCalled) - t.is) * k(isCalled ? 8 : 10);
  if (!isCalled && t.is < 0.004) return tailAtRest();
  const to = faceOf(t.on);
  t.x += (to.x - t.x) * k(11);
  t.y += (to.y - t.y) * k(11);
  t.w += (to.w - t.w) * k(9);
  t.h = to.h;
  return t;
}

/** How visible the whole of it is, when the body has sunk to `amp` and the tail is out. */
export const ampOf = (amp, tail) => Math.max(amp, tail.is);

/**
 * The lumps to draw. While the tail is away, the others keep the body's own strength; the tail's own shrink where they
 * were, then swell under the control, as wide as it is.
 */
export function withTail(lumps, tail, { amp, size, pinch, clock }) {
  if (tail.is < 0.004) return lumps;
  const own = amp / ampOf(amp, tail);
  const left = clamp(1 - tail.is / 0.35, 0, 1), come = clamp((tail.is - 0.35) / 0.65, 0, 1);
  return lumps.map((l, i) => {
    if (i < TAIL || left > 0) {
      const f = own * (i < TAIL ? 1 : left);
      return { ...l, rx: l.rx * f, ry: l.ry * f };
    }
    const n = ((i - TAIL) / (LUMPS - 1 - TAIL)) * 2 - 1;
    const long = Math.min(tail.w, 190);
    const reach = come * pinch * (1 + 0.07 * Math.sin(clock * 2 - i));
    return {
      x: tail.x + n * long * 0.86,
      y: tail.y + Math.sin(clock * 1.3 + i * 2.1) * 5,
      rx: (long * 0.34 + 13 * size) * reach,
      ry: (Math.min(tail.h, 34) + 9 * size) * reach * (1 - 0.14 * n * n),
      hot: 0.45,
    };
  });
}

/**
 * How strong it may glow on a dark ground under text: as strong as looks right, and no stronger than leaves the
 * text 4.5 to 1 on each colour of every skin it may show there: its own, and those it wears at work.
 * Grimoire's rule for the night.
 */
export function glowUnder(text, ground, skins) {
  const own = light(text);
  const colours = skins.flatMap(skin => [0, 3, 6, 9].map(i => skin.slice(i, i + 3)));
  const isReadable = strength => colours.every(colour => {
    const under = light(colour.map((part, i) => Math.min(1, mix(ground[i], 1.08 * mix(part * part, part, 0.28), strength))));
    return (Math.max(own, under) + 0.05) / (Math.min(own, under) + 0.05) >= 4.5;
  });
  let strength = 0.34;
  while (strength > 0.04 && !isReadable(strength)) strength -= 0.01;
  return strength;
}
