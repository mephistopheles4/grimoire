#!/usr/bin/env node
// The redirect stubs GitHub Pages serves from site's docs/ folder for six
// months from the day the owner switches Pages to it, so the old
// mephistopheles4.github.io/grimoire/ addresses still work (GRIM-189, spec
// S3.8, decision 391).
//
//   node scripts/stubs.mjs [out]     write the stubs into out (default docs/)
//
// One stub per page in public/gallery/, named as Pages served it, each sending
// readers to the same page under /gallery/ on the new site. index.html and
// 404.html send them to the home page. .nojekyll makes Pages publish the files
// as they are. A stub runs no script and loads nothing; it still carries a
// `default-src 'none'` policy, since it sits on the shared
// mephistopheles4.github.io origin until Pages is off.
//
// check.yml writes them again into a temporary folder and compares that with
// docs/, so docs/ holds exactly what this script writes and nothing else.

import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SITE = 'https://grimoire.aymandiab.com/';

const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** One stub page that sends a reader to target. */
export function stub(target) {
  const t = esc(target);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url=${t}">
<link rel="canonical" href="${t}">
<title>Moved</title>
</head>
<body>
<p>This page moved to <a href="${t}">${t}</a>.</p>
</body>
</html>
`;
}

/** Every file docs/ holds, by name: a stub per gallery page, index.html, 404.html and .nojekyll. */
export function stubFiles(galleryNames) {
  const files = { '.nojekyll': '', '404.html': stub(SITE) };
  for (const name of galleryNames) {
    if (!name.endsWith('.html')) continue;
    files[name] = stub(`${SITE}gallery/${name}`);
  }
  // The gallery's own index.html goes to the home page, as the old root did.
  files['index.html'] = stub(SITE);
  return files;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const here = join(fileURLToPath(import.meta.url), '..', '..');
  const out = resolve(process.argv[2] || join(here, 'docs'));
  const names = readdirSync(join(here, 'public', 'gallery'));
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const files = stubFiles(names);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(out, name), text);
  console.log(`stubs: wrote ${Object.keys(files).length} files to ${process.argv[2] || 'docs'}`);
}
