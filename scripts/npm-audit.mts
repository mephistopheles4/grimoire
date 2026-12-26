#!/usr/bin/env node
// Known vulnerabilities in the runtime packages grimoire pins (GRIM-522).
//
//   node scripts/npm-audit.mts
//
// Runs `npm audit` over each pinned lockfile and exits 1 on a high or critical
// advisory that scripts/npm-audit-ignore.json does not name. CI's `linux-mod` job
// in check.yml runs it; it asks the npm registry, so the check script does not.
//
// All but one of the lockfiles carry their own names (`deps-package-lock.json`,
// `adapter-package-lock.json`) so that npm never treats their folders as
// projects. `scripts/toc` keeps npm's names, because contributors install it in
// place. The script copies each pair under npm's names into a folder of its
// own outside the checkout, and audits that.
//
// **Its result can change without the code changing.** An advisory
// published tomorrow turns today's green commit red. That is the point, but it
// can block work on a transitive package nobody here can fix. The escape hatch
// is npm-audit-ignore.json: each entry names the advisory's GHSA id, a reason
// and an `until` date, and the gate goes red again once that date passes, so
// an exception is a decision someone revisits rather than one left standing.
//
// **High and above.** A moderate advisory in a package of a local tool is not
// worth blocking a merge on; a high or critical one is.
//
// The verdict is a function of the report so tests/npm-audit.test.mts can feed
// it reports by hand and never reach the network.

import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** One advisory let through: its id, why, and until when. npm's names it in `ghsa`, the Python list in `id`. */
export type Ignore = { ghsa: string; id: string; reason: string; until: string };
/** npm audit's JSON report, as far as it is read here. A `via` that is a string names another package. */
type Via = { url?: string; source?: number | string; severity: string; title?: string; range?: string };
type Report = { error?: { summary?: string; code?: string }; vulnerabilities?: Record<string, { via?: (string | Via)[] }> };
type Finding = { name: string; ghsa: string; severity: string; title: string; range: string };

const root = join(import.meta.dirname, '..');

// Each pinned lockfile, with what comes before npm's name in its two files. tests/container's
// pair is byte-for-byte brigade/deps's (brigade-service C101); it is audited
// anyway, since it costs one request and a divergence would otherwise go unaudited.
export const LOCKFILES = [
  ['brigade/deps', 'deps-'],
  ['brigade/adapters/claude-code', 'adapter-'],
  ['brigade/adapters/codex', 'adapter-'],
  ['tests/container', 'deps-'],
  // The test-hygiene lint (GRIM-554): run in athanor's image and in CI, never on a user's machine.
  ['tests/container/lint', 'deps-'],
  // TypeScript and Node's types, for the type check (GRIM-740): in athanor's image and in CI, never on a user's machine.
  ['tests/container/typecheck', 'deps-'],
  // fast-check, for the random orders of events (GRIM-762): in athanor's image and in CI, never on a user's machine.
  ['tests/container/orders', 'deps-'],
  // doctoc, the docs' tables of contents (GRIM-670): run in CI and by contributors, never on a user's machine.
  ['scripts/toc', ''],
];

const BLOCKING = new Set(['high', 'critical']);

// The GHSA id at the end of an advisory's URL, or null.
const ghsaOf = (url: string | undefined) => /\/(GHSA-[\w-]+)$/i.exec(url ?? '')?.[1] ?? null;

// Reads an ignore list and returns its entries, or throws with what is wrong.
// scripts/python-audit.mts reads its own list with it, under another id key.
export function readIgnores(text: string, key = 'ghsa', shape = /^GHSA-[\w-]+$/): Ignore[] {
  const list = JSON.parse(text)?.ignore;
  if (!Array.isArray(list)) throw new Error('it has no "ignore" list');
  for (const entry of list) {
    if (!shape.test(entry?.[key] ?? '')) throw new Error(`an entry has no ${key === 'ghsa' ? 'GHSA' : 'advisory'} id: ${JSON.stringify(entry)}`);
    if (typeof entry.reason !== 'string' || entry.reason.trim() === '') throw new Error(`${entry[key]} gives no reason`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.until ?? '')) throw new Error(`${entry[key]} gives no until date as YYYY-MM-DD`);
  }
  return list;
}

