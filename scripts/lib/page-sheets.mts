// The three spec sheets a skill's README shows of the page the skill makes: the page
// with a numbered callout on each region, a view of each pane it hides, and the walk
// its tour takes. A skill's own script draws the page and the views; the parts
// both skills share are here. This repository's tooling, not a skill's.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { LEFT, RIGHT, STEP, W, clip, pen, schemes, wrap, type Pen } from './vellum-sheet.mts';

/** The drawn page's size. Its words go in only at full size, never in the walk's half size. */
export const PAGE = { w: 600, h: 440 };
export type Bounds = [x: number, y: number, w: number, h: number];
/** The page at one state: its drawing, and where each region it shows sits. */
export type Page = { svg: string; regions: Record<string, Bounds> };
/** A region as the page's own module names it. */
export type Region = { name: string; label: string; what: string };
/** Where a callout's numeral and its dot go, on the page's own coordinates. */
export type Pin = [x: number, y: number, toX: number, toY: number];
/** A pane the page hides, drawn from y down. It returns the y it ends at. */
export type View = { title: string; about: string; draw: (p: Pen, y: number) => [svg: string, bottom: number] };
export type Stop = { region: Region; state: string; isBad?: boolean; now: string; page: (p: Pen) => Page };
export type Sheets = {
  skill: string;
  /** Every region, in the order the tour names them, then the page's order. */
  regions: Region[];
  page: (p: Pen) => Page;
  /** The state the first two sheets show. */
  shown: string;
  pins: Record<string, Pin>;
  views: View[];
  /** The stops that change the page. One that turns to another region of the same page would be the same picture. */
  stops: Stop[];
};

const PAGE_X = (W - PAGE.w) / 2;
const PAGE_Y = 190;
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const place = (x: number, y: number, scale: number, svg: string) => `<g transform="translate(${x} ${y}) scale(${scale})">${svg}</g>`;
/** A region's first sentence: what it is. The rest is how it is used, which the page says. */
const gist = (what: string) => /^.*?[.](?= |$)/.exec(what)?.[0] ?? what;

/** The tour's regions in the order it first names them, then the page's order for the rest. */
export function inTourOrder(all: Region[], toured: string[]) {
  const order = [...new Set([...toured, ...all.map(r => r.name)])];
  return order.map(name => all.find(r => r.name === name)!);
}

/** A framed pane of text, a paragraph for each string, the first in full ink. */
export const pane = (words: string[]): View['draw'] => (p, y) => {
  const paragraphs = words.map(w => wrap(w, RIGHT - LEFT - 36));
  let at = y + 40;
  const drawn = paragraphs.map((lines, i) => {
    const svg = p.text(LEFT + 18, at, lines, { color: i ? 'ink-80' : 'ink' });
    at += lines.length * STEP + 10;
    return svg;
  });
  const h = at - y - 26;
  return [p.box(LEFT, y, RIGHT - LEFT, h) + drawn.join(''), y + h];
};
/** A framed table: a name on each row, and what it holds. Lines marked caution are a failure. */
export const table = (rows: [name: string, lines: string[], color?: 'ink' | 'caution' | 'normal'][], names = 210): View['draw'] => (p, y) => {
  const g: string[] = [];
  let at = y;
  rows.forEach(([name, words, color = 'ink'], i) => {
    const lines = words.flatMap(w => wrap(w, RIGHT - LEFT - names - 18));
    if (i) g.push(p.path(`M${LEFT} ${at}H${RIGHT}`, { color: 'divider', width: 1.5 }));
    g.push(p.text(LEFT + 18, at + 36, clip(name, names - 28)), p.text(LEFT + names, at + 36, lines, { color }));
    at += 18 + Math.max(1, lines.length) * STEP;
  });
  return [p.box(LEFT, y, RIGHT - LEFT, at - y, { width: 0 }) + g.join('') + p.box(LEFT, y, RIGHT - LEFT, at - y, { fill: 'none' }), at];
};

