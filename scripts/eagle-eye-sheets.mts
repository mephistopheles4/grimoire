#!/usr/bin/env node
// The two spec sheets eagle-eye's README shows, drawn from a box file and its tour:
// the page with one option changed, its regions numbered and its hidden panes as
// views, and the tour's walk. This repository's tool, not the skill's: it ships to
// no install.
//
//   node scripts/eagle-eye-sheets.mts <box.json> <dir>
//
// Writes <dir>/<box>-sheet-<1|2>-<light|dark>.svg. The page is drawn as shapes, after
// skills/eagle-eye/lib/template.html, and the views hold its words. Every verdict and
// colour is the skill's own analyse().

import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { LEFT, RIGHT, STEP, clip, wrap, type Pen } from './lib/vellum-sheet.mts';
import { PAGE, inTourOrder, pane, run, type Bounds, type Page, type Pin, type Region, type Sheets, type View } from './lib/page-sheets.mts';

type Option = { id: string; label: string; short?: string; chosen?: boolean; strawman?: boolean };
type Dim = { id: string; name: string; opts: Option[] };
type Stop = { region: string; now: string; set?: Record<string, string>; open?: string; view?: 'findings' | 'sheet' };
type Box = { title: string; dims: Dim[]; tour?: Stop[]; presets: unknown[]; rel: Record<string, { rel?: [to: string, kind: 'conf' | 'req', why: string][] }> };
type Edge = { from: string; to: string };
type State = ReturnType<typeof stateAt>;

const skill = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'eagle-eye');
const E = createRequire(import.meta.url)(resolve(skill, 'lib', 'eagle-eye.js'));

/** The page at a stop: the chosen set with the stop's options swapped in, its open row and its view. */
function stateAt(box: Box, stop: Stop) {
  const { optById, chosenOf } = E.index(box) as { optById: Record<string, Option & { dim: Dim }>; chosenOf: Record<string, string> };
  const sel = { ...chosenOf, ...stop.set };
  const r = E.analyse(box, sel, new Set([...Object.keys(stop.set ?? {}), ...(stop.open ? [stop.open] : [])])) as
    { verdict: string; conflicts: Edge[]; unmet: Edge[]; met: Edge[]; moves: unknown[]; overrides: string[] };
  return { box, sel, optById, chosenOf, r, open: stop.open, view: stop.view ?? 'findings' };
}
const short = (o: Option) => o.short ?? o.label;
const toneOf = (verdict: string) => (verdict === 'consistent' ? 'normal' : verdict === 'as chosen' ? 'ink' : 'caution');
const columnsOf = (box: Box) => Math.max(...box.dims.map(d => d.opts.length));

/* -- the page ---------------------------------------------------------------- */

