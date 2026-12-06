#!/usr/bin/env node
// What a build checks after `astro build` (GRIM-189, spec S3.5), over every
// text file in dist/, the gallery included. `npm run build` ends
// with it, on Cloudflare's runner and in check.yml alike.
//
//   node scripts/check-dist.mjs [dist]
//
// It runs in the same build as the package code, which could rewrite it. The
// review of the site pull request is what stands against that.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// 1. No outside request. Copied from main's tests/build-pages.test.mjs, test
// "the site adds no external reference at all", at commit
// 71ae47ad76be207fdf65a90ee3bf3bf0b39f93e5: src anywhere, a stylesheet link,
// a CSS @import, a url() in a stylesheet, and the four ways a script opens a
// socket. Widened for the site in three ways: an address that starts with //
// is another host too; the site's own address is not another host, since Astro
// writes it into each page's canonical link; and an anchor may name any https
// host, since a link a reader clicks is not a request the page makes. Also
// widened to the other attributes and statements that load or send:
// srcset, poster, data, ping, an SVG image or use, a meta refresh, and a
// module import from an address.
const OWN = 'grimoire.aymandiab.com';
const ELSEWHERE = String.raw`["']?\s*(?:https?:)?\/\/(?!${OWN.replace(/\./g, '\\.')}(?:[/"'\s>)]|$))`;
const OUTSIDE = [
  [new RegExp(String.raw`\b(?:src|srcset|poster|data|ping)\s*=\s*` + ELSEWHERE, 'i'), 'a src, srcset, poster, data or ping from another host'],
  [new RegExp(String.raw`<(?:image|use)\b[^>]*\b(?:xlink:)?href\s*=\s*` + ELSEWHERE, 'i'), 'an SVG image or use from another host'],
  [/<meta\b[^>]*http-equiv\s*=\s*["']?refresh/i, 'a meta refresh'],
  [new RegExp(String.raw`\bimport\b[^;'"]*?(?:\bfrom\s*)?\(?\s*` + ELSEWHERE, 'i'), 'an import from another host'],
  [new RegExp(String.raw`<link\b[^>]*\bhref\s*=\s*` + ELSEWHERE, 'i'), 'a <link> to another host'],
  [new RegExp(String.raw`url\(\s*` + ELSEWHERE, 'i'), 'a url() from another host'],
  [new RegExp(String.raw`@import\s+(?:url\(\s*)?` + ELSEWHERE, 'i'), 'an @import from another host'],
  [/XMLHttpRequest|WebSocket|EventSource|navigator\.sendBeacon/, 'a script that opens a connection'],
  [/\bfetch\s*\(/, 'a script that fetches'],
];

// 2. main's home-path rule, scripts/check.mjs rule 2, the FIXED list, copied at
// commit 71ae47ad76be207fdf65a90ee3bf3bf0b39f93e5. Its comment there says what
// each pattern catches and why /Users is matched case-sensitively.
const FIXED = [
  /~\/\.claude/,
  /\/home\/[a-z$]/i,
  /(?<![A-Za-z])[A-Za-z](?::|%3A)(?:\\+|\/)Users(?!\w)/i,
  /(?<![\w.-])\/Users(?:\/[A-Za-z]|\/?(?=['"`$]|\r?$))/,
  /(?<![\w.-])(?:\/mnt|\/cygdrive)?\/[A-Za-z]\/Users(?:\/[A-Za-z]|\/?(?=['"`$]|\r?$))/,
];

// 3. No absolute path of a build machine, under a home folder or not: a drive
// letter, /Users or /home. A drive letter is one letter, a colon and a slash
// that is not the second slash of an address such as https://. The letter
// starts a token, after a space, a quote, a bracket, `>`, `=` or `,`, so
// minified code such as `a?b:/re/` is not read as one.
const MACHINE = [
  [/(?<=^|[\s"'`(\[>=,;])[A-Za-z]:(?:\\|\/(?!\/))/, 'a drive letter'],
  [/(?<![\w.-])\/(?:Users|home)\//, 'a /Users or /home path'],
  // Where Cloudflare's build runner works.
  [/(?<![\w.-])\/opt\/buildhome\b/, "a path on Cloudflare's build runner"],
];

// Every text file the site serves: a drawing's metadata can carry a path too.
const CHECKED = /\.(?:html|css|js|mjs|svg|json|txt|xml|webmanifest|map)$/i;

/** Every file under dir, as absolute paths. */
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}

const rel = (root, file) => relative(root, file).split(sep).join('/');

/** What one file's text breaks of rules 1 to 3; each a short reason, never the text itself. */
export function textProblems(text) {
  const problems = [];
  for (const [re, why] of OUTSIDE) if (re.test(text)) problems.push(why);
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    if (FIXED.some(re => re.test(line))) problems.push(`line ${i + 1}: a home path`);
    for (const [re, why] of MACHINE) if (re.test(line)) problems.push(`line ${i + 1}: ${why}`);
  });
  return problems;
}

/** The internal addresses an HTML page links or loads: href and src values that stay on this site. */
export function internalRefs(html) {
  const refs = [];
  // A script or a style holds code, and `src=path[0]` in a script is not a link.
  const markup = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  for (const m of markup.matchAll(/\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const value = (m[1] ?? m[2] ?? m[3]).trim();
    if (!value || value.startsWith('#') || value.startsWith('//')) continue;
    if (/^[a-z][a-z0-9+.-]*:/i.test(value)) continue; // https:, mailto:, data: and the rest
    refs.push(value);
  }
  return refs;
}

/** The file in dist an internal address names, or undefined when there is none. */
export function resolveRef(dist, fromFile, ref) {
  const path = decodeURI(ref.replace(/[?#].*$/s, ''));
  if (!path) return fromFile;
  const target = path.startsWith('/') ? join(dist, path) : join(dirname(fromFile), path);
  if (!target.startsWith(dist)) return undefined;
  for (const candidate of [target, join(target, 'index.html')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return undefined;
}

/** Every problem in dist, one line each: the file, then why. */
export function checkDist(dist) {
  const problems = [];
  for (const file of walk(dist).filter(f => CHECKED.test(f))) {
    const text = readFileSync(file, 'utf8');
    for (const p of textProblems(text)) problems.push(`${rel(dist, file)}: ${p}`);
    if (!/\.html$/i.test(file)) continue;
    for (const ref of internalRefs(text)) {
      if (!resolveRef(dist, file, ref)) problems.push(`${rel(dist, file)}: a link to ${ref}, which is not in the build`);
    }
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = resolve(process.argv[2] || 'dist');
  const problems = checkDist(dist);
  if (problems.length) {
    console.error(`check-dist: ${problems.length} problem(s) in ${process.argv[2] || 'dist'}:`);
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log('check-dist: no outside request, no home or machine path, every internal link resolves');
}
