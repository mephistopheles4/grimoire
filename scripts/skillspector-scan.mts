#!/usr/bin/env node
// Scans the skills with SkillSpector the way CI does, before a push.
//
//   athanor run scan                          every skill
//   athanor run scan -- skills/<name> ...     only those
//
// It runs inside athanor's image, which holds the pinned scanner
// (tests/container/skillspector.pin). Each skill is scanned at its own folder
// and gated by scripts/skillspector-gate.mts, with the arguments
// .github/workflows/skillspector.yml uses. The workflow keeps its own copy of
// those arguments, so a change to one is a change to both. CI's `scan` decides;
// docs/security/scanners.md ("Run it locally") says what to do when they differ.
//
// Exit 0 when every scan, gate and probe passed, and 1 otherwise. The scanner's
// own exit code is not the verdict: 0 and 1 both mean the scan ran, and the gate
// reads the report.
//
// Its test is tests/skillspector-scan.test.mts, which hands main() a fake `run`.

import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** What spawnSync gives, as far as it is read here. */
type Ran = { status: number | null; signal?: string | null; error?: NodeJS.ErrnoException; stderr?: string | null };
type Options = { cwd: string; encoding?: 'utf8'; maxBuffer?: number; stdio?: 'inherit' };
type Run = (command: string, argv: string[], options: Options) => Ran;

// The folders to scan, or null after saying why there are none.
function pick(args: string[], root: string, log: (line: string) => void) {
  const holder = join(root, 'skills');
  const names = existsSync(holder) ? readdirSync(holder).sort() : [];
  const skills = names.filter(name => existsSync(join(holder, name, 'SKILL.md'))).map(name => `skills/${name}`);
  if (skills.length === 0) {
    log('no directory under skills/ holds a SKILL.md — there is nothing to scan, and that is not a pass');
    return null;
  }
  if (args.length === 0) return skills;
  const dirs = args.map(arg => arg.replace(/\/$/, ''));
  const bad = dirs.findIndex((dir: string) => !skills.includes(dir));
  if (bad === -1) return [...new Set(dirs)];
  log(`${JSON.stringify(args[bad])} is not a skill's folder`);
  log('usage: athanor run scan [-- skills/<name> ...]');
  return null;
}

export function main({ args, root, run, log }: { args: string[]; root: string; run: Run; log: (line: string) => void }): number {
  const dirs = pick(args, root, log);
  if (!dirs) return 1;

  // Outside the checkout: a report echoes the text each finding matched, and one
  // left in the tree is a file the next scan reads.
  const temp = mkdtempSync(join(tmpdir(), 'skillspector-'));
  const red = [];

  const scanner = (argv: string[], cwd: string, label: string) => {
    const r = run('skillspector', argv, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (r.error?.code === 'ENOENT') return 'missing';
    if (!r.error && (r.status === 0 || r.status === 1)) return 'ran';
    const why = r.error ? r.error.message : r.signal ? `signal ${r.signal}` : `exit ${r.status}`;
    log(`${label}: the scan errored rather than finding something (${why})`);
    if (r.stderr) log(r.stderr.trimEnd());
    return 'broke';
  };
  const node = (script: string, argv: string[]) =>
    run(process.execPath, [join(root, 'scripts', script), ...argv], { cwd: root, stdio: 'inherit' }).status === 0;

  // The workflow's last step, "Prove the scanner honours the baseline's file",
  // whose comment says why it is needed.
  const probe = () => {
    const copy = join(temp, 'probe', 'eagle-eye');
    cpSync(join(root, 'skills', 'eagle-eye'), copy, { recursive: true });
    mkdirSync(join(copy, 'lib'), { recursive: true });
    copyFileSync(join(copy, 'audit.mjs'), join(copy, 'lib', 'audit.mjs'));
    const report = join(temp, 'probe.json');
    const argv = ['scan', 'eagle-eye', '--no-llm', '--use-shipped-baseline', '--format', 'json', '--output', report];
    return scanner(argv, join(temp, 'probe'), 'the baseline probe') === 'ran' && node('skillspector-probe.mts', [report]);
  };

  try {
    for (const [i, dir] of dirs.entries()) {
      log(`\n== ${dir}`);
      const report = join(temp, `report-${i}.json`);
      const shipped = `${dir}/.skillspector-baseline.yaml`;
      const baseline = existsSync(join(root, shipped)) ? ['--baseline', shipped] : [];
      const result = scanner(['scan', dir, '--no-llm', ...baseline, '--format', 'json', '--output', report], root, dir);
      if (result === 'missing') {
        log("skillspector is not here. It lives in athanor's image: run `athanor run scan`.");
        return 1;
      }
      const passed = result === 'ran' && node('skillspector-gate.mts', [report, '--label', dir, '--allowances', '.skillspector-allowances.json']);
      if (!passed) red.push(dir);
      if (dir === 'skills/eagle-eye' && !probe()) red.push('the baseline probe');
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  log(red.length > 0 ? `\nred: ${red.join(', ')}` : `\n${dirs.length} scanned, all passed`);
  return red.length > 0 ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main({
    args: process.argv.slice(2),
    root: fileURLToPath(new URL('..', import.meta.url)),
    run: spawnSync as Run,
    log: line => console.log(line),
  });
}
