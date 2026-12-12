// The view rules the Brigade pane and the Brigade panel share
// (docs/spec/0032-brigade-shared-view.md, S3; claims C1 to C3).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const FILE = new URL('../brigade/view-model.mjs', import.meta.url);
const vm = await import(FILE);
const { wrapModule, viewModelScript, viewShapeScript } = await import('../brigade/panel/assemble.ts');

const MIN = 60000;
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);

// --- C1: one file, three places ------------------------------------------------

test('C1: the shared file imports nothing, and the page gets the same rules as Node', () => {
  const text = readFileSync(FILE, 'utf8');
  assert.equal(/^\s*import\b/m.test(text), false);
  const page = runInNewContext(`${viewModelScript()}; viewModel`);
  assert.deepEqual(Object.keys(page).sort(), Object.keys(vm).sort());
  assert.equal(page.resetsIn(NOW + 125 * MIN, NOW), vm.resetsIn(NOW + 125 * MIN, NOW));
  assert.equal(page.SESSION_GROUPS.get('finished'), 'Done and stopped');
});

test('the snapshot\'s shape imports nothing too, and the page checks a snapshot by the same rules as Node (ADR 0077)', async () => {
  const file = new URL('../brigade/view-shape.mjs', import.meta.url);
  assert.equal(/^\s*import\b/m.test(readFileSync(file, 'utf8')), false);
  const shape = await import(file);
  const page = runInNewContext(`${viewShapeScript()}; viewShape`);
  assert.deepEqual(Object.keys(page).sort(), Object.keys(shape).sort());
  const header = { schema: shape.VIEW_SCHEMA, epoch: 'e', version: 1, lead: 'l', audience: 'page', builtAt: 1, omitted: [], errors: {} };
  const empty = Object.fromEntries(Object.keys(shape.SECTION_TABS).map(section => [section, shape.emptySection(section)]));
  const view = { header, autonomy: { level: 1, setAt: 1 }, ...empty };
  const plain = value => JSON.parse(JSON.stringify(value));
  for (const given of [view, { ...view, later: 1 }]) assert.deepEqual([shape.checkView(given), plain(page.checkView(given))], Array(2).fill({ view, failed: [] }));
  // Another major, no header and no level have no view.
  for (const [given, field] of [[{ ...view, header: { ...header, schema: 'brigade.view/2' } }, 'header.schema'], [{}, 'header'], [null, ''], [{ ...view, autonomy: { level: 9, setAt: 1 } }, 'autonomy.level']]) {
    assert.deepEqual([shape.checkView(given), plain(page.checkView(given))], Array(2).fill({ field }));
  }
});

// --- C2: what assemble.ts takes -----------------------------------------------------

test('C2: a shared file with an import is refused', () => {
  assert.throws(() => wrapModule("import { x } from './x.mjs'\nexport const y = 1\n", 'm'), /may import nothing/);
  assert.throws(() => wrapModule('export const y = () => import("./x.mjs")\n', 'm'), /may import nothing/);
});

test('C2: an export in any form but export const or export function at the start of a line is refused', () => {
  for (const text of ['const y = 1\nexport { y }\n', 'export default 1\n', '  export const y = 1\n', 'export let y = 1\n', 'export class Y {}\n', "export const u = 'http://x'; export default 1\n"]) {
    assert.throws(() => wrapModule(text, 'm'), /exports only by/, text);
  }
  assert.deepEqual(runInNewContext(`${wrapModule('// export, import: words in a comment\nexport const y = 1\nexport function z() { return y }\n', 'm')}; m.z()`), 1);
});

// --- C3: each rule, with the picks of S3.3 ------------------------------------------

test('C3: a status has one look, and a card of no known status has none (S3.3, 2)', () => {
  assert.deepEqual([...vm.STATUS.keys()], ['working', 'idle', 'done', 'stopped']);
  assert.equal(vm.statusOf('idle').group, 'working');
  assert.equal(vm.statusOf('done').group, 'finished');
  for (const odd of ['needs-you', 'toString', '', undefined, 3]) assert.equal(vm.statusOf(odd), undefined);
});

