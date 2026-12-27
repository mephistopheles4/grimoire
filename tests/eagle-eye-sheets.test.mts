// The eagle-eye sheets, at the seam a maintainer uses: the script's command
// line. scripts/eagle-eye-sheets.mts draws the SVGs eagle-eye's README
// shows — the page, the panes it hides, and the tour's walk — from a box
// file and its tour. A README shows an image with no script and no request, so
// everything a sheet needs is inside it.
//
// No fixture is committed: each box is derived from the shipped example and
// written to a temporary directory.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { root, exampleBox, run } from './helpers.mts';

const sheetsScript = join(root, 'scripts', 'eagle-eye-sheets.mts');
const work = mkdtempSync(join(tmpdir(), 'grimoire-eagle-sheets-'));
after(() => rmSync(work, { recursive: true, force: true }));

let n = 0;
/** The shipped example, mutated, written to scratch as <name>.box.json. */
function derive(mutate: (box: any) => void) {
  const box = JSON.parse(readFileSync(exampleBox, 'utf8'));
  mutate(box);
  const p = join(work, `case-${n++}.box.json`);
  writeFileSync(p, JSON.stringify(box, null, 2));
  return p;
}
const drawn = (file: string) => {
  const dir = mkdtempSync(join(work, 'draw-'));
  const r = run(sheetsScript, [file, dir]);
  const name = file.split(/[\\/]/).pop()!.replace(/\.box\.json$/, '');
  const wrote = readdirSync(dir);
  const read = (f: string) => (wrote.includes(f) ? readFileSync(join(dir, f), 'utf8') : null);
  return { r, dir, wrote, one: read(`${name}-sheet-1-light.svg`), two: read(`${name}-sheet-2-light.svg`), three: read(`${name}-sheet-3-light.svg`) };
};

test('the script writes three self-contained sheets from a box with a tour', () => {
  const { r, dir, wrote } = drawn(exampleBox);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(wrote.sort(), [1, 2, 3].flatMap(sheet => [`eagle-eye-skill-sheet-${sheet}-dark.svg`, `eagle-eye-skill-sheet-${sheet}-light.svg`]));
  for (const name of wrote) {
    const svg = readFileSync(join(dir, name), 'utf8');
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    // An image runs no script and fetches nothing.
    assert.doesNotMatch(svg.replace('xmlns="http://www.w3.org/2000/svg"', ''), /<script\b|<image\b|https?:|href=|@import|url\((?!data:|#)/i, name);
    assert.equal((svg.match(/@font-face/g) || []).length, 2, 'both faces travel inside it');
  }
});

test('the script refuses a box with no tour, because the sheets are drawn from it', () => {
  const { r, wrote } = drawn(derive(b => { delete b.tour; }));
  assert.equal(r.code, 1);
  assert.match(r.stderr, /carries no tour, and the sheets are drawn from it\.\nNEXT: /);
  assert.deepEqual(wrote, []);
});

test('a box the renderer refuses is refused here too, with the renderer\'s reason', () => {
  const { r, wrote } = drawn(derive(b => { b.tour = [{ region: 'grid', now: 'x' }]; }));
  assert.equal(r.code, 1);
  assert.match(r.stderr, /error: tour\[0\]\.region: "grid" is not a region of the page/);
  assert.deepEqual(wrote, []);
});

test('the walk draws each stop that changes the page', () => {
  const { three } = drawn(exampleBox);
  // The example's ten stops: 1–3 share the chosen set, 5 and 6 share the break
  // test, 8–10 share the chosen set again, so 1, 4, 5, 7 and 8 change the page. They
  // are numbered as shown, with no gap.
  assert.deepEqual([...three!.matchAll(/>Stop (\d+) · ([^<]+)</g)].map(m => `${m[1]} ${m[2]}`), ['1 Brief', '2 Option cards', '3 Verdict', '4 Sheet', '5 Presets']);
  const still = derive(b => { b.tour = [{ region: 'index', now: 'a' }, { region: 'verdict', now: 'b' }, { region: 'start', now: 'c' }]; });
  const r = drawn(still);
  assert.equal(r.r.code, 0, r.r.stderr);
  assert.deepEqual([...r.three!.matchAll(/>Stop (\d+) · ([^<]+)</g)].map(m => `${m[1]} ${m[2]}`), ['1 Index'], 'three stops on one page are one picture');
});

test('sheet one is drawn at the break test, and every region has its row there or its view on sheet two', () => {
  const { one, two } = drawn(exampleBox);
  assert.match(one!, />Shown after a change: Prompt-only\.</, 'the stop that changes an option and shows the findings');
  assert.match(one!, />does not hold</, 'its verdict');
  const { TOUR_REGIONS } = createRequire(import.meta.url)(join(root, 'skills', 'eagle-eye', 'lib', 'eagle-eye.js')) as { TOUR_REGIONS: { name: string; label: string }[] };
  assert.ok(TOUR_REGIONS.length > 0);
  for (const { name, label } of TOUR_REGIONS) {
    assert.match((name === 'cards' || name === 'sheet' ? two : one)!, new RegExp(`>${label[0].toUpperCase()}${label.slice(1)}<`), label);
  }
});

test('box text reaches each sheet as text, never as markup', () => {
  const file = derive(b => {
    b.title = '<b>&';
    b.dims[0].name = '<i>&';
    b.tour = [{ region: 'verdict', now: '<script>alert(1)</script> & done' }];
  });
  const { r, one, two, three } = drawn(file);
  assert.equal(r.code, 0, r.stderr);
  assert.match(one!, />&lt;b&gt;&amp;</);
  assert.match(two!, />&lt;i&gt;&amp;</);
  assert.match(three!, /&lt;script&gt;alert\(1\)&lt;\/script&gt;(<\/text><text[^>]*>)? ?&amp; done/);
  for (const svg of [one, two, three]) assert.doesNotMatch(svg!, /<script\b|<b>|<i>/i);
});

test('the committed sheets are current, for a light and a dark page', () => {
  const dir = mkdtempSync(join(work, 'draw-'));
  assert.equal(run(sheetsScript, [exampleBox, dir]).code, 0);
  for (const name of [1, 2, 3].flatMap(sheet => ['light', 'dark'].map(scheme => `eagle-eye-skill-sheet-${sheet}-${scheme}.svg`))) {
    assert.ok(readFileSync(join(dir, name), 'utf8') === readFileSync(join(root, 'docs', 'brand', name), 'utf8'), `docs/brand/${name} is out of date: docs/brand/README.md says how to redraw it`);
  }
});

test('with no file or folder, the script says how to run it', () => {
  const r = run(sheetsScript, []);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /^usage: node scripts\/eagle-eye-sheets\.mts .*\nNEXT: /);
});
