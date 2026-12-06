#!/usr/bin/env node
// What the Deploy command checks before `cf deploy` (GRIM-189, spec S3.6).
//
// Workers Builds runs the Build and Deploy commands in one container, and the
// Deploy command holds the account-wide token. Package code that ran during
// the build can leave files behind for the deploy to run. So the Deploy
// command is `git diff --quiet HEAD && npm run deploy`: git first shows that no
// tracked file changed, this file included, and then this script refuses
// what git can't see:
//
// 1. an untracked file in the checkout that .gitignore doesn't cover;
// 2. an .npmrc, .env* or npm-shrinkwrap.json anywhere in the checkout, and a
//    user or global npmrc, any of which could change what npm runs;
// 3. a dist/ that check-dist refuses, in case it changed after the build.
//
// `npm run deploy` then removes node_modules/ and .cloudflare/, installs again
// from the lock file with no package script, and deploys. What this leaves is
// in spec S3.10: a process the build left running, and binaries outside the
// checkout. Paths are printed, never content.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDist } from './check-dist.mjs';
import { refusedFiles } from './preflight.mjs';

/** The npmrc files outside the checkout that npm would read. */
export function outsideNpmrcs(env, execPath) {
  const candidates = [
    join(homedir(), '.npmrc'),
    env.NPM_CONFIG_USERCONFIG,
    env.npm_config_userconfig,
    env.NPM_CONFIG_GLOBALCONFIG,
    env.npm_config_globalconfig,
    join(dirname(execPath), '..', 'etc', 'npmrc'),
  ].filter(Boolean);
  return [...new Set(candidates.map(p => resolve(p)))].filter(p => existsSync(p));
}

/** Lines of `git status --porcelain` for files git tracks that changed, or that it doesn't track and doesn't ignore. */
export function changedFiles(statusText) {
  return statusText.split('\n').filter(Boolean).map(line => `not as committed: ${line.slice(3)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.cwd();
  const problems = [];
  const status = execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' });
  problems.push(...changedFiles(status));
  problems.push(...refusedFiles(root).filter(p => p !== 'node_modules/').map(p => `refused: ${p}`));
  problems.push(...outsideNpmrcs(process.env, process.execPath).map(p => `an npmrc outside the checkout: ${p}`));
  problems.push(...checkDist(join(root, 'dist')).map(p => `check-dist: ${p}`));
  if (problems.length) {
    console.error('predeploy: refused:');
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log('predeploy: the checkout is as committed, no npmrc outside it, dist/ passes check-dist');
}
