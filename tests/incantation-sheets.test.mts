// Incantation's pictures, at the seam a maintainer uses: the script's command line.
// scripts/incantation-sheets.mts draws docs/brand/incantation-*.svg from the skill's
// own constants and its copy of Vellum.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root, run } from './helpers.mts';
import { KNOBS } from '../skills/incantation/scripts/gate.mjs';

const script = join(root, 'scripts', 'incantation-sheets.mts');
const brand = join(root, 'docs', 'brand');
const drawn = mkdtempSync(join(tmpdir(), 'grimoire-incantation-sheets-'));
after(() => rmSync(drawn, { recursive: true, force: true }));
const drawing = run(script, [drawn]);

test('each picture is drawn for a light and a dark page, and the committed ones are current', () => {
  assert.equal(drawing.code, 0, drawing.stderr);
  const names = readdirSync(drawn).sort();
  assert.deepEqual(names, ['sheet-1', 'sheet-2', 'turn'].flatMap(name => [`incantation-${name}-dark.svg`, `incantation-${name}-light.svg`]));
  for (const name of names) {
    assert.ok(readFileSync(join(brand, name), 'utf8') === readFileSync(join(drawn, name), 'utf8'), `docs/brand/${name} is out of date: run node scripts/incantation-sheets.mts docs/brand`);
  }
});

test('a picture runs no script and fetches nothing', () => {
  const names = readdirSync(drawn);
  assert.ok(names.length > 0, 'no picture was drawn');
  for (const name of names) {
    const svg = readFileSync(join(drawn, name), 'utf8').replace('xmlns="http://www.w3.org/2000/svg"', '');
    assert.doesNotMatch(svg, /<script\b|<image\b|https?:|href=|@import|url\((?!data:|#)/i, name);
    assert.equal(svg.match(/@font-face/g)?.length, 2, `${name} carries both of its faces`);
  }
});

test('every box, and the point each text is set from, is inside its picture', () => {
  for (const name of readdirSync(drawn)) {
    const svg = readFileSync(join(drawn, name), 'utf8');
    const [, width, height] = /viewBox="0 0 (\d+) (\d+)"/.exec(svg)!.map(Number);
    const boxes = [...svg.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/g)].map(m => m.slice(1).map(Number));
    const texts = [...svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)"/g)].map(m => [...m.slice(1).map(Number), 0, 0]);
    assert.ok(boxes.length > 0 && texts.length > 0, `${name} draws no box or no text`);
    for (const [x, y, w, h] of [...boxes, ...texts]) {
      assert.ok(x >= 0 && y >= 0 && x + w <= width && y + h <= height, `${name}: ${x},${y} ${w}x${h} leaves the ${width}x${height} picture`);
    }
  }
});

test('the timing sheet shows the times the skill runs on', () => {
  const svg = readFileSync(join(drawn, 'incantation-sheet-2-light.svg'), 'utf8');
  for (const ms of [KNOBS.finishedWaitMs, KNOBS.cueMs, KNOBS.progressMs, KNOBS.bargeMs]) assert.ok(svg.includes(`>${ms / 1000} s`), `${ms / 1000} s is not on the sheet`);
});

test('with no folder to write to, the script says how to run it', () => {
  const r = run(script, []);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /^usage: node scripts\/incantation-sheets\.mts <dir>\nNEXT: /);
});
