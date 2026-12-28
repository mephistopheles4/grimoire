#!/usr/bin/env node
// Known vulnerabilities in the pinned Python packages: the voice runtime's
// (GRIM-571) and SkillSpector's (GRIM-576).
//
//   node scripts/python-audit.mts
//
// Runs OSV-Scanner over the lock files of skills/incantation/scripts/runtime,
// five for the voice and four for the languages beside English, one per system, and
// tests/container/skillspector-deps.txt, which CI and athanor's image install
// SkillSpector from. Exits 1 on a high or critical advisory that
// scripts/python-audit-ignore.json does not name. It asks osv.dev, so the check
// script does not run it. It needs Docker: the scanner runs from its own image,
// pinned by digest, and sees the lock files and nothing else.
//
// **Why OSV-Scanner and this wrapper.** pip-audit reports no severity, so it
// cannot hold the npm audit's bar. OSV-Scanner fails on an advisory of any
// severity and has no threshold, so the bar is applied here, to its report.
//
// **The same bar as scripts/npm-audit.mts.** npm takes GitHub's own label for an
// advisory, so this does too. The CVSS score decides only when an advisory has no
// GitHub label, and one with neither blocks, since nobody has said it is minor.
//
// To bump the scanner, read the new tag's digest from
// `docker buildx imagetools inspect ghcr.io/google/osv-scanner:<tag>`.
// Dependabot does not watch this pin.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readIgnores, type Ignore } from './npm-audit.mts';

/** osv-scanner's JSON report, as far as it is read here. */
type Vulnerability = { id: string; summary?: string; database_specific?: { severity?: string } };
type Group = { ids: string[]; aliases?: string[]; max_severity: string };
type Package = { package: { name: string; version: string }; groups?: Group[]; vulnerabilities?: Vulnerability[] };
type Report = { results?: { source?: { path?: string }; packages?: Package[] }[] };
type Finding = { file: string; name: string; version: string; id: string; severity: string; title: string };
/** What spawnSync gives, as far as it is read here. */
type Ran = { error?: Error; status: number | null; stdout: string; stderr?: string | null };

const IMAGE = 'ghcr.io/google/osv-scanner:v2.7.1@sha256:a70ffffc2bfd33482953e5d6b64c6fcdb30239717a07b0f0d3ab2859ce3e4cde';
const root = join(import.meta.dirname, '..');
const RUNTIME = join(root, 'skills', 'incantation', 'scripts', 'runtime');
const SCANNER_LIST = join(root, 'tests', 'container', 'skillspector-deps.txt');
// The ids an ignore entry may name.
export const ADVISORY_ID = /^(GHSA|PYSEC|CVE)-[\w-]+$/;
const LABELS = new Set(['LOW', 'MODERATE', 'HIGH', 'CRITICAL']);

// The paths of the lists the audit reads.
export function lockfiles() {
  const locks = readdirSync(RUNTIME).filter(name => /^lock-.*\.txt$/.test(name)).sort();
  if (locks.length === 0) throw new Error('no lock-*.txt file was found');
  return [...locks.map(name => join(RUNTIME, name)), SCANNER_LIST];
}

// A lock file with each package that it names by a wheel's address (PyTorch on Linux) named by its version instead: an
// advisory is looked up by version, and the scanner reads none from an address.
export const byVersion = (text: string) => text.replace(/^([A-Za-z0-9][\w.-]*) @ https:\/\/\S+\/[\w.]+-(\d[\d.]*)(?:%2B[\w.]+)?-[^\s\/]+\.whl(?=\s)/gm, '$1==$2');

// The packages a lock file pins, as `name==version`.
export const pinsOf = (text: string) => [...byVersion(text).matchAll(/^([A-Za-z0-9][\w.-]*)==([^\s;\\]+)/gm)].map(m => `${m[1]}==${m[2]}`);

const canonical = (pin: string) => pin.toLowerCase().replace(/[-_.]+(?=.*==)/g, '-');

function severityOf(group: Group, vulns: Vulnerability[]) {
  const labels = vulns.map(v => v.database_specific?.severity).filter(label => LABELS.has(label!));
  for (const label of ['CRITICAL', 'HIGH']) if (labels.includes(label)) return label.toLowerCase();
  if (labels.length > 0) return null;
  const score = Number.parseFloat(group.max_severity);
  if (Number.isNaN(score)) return 'unscored';
  return score >= 9 ? 'critical' : score >= 7 ? 'high' : null;
}

