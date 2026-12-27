#!/usr/bin/env node
// The three spec sheets groundtrack's README shows, drawn from a flightpath file and
// its tour: the page at one move of one run with its regions numbered, its hidden
// panes as views, and the tour's walk. This repository's tool, not the skill's: it
// ships to no install.
//
//   node scripts/groundtrack-sheets.mts <topic>.flightpath.json <dir>
//
// Writes <dir>/<id>-sheet-<1|2|3>-<light|dark>.svg. The page is drawn as shapes, after
// skills/groundtrack/assets/template.html, and the views hold its words. Where a node
// sits and what a move did come from the skill's own module.

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { clip, type Pen } from './lib/vellum-sheet.mts';
import { PAGE, inTourOrder, pane, run, table, type Bounds, type Page, type Pin, type Region, type Sheets, type View } from './lib/page-sheets.mts';

type Step = { op: string };
type Node = { name: string; role: string; params?: string[]; steps?: Step[]; channels?: { success?: string; error?: string[]; requirements?: string[] } };
type Program = {
  id: string; title: string; tour?: unknown[]; graphs: { presets: { name: string }[] }[]; nodes: Record<string, Node>;
  layers?: Record<string, { nodes?: Record<string, { requirements?: string[] }> }>;
  files?: { path: string; change: string; adds: number; dels: number }[];
};
/** A stop of the tour as the module resolves it. */
type Stop = { graphIndex: number; runIndex: number; move: number; region: Region; now: string; tab?: string; view?: string; layer?: string };
type Fold = {
  frames: { nodeId: string; pc: number }[];
  errorPath: { nodeId: string | null; how: string; tag?: string }[];
  ledger: { kind: string; desc: string; outcome: string; raised?: { tag: string }; result?: unknown }[];
};
type Layout = { canvasW: number; canvasH: number; width: number; order: string[]; pos: Record<string, { x: number; y: number; h: number }>; edges: { call?: string; err?: string; hasE?: boolean }[] };
type State = ReturnType<typeof stateAt>;

const skill = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'groundtrack');
const G = createRequire(import.meta.url)(resolve(skill, 'scripts', 'groundtrack.js'));

/** The page at a stop: its run folded up to its move, and the node the cursor is in. */
function stateAt(prog: Program, stop: Stop) {
  const view = G.graphView(prog, stop.graphIndex);
  const preset = view.presets[stop.runIndex];
  const states: Fold[] = G.fold(view, preset.trace);
  const last = states.length - 1;
  const move = Math.min(stop.move, last);
  const top = states[move].frames.at(-1);
  // The page keeps the last error on show after it is settled.
  const errors = states.slice(0, move + 1).findLast(s => s.errorPath.length)?.errorPath ?? [];
  return { prog, stop, view, preset, states, last, move, errors, now: states[move], node: top?.nodeId ?? view.entry as string, step: top?.pc ?? -1, layout: G.layout(view) as Layout };
}

/* -- the page ---------------------------------------------------------------- */

