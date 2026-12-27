// scripts/skillspector-scan.mts runs the pinned scanner the way CI does, inside
// athanor's image. Its seam is main({ args, root, run, log }): a fake `run` with
// spawnSync's shape stands in for the scanner, the gate and the probe, so nothing
// here needs the scanner or the network. The pin's files are read as text.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { root } from './helpers.mts';
import { main } from '../scripts/skillspector-scan.mts';

const work = mkdtempSync(join(tmpdir(), 'grimoire-scan-'));
after(() => rmSync(work, { recursive: true, force: true }));

// A tree with three skills, one with a baseline, and a folder that is no skill.
// eagle-eye has a skill after it, so a run that stops at its probe is seen.
let n = 0;
function tree() {
  const dir = join(work, `tree-${n++}`);
  const put = (path: string, text = '') => {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  put('skills/eagle-eye/SKILL.md');
  put('skills/eagle-eye/.skillspector-baseline.yaml');
  put('skills/eagle-eye/audit.mjs', 'the audit');
  put('skills/eagle-eye/lib/eagle-eye.js');
  put('skills/alpha/SKILL.md');
  put('skills/zeta/SKILL.md');
  put('skills/notes/README.md');
  return dir;
}

const SCRIPTS: Record<string, string> = { 'skillspector-gate.mts': 'gate', 'skillspector-probe.mts': 'probe' };

/** One call of the fake `run`, with what kind of program it was for. */
type Call = { kind: string; program: string; argv: string[]; options: { cwd?: string } };
/** What a program that the scan ran comes to. */
type Ran = ReturnType<Parameters<typeof main>[0]['run']>;
type ScanRun = ReturnType<typeof scan>;

// Runs main with a fake `run`. `answer` gets each call, with `kind` scan, gate,
// probe-scan or probe, and returns what differs from a clean exit 0.
function scan(args: string[], answer: (call: Call) => Partial<Ran> = () => ({})) {
  const dir = tree();
  const calls: Call[] = [];
  const lines: string[] = [];
  const run = (program: string, argv: string[], options: { cwd?: string } = {}) => {
    const kind = program === 'skillspector'
      ? (argv.includes('--use-shipped-baseline') ? 'probe-scan' : 'scan')
      : SCRIPTS[basename(argv[0])] ?? assert.fail(`the scan ran an unknown script: ${argv[0]}`);
    const call = { kind, program, argv, options };
    calls.push(call);
    return { status: 0, signal: null, stdout: '', stderr: '', ...answer(call) };
  };
  const code = main({ args, root: dir, run, log: line => lines.push(String(line)) });
  return { code, calls, dir, out: lines.join('\n') };
}
const scanned = (r: ScanRun) => r.calls.filter(c => c.kind === 'scan').map(c => c.argv[1]);
const flag = (argv: string[], name: string) => argv[argv.indexOf(name) + 1];

test('claim 1: the scanner pin and its package list have one home each, and the workflow and the image read them', () => {
  const read = (p: string) => readFileSync(join(root, p), 'utf8');
  const pin = read('tests/container/skillspector.pin');
  const workflow = read('.github/workflows/skillspector.yml');
  const dockerfile = read('tests/container/Dockerfile');
  assert.match(pin, /^git\+https:\/\/github\.com\/NVIDIA\/SkillSpector\.git@[0-9a-f]{40}\n$/);
  assert.ok(!workflow.includes('NVIDIA/SkillSpector.git@'));
  assert.ok(!dockerfile.includes('NVIDIA/SkillSpector'));
  assert.match(workflow, /^ +"\$venv\/bin\/pip" install --only-binary :all: --require-hashes -r tests\/container\/skillspector-deps\.txt$/m);
  assert.match(workflow, /^ +"\$venv\/bin\/pip" install --no-deps --no-build-isolation "\$\(cat tests\/container\/skillspector\.pin\)"$/m);
  assert.match(workflow, /^ +'"'\*\|.*\|tests\/container\/skillspector\.pin\|tests\/container\/skillspector-deps\.txt\|.*\) every=yes ;;$/m);
  assert.match(dockerfile, /^COPY skillspector\.pin skillspector-deps\.txt /m);
});