// The blocking advisories in one OSV-Scanner JSON report, and those a live
// ignore entry lets through. `pins` maps each lock file's name to what it pins:
// a report that leaves one out throws, so a file the scanner misread never
// passes as clean. `today` is YYYY-MM-DD.
export function verdict(report: Report | null, pins: Record<string, string[]>, ignores: Ignore[], today: string) {
  const live = new Set(ignores.filter(e => e.until >= today).map(e => e.id));
  const blocking: Finding[] = [];
  const ignored: Finding[] = [];
  for (const [file, wanted] of Object.entries(pins)) {
    const packages = (report?.results ?? []).filter(r => r.source?.path?.split('/').at(-1) === file).flatMap(r => r.packages ?? []);
    const read = new Set(packages.map(p => canonical(`${p.package?.name}==${p.package?.version}`)));
    const missed = wanted.filter(pin => !read.has(canonical(pin)));
    if (wanted.length === 0 || missed.length > 0) throw new Error(`the scanner did not read ${missed.join(', ') || 'any package'} in ${file}`);
    for (const p of packages) {
      const grouped = new Set((p.groups ?? []).flatMap(g => g.ids));
      const loose = (p.vulnerabilities ?? []).find(v => !grouped.has(v.id));
      if (loose) throw new Error(`the scanner's report puts ${loose.id} in no group`);
      for (const group of p.groups ?? []) {
        const vulns = (p.vulnerabilities ?? []).filter(v => group.ids.includes(v.id));
        const severity = severityOf(group, vulns);
        if (severity === null) continue;
        const ids = [...new Set([...group.ids, ...(group.aliases ?? [])])];
        const id = ids.find(i => i.startsWith('GHSA-')) ?? ids[0];
        const finding = { file, name: p.package.name, version: p.package.version, id, severity, title: vulns.find(v => v.summary)?.summary ?? '' };
        (ids.some(i => live.has(i)) ? ignored : blocking).push(finding);
      }
    }
  }
  return { blocking, ignored };
}

// The report in one finished scanner run, or a throw when it made none.
export function reportOf(r: Ran): Report {
  if (r.error) throw new Error(`docker did not start: ${r.error.message}`);
  // 0 is no advisory and 1 is at least one, at any severity; the report is the verdict.
  if (r.status !== 0 && r.status !== 1) throw new Error(`the scanner failed (exit ${r.status}): ${(r.stderr ?? '').trim().split('\n').at(-1)}`);
  try {
    return JSON.parse(r.stdout);
  } catch {
    throw new Error(`the scanner gave no report (exit ${r.status})`);
  }
}

function scan(files: string[], folder: string) {
  // Each lock file is read as a copy, by version, and mounted by itself, so no osv-scanner.toml beside them can quietly ignore an advisory.
  const mounts = files.flatMap(path => {
    const copy = join(folder, basename(path));
    writeFileSync(copy, byVersion(readFileSync(path, 'utf8')));
    return ['-v', `${copy}:/src/${basename(path)}:ro`];
  });
  const locks = files.flatMap(path => ['-L', `requirements.txt:/src/${basename(path)}`]);
  // --no-resolve: the lists are complete, so the audit reads what is installed and nothing a package merely asks for.
  return reportOf(spawnSync('docker', ['run', '--rm', ...mounts, IMAGE, 'scan', 'source', '--format', 'json', '--all-packages', '--no-resolve', ...locks], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
}

function main() {
  const today = new Date().toISOString().slice(0, 10);
  let ignores;
  try {
    ignores = readIgnores(readFileSync(join(import.meta.dirname, 'python-audit-ignore.json'), 'utf8'), 'id', ADVISORY_ID);
  } catch (e) {
    console.error(`REFUSED: scripts/python-audit-ignore.json: ${(e as Error).message}`);
    console.error('NEXT: give each entry an "id", a "reason" and an "until" date (YYYY-MM-DD), as its "//" line says.');
    return 1;
  }
  let result;
  const folder = mkdtempSync(join(tmpdir(), 'python-audit-'));
  try {
    const files = lockfiles();
    const pins = Object.fromEntries(files.map(path => [basename(path), pinsOf(readFileSync(path, 'utf8'))]));
    result = verdict(scan(files, folder), pins, ignores, today);
    console.log(`read: ${Object.entries(pins).map(([name, list]) => `${name} (${list.length} packages)`).join(', ')}`);
  } catch (e) {
    console.error(`FAILED: ${(e as Error).message}`);
    console.error('NEXT: run `node scripts/python-audit.mts` again; if it fails the same way, check that Docker runs and that ghcr.io and osv.dev are reachable.');
    return 1;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  for (const f of result.ignored) console.log(`ignored: ${f.file}: ${f.name} ${f.id} (${f.severity}), as python-audit-ignore.json says`);
  for (const f of result.blocking) console.error(`FAILED: ${f.file}: ${f.name} ${f.version} has ${f.severity} advisory ${f.id}: ${f.title}`);
  const expired = ignores.filter(e => e.until < today);
  for (const e of expired) console.error(`FAILED: python-audit-ignore.json: ${e.id} was ignored until ${e.until}, which has passed`);
  if (result.blocking.length > 0 || expired.length > 0) {
    console.error('NEXT: move the package to a fixed version in every lock file that pins it, as pins.mjs in skills/incantation/scripts/runtime says for lock-*.txt, pocket-pins.mjs for lock-pocket-*.txt and docs/security/scanners.md ("Bumping the scanner") for skillspector-deps.txt; if no fixed version exists, add the advisory to scripts/python-audit-ignore.json with a reason and an until date, or renew an expired entry with a new reason.');
    return 1;
  }
  console.log('ok: no high or critical advisory');
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main();
