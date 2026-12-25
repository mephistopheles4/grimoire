// Ink: Wisp's work down the page. As the reader reaches a skill, it slips out from under the picture and draws the skill's
// mark, stroke by stroke, then sinks into it. Once for each mark, and the mark stays.
import { clamp, ease, mix } from '../../../vendor/wisp/skin.js';
import type { Creature, Goal, Work } from './creature.mts';

/** How much of each stroke is drawn when `done` of the whole mark is, from 0 to 1, and which stroke the pen is on. */
export function strokesAt(lengths: number[], done: number): { drawn: number[]; pen: number } {
  let left = done * lengths.reduce((sum, l) => sum + l, 0);
  let pen = 0;
  const drawn = lengths.map((long, i) => {
    const d = clamp(left, 0, long);
    if (left > 0) pen = i;
    left -= long;
    return d;
  });
  return { drawn, pen };
}

/** Seconds to come to the mark, to draw it, and to stay in it once it is drawn. */
const COME = 0.8;
const DRAW = 2;
const STAY = 1.9;

interface Mark extends Goal {
  svg: SVGSVGElement;
  isDone: boolean;
  /** Draws so much of it, from 0 to 1. */
  show(done: number): void;
}

export function createInk(wisp: Creature): Work {
  const { exp } = Math;
  const boxOf = (el: Element) => el.getBoundingClientRect();
  const isIn = (el: Element, from: number, to: number) => {
    const r = boxOf(el);
    return r.width > 0 && r.bottom > innerHeight * from && r.top < innerHeight * to;
  };

  function createMark(svg: SVGSVGElement): Mark | null {
    // The square each mark is drawn on is its ground and no part of it.
    const shapes = [...svg.querySelectorAll<SVGGeometryElement>('path,line,circle,ellipse,rect,polyline,polygon')]
      .filter(s => !(s.localName === 'rect' && s.getAttribute('width') === '24'));
    const strokes = shapes.filter(s => getComputedStyle(s).stroke !== 'none');
    const lengths = strokes.map(s => s.getTotalLength());
    // A mark with no strokes can't be drawn, and is left as it is.
    if (!lengths.some(l => l > 0)) return null;

    const penAt = (done: number) => {
      const { drawn, pen } = strokesAt(lengths, done);
      const p = strokes[pen].getPointAtLength(drawn[pen]).matrixTransform(strokes[pen].getScreenCTM()!);
      return { x: p.x, y: p.y };
    };
    return {
      svg,
      isDone: false,
      show(done) {
        const isWhole = done >= 1;
        strokesAt(lengths, done).drawn.forEach((d, i) => {
          strokes[i].style.strokeDasharray = isWhole ? '' : `${d} ${lengths[i] + 1}`;
          strokes[i].style.strokeOpacity = isWhole || d > 0 ? '' : '0';
        });
        for (const s of shapes) s.style.fillOpacity = isWhole ? '' : `${ease(done, 0.86, 1)}`;
      },
      /** From under the picture beside it, or above it on a phone. */
      from() {
        const r = boxOf(svg), art = svg.closest('.plate')?.querySelector('.fig');
        if (!art) return { x: r.left + r.width / 2, y: r.bottom + 30 };
        const p = boxOf(art);
        if (p.bottom <= r.top + 20) return { x: p.left + p.width / 2, y: p.bottom - 30 };
        return { x: p.left > r.left ? p.left + 50 : p.right - 50, y: clamp(r.top + 90, p.top, p.bottom) };
      },
      play(age) {
        const f = clamp((age - COME) / DRAW, 0, 1), done = f * f * (3 - 2 * f);
        if (f < 1) {
          this.show(done);
          wisp.pose({ aim: penAt(done), stiff: age < COME ? 7 : 24, gather: 0, girth: mix(24, 9, ease(age, 0.2, COME + 0.3)), heat: 0.6, pal: 'work' });
        } else {
          if (!this.isDone) this.show(1);
          this.isDone = true;
          const r = boxOf(svg), x = r.left + r.width / 2, y = r.top + r.height / 2;
          wisp.first('done', () => wisp.ring(x, y, 0.9, 130));
          wisp.at(x, y, { girth: 19, heat: 0.7, pal: 'free', pinch: 1 - 0.4 * exp(-(age - COME - DRAW) * 5) });
        }
        return COME + DRAW + STAY;
      },
    };
  }

  const marks = [...document.querySelectorAll<SVGSVGElement>('.plate .mk')].map(createMark).filter(m => m !== null);
  for (const m of marks) m.show(0);
  const finish = (m: Mark) => { if (!m.isDone) { m.isDone = true; m.show(1); } };

  return {
    pick() {
      const now = marks.find(m => m === wisp.goal());
      if (now && isIn(now.svg, 0, 1) && (!now.isDone || wisp.age() < now.ends!)) return now;
      // One the reader went past is drawn, so that it is there when they come back.
      for (const m of marks) if (!m.isDone && boxOf(m.svg).bottom < 0) finish(m);
      const isNear = wisp.isHomeNear();
      const next = isNear && !marks.some(m => isIn(m.svg, 0, 0.6)) ? null : marks.find(m => !m.isDone && isIn(m.svg, 0.04, 0.82));
      return next ?? (isNear ? 'home' : null);
    },
    finish() {
      marks.forEach(finish);
    },
  };
}
