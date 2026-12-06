#!/usr/bin/env node
// What a build checks before any install (GRIM-189, spec S3.5). Workers Builds
// runs only the commands it is given, so this is the first one: `build:ci`
// starts with it, and `check.yml` runs it too.
//
//   node scripts/preflight.mjs [root]
//
// 1. Refuse an .npmrc, any .env* file and an npm-shrinkwrap.json. An .npmrc
//    could point the install at another registry or carry a token; an .env
//    file could carry a secret into the build; npm installs from a shrinkwrap
//    in place of package-lock.json, past the lock-host check. Only the path is
//    printed, never the content. A node_modules folder already there is
//    refused too: the only install is the one after this check, so one found
//    here means another install ran first, with package scripts on (claim 8).
// 2. Refuse a lock file that could fetch a package from anywhere but the npm
//    registry, or without a sha512 integrity (scripts/lock-hosts.mjs).
// 3. Print the names, never the values, of the CLOUDFLARE_* variables this
//    process can see, so the build log shows whether the token reached the
//    build command (claim 8). On Linux it also names the CLOUDFLARE_*
//    variables each ancestor process holds, read from /proc: `env -u` strips
//    the token from the build command only, and a process can read the
//    environment of another under the same user (spec S3.10).
// 4. Refuse to go on unless ASTRO_TELEMETRY_DISABLED=1 and
//    CF_SEND_TELEMETRY=false, so a build variable left out on one trigger
//    stops the build instead of sending usage data (claim 12). They are
//    flags, not secrets, so their values are read.
//
// It has no dependency of its own: nothing from the npm tree has run yet.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lockProblems } from './lock-hosts.mjs';

const SKIP = new Set(['.git', 'node_modules']);

/** Every .npmrc, .env* or npm-shrinkwrap.json under root, and a top node_modules/, as paths relative to it. */
export function refusedFiles(root) {
  const found = [];
  const visit = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' && dir === root) found.push('node_modules/');
        if (!SKIP.has(entry.name)) visit(join(dir, entry.name));
        continue;
      }
      if (entry.name === '.npmrc' || entry.name.startsWith('.env') || entry.name === 'npm-shrinkwrap.json') {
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

/**
 * For each ancestor of this process whose environment /proc lets it read, the
 * CLOUDFLARE_* names in it; never a value. Undefined where there is no /proc.
 */
export function ancestorCloudflareNames(proc = '/proc') {
  if (!existsSync(join(proc, 'self', 'stat'))) return undefined;
  const found = [];
  const parentOf = pid => {
    const stat = readFileSync(join(proc, String(pid), 'stat'), 'utf8');
    return Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
  };
  let pid = parentOf('self');
  while (pid > 0) {
    let names = [];
    let readable = true;
    try {
      names = cloudflareNames(Object.fromEntries(
        readFileSync(join(proc, String(pid), 'environ'), 'latin1').split('\0').filter(Boolean).map(kv => [kv.split('=')[0], ''])));
    } catch {
      readable = false;
    }
    found.push({ pid, readable, names });
    try {
      pid = parentOf(pid);
    } catch {
      break;
    }
  }
  return found;
}

/** What is wrong with the telemetry flags in env; empty when both are off. */
export function telemetryProblems(env) {
  const problems = [];
  if (env.ASTRO_TELEMETRY_DISABLED !== '1') problems.push('ASTRO_TELEMETRY_DISABLED must be 1');
  if (env.CF_SEND_TELEMETRY !== 'false') problems.push('CF_SEND_TELEMETRY must be false');
  return problems;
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

  const telemetry = telemetryProblems(env);
  if (telemetry.length) {
    ok = false;
    for (const p of telemetry) out.push(p);
  }

  const names = cloudflareNames(env);
  out.push(names.length ? `CLOUDFLARE_* variables this build can see: ${names.join(', ')}` : 'CLOUDFLARE_* variables this build can see: none');
  const ancestors = ancestorCloudflareNames();
  if (ancestors) {
    for (const a of ancestors) {
      out.push(`CLOUDFLARE_* variables in ancestor process ${a.pid}: ${a.readable ? a.names.join(', ') || 'none' : 'not readable'}`);
    }
  }

  return { ok, out };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] || process.cwd();
  const { ok, out } = preflight(root, process.env);
  for (const line of out) (ok ? console.log : console.error)(`preflight: ${line}`);
  if (!ok) process.exit(1);
}
