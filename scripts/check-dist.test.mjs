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
  ]) {
    assert.notDeepEqual(checkDist(dist(planted)), [], planted);
  }
});

test('a home path or a build machine path fails', () => {
  for (const planted of ['~/.claude/skills', 'C:\\Users\\someone\\x', '/home/runner/work', 'D:/build/out', '/Users/someone/x']) {
    assert.notDeepEqual(checkDist(dist(`<p>${planted}</p>`)), [], planted);
  }
});

test('an internal link to a file the build does not hold fails', () => {
  const problems = checkDist(dist('<a href="/gallery/missing.html">gone</a>'));
  assert.deepEqual(problems, ['index.html: a link to /gallery/missing.html, which is not in the build']);
});
