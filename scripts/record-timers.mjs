#!/usr/bin/env node
// Records every timer that runs on the real clock while the tests run, and says which tests wait (GRIM-491).
//
//   node scripts/record-timers.mjs [test file ...]     (with no file: every test of tests/ and brigade/)
//
// Run it in the container: athanor run -- node scripts/record-timers.mjs
//
// The scan in tests/test-hygiene.test.mjs reads text, so it finds only the shapes it knows. This one is loaded before each
// test file, and before each Node process that a test starts, and asks Node itself: async_hooks tells of each Timeout that
// Node makes, whoever asks for it (setTimeout, setInterval, timers/promises, AbortSignal.timeout, a socket's timeout, the
// timeout of an async child). A mocked clock makes none. Atomics.wait and the sync child calls are wrapped, as they make none.
//
// A timer that fired is time spent waiting. One that was cleared is a limit that something had to beat.
// It does not see: a timer in a page, in Python or in another program; a Node child started by such a program with its own
// environment; or a loop that reads the clock. For those, the report sets each test's time on the clock beside the processor
// time that it and its ended children took.
import { createHook } from 'node:async_hooks';
import childProcess, { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread } from 'node:worker_threads';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LOG = process.env.GRIMOIRE_TIMERS;

const now = () => performance.timeOrigin + performance.now();
/** The processor time of this process and of its children that ended, in ms; Linux counts it in ticks of 10 ms. */
const processorTime = () => {
  try {
    const of = readFileSync('/proc/self/stat', 'utf8').split(') ').at(-1).split(' ');
    return of.slice(11, 15).reduce((all, one) => all + Number(one) * 10, 0);
  } catch {
    const { user, system } = process.cpuUsage();
    return (user + system) / 1000;
  }
};