function partsSheet(p: Pen, { skill, regions, page, shown: state, pins }: Sheets) {
  const { svg, regions: shown } = page(p);
  const parts = regions.filter(r => shown[r.name] && pins[r.name]);
  const callouts = parts.map((r, i) => {
    const [x, y, toX, toY] = pins[r.name];
    return p.callout(i + 1, PAGE_X + x, PAGE_Y + y, PAGE_X + toX, PAGE_Y + toY);
  });
  const [list, listEnd] = p.partsList(PAGE_Y + PAGE.h + 50, parts.map(r => [capital(r.label), wrap(gist(r.what), RIGHT - LEFT - 100)]));
  return p.sheet(listEnd + 92, { title: 'The page, part by part', about: clip(state, RIGHT - LEFT), name: skill, number: '1 of 3' }, place(PAGE_X, PAGE_Y, 1, svg) + callouts.join('') + list);
}

function viewsSheet(p: Pen, { skill, shown, views }: Sheets) {
  const g: string[] = [];
  let y = 140;
  views.forEach((view, i) => {
    const about = wrap(view.about, RIGHT - LEFT);
    g.push(p.view(String.fromCharCode(65 + i), y, view.title, about[0]), p.text(LEFT, y + 80 + STEP, about.slice(1)));
    const [drawn, bottom] = view.draw(p, y + 66 + about.length * STEP);
    g.push(drawn);
    y = bottom + 50;
  });
  return p.sheet(y + 50, { title: 'What the page hides until a click', about: clip(shown, RIGHT - LEFT), name: skill, number: '2 of 3' }, g.join(''));
}

function walkSheet(p: Pen, { skill, stops }: Sheets) {
  const SCALE = 0.5;
  const x = LEFT + PAGE.w * SCALE + 28;
  const width = RIGHT - x;
  const g: string[] = [];
  let y = 146;
  stops.forEach((stop, i) => {
    if (i) g.push(p.path(`M${LEFT} ${y - 26}H${RIGHT}`, { color: 'ink-30', width: 2 }));
    const { svg, regions } = stop.page(p);
    const at = regions[stop.region.name];
    const mark = at ? p.box(at[0] - 5, at[1] - 5, at[2] + 10, at[3] + 10, { fill: 'none', stroke: 'caution', width: 9 }) : '';
    const now = wrap(stop.now, width);
    g.push(
      place(LEFT, y, SCALE, svg + mark),
      p.heading(x, y + 26, clip(`Stop ${i + 1} · ${capital(stop.region.label)}`, width, { size: 30, bold: true })),
      p.text(x, y + 64, clip(stop.state, width), { color: stop.isBad ? 'caution' : 'ink' }),
      p.text(x, y + 106, now),
    );
    y += Math.max(PAGE.h * SCALE, 82 + now.length * STEP) + 52;
  });
  return p.sheet(y + 40, { title: 'The tour, stop by stop', about: 'The stops that change the page, each part framed.', name: skill, number: '3 of 3' }, g.join(''));
}

/** Runs a sheet script's command line: checks the file with the skill's own renderer,
 *  then writes the three sheets, light and dark. */
export function run({ script, renderer, input, read }: { script: string; renderer: string; input: string; read: (source: string, file: string) => { name: string; sheets: Sheets } | null }) {
  const [file, dir] = process.argv.slice(2);
  const refuse = (code: number, why: string, next: string): never => {
    console.error(`${why}\nNEXT: ${next}`);
    process.exit(code);
  };
  if (!file || !dir) return refuse(2, `usage: node scripts/${script} <${input}> <dir>`, 'Run it again with the file to draw from and the folder to write to, such as docs/brand.');
  // The renderer is the format, so it checks the file: a sheet of a file it refuses would show a page that cannot exist.
  const checked = spawnSync(process.execPath, [renderer, file, '--check'], { encoding: 'utf8' });
  if (checked.status !== 0) {
    process.stderr.write(checked.stderr);
    process.exit(checked.status || 1);
  }
  const drawing = read(readFileSync(file, 'utf8'), file);
  if (!drawing) return refuse(1, `${file}: this file carries no tour, and the sheets are drawn from it.`, "Write the tour first, as the skill's SKILL.md says, then run this again.");
  mkdirSync(dir, { recursive: true });
  for (const scheme of schemes) {
    for (const [number, draw] of [[1, partsSheet], [2, viewsSheet], [3, walkSheet]] as const) {
      const target = resolve(dir, `${drawing.name}-sheet-${number}-${scheme}.svg`);
      writeFileSync(target, draw(pen(scheme), drawing.sheets));
      console.error(`wrote ${target}`);
    }
  }
}
