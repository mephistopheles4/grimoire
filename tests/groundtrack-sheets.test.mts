// The groundtrack sheets, at the seam a maintainer uses: the script's command
// line. scripts/groundtrack-sheets.mts draws the SVGs the groundtrack
// README shows — the page, the panes it hides, and the tour's walk — from
// a flightpath file and its tour. A README shows an image with no script and
// no request, so everything a sheet needs is inside it.
//
// No fixture is committed: each file is derived from the shipped greet example
// and written to a temporary directory.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { root, exampleFlightpath, run } from './helpers.mts';
import type { Program } from './helpers.mts';

const sheetsScript = join(root, 'scripts', 'groundtrack-sheets.mts');
const work = mkdtempSync(join(tmpdir(), 'grimoire-sheets-'));
after(() => rmSync(work, { recursive: true, force: true }));

let n = 0;
/** The greet example without its tour, mutated, written to scratch. */
function derive(mutate: (prog: Program) => void) {
  const prog = JSON.parse(readFileSync(exampleFlightpath, 'utf8'));
  delete prog.tour;
  mutate(prog);
  const p = join(work, `case-${n++}.flightpath.json`);
  writeFileSync(p, JSON.stringify(prog, null, 2));
  return p;
}
const stop = (over = {}) => ({ region: 'callStack', run: 'no such user', move: 5, now: 'lookupName has just thrown.', ...over });

/** The sheets of a file, drawn in a folder of its own. The light ones are read by the file's id. */
const drawn = (file: string, id = 'example-greet') => {
  const dir = mkdtempSync(join(work, 'draw-'));
  const r = run(sheetsScript, [file, dir]);
  const wrote = readdirSync(dir);
  const read = (sheet: number) => (wrote.includes(`${id}-sheet-${sheet}-light.svg`) ? readFileSync(join(dir, `${id}-sheet-${sheet}-light.svg`), 'utf8') : null);
  return { r, dir, wrote, one: read(1), two: read(2), three: read(3) };
};

test('a file the renderer refuses is refused here too, with the renderer\'s reason', () => {
  const { r, wrote } = drawn(derive(p => { p.tour = [stop({ region: 'stack' })]; }));
  assert.equal(r.code, 1);
  assert.match(r.stderr, /tour\[0\]\.region: "stack" is not a region of the page/);
  assert.deepEqual(wrote, []);
});