async function record() {
  const { getTestContext, beforeEach, afterEach } = await import('node:test');
  const isTestFile = isMainThread && process.env.NODE_TEST_CONTEXT === 'child-v8' && /\.test\.(mjs|ts)$/.test(process.argv[1] ?? '') && !process.env.GRIMOIRE_TIMERS_FILE;
  const file = process.env.GRIMOIRE_TIMERS_FILE ?? relative(ROOT, process.argv[1] ?? '').replace(/\\/g, '/');
  const testName = () => process.env.GRIMOIRE_TIMERS_TEST ?? getTestContext()?.fullName ?? '';
  const write = line => {
    try {
      appendFileSync(LOG, `${JSON.stringify({ file, pid: process.pid, ...line })}\n`);
    } catch {
      // The test took the folder or the right to write away; the tests' own result matters more.
    }
  };

  /** Where the code that asked for it is, and the part of Node between, if any. */
  const askedBy = () => {
    const kept = Error.stackTraceLimit;
    Error.stackTraceLimit = 40;
    const frames = new Error().stack.split('\n').slice(1).map(line => line.trim().replace(/^at /, '')).filter(line => !line.includes('record-timers.mjs'));
    Error.stackTraceLimit = kept;
    const isNodes = line => /\(?node:/.test(line);
    const own = frames.filter(line => !/node:(internal\/(timers|async_hooks)|timers)\b/.test(line));
    const site = own.find(line => !isNodes(line) && /:\d+:\d+\)?$/.test(line));
    const path = site && /\(?((?:file:\/\/)?[^()\s]+?):(\d+):\d+\)?$/.exec(site);
    return {
      site: path ? `${relative(ROOT, path[1].startsWith('file:') ? fileURLToPath(path[1]) : path[1]).replace(/\\/g, '/')}:${path[2]}` : '(node)',
      via: own[0] && isNodes(own[0]) ? /node:[\w/]+/.exec(own[0])[0] : undefined,
    };
  };

  const open = new Map();
  createHook({
    init(id, type, _, timer) {
      if (type !== 'Timeout') return;
      open.set(id, { fires: 0 });
      write({ id, at: now(), ms: timer._idleTimeout, every: timer._repeat !== null && timer._repeat !== undefined, test: testName(), ...askedBy() });
    },
    before(id) {
      const timer = open.get(id);
      if (timer) write({ id, fired: now(), n: ++timer.fires });
    },
    destroy(id) {
      if (open.get(id)?.fires === 0) write({ id, cleared: now() });
      open.delete(id);
    },
  }).enable();

  // What waits with the thread stopped makes no Timeout.
  let held = 0;
  const holding = (ms, kind, act) => {
    const id = `${kind}${++held}`;
    write({ id, at: now(), ms, test: testName(), ...askedBy(), via: kind });
    const result = act();
    return { result, end: how => write({ id, [how]: now(), n: 1 }) };
  };
  const { wait } = Atomics;
  Atomics.wait = (cells, at, value, ms) => {
    const { result, end } = holding(ms, 'Atomics.wait', () => wait(cells, at, value, ms));
    end(result === 'timed-out' ? 'fired' : 'cleared');
    return result;
  };

  // A child gets this recorder too, also where the test gives it an environment of its own.
  const mine = env => ({
    NODE_OPTIONS: env.NODE_OPTIONS?.includes('record-timers.mjs') ? env.NODE_OPTIONS : [env.NODE_OPTIONS, process.env.NODE_OPTIONS].filter(Boolean).join(' '),
    GRIMOIRE_TIMERS: LOG,
    GRIMOIRE_TIMERS_FILE: file,
    GRIMOIRE_TIMERS_TEST: testName(),
  });
  const { spawn } = childProcess.ChildProcess.prototype;
  childProcess.ChildProcess.prototype.spawn = function (options) {
    const env = Object.fromEntries((options.envPairs ?? []).map(pair => [pair.slice(0, pair.indexOf('=', 1)), pair.slice(pair.indexOf('=', 1) + 1)]));
    return spawn.call(this, { ...options, envPairs: Object.entries({ ...env, ...mine(env) }).map(([name, value]) => `${name}=${value}`) });
  };
  for (const name of ['spawnSync', 'execFileSync', 'execSync']) {
    const real = childProcess[name];
    childProcess[name] = (...given) => {
      const at = given.findIndex((one, i) => i > 0 && one !== null && typeof one === 'object' && !Array.isArray(one));
      const options = at < 0 ? {} : given[at];
      const env = options.env ?? process.env;
      const all = { ...options, env: { ...env, ...mine(env) } };
      if (at < 0) given.push(all);
      else given[at] = all;
      if (!options.timeout) return real(...given);
      let threw;
      const { result, end } = holding(options.timeout, name, () => {
        try {
          return real(...given);
        } catch (error) {
          threw = error;
        }
      });
      end((threw ?? result?.error)?.code === 'ETIMEDOUT' ? 'fired' : 'cleared');
      if (threw) throw threw;
      return result;
    };
  }
  syncBuiltinESMExports();

  if (!isTestFile) return;
  const started = { at: now(), cpu: processorTime() };
  const begun = new Map();
  beforeEach(t => void begun.set(t.fullName, { at: now(), cpu: processorTime() }));
  afterEach(t => {
    const from = begun.get(t.fullName);
    if (from) write({ ran: t.fullName, at: from.at, end: now(), cpu: processorTime() - from.cpu });
  });
  process.on('exit', () => write({ whole: true, at: started.at, end: now(), cpu: processorTime() }));
}

/** How much of the time from `at` to `end` one of these waits covers, in ms. */
const covered = (waits, { at, end }) => {
  let sum = 0;
  let upTo = at;
  for (const one of [...waits].sort((a, b) => a.at - b.at)) {
    const from = Math.max(one.at, upTo);
    const to = Math.min(one.end, end);
    if (to > from) sum += to - from;
    upTo = Math.max(upTo, to);
  }
  return sum;
};

