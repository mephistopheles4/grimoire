#!/usr/bin/env node
// Render every artifact in the tree into site/, plus an index that links them.
// Each renderer writes one self-contained HTML file, so the site needs no build
// step and no asset pipeline.
//
// Which artifact goes to which renderer is a row in scripts/lib/registry.mjs.
// This script had one glob and one renderer path written into it, so a second
// skill's artifact was published by nothing and nothing said so.
//
//   node scripts/build-pages.mjs

import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { walk } from './lib/tree.mjs';
import { rowFor, pageNameFor } from './lib/registry.mjs';

const root = join(fileURLToPath(import.meta.url), '..', '..');

// The same escape the rendered page uses, from the same file. This script had
// its own copy, and the copy behaved differently: it rendered a missing value
// as the string "undefined". Two escapes are two things to get right, and the
// second one had no test. tests/esc.test.mjs covers this one.
const require = createRequire(import.meta.url);
const { esc } = require(join(root, 'skills', 'eagle-eye', 'lib', 'eagle-eye.js'));
const out = join(root, 'site');

// The walk reads .gitignore rather than a hardcoded skip set, and it is the
// same walk scripts/check.mjs uses. scripts/lib/tree.mjs carries why.
const { files, notes: walkNotes } = walk(root);
for (const n of walkNotes) console.log(`note: ${n}`);

// The page name carries the whole repo-relative path. Keyed on the basename,
// two boxes with the same file name in different directories resolved to one
// path in site/, and the second render silently overwrote the first: a page
// missing from the published site, with no warning and no failure.
//
// Names are resolved before anything is rendered, so a refusal writes no page.
const pages = [];
const takenBy = new Map();
// The listing page is a writer of site/ too, and it was not in the guard: a
// box at the repository root called index.box.json rendered to site/index.html
// and was then overwritten by the listing, exit 0 and no warning — the same
// disappearance this change closes for two boxes, reopened for one box and the
// index. Claimed before the loop so the collision message names it.
takenBy.set('index.html', 'the generated listing page');
for (const artifact of files) {
  const src = relative(root, artifact).split(sep).join('/');
  const row = rowFor(src);
  if (!row) continue;
  const name = pageNameFor(src, row);
  // Flattening a path onto one name is not injective: grid/one.box.json and
  // grid-one.box.json both ask for grid-one.html. Refuse rather than overwrite,
  // which is the failure this whole change is about.
  // Keyed case-insensitively. A.box.json and a.box.json produce two distinct
  // names and one file on Windows and macOS, where the filesystem folds case —
  // so the second page silently replaced the first on the machine this site is
  // built from. Two boxes whose names differ only in case now refuse.
  const taken = takenBy.get(name.toLowerCase());
  if (taken) {
    console.error(
      `${src} and ${taken} both render to site/${name} — rename one so each artifact has its own page. Two sources cannot share one output file; the second render overwrites the first and the page disappears from the site. See CONTRIBUTING.md.`,
    );
    process.exit(1);
  }
  takenBy.set(name.toLowerCase(), src);
  pages.push({ name, src, artifact, row });
}

// Made only once every name has resolved, so a refusal above leaves no site/
// behind at all — it refuses before it renders anything, rather than after.
mkdirSync(out, { recursive: true });

for (const p of pages) {
  const renderer = join(root, ...p.row.renderer.split('/'));
  execFileSync(process.execPath, [renderer, p.artifact, ...p.row.outArgs(join(out, p.name))], { stdio: 'inherit' });
  p.title = JSON.parse(readFileSync(p.artifact, 'utf8')).title;
}

const items = pages
  // The href is percent-encoded, not escaped. `esc` deliberately leaves the
  // double quote alone — SECURITY.md says so — and the page name comes from a
  // file name, which on Linux and macOS may hold a quote. Escaped, such a name
  // closed the attribute and wrote markup into the index. encodeURIComponent is
  // what an href wants anyway: it also handles the space and the hash.
  .map(
    p =>
      `    <li><a href="./${encodeURIComponent(p.name)}">${esc(p.title)}</a> <code>${esc(p.src)}</code> <span class="kind">${esc(p.row.type)}</span></li>`,
  )
  .join('\n');