const RAIL = 420;
const REGIONS: Record<string, Bounds> = {
  sheet: [12, 60, 92, 34], run: [12, 60, 320, 34], controls: [340, 60, 200, 34],
  plan: [4, 104, 412, 142], cutaway: [4, 254, 412, 112],
  tools: [424, 104, 172, 66], callStack: [424, 176, 172, 46], arguments: [424, 226, 172, 34],
  errorPath: [424, 264, 172, 44], effectsLedger: [424, 312, 172, 54],
  titleBlock: [4, 374, 592, 34], trace: [4, 412, 592, 24],
};
/** The page as shapes. With words, it also carries its title. */
function drawPage(p: Pen, state: State, hasWords: boolean): Page {
  const { prog, now, layout, stop, errors } = state;
  const { path, box, disc, text } = p;
  type Ink = 'ink' | 'ink-30' | 'caution' | 'structure' | 'normal';
  const bar = (x: number, y: number, w: number, color: Ink = 'ink-30', width = 6) => path(`M${x} ${y}h${w}`, { color, width });
  const rule = (d: string) => path(d, { color: 'ink-30', width: 2 });
  const hasSheets = prog.graphs.length > 1;
  const runX = hasSheets ? 112 : 16;
  const regions = { ...REGIONS, run: [runX - 4, 60, 336 - runX, 34] as Bounds };
  if (!hasSheets) delete (regions as Record<string, Bounds>).sheet;

  const g = [
    box(0, 0, PAGE.w, PAGE.h),
    box(16, 12, 38, 38, { fill: 'ink', stroke: 'ink', width: 0 }), path('M26 20v10q0 12 18 12', { color: 'paper', width: 5 }),
    hasWords ? text(68, 42, clip(prog.title, 410, { size: 30, bold: true }), { size: 30, color: 'ink', bold: true }) : bar(68, 32, 220, 'ink', 14),
    box(490, 20, 56, 24, { stroke: 'ink', width: 2.5 }), bar(500, 32, 36, 'ink', 5), box(556, 20, 28, 24, { stroke: 'ink-30', width: 2.5 }),
    hasSheets ? box(16, 64, 84, 26, { stroke: 'ink-30', width: 2.5 }) + bar(26, 77, 54) : '',
    box(runX, 64, 328 - runX, 26, { stroke: 'ink-30', width: 2.5 }), bar(runX + 10, 77, 90, 'ink'), path('M306 74l6 6l6 -6', { width: 2.5 }),
    ...[344, 380, 416, 472, 508].map((x, i) => box(x, 64, i === 2 ? 50 : 30, 26, { stroke: 'ink', width: 2.5 })),
    path('M354 72v10M364 72l-7 5l7 5M400 72l-7 5l7 5M484 72l7 5l-7 5M518 72l7 5l-7 5M530 72v10M434 70v14l14 -7z', { width: 2.5 }),
    path(`M0 100H${PAGE.w}M0 370H${PAGE.w}M${RAIL} 100V370`, { width: 3 }), path(`M0 250H${RAIL}`, { width: 3 }),
  ];

  // The call graph, where the module lays it out.
  const scale = Math.min(380 / layout.canvasW, 132 / layout.canvasH);
  const [dx, dy] = [(RAIL - layout.canvasW * scale) / 2, 109];
  const drawn = [
    ...layout.edges.map(e => (e.hasE && e.err ? path(e.err, { color: 'ink-30', width: 2 / scale, dash: `${5 / scale} ${4 / scale}` }) : '') + (e.call ? path(e.call, { color: 'structure', width: 3 / scale }) : '')),
    ...layout.order.map(id => {
      const at = layout.pos[id];
      const running = G.nodeState(now, id) === 'running';
      const [x, unit] = [at.x + 12 / scale, at.h / 6];
      return box(at.x, at.y, layout.width, at.h, { stroke: id === state.node ? 'caution' : running ? 'ink' : 'ink-30', width: (id === state.node ? 4 : 2.5) / scale }) +
        bar(x, at.y + unit * 1.4, layout.width * 0.45, 'ink', 6 / scale) + [2.8, 4.2].map(row => bar(x, at.y + unit * row, layout.width * 0.7, 'ink-30', 3.5 / scale)).join('');
    }),
  ];
  if (stop.view === 'tree') layout.order.slice(0, 6).forEach((id, i) => g.push(bar(24 + (i ? 24 : 0), 122 + i * 21, 130, id === state.node ? 'caution' : 'ink'), bar(260, 122 + i * 21, 110)));
  else g.push(`<g transform="translate(${dx.toFixed(1)} ${dy}) scale(${scale.toFixed(4)})">${drawn.join('')}</g>`);

  // The cutaway: the running node's steps, with a bar on the current one.
  const tab = stop.tab ?? 'source';
  g.push(bar(16, 266, 60), bar(84, 266, 70, 'ink'), ...['source', 'files', 'contract'].map((name, i) => bar(250 + i * 56, 266, 40, name === tab ? 'ink' : 'ink-30') + (name === tab ? path(`M${246 + i * 56} 278h48`, { width: 3 }) : '')), rule(`M0 280H${RAIL}`));
  const steps = prog.nodes[state.node].steps ?? [];
  const from = Math.max(0, Math.min(state.step - 1, steps.length - 4));
  const lengths = [180, 230, 140, 210];
  if (tab === 'source') steps.slice(from, from + 4).forEach((_, i) => {
    const y = 294 + i * 20;
    if (from + i === state.step) g.push(box(4, y - 10, RAIL - 8, 20, { fill: 'none', stroke: 'structure', width: 3 }));
    g.push(bar(16, y, 12, 'ink-30', 5), bar(90, y, 40, 'structure', 5), bar(138, y, lengths[i], 'ink', 5));
  });
  else (prog.files ?? []).slice(0, 4).forEach((_, i) => g.push(bar(16, 294 + i * 20, 46, 'ink-30', 5), bar(76, 294 + i * 20, lengths[i], 'ink', 5)));

  // The rail.
  const x = RAIL + 14;
  const isTests = stop.layer !== undefined && stop.layer !== Object.keys(prog.layers ?? {})[0];
  g.push(...[116, 136, 156].map((y, i) => bar(x, y, 34, 'ink-30', 5) + [0, 1].map(j => box(x + 48 + j * 50, y - 7, 42, 14, i && j === ((i === 1 ? isTests : stop.view === 'tree') ? 1 : 0) ? { fill: 'ink', stroke: 'ink', width: 2 } : { stroke: 'ink-30', width: 2 })).join('')));
  g.push(rule(`M${RAIL} 174H${PAGE.w}M${RAIL} 224H${PAGE.w}M${RAIL} 262H${PAGE.w}M${RAIL} 310H${PAGE.w}`));
  g.push(...[184, 234, 272, 320].map(y => bar(x, y, 56, 'ink-30', 5)));
  now.frames.slice(-2).reverse().forEach((_, i) => g.push((i ? '' : box(x, 191, 150, 13, { fill: 'none', stroke: 'structure', width: 2.5 })) + bar(x + 8, 198 + i * 15, 90, 'ink', 5)));
  g.push(bar(x + 8, 250, 104, 'ink', 5));
  errors.slice(0, 2).forEach((_, i) => g.push(disc(x + 5, 286 + i * 14, 4, { fill: 'caution' }), bar(x + 16, 286 + i * 14, 110, 'caution', 5)));
  now.ledger.slice(-2).forEach((l, i) => g.push(bar(x + 8, 335 + i * 17, 70, 'ink', 5), bar(x + 86, 335 + i * 17, 52, l.outcome === 'threw' ? 'caution' : 'normal', 5)));

  // The title block, and the trace with the cursor on it.
  g.push(...[0, 1, 2, 3, 4].map(i => (i ? rule(`M${i * 120} 370V410`) : '') + bar(i * 120 + 14, 382, 40, 'ink-30', 5) + (i < 4 ? bar(i * 120 + 14, 397, 64, 'ink') : box(494, 389, 70, 16, { fill: 'none', stroke: 'caution', width: 2.5 }))));
  const cursor = 40 + (state.last ? state.move / state.last : 0) * 520;
  g.push(rule('M0 410H600'), rule('M40 425H560'), path(`M40 425H${cursor}M${cursor} 416v18`, { color: 'structure' }));
  return { svg: g.join(''), regions };
}