function report(log, took) {
  const lines = readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  const timers = new Map();
  for (const line of lines.filter(line => line.id !== undefined)) {
    const key = `${line.pid} ${line.id} ${line.file}`;
    if (line.ms !== undefined || line.site) timers.set(key, { ...line, fires: 0, waits: [] });
    const timer = timers.get(key);
    if (line.fired) {
      timer.waits.push({ at: timer.waits.at(-1)?.end ?? timer.at, end: line.fired });
      timer.fires++;
    }
    if (line.cleared) timer.isCleared = true;
  }
  const all = [...timers.values()];
  const ms = number => `${Math.round(number)}`.padStart(7);
  const out = [];
  const isTests = site => /^tests\/|\.test\.|^brigade\/.*\.mjs:|test-kit/.test(site);
  out.push(`TOTAL ${Math.round(took)} ms on the clock; ${all.length} real timers: ${all.filter(one => one.fires).length} fired, ${all.filter(one => !one.fires && one.isCleared).length} cleared, ${all.filter(one => !one.fires && !one.isCleared).length} still set at the end`);

  const sites = Map.groupBy(all, one => `${one.site}${one.via ? ` via ${one.via}` : ''}`);
  for (const [title, holds] of [['FIRED', one => one.fires > 0], ['CLEARED', one => !one.fires && one.isCleared], ['STILL SET', one => !one.fires && !one.isCleared]]) {
    out.push('', `${title}: ms asked, times, ms waited, asked at`);
    const rows = [];
    for (const [site, at] of sites) {
      const these = at.filter(holds);
      if (!these.length) continue;
      const asked = these.map(one => one.ms ?? 0);
      rows.push({ site, range: [Math.min(...asked), Math.max(...asked)], times: title === 'FIRED' ? these.reduce((n, one) => n + one.fires, 0) : these.length, waited: these.flatMap(one => one.waits).reduce((n, one) => n + one.end - one.at, 0), files: new Set(these.map(one => one.file)).size });
    }
    rows.sort((a, b) => (title === 'FIRED' ? b.waited - a.waited : a.range[0] - b.range[0]));
    for (const { site, range, times, waited, files } of rows) out.push(`${isTests(site) ? 'T' : 'P'} ${[...new Set(range.map(Math.round))].join('-').padStart(13)} ${ms(times)} ${ms(waited)}  ${site}${files > 1 ? ` (${files} test files)` : ''}`);
  }

  out.push('', 'FILES: ms on the clock, ms of processor, ms a fired timer covers');
  for (const whole of lines.filter(line => line.whole).sort((a, b) => b.end - b.at - (a.end - a.at))) {
    out.push(`${ms(whole.end - whole.at)} ${ms(whole.cpu)} ${ms(covered(all.filter(one => one.file === whole.file).flatMap(one => one.waits), whole))}  ${whole.file}`);
  }

  const ran = lines.filter(line => line.ran).map(one => {
    const waits = all.filter(timer => timer.file === one.file && timer.test === one.ran).flatMap(timer => timer.waits);
    return { ...one, took: one.end - one.at, sum: waits.reduce((n, wait) => n + wait.end - wait.at, 0), covers: covered(waits, one) };
  }).sort((a, b) => b.took - a.took);
  const show = one => `${ms(one.took)} ${ms(one.cpu)} ${ms(one.sum)} ${ms(one.covers)}  ${one.file}: ${one.ran}`;
  // A timer left set holds its file open after the last test, where no test's own limit sees it.
  out.push('', 'FILES THAT STAY AFTER THEIR LAST TEST (500 ms or more)');
  for (const { file, end } of lines.filter(line => line.whole)) {
    const last = Math.max(...ran.filter(one => one.file === file).map(one => one.end));
    if (end - last >= 500) out.push(`${ms(end - last)}  ${file}`);
  }
  out.push('', 'TESTS THAT LAST ABOUT AS LONG AS THEIR TIMERS (half or more of 50 ms or more): ms on the clock, processor, sum of fired timers, covered');
  out.push(...ran.filter(one => one.took >= 50 && one.covers >= one.took / 2).map(show));
  out.push('', 'LONG TESTS WITH LITTLE PROCESSOR TIME AND NO TIMER TO SAY WHY (200 ms or more, under half of it processor or timer)');
  out.push(...ran.filter(one => one.took >= 200 && one.cpu + one.covers < one.took / 2).map(show));
  return out.join('\n');
}

if (LOG) await record();
else {
  const given = process.argv.slice(2);
  const files = given.length ? given : ['tests', 'brigade/service', 'brigade/voice'].flatMap(dir => readdirSync(join(ROOT, dir)).filter(name => name.endsWith('.test.mjs')).map(name => `${dir}/${name}`));
  const folder = mkdtempSync(join(tmpdir(), 'timers-'));
  const log = join(folder, 'timers.jsonl');
  const started = performance.now();
  const { status } = spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--test', '--test-timeout=300000', '--test-concurrency=4', ...files], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, GRIMOIRE_IN_TEST: '1', GRIMOIRE_TIMERS: log, NODE_OPTIONS: `--import=${new URL(import.meta.url).href}` },
  });
  console.log(`\n${existsSync(log) ? report(log, performance.now() - started) : 'no real timer, and no test file that wrote its time'}`);
  rmSync(folder, { recursive: true, force: true });
  process.exitCode = status ?? 1;
}
