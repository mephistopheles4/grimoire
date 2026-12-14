#!/usr/bin/env node
// Counts the programs the tests start, and times what one start of scripts/check.mjs costs (GRIM-493).
//
//   node scripts/record-starts.mjs [test file ...]    every start, under the recorder (with no file: every test of tests/)
//   node scripts/record-starts.mjs --plain [file ...] the same run with no recorder, for its times
//   node scripts/record-starts.mjs --split            one test of the check, split into its parts
//
// Run it in the container: athanor run -- taskset -c 0-7 node scripts/record-starts.mjs
//
// The recorder is loaded into each Node process, and writes a line for each program that process starts. It does not see what
// another program starts (git, Python, Chrome), nor a Node child of such a program with its own environment, nor the test
// runner's own start of each test file. It adds to each child's environment, so a test that compares a whole environment fails
// under it, and it slows each start a little: read passes and times off --plain. Both print what the container's own counters say: processor time, the most tasks
// (processes and threads) alive at once, and the starts the limit refused. Linux only.
import childProcess, { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LOG = process.env.GRIMOIRE_STARTS;

function record() {
  const file = process.env.GRIMOIRE_STARTS_FILE ?? relative(ROOT, process.argv[1] ?? '').replace(/\\/g, '/');
  const isTest = /\.test\.mjs$/.test(file);
  const mine = env => ({
    NODE_OPTIONS: env.NODE_OPTIONS?.includes('record-starts.mjs') ? env.NODE_OPTIONS : [env.NODE_OPTIONS, process.env.NODE_OPTIONS].filter(Boolean).join(' '),
    GRIMOIRE_STARTS: LOG,
    ...(isTest ? { GRIMOIRE_STARTS_FILE: file } : {}),
  });
  const write = (program, args) => {
    const isNode = /^node(\.exe)?$/.test(basename(String(program)));
    const script = isNode ? args.find(one => !one.startsWith('-') && /\.[cm]?[jt]sx?$/.test(one)) : undefined;
    try {
      appendFileSync(LOG, `${JSON.stringify({ file, program: basename(String(program)), script: script && basename(script) })}\n`);
    } catch {
      // A test took the folder away; its own result matters more.
    }
  };
  const real = childProcess.ChildProcess.prototype.spawn;
  childProcess.ChildProcess.prototype.spawn = function (options) {
    write(options.file, (options.args ?? []).slice(1));
    const env = Object.fromEntries((options.envPairs ?? []).map(pair => [pair.slice(0, pair.indexOf('=', 1)), pair.slice(pair.indexOf('=', 1) + 1)]));
    return real.call(this, { ...options, envPairs: Object.entries({ ...env, ...mine(env) }).map(([name, value]) => `${name}=${value}`) });
  };
  for (const name of ['spawnSync', 'execFileSync', 'execSync']) {
    const sync = childProcess[name];
    childProcess[name] = (...given) => {
      write(name === 'execSync' ? 'sh' : given[0], Array.isArray(given[1]) ? given[1] : []);
      const at = given.findIndex((one, i) => i > 0 && one !== null && typeof one === 'object' && !Array.isArray(one));
      const options = at < 0 ? {} : given[at];
      const env = options.env ?? process.env;
      const all = { ...options, env: { ...env, ...mine(env) } };
      if (at < 0) given.push(all);
      else given[at] = all;
      return sync(...given);
    };
  }
  syncBuiltinESMExports();
}

const cgroup = name => {
  try {
    return readFileSync(`/sys/fs/cgroup/${name}`, 'utf8').trim();
  } catch {
    return 'unknown';
  }
};
const cpuMs = () => Number(/usage_usec (\d+)/.exec(cgroup('cpu.stat'))?.[1]) / 1000;

async function runTests(files, isPlain) {
  const folder = mkdtempSync(join(tmpdir(), 'starts-'));
  const log = join(folder, 'starts.jsonl');
  const cpu = cpuMs();
  const started = performance.now();
  const env = { ...process.env, GRIMOIRE_IN_TEST: '1', ...(isPlain ? {} : { GRIMOIRE_STARTS: log, NODE_OPTIONS: `--import=${import.meta.url}` }) };
  const child = spawn(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--test', '--test-reporter=tap', '--test-timeout=300000', '--test-concurrency=4', ...files], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'inherit'] });
  let tap = '';
  child.stdout.setEncoding('utf8').on('data', text => (tap += text));
  // How many processes are alive, seen every 20 ms. A shorter peak can be missed. A thread is not counted.
  let most = 0;
  const look = setInterval(() => (most = Math.max(most, readdirSync('/proc').filter(name => /^\d+$/.test(name)).length)), 20);
  const code = await new Promise(resolve => child.on('close', resolve));
  clearInterval(look);
  const took = performance.now() - started;
  const spent = cpuMs() - cpu;
  const summed = [...tap.matchAll(/^(?:not )?ok \d+ - .*\n {2}---\n {2}duration_ms: ([\d.]+)/gm)].reduce((all, [, ms]) => all + Number(ms), 0);
  const of = name => /\d+/.exec(new RegExp(`^# ${name} \\d+`, 'm').exec(tap)?.[0] ?? '')?.[0];
  for (const [line] of tap.matchAll(/^ *not ok .*/gm)) console.log(line);
  console.log(`exit ${code}; tests ${of('tests')}, pass ${of('pass')}, fail ${of('fail')}, cancelled ${of('cancelled')}, skipped ${of('skipped')}`);
  console.log(`clock ${Math.round(took)} ms; summed tests ${Math.round(summed)} ms; processor ${Math.round(spent)} ms`);
  console.log(`most processes alive ${most}; most tasks alive ${cgroup('pids.peak')}; limit refused ${cgroup('pids.events')}`);
  if (existsSync(log)) {
    const lines = readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
    const table = (title, key, from) => {
      console.log(`\n${title}`);
      for (const [name, these] of [...Map.groupBy(from, key)].sort((a, b) => b[1].length - a[1].length)) console.log(`${String(these.length).padStart(6)}  ${name}`);
    };
    console.log(`\n${lines.length} programs started by the tests`);
    table('BY PROGRAM', line => (line.script ? `${line.program} ${line.script}` : line.program), lines);
    table('BY TEST FILE', line => line.file, lines);
    const checks = lines.filter(line => line.script === 'check.mjs');
    table(`STARTS OF check.mjs: ${checks.length}`, line => line.file, checks);
  }
  rmSync(folder, { recursive: true, force: true });
  process.exitCode = code ?? 1;
}

async function split() {
  const { tree, checkIn } = await import('../tests/check-fixture.mjs');
  const median = (times, act) => {
    const took = Array.from({ length: times }, () => {
      const from = performance.now();
      act();
      return performance.now() - from;
    }).sort((a, b) => a - b);
    return `${took[times >> 1].toFixed(1)} ms (${took[0].toFixed(1)} to ${took.at(-1).toFixed(1)})`;
  };
  const env = { ...process.env, GRIMOIRE_IN_TEST: '1' };
  let dir;
  console.log(`copy the tree            ${median(15, () => (dir = tree()))}`);
  console.log(`start Node with nothing  ${median(15, () => spawnSync(process.execPath, ['-e', '0'], { env }))}`);
  console.log(`start git                ${median(15, () => spawnSync('git', ['--version'], { env }))}`);
  console.log(`the whole check.mjs      ${median(15, () => spawnSync(process.execPath, [checkIn(dir)], { cwd: dir, env }))}`);
  const rules = await import('./lib/baselines.mjs').catch(() => null);
  if (rules) console.log(`rule 7 called directly   ${median(15, () => rules.baselineProblems(dir))}`);
}

if (LOG) record();
else if (process.argv[2] === '--split') await split();
else {
  const given = process.argv.slice(2).filter(one => one !== '--plain');
  await runTests(given.length ? given : readdirSync(join(ROOT, 'tests')).filter(name => name.endsWith('.test.mjs')).sort().map(name => `tests/${name}`), process.argv.includes('--plain'));
}
