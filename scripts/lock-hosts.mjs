#!/usr/bin/env node
// Refuse a lock file that could fetch a package from anywhere but the npm
// registry, or without a sha512 integrity. Runs before `npm ci`, with no
// dependency of its own, so nothing from the npm tree has run yet.
//
//   node scripts/lock-hosts.mjs [package-lock.json]
//
// There is no copy on main. scripts/preflight.mjs runs this check at the start
// of every build, on Cloudflare's runner and in check.yml, so this is the check
// a deploy runs (GRIM-189, spec S3.5).

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const REGISTRY = 'https://registry.npmjs.org/';

/** Every reason the lock file is refused, one line each; empty when it passes. */
export function lockProblems(lock) {
  const problems = [];
  if (lock?.lockfileVersion !== 3) problems.push(`lockfileVersion is ${lock?.lockfileVersion}, expected 3`);
  const packages = lock?.packages;
  if (!packages || typeof packages !== 'object') return [...problems, 'no "packages" map'];
  for (const [path, entry] of Object.entries(packages)) {
    if (path === '') continue; // the project itself
    const where = path || '(root)';
    if (entry.link) {
      problems.push(`${where}: a link dependency`);
      continue;
    }
    const { resolved, integrity } = entry;
    if (typeof resolved !== 'string') problems.push(`${where}: no "resolved" address`);
    else if (!resolved.startsWith(REGISTRY)) problems.push(`${where}: resolved from ${resolved}`);
    if (typeof integrity !== 'string' || !integrity.startsWith('sha512-')) problems.push(`${where}: no sha512 integrity`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] || 'package-lock.json';
  const problems = lockProblems(JSON.parse(readFileSync(file, 'utf8')));
  if (problems.length) {
    console.error(`${file} refused:`);
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log(`${file}: every package comes from ${REGISTRY} with a sha512 integrity`);
}