const HEAD = 144;
const INDEX = 220;
/** The page as shapes. With words, it also carries its title and its verdict. */
function drawPage(p: Pen, { box, sel, chosenOf, r, open, view }: State, hasWords: boolean): Page {
  const { path, box: rect, disc, text } = p;
  const bar = (x: number, y: number, w: number, color: 'ink' | 'ink-30' | 'caution' | 'paper' = 'ink-30', width = 7) => path(`M${x} ${y}h${w}`, { color, width });
  const chip = (x: number, y: number, w: number, isStrong = false) => rect(x, y, w, 24, { stroke: isStrong ? 'ink' : 'ink-30', width: 2.5 }) + bar(x + 10, y + 12, w - 20, isStrong ? 'ink' : 'ink-30', 5);
  const right = PAGE.w - 16;
  const g = [
    rect(0, 0, PAGE.w, PAGE.h),
    rect(16, 14, 40, 40, { fill: 'ink', stroke: 'ink', width: 0 }), path('M24 44l12 -20l12 20z', { color: 'paper', width: 3 }),
    hasWords ? text(70, 45, clip(box.title, 280, { size: 30, bold: true }), { size: 30, color: 'ink', bold: true }) : bar(70, 34, 150, 'ink', 14),
    chip(right - 94, 22, 56, true), rect(right - 28, 22, 28, 24, { stroke: 'ink-30', width: 2.5 }),
    bar(24, 80, 52, view === 'findings' ? 'ink' : 'ink-30', 6), bar(100, 80, 40, view === 'sheet' ? 'ink' : 'ink-30', 6),
    path(view === 'findings' ? 'M16 94h68' : 'M92 94h56'),
    ...box.presets.slice(0, 5).map((_, i) => chip(16 + i * 58, 108, 50, true)),
    chip(330, 108, 60), chip(398, 108, 84, true), chip(right - 48, 108, 48),
    path(`M0 ${HEAD}H${PAGE.w}`, { width: 3 }),
  ];
  const regions: Record<string, Bounds> = {
    views: [10, 66, 144, 32], presets: [12, 104, 4 + Math.min(box.presets.length, 5) * 58, 32],
    coach: [326, 104, 68, 32], export: [394, 104, 92, 32], reset: [right - 52, 104, 56, 32],
  };
  const area = PAGE.h - HEAD;

  if (view === 'sheet') {
    const rowH = area / (box.dims.length + 1);
    const colW = (PAGE.w - 170) / columnsOf(box);
    box.dims.forEach((d, i) => {
      const y = HEAD + rowH * (i + 1);
      g.push(path(`M0 ${y}H${PAGE.w}`, { color: 'ink-30', width: 1.5 }), bar(16, y + rowH / 2, 110, 'ink'));
      d.opts.forEach((o, j) => {
        const x = 170 + j * colW;
        g.push(bar(x + 12, y + rowH / 2, colW - 44, sel[d.id] === o.id ? 'ink' : 'ink-30', 5));
        if (sel[d.id] === o.id) g.push(rect(x + 3, y + 2, colW - 8, rowH - 4, { fill: 'none', stroke: 'ink' }));
      });
    });
    regions.sheet = [4, HEAD + 4, PAGE.w - 8, area - 8];
    return { svg: g.join(''), regions };
  }

  const rowH = area / box.dims.length;
  box.dims.forEach((d, i) => {
    const y = HEAD + rowH * i;
    const mid = y + rowH / 2;
    const id = sel[d.id];
    const isDark = id !== chosenOf[d.id] || open === d.id;
    if (i) g.push(path(`M0 ${y}H${INDEX}`, { color: 'ink-30', width: 1.5 }));
    if (isDark) g.push(rect(0, y, INDEX, rowH, { fill: 'ink', stroke: 'ink', width: 0 }));
    g.push(bar(14, mid, 12, isDark ? 'paper' : 'ink-30', 5), bar(36, mid, 74, isDark ? 'paper' : 'ink', 6), bar(118, mid, 56, isDark ? 'paper' : 'ink-30', 5));
    const isBad = [...r.conflicts, ...r.unmet].some(e => e.from === id || e.to === id);
    const isMet = r.overrides.length > 0 && r.met.some(e => e.to === id);
    if (isBad || isMet) g.push(disc(200, mid, 6, isDark ? { fill: 'paper', stroke: 'paper' } : isBad ? { fill: 'caution', stroke: 'caution' } : { fill: 'none', stroke: 'normal', width: 3 }));
  });
  g.push(path(`M${INDEX} ${HEAD}V${PAGE.h}`, { width: 3 }), path(`M${INDEX} 204H${PAGE.w}`, { color: 'ink-30', width: 2 }));
  regions.index = [4, HEAD + 4, INDEX - 8, area - 8];

  const tone = toneOf(r.verdict);
  g.push(bar(236, 164, 110, 'ink-30', 5), bar(236, 184, 76, 'ink', 6), rect(right - 198, 154, 198, 40, { fill: 'none', stroke: tone, width: 3 }));
  g.push(hasWords ? text(right - 99, 183, r.verdict, { color: tone, anchor: 'middle' }) : path(`M${right - 170} 174h142`, { color: tone, width: 9 }));
  regions.verdict = [INDEX + 4, HEAD + 4, PAGE.w - INDEX - 8, 54];

  if (open) {
    const cards = box.dims.find(d => d.id === open)!.opts.slice(0, 4);
    const h = cards.length > 2 ? 104 : 212;
    cards.forEach((o, j) => {
      const [x, y] = [236 + (j % 2) * 178, 216 + Math.floor(j / 2) * 112];
      const kinds = (box.rel[o.id]?.rel ?? []).slice(0, 2).map(([, kind]) => kind);
      g.push(rect(x, y, 170, h, { stroke: sel[open] === o.id ? 'ink' : 'ink-30', width: sel[open] === o.id ? 5 : 2.5 }), bar(x + 14, y + 22, 120, 'ink', 8), bar(x + 14, y + 42, 90));
      kinds.forEach((kind, k) => g.push(disc(x + 19, y + 66 + k * 20, 5, { fill: kind === 'conf' ? 'caution' : 'normal' }), bar(x + 32, y + 66 + k * 20, 100, 'ink-30', 5)));
    });
    regions.cards = [230, 210, 360, 224];
    return { svg: g.join(''), regions };
  }

  g.push(bar(236, 226, 170, 'ink', 12), ...[330, 340, 240].map((w, i) => bar(236, 250 + i * 18, w, 'ink-30', 6)));
  regions.start = [228, 210, 364, 90];
  const bad = r.conflicts.length + r.unmet.length;
  for (let i = 0; i < Math.min(4, bad + r.moves.length); i++) {
    const y = 320 + i * 31;
    const color = i < bad ? 'caution' : 'ink';
    g.push(disc(240, y, 4, { fill: color }), bar(240, y, 22, color, 2.5), bar(270, y, 44, color, 6), bar(328, y, 230, 'ink', 6), bar(328, y + 14, 190, 'ink-30', 5));
  }
  regions.findings = [228, 304, 364, 130];
  return { svg: g.join(''), regions };
}