/** The callouts keep out of the title, the tour button and each other. */
const PINS: Record<string, Pin> = {
  sheet: [-42, 32, 16, 72], run: [-42, 80, 16, 77], plan: [-42, 170, 10, 170], cutaway: [-42, 310, 10, 310], titleBlock: [-42, 392, 10, 392],
  controls: [642, 72, 538, 77], tools: [642, 126, 590, 136], callStack: [642, 182, 590, 198], arguments: [642, 236, 590, 243],
  errorPath: [642, 290, 590, 286], effectsLedger: [642, 344, 590, 338], trace: [642, 402, 556, 425],
};

/* -- the panes it hides ------------------------------------------------------- */

const list = (words: string[] | undefined, none: string, between = ', ') => words?.join(between) || none;

function railView({ prog, preset, now, move, errors }: State): View {
  const print = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
  const name = (id: string | null) => (id ? prog.nodes[id].name : 'the top');
  const input = Object.entries(preset.input ?? {}).map(([key, value]) => `${key} ${print(value)}`);
  return {
    title: `The rail at move ${move}`, about: 'The stack, the arguments, the errors and the effects.',
    draw: table([
      ['Call stack', now.frames.length ? now.frames.toReversed().map(f => `${name(f.nodeId)} [${f.pc}]`) : ['no frame open']],
      ['Arguments', input.length ? input : ['this run starts from nothing']],
      ['Error path', errors.length ? [...(now.errorPath.length ? [] : ['earlier in this run:']), ...errors.map(e => `${name(e.nodeId)} ${e.how}${e.tag ? ` ${e.tag}` : ''}`)] : ['nothing has thrown'], errors.length ? 'caution' : 'ink'],
      ['Effects', now.ledger.length ? now.ledger.map(l => `${l.kind} ${l.desc}: ${l.outcome === 'threw' ? `threw ${l.raised!.tag}` : l.result === undefined ? 'went on' : print(l.result)}`) : ['nothing touched the outside world yet']],
    ]),
  };
}

