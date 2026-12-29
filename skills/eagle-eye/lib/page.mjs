// Shared non-CLI validator, payload builder, and static HTML renderer for eagle-eye.
// Zero external dependencies; browser-safe logic stays in lib/eagle-eye.js.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, isAbsolute, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const libDir = dirname(fileURLToPath(import.meta.url));
const skillDir = resolve(libDir, '..');
const require = createRequire(import.meta.url);
const EagleEye = require(resolve(libDir, 'eagle-eye.js'));
const { FACES, faceRule } = require(resolve(libDir, 'faces.js'));

const TIERS = new Set(['measured', 'sourced', 'argued']);
const KINDS = new Set(['conf', 'req']);
const ID = /^[a-z0-9][a-z0-9-]*$/;
const TOUR_KEYS = new Set(['region', 'now', 'set', 'open', 'view']);

// A line for a terminal or a chat stays one line, and shows what it would otherwise hide.
const UNSAFE = /[\p{Cc}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu;
const LINE = 2000;
const unit = n => `\\u${n.toString(16).padStart(4, '0')}`;
const printable = text => {
  const line = String(text);
  return line.slice(0, LINE).replace(UNSAFE, c => [...Array(c.length).keys()].map(i => unit(c.charCodeAt(i))).join('')) + (line.length > LINE ? '…' : '');
};

// The error's own message carries the full path and a piece of the file.
const named = file => {
  const home = homedir();
  if (!home || !isAbsolute(file)) return file;
  const fold = process.platform === 'win32' ? t => t.toLowerCase().replaceAll('/', '\\') : t => t;
  return fold(file).startsWith(fold(home + sep)) ? `~${file.slice(home.length)}` : file;
};
const whyUnread = e => {
  if (!(e instanceof SyntaxError)) return e.code || e.name;
  const at = /\(line (\d+) column (\d+)\)/.exec(e.message);
  return `not valid JSON${at ? `, at line ${at[1]} column ${at[2]}` : ''}`;
};

export function validateBox(box) {
  const errors = [], warnings = [];
  const err = m => errors.push(printable(m)), warn = m => warnings.push(printable(m));
  if (!box || typeof box !== 'object' || Array.isArray(box)) return { errors: ['box is not an object'], warnings };
  const pending = [{ v: box, up: null, seg: '' }];
  // The first steps say where it is; a longer path would fill the refusal.
  const spell = n => { const segs = []; for (; n && n.up; n = n.up) segs.push(n.seg); const more = segs.length > 12; return segs.reverse().slice(0, 12).join('').replace(/^\./, '') + (more ? '…' : '') || 'box'; };
  while (pending.length) {
    const n = pending.pop();
    if (Object.hasOwn(n.v, '__proto__')) {
      err(`${spell(n)}: a key named "__proto__" is refused — the page would read it as a prototype, not a field`);
      return { errors, warnings };
    }
    const list = Array.isArray(n.v);
    for (const [k, x] of Object.entries(n.v).reverse())
      if (x && typeof x === 'object') pending.push({ v: x, up: n, seg: list ? `[${k}]` : `.${/^[A-Za-z0-9_-]{1,64}$/.test(k) ? k : '(a key not printed)'}` });
  }
  if (typeof box.title !== 'string' || !box.title.trim()) err('title: required, non-empty string');
  if (typeof box.problem !== 'string' || !box.problem.trim())
    err(
      'problem: required, non-empty string — say what this box decides, in plain words, for a reader who does not know the domain. Without it a reader who returns later sees row names and a grid, and no question. Add "who" for the people it affects and "when" for the date it must be settled. Both are optional, and "not known" is a valid when. See SKILL.md, "The brief".',
    );
  ['who', 'when'].forEach(f => {
    if (box[f] !== undefined && (typeof box[f] !== 'string' || !box[f].trim()))
      err(`${f}: must be a non-empty string — leave the field out rather than write a blank one`);
  });
  if (!Array.isArray(box.dims) || !box.dims.length) err('dims: required, non-empty array');
  if (!box.rel || typeof box.rel !== 'object') err('rel: required object keyed by option id');
  if (errors.length) return { errors, warnings };

  const dimIds = new Set(), optIds = new Map();
  box.dims.forEach((d, i) => {
    const at = `dims[${i}]`;
    if (!ID.test(d.id || '')) err(`${at}.id: must match ${ID}`);
    if (dimIds.has(d.id)) err(`${at}.id "${d.id}": duplicate`); dimIds.add(d.id);
    if (typeof d.name !== 'string' || !d.name.trim()) err(`${at}.name: required`);
    if (d.problem !== undefined && (typeof d.problem !== 'string' || !d.problem.trim())) err(`${at}.problem: must be a non-empty string`);
    else if (!d.problem) warn(`${at} "${d.name}": no problem — say in plain words what this row decides, for a reader outside the domain.`);
    else if (d.problem.split(/\s+/).length < 25) warn(`${at} "${d.name}": problem is ${d.problem.split(/\s+/).length} words. Two to five sentences give a newcomer the stakes.`);
    if (!Array.isArray(d.opts) || d.opts.length < 2) err(`${at}.opts: at least two options`);
    else {
      const chosen = d.opts.filter(o => o.chosen);
      if (chosen.length !== 1) err(`${at} "${d.name}": exactly one option must be chosen (found ${chosen.length})`);
      d.opts.forEach((o, j) => {
        const oat = `${at}.opts[${j}]`;
        if (!ID.test(o.id || '')) err(`${oat}.id: must match ${ID}`);
        if (optIds.has(o.id)) err(`${oat}.id "${o.id}": duplicate`); optIds.set(o.id, d.id);
        if (typeof o.label !== 'string' || !o.label.trim()) err(`${oat}.label: required`);
        if (typeof o.short !== 'string' || !o.short.trim()) err(`${oat} "${o.id}": short: required. This is the name spoken in chat; an id is not a name. See SKILL.md, "Names in chat".`);
        else if (o.short.length > 28) warn(`${oat}.short "${o.short}": longer than 28 chars; the sheet cell will wrap`);
        if (o.strawman && o.chosen) warn(`${oat} "${o.id}": a strawman is the chosen option — say in its notes why it survived`);
        if (!o.strawman && !o.src) warn(`${oat} "${o.id}": no src — where was this option proposed?`);
      });
      if (!d.opts.some(o => o.strawman)) warn(`${at} "${d.name}": no strawman. Did you ask: none / opposite / later / by hand?`);
    }
  });

  let edgeCount = 0, argued = 0;
  Object.entries(box.rel).forEach(([id, r]) => {
    if (!optIds.has(id)) { err(`rel["${id}"]: no such option`); return; }
    if (typeof r.why !== 'string' || !r.why.trim()) err(`rel["${id}"].why: required — what this option is and why it was on the table`);
    if (r.notes && !Array.isArray(r.notes)) err(`rel["${id}"].notes: must be an array of strings`);
    (r.rel || []).forEach((e, k) => {
      const at = `rel["${id}"].rel[${k}]`;
      if (!Array.isArray(e) || e.length < 3) { err(`${at}: must be [targetId, "conf"|"req", why, tier?, src?]`); return; }
      const [to, kind, why, tier = 'argued', src] = e;
      if (!optIds.has(to)) err(`${at}: target "${to}" is not an option`);
      else if (optIds.get(to) === optIds.get(id)) err(`${at}: target "${to}" is in the same row — a swap, not an edge`);
      if (!KINDS.has(kind)) err(`${at}: kind "${kind}" must be conf or req`);
      if (typeof why !== 'string' || !why.trim()) err(`${at}: why is required — an edge without a reason colours the grid on nothing`);
      else if (why.split(/\s+/).length > 25) warn(`${at}: why is ${why.split(/\s+/).length} words; STE asks for 20`);
      if (!TIERS.has(tier)) err(`${at}: tier "${tier}" must be measured, sourced or argued`);
      if (tier !== 'argued' && !src) err(`${at}: a ${tier} edge must name its src (what was measured, which document)`);
      edgeCount++; if (tier === 'argued') argued++;
    });
  });
  optIds.forEach((dimId, id) => { if (!box.rel[id]) warn(`option "${id}": no rel entry — no why, no edges`); });
  if (box.suspected && !Array.isArray(box.suspected)) err('suspected: must be an array of strings');

  if (!Array.isArray(box.presets)) err('presets: required — at least two, and at least one must change an option (see SKILL.md, "Presets")');
  else {
    if (box.presets.length < 2) err(`presets: at least two required (found ${box.presets.length}). Suggested set: a baseline walk, then a stress preset — the break test, the strawman run, the cheap route or the strict route. See SKILL.md, "Presets".`);
    box.presets.forEach((p, i) => {
      if (!p.title) err(`presets[${i}].title: required`);
      if (!Array.isArray(p.steps) || !p.steps.length) err(`presets[${i}].steps: required`);
      else p.steps.forEach((s, j) => {
        if (!s.label) err(`presets[${i}].steps[${j}].label: required`);
        if (s.set) Object.entries(s.set).forEach(([d, o]) => { if (!dimIds.has(d)) err(`presets[${i}].steps[${j}].set: no dim "${d}"`); else if (optIds.get(o) !== d) err(`presets[${i}].steps[${j}].set: "${o}" is not an option of "${d}"`); });
        if (s.open && !dimIds.has(s.open)) err(`presets[${i}].steps[${j}].open: no dim "${s.open}"`);
      });
      if (!p.text) warn(`presets[${i}] "${p.title}": no text — say in one sentence what this configuration shows.`);
      if (p.reframe !== undefined && (typeof p.reframe !== 'string' || !p.reframe.trim()))
        err(`presets[${i}].reframe: must be a non-empty string — say what the problem becomes here, or leave the field out`);
    });
    if (!box.presets.some(p => (p.steps || []).some(s => s.set && Object.keys(s.set).length)))
      err('presets: every preset only walks the chosen set. At least one must carry a "set" step, so the reader meets a configuration that is not the baseline.');
  }
  if (box.tour !== undefined) {
    if (!Array.isArray(box.tour)) err('tour: must be an array of stops');
    else if (!box.tour.length) err('tour: state at least one stop, or leave the field out');
    else box.tour.forEach((s, i) => {
      const at = `tour[${i}]`;
      if (!s || typeof s !== 'object' || Array.isArray(s)) { err(`${at}: must be an object`); return; }
      Object.keys(s).forEach(k => { if (!TOUR_KEYS.has(k)) err(`${at}: unknown key "${k}"`); });
      const region = EagleEye.tourRegion(s.region);
      if (!region) err(`${at}.region: "${s.region}" is not a region of the page`);
      if (typeof s.now !== 'string' || !s.now.trim()) err(`${at}.now: required — say what the reader sees in the region at this stop`);
      if (s.set !== undefined) {
        if (!s.set || typeof s.set !== 'object' || Array.isArray(s.set)) err(`${at}.set: must map a row id to one of its option ids`);
        else Object.entries(s.set).forEach(([d, o]) => {
          if (!dimIds.has(d)) err(`${at}.set: no row "${d}"`);
          else if (optIds.get(o) !== d) err(`${at}.set: "${o}" is not an option of "${d}"`);
        });
      }
      if (s.open !== undefined && !dimIds.has(s.open)) err(`${at}.open: no row "${s.open}"`);
      if (s.view !== undefined && !EagleEye.TOUR_VIEWS.includes(s.view)) err(`${at}.view: "${s.view}" is not findings or sheet`);
      if (!region) return;
      const view = s.view || 'findings';
      if (region.view && region.view !== view)
        err(`${at}: the ${region.label} is drawn in the ${region.view} view${region.view === 'sheet' ? ' — add "view": "sheet"' : ''}`);
      if (region.open === true && s.open === undefined) err(`${at}: the ${region.label} show only with a row open — add "open"`);
      if (region.open === false && s.open !== undefined) err(`${at}: the ${region.label} show only with no row open — leave "open" out`);
    });
  }
  return { errors, warnings, stats: { dims: box.dims.length, opts: optIds.size, edges: edgeCount, argued, strawmen: box.dims.reduce((n, d) => n + d.opts.filter(o => o.strawman).length, 0) } };
}

export function formatFindings(box, code) {
  const { optById } = EagleEye.index(box);
  let parsed;
  try {
    parsed = EagleEye.parseSel(box, code);
  } catch (e) {
    return { ok: false, error: printable(`--sel: ${e.message}`), next: 'Copy the restore code again from the page, with its eagle-eye: prefix.' };
  }
  const { sel, touched } = parsed;
  const r = EagleEye.analyse(box, sel, touched);
  const strip = s => { let p, o = String(s); do { p = o; o = o.replace(/<[^>]+>/g, ''); } while (o !== p); return o; };
  const L = [`problem: ${box.problem}`];
  if (box.who) L.push(`who: ${box.who}`);
  if (box.when) L.push(`when: ${box.when}`);
  L.push(`verdict: ${r.verdict}` + (r.overrides.length ? ` (${r.overrides.length} change${r.overrides.length === 1 ? '' : 's'}; active edges ${r.basis.map(([t, n]) => `${n} ${t}`).join(', ')})` : ''));
  r.conflicts.forEach(e => L.push(`  conflict: ${optById[e.from].dim.name}: ${optById[e.from].short || optById[e.from].label} vs ${optById[e.to].dim.name}: ${optById[e.to].short || optById[e.to].label} — ${e.why} [${e.tier}]`));
  r.unmet.forEach(e => L.push(`  not met: ${optById[e.from].dim.name} requires ${optById[e.to].dim.name}: ${optById[e.to].short || optById[e.to].label} — ${e.why} [${e.tier}]`));
  r.moves.filter(m => m.kind !== 'row not opened').forEach(m => L.push(`  ${m.kind}: ${strip(m.text)}`));
  return { ok: true, text: L.map(printable).join('\n'), analysis: r };
}

function readAssets() {
  const template = readFileSync(resolve(libDir, 'template.html'), 'utf8');
  const moduleSource = readFileSync(resolve(libDir, 'eagle-eye.js'), 'utf8').replace(/\nif \(typeof module[^\n]*\n?$/, '\n');
  const vellum = readFileSync(resolve(skillDir, 'assets/vellum.bundle.css'), 'utf8');
  const behaviours = readFileSync(resolve(skillDir, 'assets/vellum.behaviours.js'), 'utf8');
  const faces = FACES.map(([family, weight, file]) =>
    faceRule(family, weight, readFileSync(resolve(skillDir, 'assets', file)).toString('base64')),
  ).join('\n');
  return { template, moduleSource, vellum, behaviours, faces };
}

export function renderStaticHtml({ data, title } = {}) {
  const box = data;
  const { template, moduleSource, vellum, behaviours, faces } = readAssets();
  const payload = JSON.stringify(box).replace(/</g, '\\u003c');
  const pageTitle = (typeof title === 'string' && title.trim() ? title.trim() : box.title).replace(/[<>&]/g, '');
  const fills = {
    '/*TITLE*/': () => pageTitle,
    '/*VELLUM*/': () => vellum,
    '/*BEHAVIOURS*/': () => behaviours,
    '/*FONTS*/': () => faces,
    '<!--TOUR-->': () => EagleEye.tourButtonMarkup(box),
    '/*DATA*/': () => payload,
    '/*MODULE*/': () => moduleSource,
  };
  return template.replace(/\/\*(?:TITLE|VELLUM|BEHAVIOURS|FONTS|DATA|MODULE)\*\/|<!--TOUR-->/g, slot => fills[slot]());
}

export async function loadPageInput({ sourcePath, data, title, sel } = {}) {
  let box;
  if (sourcePath !== undefined && data !== undefined) {
    return { ok: false, error: 'Pass either sourcePath or data, not both.', next: 'Call again with only sourcePath or only data.' };
  }
  if (sourcePath !== undefined) {
    if (typeof sourcePath !== 'string' || !sourcePath.trim() || /\p{Cc}/u.test(sourcePath)) {
      return { ok: false, error: 'sourcePath must be a plain path without control characters.', next: 'Give a valid path to a .box.json file.' };
    }
    try {
      box = JSON.parse(readFileSync(sourcePath, 'utf8'));
    } catch (e) {
      return { ok: false, error: printable(`cannot read ${named(sourcePath)}: ${whyUnread(e)}`), next: 'Name a box file that holds JSON, or fix its JSON where it says.' };
    }
  } else if (data !== undefined) {
    if (typeof data === 'string') {
      try {
        box = JSON.parse(data);
      } catch (e) {
        return { ok: false, error: printable(`data is not valid JSON: ${e.message}`), next: 'Pass a valid box object or JSON string.' };
      }
    } else if (data && typeof data === 'object' && !Array.isArray(data)) {
      box = data;
    } else {
      return { ok: false, error: 'data must be a box object.', next: 'Pass a valid box object or a sourcePath to a .box.json file.' };
    }
  } else {
    return { ok: false, error: 'No box file or data was given.', next: 'Pass sourcePath to a .box.json file or pass inline data.' };
  }

  const { errors, warnings, stats } = validateBox(box);
  if (errors.length) {
    return {
      ok: false,
      error: `${errors.map(e => `error: ${e}`).join('\n')}\n${errors.length} error(s) in the box`,
      next: 'Fix the box where each error line says, then open it again.',
    };
  }

  const findingsRes = formatFindings(box, sel);
  if (!findingsRes.ok) return findingsRes;

  const finalTitle = typeof title === 'string' && title.trim() ? title.trim() : box.title;
  const templateHtml = renderStaticHtml({ data: box, title: finalTitle });
  const keySeed = sourcePath !== undefined ? resolve(sourcePath) : String(box.title);
  const stateKey = `eagle-eye-${createHash('sha256').update(keySeed, 'utf8').digest('hex').slice(0, 16)}`;
  const summary = `ok: ${printable(finalTitle)} — ${stats.dims} decisions, ${stats.opts} options, ${stats.edges} edges (${stats.argued} argued), ${stats.strawmen} strawmen\n${findingsRes.text}`;

  return {
    ok: true,
    kind: 'eagle-eye',
    title: finalTitle,
    data: box,
    summary,
    templateHtml,
    stateKey,
    extra: {
      warnings,
      stats,
      sel: sel ?? null,
      verdict: findingsRes.analysis.verdict,
    },
  };
}
