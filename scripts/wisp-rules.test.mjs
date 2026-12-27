// Wisp's rules, checked as the pact's site checks them (the-pact, site/src/scripts/wisp/rules.test.js): only the import
// paths differ. The dark conversation it names is the band's dark ground here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LUMPS, PALETTES, light } from '../vendor/wisp/skin.js';
import { NEAR, TAIL, ampOf, glowUnder, isNear, lowOn, moveTail, tailAtRest, withTail } from '../src/scripts/wisp/rules.js';

const places = { menu: { x: 100, y: 40, w: 30, h: 10 }, near: { x: 400, y: 40, w: 60, h: 20 }, far: { x: 100, y: 40 + NEAR + 1, w: 60, h: 20 } };
/** The tail after so many seconds with the hand on one control, or on none. */
const after = (tail, called, seconds) => {
  for (let t = 0; t < seconds; t += 1 / 60) tail = moveTail(tail, called, on => places[on], 1 / 60);
  return tail;
};

test('the banner keeps it until its lower edge is in the top 30% of the window', () => {
  assert.equal(isNear(241, 800), true);
  assert.equal(isNear(240, 800), false);
  assert.equal(isNear(-500, 800), false);
});

test('its tail comes up under the control the hand rests on, and goes back when the hand leaves', () => {
  const first = moveTail(tailAtRest(), 'menu', on => places[on], 1 / 60);
  assert.deepEqual([first.x, first.y], [100, 40], 'it comes up there, and does not cross the window');
  const there = after(first, 'menu', 1);
  assert.ok(there.is > 0.99);
  assert.ok(Math.abs(there.w - 30) < 0.1, `as wide as the control: ${there.w}`);
  assert.deepEqual(after(there, null, 1), tailAtRest());
});

test('it slides to a control near by, and sinks and comes up again at one far off', () => {
  const there = after(tailAtRest(), 'menu', 1);
  const sliding = after(there, 'near', 0.1);
  assert.equal(sliding.on, 'near');
  assert.ok(sliding.is > 0.9 && sliding.x > 100 && sliding.x < 400);
  let tail = there;
  for (let i = 0; i < 120 && tail.on === 'menu'; i++) {
    tail = moveTail(tail, 'far', on => places[on], 1 / 60);
    assert.ok(tail.y === 40 || tail.y === places.far.y, `never between the two: ${tail.y}`);
  }
  assert.equal(tail.on, 'far');
  assert.ok(tail.is < 0.2, 'it was all but gone when it moved');
});

test('on a picture it lies low, on the part of it that is in the window', () => {
  const picture = { left: 100, top: 200, bottom: 700, width: 800 };
  const { x, y, w } = lowOn(picture, 900);
  assert.deepEqual([x, y], [500, 630], 'in the middle, near the foot');
  assert.ok(w < 800 / 4, `it leaves most of the picture clear: ${w}`);
  assert.equal(lowOn(picture, 600).y, 530, 'the foot is below the window');
  assert.equal(lowOn(picture, 210).y, 270, 'never above the picture');
});

test('while the tail is away the rest of the body goes on as it was, and only the tail is under the control', () => {
  const lumps = Array.from({ length: LUMPS }, (_, i) => ({ x: i, y: 500, rx: 20, ry: 20, hot: 0.2 }));
  const how = { amp: 0.4, size: 1, pinch: 1, clock: 0 };
  assert.deepEqual(withTail(lumps, tailAtRest(), how), lumps);
  const tail = { is: 1, on: 'menu', ...places.menu };
  const drawn = withTail(lumps, tail, how);
  assert.equal(ampOf(0.4, tail), 1);
  drawn.forEach((l, i) => {
    if (i < TAIL) {
      assert.equal(l.x, i);
      assert.ok(Math.abs(l.rx * ampOf(0.4, tail) - 20 * 0.4) < 1e-9, 'the body keeps its own strength');
    } else assert.ok(Math.abs(l.x - 100) <= 30 && Math.abs(l.y - 40) <= 5, `lump ${i} is at ${l.x}, ${l.y}`);
    if (i >= TAIL) assert.ok(l.rx > 5 && l.ry > 5, `lump ${i} can be seen`);
  });
  assert.ok(drawn[TAIL].x < 80 && drawn.at(-1).x > 120, 'it spreads as wide as the control');
});

test('its glow in the conversation leaves the softest words 4.5 to 1, and is as strong as that allows', () => {
  // The page's own colours: `.who` is --vl-deep-line (#9fc0d6) on .talk's --vl-deep (#0d2636), in Vellum's tokens.
  const who = [159, 192, 214].map(p => p / 255);
  const deep = [13, 38, 54].map(p => p / 255);
  // Its own cobalt, and the skins it wears at work: working, thinking and hearing.
  const skins = [PALETTES.listening, PALETTES.working, PALETTES.thinking, PALETTES.hearing];
  const s = glowUnder(who, deep, skins);
  const contrast = strength => Math.min(...skins.flatMap(skin => [0, 3, 6, 9].map(i => skin.slice(i, i + 3))).map(colour => {
    const under = light(colour.map((p, k) => Math.min(1, deep[k] + (1.08 * (p * p + (p - p * p) * 0.28) - deep[k]) * strength)));
    const a = light(who);
    return (Math.max(a, under) + 0.05) / (Math.min(a, under) + 0.05);
  }));
  assert.ok(s > 0.04, `strength ${s}`);
  assert.ok(contrast(s) >= 4.5, `contrast ${contrast(s)} at ${s}`);
  assert.ok(contrast(s + 0.01) < 4.5, 'one step stronger would be too strong');
});