// The blocking advisories in one `npm audit --json` report, and those a live
// ignore entry lets through. `today` is YYYY-MM-DD.
export function verdict(report: Report | null, ignores: Ignore[], today: string) {
  if (report?.error) throw new Error(`npm audit failed: ${report.error.summary ?? report.error.code ?? 'no reason given'}`);
  const live = new Map(ignores.filter(e => e.until >= today).map(e => [e.ghsa, e]));
  const blocking: Finding[] = [];
  const ignored: Finding[] = [];
  const seen = new Set();
  for (const [name, vuln] of Object.entries(report?.vulnerabilities ?? {})) {
    for (const via of vuln.via ?? []) {
      // A string names another package whose own entry carries the advisory.
      if (typeof via !== 'object' || !BLOCKING.has(via.severity)) continue;
      const ghsa = ghsaOf(via.url) ?? `advisory ${via.source}`;
      const key = `${name} ${ghsa}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const finding = { name, ghsa, severity: via.severity, title: via.title ?? '', range: via.range ?? '' };
      (live.has(ghsa) ? ignored : blocking).push(finding);
    }
  }
  return { blocking, ignored };
}

function auditOne(dir: string, prefix: string, work: string) {
  const at = join(work, dir);
  mkdirSync(at, { recursive: true });
  copyFileSync(join(root, dir, `${prefix}package.json`), join(at, 'package.json'));
  copyFileSync(join(root, dir, `${prefix}package-lock.json`), join(at, 'package-lock.json'));
  // npm exits 1 whenever it finds an advisory at any level, so the exit code
  // is not the verdict; the report is. A fixed argument list, no user input.
  // Windows runs npm.cmd only through a shell, so there it is one fixed string.
  const opts = { cwd: at, encoding: 'utf8' as const, maxBuffer: 64 * 1024 * 1024 };
  const r = process.platform === 'win32' ? spawnSync('npm audit --json', { ...opts, shell: true }) : spawnSync('npm', ['audit', '--json'], opts);
  try {
    return JSON.parse(r.stdout);
  } catch {
    throw new Error(`npm audit gave no report for ${dir} (exit ${r.status})`);
  }
}

function main() {
  const today = new Date().toISOString().slice(0, 10);
  let ignores;
  try {
    ignores = readIgnores(readFileSync(join(import.meta.dirname, 'npm-audit-ignore.json'), 'utf8'));
  } catch (e) {
    console.error(`REFUSED: scripts/npm-audit-ignore.json: ${(e as Error).message}`);
    console.error('NEXT: give each entry a "ghsa", a "reason" and an "until" date (YYYY-MM-DD), as its "//" line says.');
    return 1;
  }
  const work = mkdtempSync(join(tmpdir(), 'grimoire-npm-audit-'));
  let bad = false;
  try {
    for (const [dir, prefix] of LOCKFILES) {
      let result;
      try {
        result = verdict(auditOne(dir, prefix, work), ignores, today);
      } catch (e) {
        console.error(`FAILED: ${dir}: ${(e as Error).message}`);
        console.error('NEXT: run `node scripts/npm-audit.mts` again; if it fails the same way, check that the npm registry is reachable.');
        bad = true;
        continue;
      }
      for (const f of result.ignored) console.log(`ignored: ${dir}: ${f.name} ${f.ghsa} (${f.severity}), as npm-audit-ignore.json says`);
      for (const f of result.blocking) {
        console.error(`FAILED: ${dir}: ${f.name} ${f.range} has ${f.severity} advisory ${f.ghsa}: ${f.title}`);
        bad = true;
      }
      if (result.blocking.length === 0) console.log(`ok: ${dir}`);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const expired = ignores.filter(e => e.until < today);
  for (const e of expired) console.error(`FAILED: npm-audit-ignore.json: ${e.ghsa} was ignored until ${e.until}, which has passed`);
  if (bad || expired.length > 0) {
    console.error('NEXT: move the package to a version outside the advisory\'s range in its lockfile; if no fixed version exists, add the advisory to scripts/npm-audit-ignore.json with a reason and an until date, or renew an expired entry with a new reason.');
    return 1;
  }
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main();
