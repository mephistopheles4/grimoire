#!/usr/bin/env node
// What a build checks before any install (GRIM-189, spec S3.5). Workers Builds
// runs only the commands it is given, so this is the first one: `build:ci`
// starts with it, and `check.yml` runs it too.
//
//   node scripts/preflight.mjs [root]
//
// 1. Refuse an .npmrc or any .env* file. An .npmrc could point the install at
//    another registry or carry a token; an .env file could carry a secret
//    into the build. Only the path is printed, never the content.
// 2. Refuse a lock file that could fetch a package from anywhere but the npm
//    registry, or without a sha512 integrity (scripts/lock-hosts.mjs).
// 3. Print the names, never the values, of the CLOUDFLARE_* variables this
//    process can see, so the build log shows whether the token reached the
//    build command (claim 8).
//
// It has no dependency of its own: nothing from the npm tree has run yet.

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lockProblems } from './lock-hosts.mjs';

const SKIP = new Set(['.git', 'node_modules']);

/** Every .npmrc or .env* file under root, as paths relative to it. */
export function refusedFiles(root) {
  const found = [];
  const visit = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name)) visit(join(dir, entry.name));
        continue;
      }
      if (entry.name === '.npmrc' || entry.name.startsWith('.env')) {
        found.push(relative(root, join(dir, entry.name)).split(sep).join('/'));
      }
    }
  };
  visit(root);
  return found.sort();
}

/** The names of the CLOUDFLARE_* variables in env, sorted. */
export function cloudflareNames(env) {
  return Object.keys(env).filter(name => name.startsWith('CLOUDFLARE_')).sort();
}

/** Run every check; returns the lines to print and whether the build may go on. */
export function preflight(root, env) {
  const out = [];
  let ok = true;

  const refused = refusedFiles(root);
  if (refused.length) {
    ok = false;
    out.push('refused: these files must not be on site:');
    for (const path of refused) out.push(`  ${path}`);
  }

  let lock;
  try {
    lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
  } catch {
    lock = undefined;
  }
  const problems = lock ? lockProblems(lock) : ['package-lock.json is missing or is not JSON'];
  if (problems.length) {
    ok = false;
    out.push('package-lock.json refused:');
    // A resolved address is file content, and one can carry a token in its
    // user part, so the line names the package and not the address.
    for (const p of problems) out.push(`  ${p.replace(/: resolved from .*/s, ': resolved from another host')}`);
  } else {
    out.push('package-lock.json: every package comes from the npm registry with a sha512 integrity');
  }

  const names = cloudflareNames(env);
  out.push(names.length ? `CLOUDFLARE_* variables this build can see: ${names.join(', ')}` : 'CLOUDFLARE_* variables this build can see: none');

  return { ok, out };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] || process.cwd();
  const { ok, out } = preflight(root, process.env);
  for (const line of out) (ok ? console.log : console.error)(`preflight: ${line}`);
  if (!ok) process.exit(1);
}