function contractView({ prog, node }: State): View {
  const { name, role, params, channels } = prog.nodes[node];
  return {
    title: 'Contract', about: `The cutaway’s third tab: what ${name} declares.`,
    draw: table([
      ['role', [role]], ['takes', [list(params, 'nothing')]], ['success', [channels?.success ?? '—']],
      ['error', [list(channels?.error, 'never', ' · ')]], ['requirements', [list(channels?.requirements, 'nothing')]],
    ]),
  };
}

function treeView({ view, preset, move, states }: State): View {
  const rows = G.treeRows(view, preset.trace, null, move, states) as { depth: number; name: string; role: string; state: string; error: string[] }[];
  return {
    title: 'Tree', about: 'The same graph as rows.',
    draw: table(rows.slice(0, 6).map(r => [`${'→ '.repeat(r.depth)}${r.name}`, [`${r.role}, ${r.state}`, `error ${list(r.error, 'never', ' · ')}`]]), 250),
  };
}

function hiddenPanes(state: State): View[] {
  const { prog } = state;
  const views = [railView(state)];
  if (prog.files?.length) views.push({ title: 'Files', about: 'The cutaway’s second tab: what the change touches.', draw: table(prog.files.slice(0, 6).map(f => [`+${f.adds} −${f.dels}`, [`${f.path}, ${{ new: 'new', edit: 'modified', delete: 'deleted' }[f.change] ?? f.change}`]]), 140) });
  views.push(contractView(state), treeView(state));
  for (const [layer, { nodes = {} }] of Object.entries(prog.layers ?? {}).slice(1)) {
    const renamed = Object.entries(nodes).flatMap(([id, { requirements = [] }]) => requirements.map(r => `${prog.nodes[id]?.name ?? id} requires ${r}`));
    views.push({ title: `Layer: ${layer}`, about: 'What each node needs under this layer.', draw: pane(renamed.length ? renamed : ['This layer renames no requirement.']) });
  }
  return views;
}

/* -- the sheets --------------------------------------------------------------- */

function sheetsOf(prog: Program): Sheets {
  const tour = (G.tourStops(prog) as (Stop | null)[]).filter(s => s !== null);
  // The first two sheets show the deepest call stack, the last of a tie: it fills the most of the page.
  const shown = tour.map(stop => stateAt(prog, stop)).reduce((best, s) => (s.now.frames.length >= best.now.frames.length ? s : best));
  const pageAt = (s: Stop) => JSON.stringify([s.graphIndex, s.runIndex, s.move, s.tab ?? 'source', s.view ?? 'plan', s.layer ?? Object.keys(prog.layers ?? {})[0]]);
  const stops = tour.filter((stop, i) => !i || pageAt(stop) !== pageAt(tour[i - 1]));
  return {
    skill: 'Groundtrack',
    regions: inTourOrder(G.TOUR_REGIONS, tour.map(s => s.region.name)),
    page: p => drawPage(p, shown, true),
    shown: `Move ${shown.move} of ${shown.last} in the run “${shown.preset.name}”.`,
    // With several graphs the sheet picker comes first, and the runs' leader goes under it.
    pins: prog.graphs.length > 1 ? { ...PINS, run: [-42, 118, 124, 90] } : PINS,
    views: hiddenPanes(shown),
    stops: stops.map(stop => {
      const state = stateAt(prog, stop);
      return { region: stop.region, state: `${state.preset.name}, move ${state.move}`, now: stop.now, page: p => drawPage(p, state, false) };
    }),
  };
}

run({
  script: 'groundtrack-sheets.mts', input: 'topic.flightpath.json', renderer: resolve(skill, 'scripts', 'render.mjs'),
  read: source => {
    const prog = G.hardenKeys(JSON.parse(source)) as Program;
    return prog.tour ? { name: prog.id, sheets: sheetsOf(prog) } : null;
  },
});