test('claim 1: the dependency list holds pinned versions and sha256 hashes and nothing else', () => {
  const lines = readFileSync(join(root, 'tests/container/skillspector-deps.txt'), 'utf8').split('\n');
  const allowed = /^(|#.*|[A-Za-z0-9._-]+==[A-Za-z0-9._+!-]+( ; [^\\@]+)?( \\)?| +--hash=sha256:[0-9a-f]{64}( \\)?)$/;
  assert.deepEqual(lines.filter(l => !allowed.test(l)), []);
  assert.ok(lines.some(l => l.startsWith('hatchling==')), 'the build backend is in the list');
});

test('claim 2: with no argument, every folder with a SKILL.md is scanned, in name order', () => {
  const r = scan([]);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(scanned(r), ['skills/alpha', 'skills/eagle-eye', 'skills/zeta']);
  assert.match(r.out.split('\n').at(-1)!, /3 .*passed/);
});

test('claim 2: with arguments, only those folders are scanned, one trailing slash allowed', () => {
  const r = scan(['skills/alpha/']);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(scanned(r), ['skills/alpha']);
});

test('claim 2: an argument that is no skill folder exits 1 and runs nothing', () => {
  for (const bad of ['skills/notes', 'skills/none', 'alpha', 'skills/../skills/alpha', 'skills/alpha//', '--all']) {
    const r = scan(['skills/alpha', bad]);
    assert.equal(r.code, 1, bad);
    assert.deepEqual(r.calls, [], bad);
  }
});

test('claim 2: a tree with no skill is a failure', () => {
  const empty = mkdtempSync(join(work, 'empty-'));
  assert.equal(main({ args: [], root: empty, run: () => assert.fail('ran'), log: () => {} }), 1);
});

test("claim 3: each scan and gate gets CI's arguments, and the reports stay outside the checkout", () => {
  const r = scan([]);
  const of = (kind: string, dir: string) => r.calls.find(c => c.kind === kind && c.argv.includes(dir));
  const scanArgs = (dir: string, baseline: string[]) => {
    const { argv, options } = of('scan', dir)!;
    const report = flag(argv, '--output');
    assert.deepEqual(argv, ['scan', dir, '--no-llm', ...baseline, '--format', 'json', '--output', report]);
    assert.equal(options.cwd, r.dir);
    assert.match(relative(r.dir, report), /^\.\./);
    assert.ok(!existsSync(report) && !existsSync(join(report, '..')), 'the temporary folder is removed');
    return report;
  };
  const reports = {
    'skills/alpha': scanArgs('skills/alpha', []),
    'skills/eagle-eye': scanArgs('skills/eagle-eye', ['--baseline', 'skills/eagle-eye/.skillspector-baseline.yaml']),
  };
  for (const [dir, report] of Object.entries(reports)) {
    const { program, argv } = of('gate', dir)!;
    assert.equal(program, process.execPath);
    assert.deepEqual(argv.slice(1), [report, '--label', dir, '--allowances', '.skillspector-allowances.json']);
  }
});

test('claims 4 and 5: a scanner exit of 1 still goes to the gate, and no probe runs without eagle-eye', () => {
  const r = scan(['skills/alpha'], c => (c.kind === 'scan' ? { status: 1 } : {}));
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.calls.map(c => c.kind), ['scan', 'gate']);
});

test('claim 4: a red gate makes the result 1, and the skills after it are still scanned', () => {
  const r = scan([], c => (c.kind === 'gate' && c.argv.includes('skills/alpha') ? { status: 1 } : {}));
  assert.equal(r.code, 1);
  assert.deepEqual(scanned(r), ['skills/alpha', 'skills/eagle-eye', 'skills/zeta']);
  assert.match(r.out.split('\n').at(-1)!, /skills\/alpha/);
  assert.doesNotMatch(r.out.split('\n').at(-1)!, /skills\/eagle-eye/);
});

test('claim 4: a scan that broke is red, skips its gate and prints why', () => {
  const broken = [{ status: 2, stderr: 'boom' }, { status: null, signal: 'SIGKILL', stderr: 'boom' }, { status: null, error: Object.assign(new Error('boom'), { code: 'EACCES' }) }];
  for (const answer of broken) {
    const r = scan([], c => (c.kind === 'scan' && c.argv[1] === 'skills/alpha' ? answer : {}));
    assert.equal(r.code, 1);
    assert.deepEqual(r.calls.filter(c => c.kind === 'gate').map(c => flag(c.argv, '--label')), ['skills/eagle-eye', 'skills/zeta']);
    assert.match(r.out, /boom/);
  }
});

test('claim 4: a red probe, or a probe scan that broke, makes the result 1, and the skills after it are still scanned', () => {
  for (const [kind, status] of [['probe', 1], ['probe-scan', 2]] satisfies [string, number][]) {
    const r = scan([], c => (c.kind === kind ? { status } : {}));
    assert.equal(r.code, 1, kind);
    assert.equal(scanned(r).at(-1), 'skills/zeta', kind);
  }
});

test('claim 4: a scanner that is not found exits 1 at once and names athanor run scan', () => {
  const r = scan([], () => ({ status: null, error: Object.assign(new Error('spawnSync skillspector ENOENT'), { code: 'ENOENT' }) }));
  assert.equal(r.code, 1);
  assert.equal(r.calls.length, 1);
  assert.match(r.out, /athanor run scan/);
});

test("claim 5: eagle-eye's probe scans a copy with audit.mjs at lib/audit.mjs too", () => {
  const seen: string[] = [];
  const r = scan(['skills/eagle-eye'], c => {
    if (c.kind === 'probe-scan') {
      seen.push(readFileSync(join(c.options.cwd!, 'eagle-eye', 'lib', 'audit.mjs'), 'utf8'), readFileSync(join(c.options.cwd!, 'eagle-eye', 'audit.mjs'), 'utf8'));
    }
    return {};
  });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(seen, ['the audit', 'the audit']);
  const { argv } = r.calls.find(c => c.kind === 'probe-scan')!;
  const report = flag(argv, '--output');
  assert.deepEqual(argv, ['scan', 'eagle-eye', '--no-llm', '--use-shipped-baseline', '--format', 'json', '--output', report]);
  assert.deepEqual(r.calls.find(c => c.kind === 'probe')!.argv.slice(1), [report]);
});