test('the script writes three self-contained sheets from a file with a tour', () => {
  const { r, dir, wrote } = drawn(exampleFlightpath);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(wrote.sort(), [1, 2, 3].flatMap(sheet => [`example-greet-sheet-${sheet}-dark.svg`, `example-greet-sheet-${sheet}-light.svg`]));
  for (const name of wrote) {
    const svg = readFileSync(join(dir, name), 'utf8');
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    // An image runs no script and fetches nothing.
    assert.doesNotMatch(svg.replace('xmlns="http://www.w3.org/2000/svg"', ''), /<script\b|<image\b|https?:|href=|@import|url\((?!data:|#)/i, name);
    assert.equal((svg.match(/@font-face/g) || []).length, 2, 'both faces travel inside it');
  }
});

test('the script refuses a file with no tour, because the sheets are drawn from it', () => {
  const { r, wrote } = drawn(derive(() => {}));
  assert.equal(r.code, 1);
  assert.match(r.stderr, /carries no tour, and the sheets are drawn from it\.\nNEXT: /);
  assert.deepEqual(wrote, []);
});

test('the walk draws each stop that changes the page', () => {
  const { three } = drawn(exampleFlightpath);
  // greet's ten stops: 1 and 2 show the same page, so every one but 2 is drawn. They are
  // numbered as shown, with no gap.
  assert.deepEqual([...three!.matchAll(/>Stop (\d+) · ([^<]+)</g)].map(m => `${m[1]} ${m[2]}`), ['1 The drawing', '2 Cutaway', '3 Call stack', '4 Error path', '5 Effects ledger', '6 Error path', '7 Cutaway', '8 Tools', '9 Step controls']);
  const still = derive(p => { p.tour = [stop(), stop({ region: 'errorPath' }), stop({ region: 'effectsLedger' })]; });
  const r = drawn(still);
  assert.equal(r.r.code, 0, r.r.stderr);
  assert.deepEqual([...r.three!.matchAll(/>Stop (\d+) · ([^<]+)</g)].map(m => `${m[1]} ${m[2]}`), ['1 Call stack'], 'three stops at one move are one picture');
  const tabs = derive(p => { p.tour = [stop(), stop({ region: 'cutaway', tab: 'files' }), stop({ region: 'tools', layer: 'tests' }), stop({ region: 'tools', view: 'tree' })]; });
  assert.equal(drawn(tabs).three!.match(/>Stop \d+ ·/g)?.length, 4, 'a stop at the same move that turns to another tab, layer or view');
});

test('sheet one shows the deepest call stack, and its parts list names every region the page has', () => {
  const { one, two } = drawn(exampleFlightpath);
  assert.match(one!, />Move 5 of 11 in the run “no such user”\.</);
  const { TOUR_REGIONS } = createRequire(import.meta.url)(join(root, 'skills', 'groundtrack', 'scripts', 'groundtrack.js')) as { TOUR_REGIONS: { name: string; label: string }[] };
  const named = (svg: string) => TOUR_REGIONS.filter(({ label }) => svg.includes(`>${label[0].toUpperCase()}${label.slice(1)}<`)).map(r => r.name);
  assert.ok(TOUR_REGIONS.length > 0);
  assert.deepEqual(named(one!), TOUR_REGIONS.map(r => r.name).filter(name => name !== 'sheet'), 'a one-graph page has no sheet picker to call out');
  const twoGraphs = drawn(join(root, 'skills', 'groundtrack', 'examples', 'pr-313.flightpath.json'), 'pr-313');
  assert.equal(twoGraphs.r.code, 0, twoGraphs.r.stderr);
  assert.deepEqual(named(twoGraphs.one!), TOUR_REGIONS.map(r => r.name));
  for (const title of ['The rail at move 5', 'Files', 'Contract', 'Tree', 'Layer: tests']) assert.ok(two!.includes(`>${title}<`), title);
});

test('author text reaches each sheet as text, never as markup', () => {
  const file = derive(p => {
    p.title = '<b>&';
    p.nodes.greet.name = '<i>&';
    p.tour = [stop({ now: '<script>alert(1)</script> & done' })];
  });
  const { r, one, two, three } = drawn(file);
  assert.equal(r.code, 0, r.stderr);
  assert.match(one!, />&lt;b&gt;&amp;</);
  assert.match(two!, />&lt;i&gt;&amp; \[2\]</);
  assert.match(three!, /&lt;script&gt;alert\(1\)&lt;\/script&gt;(<\/text><text[^>]*>)? ?&amp; done/);
  for (const svg of [one, two, three]) assert.doesNotMatch(svg!, /<script\b|<b>|<i>/i);
});

test('the committed sheets are current, for a light and a dark page', () => {
  const dir = mkdtempSync(join(work, 'draw-'));
  assert.equal(run(sheetsScript, [exampleFlightpath, dir]).code, 0);
  for (const name of [1, 2, 3].flatMap(sheet => ['light', 'dark'].map(scheme => `example-greet-sheet-${sheet}-${scheme}.svg`))) {
    assert.ok(readFileSync(join(dir, name), 'utf8') === readFileSync(join(root, 'docs', 'brand', name), 'utf8'), `docs/brand/${name} is out of date: docs/brand/README.md says how to redraw it`);
  }
});

test('with no file or folder, the script says how to run it', () => {
  const r = run(sheetsScript, []);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /^usage: node scripts\/groundtrack-sheets\.mts .*\nNEXT: /);
});