/** The callouts keep out of the title, the tour button and each other. */
const PINS: Record<string, Pin> = {
  views: [-42, 66, 16, 80], presets: [-42, 122, 16, 120], index: [-42, 290, 4, 290],
  coach: [360, -34, 360, 108], export: [440, -34, 440, 108], reset: [642, 112, 584, 120],
  verdict: [642, 174, 584, 174], start: [642, 254, 576, 254], findings: [642, 360, 558, 351],
};

/* -- the panes it hides ------------------------------------------------------- */

const WIDTH = RIGHT - LEFT;

/** Two cards of a row: the chosen option, and the first other one. */
function cardsView(box: Box, region: Region): View {
  const stop = box.tour!.find(s => s.open) ?? { region: 'cards', now: '', open: box.dims[0].id };
  const state = stateAt(box, stop);
  const d = box.dims.find(q => q.id === stop.open)!;
  const chosen = d.opts.find(o => o.id === state.chosenOf[d.id])!;
  const other = d.opts.find(o => o !== chosen)!;
  const cards = d.opts.filter(o => o === chosen || o === other);
  const w = (WIDTH - 16) / 2;
  const inner = w - 36;
  return {
    title: 'Option cards', about: region.what,
    draw: (p, y) => {
      const drawn = cards.map((o, i) => {
        const x = LEFT + i * (w + 16);
        const { verdict } = E.analyse(box, { ...state.sel, [d.id]: o.id }) as { verdict: string };
        const g = [];
        let at = y + 42;
        const put = (lines: string[], options: Parameters<Pen['text']>[3] = {}, dx = 0) => { g.push(p.text(x + 18 + dx, at, lines, options)); at += lines.length * STEP; };
        put(wrap(o.label, inner, { bold: true }), { color: 'ink', bold: true });
        at += 10;
        put([o === chosen ? 'Verdict with it:' : 'Verdict if you pick it:']);
        put([verdict], { color: toneOf(verdict) });
        at += 10;
        for (const [to, kind] of (box.rel[o.id]?.rel ?? []).filter(([id]) => state.optById[id]?.dim !== d).slice(0, 2)) {
          g.push(p.disc(x + 25, at - 9, 7, { fill: kind === 'conf' ? 'caution' : 'normal' }));
          put(wrap(`${kind === 'conf' ? 'Rules out' : 'Requires'} ${state.optById[to].dim.name}: ${short(state.optById[to])}`, inner - 24), {}, 24);
          at += 6;
        }
        return { x, o, svg: g.join(''), bottom: at };
      });
      const bottom = Math.max(...drawn.map(c => c.bottom));
      return [drawn.map(c => p.box(c.x, y, w, bottom - y, { stroke: c.o === chosen ? 'ink' : 'ink-30', width: c.o === chosen ? 5 : 3 }) + c.svg).join(''), bottom];
    },
  };
}