test("C3: a member's state gives a card its word and group (S3.3, 3)", () => {
  const look = (status, more) => Object.values(vm.cardLook({ status, isCard: true, ...more }));
  assert.deepEqual(look('working', { state: 'failed' }), ['failed', 'working']);
  assert.deepEqual(look('idle', { state: 'not answering' }), ['not answering', 'working']);
  assert.deepEqual(look('working', { state: 'stopped' }), ['stopped', 'finished']);
  assert.deepEqual(look('idle', { state: 'done' }), ['done', 'finished']);
  assert.deepEqual(look('done', { state: 'failed' }), ['done', 'finished']);
  // Where the session itself was last seen.
  for (const move of ['waiting', 'idle']) assert.deepEqual(look('working', { move }), ['idle', 'working']);
  assert.deepEqual(look('idle', { move: 'stopped' }), ['stopped', 'finished']);
  assert.deepEqual(look('done', { move: 'idle' }), ['done', 'finished']);
  // A member with no roster card.
  for (const status of ['stopped', undefined]) assert.deepEqual(look(status, { state: 'failed', isCard: false }), ['failed', 'working']);
  assert.deepEqual(look('needs-you'), [undefined, undefined]);
});

test('C3: the Sessions groups are titled the same on both surfaces (S3.3, 1)', () => {
  assert.deepEqual([...vm.SESSION_GROUPS.values()], ['Waiting on you', 'Working and idle', 'Done and stopped']);
});

test('C3: Dismiss is offered per surface (S3.3, 4)', () => {
  const offered = surface => ['working', 'idle', 'done', 'stopped', 'failed', 'not answering'].filter(word => vm.canDismiss(word, surface));
  assert.deepEqual(offered('desktop'), ['working', 'idle', 'done', 'stopped', 'failed', 'not answering']);
  assert.deepEqual(offered('terminal'), ['working', 'done', 'stopped', 'failed', 'not answering']);
  assert.deepEqual(offered('panel'), ['idle', 'done', 'stopped', 'failed']);
  assert.equal(vm.canDismiss(undefined, 'desktop'), false);
});

test('C3: a dismissed card shows again when it works or waits again (S3.3, 5)', () => {
  assert.equal(vm.isBack({ word: 'idle', since: 1 }, { word: 'idle', since: 1 }), false);
  assert.equal(vm.isBack({ word: 'idle', since: 1 }, { word: 'idle', since: 2 }), true);
  assert.equal(vm.isBack({ word: 'idle', since: 1 }, { word: 'working' }), true);
  assert.equal(vm.isBack({ word: 'idle', since: 1 }, { word: 'done', since: 1 }), true);
  assert.equal(vm.isBack({ word: 'working' }, { word: 'working' }), false);
  assert.equal(vm.isBack({ word: 'working' }, { word: 'idle' }), true);
  for (const was of ['done', 'stopped', 'failed']) {
    assert.equal(vm.isBack({ word: was }, { word: was }), false, was);
    assert.equal(vm.isBack({ word: was }, { word: 'working' }), true, was);
    assert.equal(vm.isBack({ word: was }, { word: 'idle' }), true, was);
  }
});

test("C3: the levels' names, and one line each in the panel's words (S3.3, 6)", () => {
  assert.deepEqual(vm.LEVEL_NAMES, { 1: 'Manual', 2: 'Auto', 3: 'Turbo' });
  assert.deepEqual(vm.LEVEL_LINES, {
    1: 'The lead asks you on every decision.',
    2: 'The lead decides and logs each decision. What your instructions file keeps for you waits here as a to-do.',
    3: "The lead decides everything toward your goal, also what your instructions file keeps for you. Only the app's own prompts and guardrails stop it.",
  });
});

test('C3: a reset in its long form for the pane and its short form for the panel (S3.3, 7)', () => {
  assert.equal(vm.resetsIn(NOW + 125 * MIN, NOW), 'Resets in 2 hr 5 min');
  assert.equal(vm.resetsIn(NOW - 5 * MIN, NOW), 'Resets in 0 min');
  assert.equal(vm.resetsIn(NOW + 125 * MIN, NOW, { short: true }), 'resets in 2h');
  assert.equal(vm.resetsIn(NOW + 10, NOW, { short: true }), 'resets in 1m');
  assert.equal(vm.resetsIn(NOW + (2 * 1440 + 60) * MIN, NOW, { short: true }), 'resets in 2d');
  for (const bad of [undefined, NaN, '2026-12-05T12:00:00Z']) assert.equal(vm.resetsIn(bad, NOW), undefined);
});

