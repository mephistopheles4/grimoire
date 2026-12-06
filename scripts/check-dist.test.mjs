// The checks a build runs over dist/ (spec S3.5, claim 11): each one fails on a planted page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkDist } from './check-dist.mjs';

const PAGE = body => `<!doctype html><html><head>
<link rel="canonical" href="https://grimoire.aymandiab.com/">
<link rel="stylesheet" href="/_astro/a.css"></head>
<body><a href="https://github.com/mephistopheles4/grimoire">GitHub</a> <a href="/install/">Install</a> ${body}
<script>const src=path[0];</script></body></html>`;

function dist(extra = '') {
  const dir = mkdtempSync(join(tmpdir(), 'dist-'));
  mkdirSync(join(dir, '_astro'));
  mkdirSync(join(dir, 'install'));
  writeFileSync(join(dir, '_astro', 'a.css'), 'body{color:red}');
  writeFileSync(join(dir, 'install', 'index.html'), PAGE(''));
  writeFileSync(join(dir, 'index.html'), PAGE(extra));
  return dir;
}

test('a page with its own links, its own canonical address and anchors to other hosts passes', () => {
  assert.deepEqual(checkDist(dist()), []);
});

test('a page that loads anything from another host fails', () => {
  for (const planted of [
    '<img src="https://evil.example/p.png">',
    '<img src="//evil.example/p.png">',
    '<link rel="stylesheet" href="https://fonts.example/f.css">',
    '<style>body{background:url(https://evil.example/b.png)}</style>',
    '<style>@import "https://evil.example/c.css";</style>',
    '<script>fetch("/x")</script>',
    '<script>new WebSocket("wss://evil.example")</script>',
    '<img srcset="https://evil.example/p.png 1x">',
    '<object data="https://evil.example/o"></object>',
    '<svg><image href="https://evil.example/i.png"/></svg>',
    '<meta http-equiv="refresh" content="0; url=https://evil.example/">',
    '<script type="module">import x from "https://evil.example/m.js";</script>',
  ]) {
    assert.notDeepEqual(checkDist(dist(planted)), [], planted);
  }
});

// Each plant below is caught by one rule set only, so each set is held on its own.
test("main's home-path rule fails a home path", () => {
  for (const planted of ['~/.claude/skills', 'C%3A/Users', '<b title="/Users">x</b>']) {
    assert.ok(checkDist(dist(`<p>${planted}</p>`)).some(p => p.endsWith('a home path')), planted);
  }
});

test('a build machine path fails, under a home folder or not', () => {
  for (const [planted, why] of [['D:/build/out', 'a drive letter'], ['/home/1x/work', 'a /Users or /home path']]) {
    assert.ok(checkDist(dist(`<p>${planted}</p>`)).some(p => p.endsWith(why)), planted);
  }
});

test('an internal link to a file the build does not hold fails', () => {
  const problems = checkDist(dist('<a href="/gallery/missing.html">gone</a>'));
  assert.deepEqual(problems, ['index.html: a link to /gallery/missing.html, which is not in the build']);
});
