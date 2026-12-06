// Wisp's rules, checked as the pact's site checks them: this is its site/src/scripts/wisp/rules.test.js at commit
// abc0ccfd, with only the import paths changed. The claim numbers are the pact's (PACT-206). Here the pact's banner and
// install steps are both the install band, and its dark conversation is the band's dark ground.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PALETTES, light } from '../vendor/wisp/skin.js';
import { PASSES, follow, glowUnder, isBackDue, isLeaving, isPassDue, within } from '../src/scripts/wisp/rules.js';

const H = 800;
const inView = { top: 100, bottom: 700 };

test('it leaves the banner after 120 px of scrolling with a mouse, and only once the banner is mostly gone on touch (claim 4)', () => {
  assert.equal(isLeaving(inView, H, true, 120), false);
  assert.equal(isLeaving(inView, H, true, 121), true);
  assert.equal(isLeaving(inView, H, false, 400), false);
  assert.equal(isLeaving({ top: -600, bottom: 300 }, H, false, 0), true);
  assert.equal(isLeaving({ top: 900, bottom: 1500 }, H, false, 0), true);
});

const crawling = { phase: 'crawl', restAt: null, since: 0 };
const at = (x, y) => ({ x, y });

test('on reaching the pointer it stops following, and hovers and fades there even when the pointer moves (claim 7)', () => {
  let s = follow(crawling, { head: at(100, 100), pointer: at(300, 300), girth: 39, amp: 1, now: 1, scrolled: false });
  assert.equal(s.phase, 'crawl');
  assert.deepEqual(s.aim, at(300, 300));
  s = follow(s, { head: at(295, 298), pointer: at(300, 300), girth: 39, amp: 1, now: 2, scrolled: false });
  assert.equal(s.phase, 'hover');
  s = follow(s, { head: at(296, 298), pointer: at(900, 50), girth: 39, amp: 1, now: 3, scrolled: false });
  assert.equal(s.phase, 'hover');
  assert.deepEqual(s.aim, at(295, 298));
  s = follow(s, { head: at(296, 298), pointer: at(900, 50), girth: 39, amp: 1, now: 3.7, scrolled: false });
  assert.equal(s.phase, 'hover', 'it hovers about 1.8 s');
  s = follow(s, { head: at(296, 298), pointer: at(900, 50), girth: 39, amp: 1, now: 3.9, scrolled: false });
  assert.equal(s.phase, 'fade');
  assert.deepEqual(s.aim, at(295, 298));
  s = follow(s, { head: at(296, 298), pointer: at(900, 50), girth: 39, amp: 0.02, now: 4.5, scrolled: false });
  assert.equal(s.phase, 'fade', 'it is gone only once it has faded all but out');
  s = follow(s, { head: at(296, 298), pointer: at(900, 50), girth: 39, amp: 0.01, now: 5, scrolled: false });
  assert.equal(s.phase, 'idle');
});

test('a new scroll while it fades or after it has gone sends it crawling to the pointer again; one while it hovers does not (claim 8)', () => {
  const moved = { head: at(300, 300), pointer: at(700, 600), girth: 39, amp: 0.5, now: 9, scrolled: true };
  for (const phase of ['fade', 'idle']) {
    const s = follow({ phase, restAt: at(300, 300), since: 0 }, moved);
    assert.equal(s.phase, 'crawl');
    assert.deepEqual(s.aim, at(700, 600));
  }
  const s = follow({ phase: 'hover', restAt: at(300, 300), since: 8.5 }, moved);
  assert.equal(s.phase, 'hover');
  assert.deepEqual(s.aim, at(300, 300));
  // A scroll counts at once with a mouse; on touch only once the reader has stopped scrolling for a second.
  assert.equal(isBackDue(true, 0), true);
  assert.equal(isBackDue(false, 0.9), false);
  assert.equal(isBackDue(false, 1), true);
});

test('it passes by first 3 to 6 s after the fade, then every 8 to 28 s, for 10 to 13 s each time, for as long as the page is open, and never over the install steps (claim 9)', () => {
  assert.deepEqual([within(PASSES.first, 0), within(PASSES.first, 1)], [3, 6]);
  assert.deepEqual([within(PASSES.between, 0), within(PASSES.between, 1)], [8, 28]);
  assert.deepEqual([within(PASSES.lasts, 0), within(PASSES.lasts, 1)], [10, 13]);
  assert.equal('most' in PASSES, false, 'no limit on how many');
  assert.equal(isPassDue(false), true);
  assert.equal(isPassDue(true), false);
});

test('its glow in the conversation leaves the softest words 4.5 to 1, and is as strong as that allows (claim 10)', () => {
  // The page's own colours: `.who` is --vl-deep-line (#9fc0d6) on .talk's --vl-deep (#0d2636), in Vellum's tokens.
  const who = [159, 192, 214].map(p => p / 255);
  const deep = [13, 38, 54].map(p => p / 255);
  // Its own cobalt, and the banner's skins it may still be turning from: working, thinking and hearing.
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