test("C3: an age, with the pane's checks (S3.3, 8)", () => {
  assert.equal(vm.ageText(NOW - 30000, NOW), 'now');
  assert.equal(vm.ageText(NOW - 5 * MIN, NOW), '5m');
  assert.equal(vm.ageText(NOW - 3 * 60 * MIN, NOW), '3h');
  assert.equal(vm.ageText(NOW - 2 * 1440 * MIN, NOW), '2d');
  assert.equal(vm.ageText(NOW + MIN, NOW), 'now');
  for (const bad of [NOW + 3 * MIN, NOW + 0.5, -1, '1', undefined]) assert.equal(vm.ageText(bad, NOW), undefined);
});

test('C3: no copy of the shared rules is left in the pane or the panel', () => {
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  const defines = (text, name) => new RegExp(`(^|\\n)\\s*(export\\s+)?(const|let|var|function)\\s+${name}\\b`).test(text);
  for (const path of ['../brigade/view.ts', '../brigade/register.tsx']) {
    for (const name of ['STATUS', 'LEVEL_LINES', 'ageText', 'resetsIn', 'statusOf']) assert.equal(defines(read(path), name), false, `${name} in ${path}`);
  }
  const panel = read('../brigade/panel/panel.js');
  for (const name of ['cardLook', 'lookOf', 'CAN_GO', 'isBack', 'LEVELS', 'SAYS', 'age', 'lasting']) assert.equal(defines(panel, name), false, `${name} in panel.js`);
  // Code only: a comment may name a group.
  const sources = (read('../brigade/view.ts') + panel).replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '$1');
  for (const title of [...vm.SESSION_GROUPS.values(), 'Done · stopped']) {
    for (const mark of ["'", '"', '`']) assert.equal(sources.includes(`${mark}${title}${mark}`), false, `${mark}${title}${mark}`);
  }
});

// --- C5: the Sessions tab, decided once (S4) -------------------------------------------

const ROWS = [
  { item: 'a', word: 'working', group: 'working' },
  { item: 'b', word: 'done', group: 'finished' },
  { item: 'c', word: 'idle', group: 'working' },
  { item: 'd', word: undefined, group: undefined },
  { item: 'e', word: 'failed', group: 'working' },
];

test('C5: the Sessions tree has its three groups in order, with titles, counts and rows in the order given, and a row of no known group in none', () => {
  const tree = vm.sessionsView({ surface: 'desktop', rows: ROWS, todos: [{}, { done: true }, { ticked: true }], hidden: 2 });
  assert.deepEqual(tree.groups.map(({ key, count }) => [key, count]), [['waiting', 1], ['working', 3], ['finished', 1]]);
  for (const g of tree.groups) assert.equal(g.title, vm.SESSION_GROUPS.get(g.key), g.key);
  assert.deepEqual(tree.groups[1].rows.map(({ item }) => item), ['a', 'c', 'e']);
  assert.deepEqual(tree.groups[2].rows.map(({ item }) => item), ['b']);
  assert.equal(tree.hidden, 2);
});

test('C5: the pane and the panel take their Sessions groups from the tree, not from a grouping of their own', () => {
  const code = path => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '$1');
  const pane = code('../brigade/register.tsx');
  const panel = code('../brigade/panel/panel.js');
  assert.match(pane, /sessionsView\(\{/);
  assert.match(pane, /const working = rowsIn\('working'\)/);
  assert.match(pane, /sessionGroup\('waiting'\)\?\.count/);
  assert.match(panel, /sessionsView\(\{ surface: 'panel'/);
  assert.equal(/=>\s*look\.group\s*[!=]==/.test(panel), false, 'panel.js filters cards by group itself');
});

test('C5: Waiting on you counts the open to-dos and the requests a surface gives, and each surface keeps its empty hints', () => {
  assert.equal(vm.sessionsView({ surface: 'panel', rows: [], todos: [{}, {}], requests: 3 }).groups[0].count, 5);
  const hints = surface => vm.sessionsView({ surface, rows: [] }).groups.map(({ hint }) => hint);
  // The pane's surfaces share one set of hints, one for each group; the panel's has none for its finished group.
  assert.ok(hints('desktop').every(h => typeof h === 'string' && h !== ''));
  assert.equal(new Set(hints('desktop')).size, hints('desktop').length, 'each group has its own hint');
  assert.deepEqual(hints('terminal'), hints('desktop'));
  assert.equal(hints('panel').length, 3);
  assert.equal(hints('panel')[2], '');
  assert.ok(hints('panel').slice(0, 2).every(h => h !== ''));
});
