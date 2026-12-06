#!/usr/bin/env node
// Adds the merged direction D to composition.src.html: B's header and install
// band over C's plates. Run once; it refuses if D is already there.
//
//   node design/grim-189/make-merged.mjs

import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const file = join(here, 'composition.src.html');
let src = readFileSync(file, 'utf8');
if (src.includes('<template id="d-home">')) {
  console.error('D is already in composition.src.html');
  process.exit(1);
}

const tpl = id => {
  const m = src.match(new RegExp(`<template id="${id}">([\\s\\S]*?)</template>`));
  if (!m) throw new Error(`no template ${id}`);
  return m[1];
};
const cut = (s, from, to) => {
  const a = s.indexOf(from);
  const b = s.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`cut: ${from} … ${to}`);
  return s.slice(a, b);
};

const bHome = tpl('b-home');
const cHome = tpl('c-home');
const cDoc = tpl('c-doc');

// B's header and its install band, as the owner asked.
const top = cut(bHome, '<header class="b-top">', '<section class="b-sec">');
// C's plates. The plate number moves from a label above the heading into the
// heading itself (no eyebrow above a heading: Vellum and Impeccable both ban it).
const plates = cut(cHome, '<section class="c-plate">', '<section class="c-install">')
  .replace(/\s*<span class="pl">([^<]*)<\/span>\s*<h2>([\s\S]*?)<\/h2>/g,
    (_, pl, h) => `\n      <h2>${h} <span class="pl-n">${pl}</span></h2>`);
const intro = cut(cHome, '<div class="c-intro">', '<section class="c-plate">')
  .replace('Install →', 'All example pages →');

const dHome = `
<div class="site">
  ${top}${intro}${plates}</div>
`;

// The eagle-eye page: B's header, then C's page as it was.
const dDoc = cDoc.replace(cut(cDoc, '<header class="c-bar">', '</header>') + '</header>',
  cut(bHome, '<header class="b-top">', '</header>').replace('class="on keep">Install', 'class="keep">Install').replace('<a href="#">Skills</a>', '<a href="#" class="on">Skills</a>') + '</header>');

const css = `
/* ---------- D: B's band over C's plates ---------- */
.c-cap h2 .pl-n{font-family:var(--vl-font-mono);font-weight:500;font-size:var(--vl-t-annot);letter-spacing:var(--vl-track-label);text-transform:uppercase;color:var(--vl-ink-70);margin-left:auto}
`;

src = src
  .replace('/* ---------- shared inside a sketched site ---------- */', `${css}\n/* ---------- shared inside a sketched site ---------- */`)
  .replace('<script>\nfor (const vp', `<template id="d-home">${dHome}</template>\n\n<template id="d-doc">${dDoc}</template>\n\n<script>\nfor (const vp`);
if (!src.includes('<template id="d-home">')) throw new Error('templates not placed');
writeFileSync(file, src);
console.log('added d-home and d-doc');