/** Every decision by name, with a cell for each option and the selected ones filled. */
function gridView(state: State, region: Region): View {
  const { box, sel, r } = state;
  const ROW = 42;
  const NAMES = 330;
  const colW = (WIDTH - NAMES) / columnsOf(box);
  return {
    title: 'Sheet', about: r.conflicts.length ? `${region.what} Amber ones conflict.` : region.what,
    draw: (p, y) => {
      const rows = box.dims.map((d, i) => {
        const top = y + i * ROW;
        const cells = d.opts.map((o, j) => {
          const isOn = sel[d.id] === o.id;
          const isBad = isOn && r.conflicts.some(e => e.from === o.id || e.to === o.id);
          const color = isBad ? 'caution' : 'ink';
          return p.box(LEFT + NAMES + j * colW + 5, top + 7, colW - 12, ROW - 14, isOn ? { fill: color, stroke: color, width: 3 } : { fill: 'none', stroke: 'ink-30', width: 2 });
        });
        return (i ? p.path(`M${LEFT} ${top}H${RIGHT}`, { color: 'ink-30', width: 1.5 }) : '') + p.text(LEFT + 14, top + 31, clip(d.name, NAMES - 24), { color: 'ink' }) + cells.join('');
      });
      const h = box.dims.length * ROW;
      return [p.box(LEFT, y, WIDTH, h) + rows.join(''), y + h];
    },
  };
}

/* -- the sheets --------------------------------------------------------------- */

function sheetsOf(box: Box): Sheets {
  const tour = box.tour!;
  const region = (name: string): Region => E.tourRegion(name);
  // Sheet 1 shows the first stop that changes an option and shows the findings, as those explain the verdict.
  const shown = stateAt(box, tour.find(s => s.set && Object.keys(s.set).length && !s.open && s.view !== 'sheet') ?? { ...tour[0], open: undefined, view: 'findings' });
  const { r, sel, optById, chosenOf } = shown;
  const changed = r.overrides.map(id => optById[id]);
  const asked = changed[0] ?? optById[sel[box.dims[0].id]];
  // A stop that turns to another region of the same page would be the same picture.
  let last = '';
  const stops = tour.map((stop, i) => ({ stop, number: i + 1 })).filter(({ stop }) => {
    const key = JSON.stringify([stop.set ?? {}, stop.open ?? null, stop.view ?? 'findings']);
    const isNew = key !== last;
    last = key;
    return isNew;
  }).slice(0, 6);

  return {
    skill: 'Eagle-eye',
    regions: inTourOrder(E.TOUR_REGIONS, tour.map(s => s.region)),
    page: p => drawPage(p, shown, true),
    pageAbout: changed.length ? `Shown after a change: ${changed.map(short).join(', ')}.` : 'The chosen set.',
    pins: PINS,
    views: [
      cardsView(box, region('cards')),
      gridView(shown, region('sheet')),
      { title: 'Send', about: 'What your agent gets when you press it.', draw: pane([`eagle-eye: ${box.dims.filter(d => sel[d.id] !== chosenOf[d.id]).map(d => sel[d.id]).join(', ') || 'none'}`, `${box.title} · ${r.overrides.length} change${r.overrides.length === 1 ? '' : 's'} · ${r.verdict}`]) },
      { title: 'Coach', about: 'What it asks when you change an option.', draw: pane([`You changed ${asked.dim.name} to “${short(asked)}”.`, 'Which rows does this change affect? Click those rows in the index. Then click Reveal.']) },
    ],
    stops: stops.map(({ stop, number }) => {
      const state = stateAt(box, stop);
      return { number, region: region(stop.region), state: `Verdict: ${state.r.verdict}`, isBad: toneOf(state.r.verdict) === 'caution', now: stop.now, page: p => drawPage(p, state, false) };
    }),
  };
}

run({
  script: 'eagle-eye-sheets.mts', input: 'box.json', renderer: resolve(skill, 'render.mjs'),
  read: (source, file) => {
    const box = JSON.parse(source) as Box;
    return box.tour?.length ? { name: basename(file).replace(/(\.box)?\.json$/, ''), sheets: sheetsOf(box) } : null;
  },
});
