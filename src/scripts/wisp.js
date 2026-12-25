// Wisp on the home page (GRIM-215, GRIM-743). The skin is grimoire's own creature, copied into vendor/wisp/skin.js; the
// creature itself is the pact's site's, line for line. Wisp reads the install band and changes none of it.
//
//   band    it works behind each command as the band types it, waits behind the commands and pulses with the
//           caret, and implodes into one ring when a command is copied
//   page    past the band it draws each skill's mark as the reader reaches it (wisp/ink.mts)
//   hand    its tail comes to the link or the button the pointer rests on (wisp/creature.mts)
import { clamp, ease, inkOf, mix } from '../../vendor/wisp/skin.js';
import { createCreature } from './wisp/creature.mts';
import { createInk } from './wisp/ink.mts';

const band = document.querySelector('.band');
const wisp = band?.querySelector('.cmd') ? createCreature({ home: band, night: band, softest: softestInk(), own: '.cmd' }) : null;

if (wisp) start();

/** The band's softest words are the CHECK badges, its ink at 70%: the glow is held to what leaves them readable. */
function softestInk() {
  const { color, backgroundColor } = getComputedStyle(band);
  const ground = inkOf(backgroundColor);
  return inkOf(color).map((p, i) => mix(ground[i], p, 0.7));
}

function start() {
  const { cos, exp, min } = Math;
  const { body, want, appear, ring, swellOf } = wisp;

  let lastRing = 0;
  let copiedAt = null;
  let caretIter = null;
  let heartAt = 0;
  let typedLine = null;
  let imploded = false;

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

  function banner() {
    const now = readBand();
    if (!now) return;
    const { box } = now;
    const g0 = clamp(box.height * 0.45, 24, 46);
    Object.assign(want, { stiff: 10, squash: 1, lift: 0, pinch: null, swell: 0, ampRate: 3, focus: null, home: null });
    want.amp = 1;
    if (body.amp < 0.03 && copiedAt === null) {
      const at = now.lines[0]?.getBoundingClientRect() ?? box;
      appear(at.left + 12, at.top + at.height / 2);
      body.focus = { x: at.left + 12, y: at.top + at.height / 2 };
      body.gather = 1;
    }

    if (copiedAt !== null) {
      if (wisp.time() - copiedAt < 1.6) return copied(wisp.time() - copiedAt, box, g0);
      copiedAt = null;
    }

    if (now.typing) {
      // Working on one command: it gathers where the ink has got to and gives off rings, as behind each of the
      // pact's steps.
      const { rect, text, p, line } = now.typing;
      const right = text ? min(rect.right, text.right) : rect.right;
      const f = { x: clamp(rect.left + rect.width * p, rect.left + 12, right), y: rect.top + rect.height / 2 };
      Object.assign(want, { aim: f, focus: f, gather: 1, girth: g0 * 0.8, heat: 1, pal: 'work' });
      if (line !== typedLine) { typedLine = line; lastRing = wisp.time(); ring(f.x, f.y, 0.55, 120); }
      else if (wisp.time() - lastRing > 0.85 && body.amp > 0.5) { lastRing = wisp.time(); ring(f.x, f.y, 0.55, 120); }
      return;
    }
    typedLine = null;
    atBox(now, g0);
  }

  /** Waiting behind the commands, as at the pact's gate: it pulses with the caret, then keeps a slower beat. */
  function atBox(now, g0) {
    const { box } = now;
    const f = { x: box.left + box.width / 2, y: box.top + box.height * 0.55 };
    const narrow = innerWidth < 600;
    Object.assign(want, { aim: f, focus: f, gather: 1, girth: g0 * (narrow ? 0.8 : 1), squash: narrow ? 1.35 : 1.8, heat: 0.85, pal: 'gate' });
    const timing = now.caret?.effect?.getComputedTiming();
    if (timing && timing.progress !== null) {
      if (timing.currentIteration !== caretIter) {
        caretIter = timing.currentIteration;
        ring(f.x, f.y, 0.8, 170);
        heartAt = wisp.time();
      }
      want.swell = 0.32 * swellOf(wisp.time() - heartAt);
    } else {
      caretIter = null;
      if (wisp.time() - heartAt > 3.4) { heartAt = wisp.time(); ring(f.x, f.y, 0.4, 120); }
      want.swell = 0.16 * swellOf(wisp.time() - heartAt, 0.4);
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

  wisp.start({
    banner,
    still() {
      copiedAt = null;
      if (!readBand()) return false;
      banner();
      return true;
    },
    work: createInk(wisp, () => copiedAt !== null || !!readBand()?.typing),
  });
  // A pick types the commands again; a copy makes it implode. It reads the band's own radio buttons and its "Copied"
  // status, and changes neither.
  band.addEventListener('change', () => requestAnimationFrame(wisp.refresh));
  new MutationObserver(() => {
    if (!band.querySelector('.copied:not(:empty)') || wisp.calm.matches || wisp.goal() !== 'home') return;
    copiedAt = wisp.time();
    imploded = false;
    wisp.wake();
  }).observe(band, { subtree: true, childList: true, characterData: true });
}
