#!/usr/bin/env node
// Build design/grim-189/composition.html from composition.src.html: Vellum's
// bundle, its four latin faces and grimoire's marks, inlined, so the page makes
// no request. A sketch for GRIM-189's composition round, not site code.
//
//   node design/grim-189/build-sketches.mjs [path-to-vellum]

import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const vellum = process.argv[2] || 'H:/src/vellum';

const b64 = f => readFileSync(join(vellum, 'fonts', f)).toString('base64');
const face = (family, weight, file) =>
  `@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${file}) format("woff2")}`;

const archivo = b64('archivo-latin.woff2');
const publicSans = b64('public-sans-latin.woff2');
const fonts = [
  face('Archivo Black', 400, b64('archivo-black-400-latin.woff2')),
  face('Archivo', '600 700', archivo),
  face('Public Sans', '400 700', publicSans),
  face('Chivo Mono', '400 600', b64('chivo-mono-latin.woff2')),
].join('\n');

const mark = name =>
  readFileSync(join(root, 'docs', 'brand', name, `${name}-mark-solid.svg`), 'utf8')
    .replace(/<metadata>[\s\S]*?<\/metadata>/g, '')
    .replace(/<\?xml[^>]*>/, '')
    .replace(/<svg[^>]*>/, tag => tag.replace(/\s(width|height)="24"/g, ''))
    .replace('<svg ', '<svg class="mk" aria-hidden="true" focusable="false" ')
    .trim();

let html = readFileSync(join(here, 'composition.src.html'), 'utf8')
  .replace('/*FONTS*/', () => fonts)
  .replace('/*VELLUM*/', () => readFileSync(join(vellum, 'dist', 'vellum.bundle.css'), 'utf8'));

for (const name of ['grimoire', 'incantation', 'head-chef', 'contract', 'eagle-eye', 'groundtrack']) {
  html = html.replaceAll(`{{mark:${name}}}`, () => mark(name));
}
const left = html.match(/\{\{[^}]+\}\}/);
if (left) {
  console.error(`unreplaced placeholder ${left[0]}`);
  process.exit(1);
}
const out = join(here, 'composition.html');
writeFileSync(out, html);
console.log(`wrote ${out} (${Buffer.byteLength(html)} bytes)`);

// One first viewport per template, for Impeccable's decision page: the same
// styles and templates, with the wrapper's <main> swapped for the one frame
// at full size. Written to the folder given as the second argument.
const solo = process.argv[3];
if (solo) {
  const head = html.slice(0, html.indexOf('<main'));
  const tail = html.slice(html.indexOf('<!-- ============================== templates'));
  for (const tpl of ['a-home', 'a-doc', 'b-home', 'b-doc', 'c-home', 'c-doc', 'd-home', 'd-doc']) {
    const page = `${head}<style>body{margin:0}.vp.solo{width:100%;zoom:1}</style>\n<div class="vp solo" data-tpl="${tpl}"></div>\n${tail}`;
    const file = join(solo, `${tpl}.html`);
    writeFileSync(file, page);
    console.log(`wrote ${file}`);
  }
}