// The design system and the faces, inlined — the same two the rendered pages
// carry, read from the same files rather than transcribed. A stylesheet in
// site/ would be one request every page has to make, and every page here is
// self-contained: the claim README and SECURITY.md both make.
//
// Wearing the system outright, with the same tokens, classes and scheme key as
// the pages, is what stops the index and a page it links from disagreeing about
// light and dark on a click-through.
const vellum = readFileSync(join(root, 'skills', 'eagle-eye', 'assets', 'vellum.bundle.css'), 'utf8');

// The same face table and the same rule the rendered pages use, read rather
// than transcribed, for the reason the escape above is: a private copy drifts.
const { FACES, faceRule } = require(join(root, 'skills', 'eagle-eye', 'lib', 'faces.js'));
const faces = FACES.map(([family, weight, file]) =>
  faceRule(family, weight, readFileSync(join(root, 'skills', 'eagle-eye', 'assets', file)).toString('base64')),
).join('\n');

writeFileSync(
  join(out, 'index.html'),
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>grimoire — what the skills produce</title>
<script>
/* The same line every rendered page carries: light is the default, the OS is
   not consulted, and a saved choice is applied before first paint.

   The index has NO toggle of its own — it is a list of links, not a tool read
   for a long sitting. What it does have is the same storage key, so a reader
   who chose dark on a report finds the index already dark on the way back.
   That is the whole reason this line is here rather than nothing: without it
   the landing page would flash light between two dark reports. */
try{if(localStorage.getItem('vellum-scheme')==='dark')document.documentElement.setAttribute('data-vl-scheme','dark')}catch(e){}
</script>
<style>
${faces}
</style>
<style>
${vellum}
</style>
<style>
/* This page's own, and only this page's: a list of links. Everything above is
   the system, and nothing below re-declares a colour, a size or a face. */
*{box-sizing:border-box}
body{margin:0}
p{margin:0;max-width:var(--vl-measure)}
ul{list-style:none;padding:0;margin:0;border-top:var(--vl-rule-thin) solid var(--vl-ink)}
li{border-bottom:var(--vl-rule-hair) solid var(--vl-ink-30);padding:var(--vl-s2) 0;display:flex;gap:var(--vl-s1) var(--vl-s3);align-items:baseline;flex-wrap:wrap}
a{color:var(--vl-ink);text-decoration-color:var(--vl-ink-55);text-underline-offset:3px;transition:color var(--vl-dur-fast) var(--vl-ease),text-decoration-color var(--vl-dur-fast) var(--vl-ease)}
a:hover{color:var(--vl-caution);text-decoration-color:currentColor}
li a{font-weight:600}
code{font-family:var(--vl-font-mono);font-size:var(--vl-t-annot);color:var(--vl-ink-70);overflow-wrap:anywhere}
.kind{margin-left:auto;font-size:var(--vl-t-annot);color:var(--vl-ink-70)}
.gt-sheet{max-width:64rem;margin:0 auto;background:var(--vl-paper);display:flex;flex-direction:column;gap:var(--vl-s3)}
@media (max-width:760px){.vl-tool{padding:var(--vl-s1)}.gt-sheet{padding:var(--vl-s3) var(--vl-s2)}}
</style>
</head>
<body class="vl-tool vl-grid">
<div class="vl-sheet gt-sheet">
  <h1 class="vl-h2">grimoire: what the skills produce</h1>
  <p>Each page below is one self-contained file, written by one of this
  repository's skills. A <strong>box</strong> is a morphological box: click an
  option to change it, and the page reads the configuration back — what fights,
  what is missing, and what you have not looked at. A
  <strong>flightpath</strong> is a call graph with a recorded walk through it:
  step the cursor, and the page says what each part returns, where it breaks
  and what it needs.</p>
  <ul>
${items}
  </ul>
  <p><a href="https://github.com/mephistopheles4/grimoire">Source on GitHub</a></p>
</div>
</body>
</html>
`,
);

console.log(`wrote site/index.html and ${pages.length} page(s)`);
