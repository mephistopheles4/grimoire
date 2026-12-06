#!/usr/bin/env node
// Refresh the gallery copy from main (GRIM-189, spec S3.4).
//
//   node scripts/gallery-refresh.mjs <path to a main checkout>
//
// The checkout's origin must be mephistopheles4/grimoire, fetched, and its HEAD a
// commit on origin/main. The commit is
// written with `git archive` into an empty temporary folder and main's own
// scripts/build-pages.mjs renders it there, never in the working tree: the
// renderer's walk reads only the root .gitignore, so a file hidden by
// info/exclude, a global excludes file or a nested .gitignore would be
// rendered and pushed while `git status` showed a clean checkout. The archive
// holds only what the commit holds.
//
// It then replaces public/gallery/ with the render, keeping any .webp plate
// there, and writes the commit's full SHA to gallery.ref. It runs no npm
// package: build-pages.mjs has no dependency. Open the refresh as a pull
// request into site titled `gallery: from main <sha>`.

import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = join(fileURLToPath(import.meta.url), '..', '..');
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();

/** Render main's gallery at sha, from the repository at repo, into a new temporary folder; returns its site/ folder. */
export function renderAt(repo, sha) {
  const work = mkdtempSync(join(tmpdir(), 'gallery-'));
  const tar = join(work, 'main.tar');
  const tree = join(work, 'tree');
  // No line-ending conversion, so a Windows checkout renders the bytes Linux does.
  execFileSync('git', ['-C', repo, '-c', 'core.autocrlf=false', 'archive', '--format=tar', '-o', tar, sha]);
  mkdirSync(tree);
  // Relative names: GNU tar reads a drive letter's colon as a remote host.
  execFileSync('tar', ['-xf', 'main.tar', '-C', 'tree'], { cwd: work });
  execFileSync(process.execPath, ['scripts/build-pages.mjs'], { cwd: tree, stdio: 'inherit' });
  return { site: join(tree, 'site'), cleanup: () => rmSync(work, { recursive: true, force: true }) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const repo = process.argv[2];
  if (!repo) {
    console.error('usage: node scripts/gallery-refresh.mjs <path to a main checkout>');
    process.exit(2);
  }
  // "On main" is checked against the checkout's own origin, so that origin
  // must be this repository and not a fork.
  const origin = git(repo, 'remote', 'get-url', 'origin');
  if (!/github\.com[:/]mephistopheles4\/grimoire(?:\.git)?\/?$/i.test(origin)) {
    console.error("the checkout's origin is not mephistopheles4/grimoire; use a clone of it");
    process.exit(1);
  }
  const sha = git(repo, 'rev-parse', 'HEAD');
  try {
    git(repo, 'merge-base', '--is-ancestor', sha, 'origin/main');
  } catch {
    console.error(`${sha} is not on origin/main; fetch, check out a commit on main, and run again`);
    process.exit(1);
  }
  const { site, cleanup } = renderAt(repo, sha);
  try {
    const gallery = join(here, 'public', 'gallery');
    mkdirSync(gallery, { recursive: true });
    for (const name of readdirSync(gallery, { withFileTypes: true }).map(e => e.name)) {
      if (!name.endsWith('.webp')) rmSync(join(gallery, name), { recursive: true, force: true });
    }
    cpSync(site, gallery, { recursive: true });
    writeFileSync(join(here, 'gallery.ref'), `${sha}\n`);
    console.log(`public/gallery/ is main's gallery at ${sha}; open a pull request titled "gallery: from main ${sha}"`);
  } finally {
    cleanup();
  }
}
