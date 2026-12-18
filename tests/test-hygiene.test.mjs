// Structural guard for test hygiene (GRIM-301, GRIM-468, GRIM-488, GRIM-491, PACT-214/228).
// No test may pass or fail by how busy the machine is. See CONTRIBUTING.md ("Wait for the event, not for a time").
//
// No comment lifts a rule, and there is no list of exceptions. The one file that may name a timer is
// brigade/service/wait.mjs, whose waits take no time from their caller; the test of the shared waits here holds what it exports.
//
// It reads every file the tests are made of: each test file, and each stand-in, fixture and fake beside them, in tests/
// and brigade/. In each:
//   1. No timer: `setTimeout` or `setInterval` by its bare name, off any object but a made-up `window` or `clock`, or by its
//      text in brackets; no `timers` module, `Atomics`, `scheduler` or `AbortSignal.timeout`; no `globalThis` handed on whole.
//      A program that a test writes as text has none either, but for the interval that does nothing and keeps it alive.
//   2. No stopwatch: `performance.now`, `hrtime`, `timeStamp`, or `Date.now` handed on uncalled.
//   3. No limit on elapsed time: no difference of two clock reads that must be under something, which a slow machine fails, or
//      over it, which the test must wait out; and no read of the clock compared with a moment, as a loop that waits by it does.
//   4. No deadline of its own: `until`, `untilEnded` and `comes` take no time, and `ask`, `say`, `within` and `raced` none
//      under HANG_MS's floor, LONG_MS.
//   5. No `timeout:` under LONG_MS, and no spawnSync, execFileSync or execSync without one.
//   6. No copy of `until`, `untilEnded`, `comes` or `shortTmp`.
//   7. No test reads a shipped code file or a prompt as text, but for the pairs in READS_SOURCE.
//
// What rules 1 to 6 do not see, as the scan reads text and runs nothing: a name put together at run time; a timer in a file outside
// tests/ and brigade/ that a test imports; a short time given to the product as a setting, such as `idleMs: 600`, that the test
// must then beat; a count of turns of the event loop that stands in for a wait; a wait in a language other than JavaScript; and
// a time passed in a name that is not a constant of the same file.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as waits from '../brigade/service/wait.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SELF = 'tests/test-hygiene.test.mjs';
const WAITS = 'brigade/service/wait.mjs';
/** The least a deadline may be: it ends a hang, and no slow machine meets it. */
const LONG_MS = 60_000;

/** In tests/ every script, and in brigade/ the test files and the plain modules: the product's own code there is TypeScript. */
const isOfTheTests = rel => rel !== SELF && rel !== WAITS && (/\.test\.(mjs|js|cjs|ts|tsx)$/.test(rel) || /^tests\/.*\.(mjs|js|cjs|ts|tsx)$/.test(rel) || /^brigade\/(.*\.(mjs|cjs)|test-kit\.ts)$/.test(rel));

function collectFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(full, out);
    else {
      const rel = relative(ROOT, full).replace(/\\/g, '/');
      if (isOfTheTests(rel)) out.push({ rel, full });
    }
  }
  return out;
}

/** The test files alone, without what stands beside them. */
const collectTestFiles = dir => collectFiles(dir).filter(({ rel }) => /\.test\.(mjs|ts|tsx)$/.test(rel));

/** Whether a `/` after this code starts a regular expression, and not a division. */
const startsRegex = before => {
  const code = before.trimEnd();
  if (code === '') return true;
  const word = /[\w$]+$/.exec(code)?.[0];
  if (word) return /^(return|typeof|case|in|of|delete|void|throw|new|else|do|await|yield)$/.test(word);
  return !/[)\]}'"`]$/.test(code);
};

/**
 * The code with its comments, strings, templates' text and regular expressions blanked, each character's place kept; and
 * each string and template's text, with where it starts.
 */
function parse(src) {
  let code = '';
  const texts = [];
  let i = 0;
  const blank = ch => (ch === '\n' ? '\n' : ' ');
  const skip = n => {
    for (let k = 0; k < n && i < src.length; k++) code += blank(src[i++]);
  };
  const quoted = quote => {
    const at = i;
    let text = '';
    code += src[i++];
    while (i < src.length && src[i] !== quote && src[i] !== '\n') {
      const n = src[i] === '\\' ? 2 : 1;
      text += src.slice(i, i + n);
      skip(n);
    }
    if (src[i] === quote) code += src[i++];
    texts.push({ text, at });
  };
  const template = () => {
    const at = i;
    let text = '';
    code += src[i++];
    while (i < src.length && src[i] !== '`') {
      if (src.startsWith('${', i)) {
        code += '${';
        i += 2;
        text += ' ';
        run(true);
      } else {
        const n = src[i] === '\\' ? 2 : 1;
        text += src.slice(i, i + n);
        skip(n);
      }
    }
    if (i < src.length) code += src[i++];
    texts.push({ text, at });
  };
  const regex = () => {
    let isInClass = false;
    skip(1);
    while (i < src.length && src[i] !== '\n' && (isInClass || src[i] !== '/')) {
      if (src[i] === '[') isInClass = true;
      if (src[i] === ']') isInClass = false;
      skip(src[i] === '\\' ? 2 : 1);
    }
    skip(1);
    // A value stands here, so that a `/` after it is read as a division. It is no bracket, as brackets are counted in pairs.
    code = `${code.slice(0, -1)}_`;
  };
  function run(isInTemplate) {
    let depth = 0;
    while (i < src.length) {
      const ch = src[i];
      if (src.startsWith('//', i)) while (i < src.length && src[i] !== '\n') skip(1);
      else if (src.startsWith('/*', i)) {
        const end = src.indexOf('*/', i + 2);
        skip((end < 0 ? src.length : end + 2) - i);
      } else if (ch === "'" || ch === '"') quoted(ch);
      else if (ch === '`') template();
      else if (ch === '/' && startsRegex(code)) regex();
      else {
        if (ch === '{') depth++;
        if (ch === '}' && depth-- === 0 && isInTemplate) {
          code += src[i++];
          return;
        }
        code += src[i++];
      }
    }
  }
  run(false);
  return { code, texts };
}

const NOW = String.raw`(?:\bDate\s*\.\s*now\s*\(\s*\)|\+\s*new\s+Date\s*\(\s*\)|\bnew\s+Date\s*\(\s*\)\s*\.\s*(?:getTime|valueOf)\s*\(\s*\))`;
const named = name => String.raw`(?<![\w$.])${name.replaceAll('$', String.raw`\$`)}(?![\w$.(])`;
const anyOf = names => `(?:${names.map(named).join('|')})`;
/** A name that keeps one clock read, such as `const started = Date.now();`. */
const READ_RE = new RegExp(String.raw`\b([A-Za-z_$][\w$]*)\s*=\s*${NOW}\s*[;,\n)]`, 'g');
/** An elapsed time: this moment less any name or field, or one of `reads` less another. Less a constant, such as `Date.now() - HOUR`, it is a moment. */
const elapsedOf = reads => String.raw`(?:${NOW}\s*-\s*(?![A-Z][A-Z\d_]*\b)[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*(?![\w$.(])${reads.length > 1 ? String.raw`|${anyOf(reads)}\s*-\s*${anyOf(reads)}` : ''})`;
/** A name or a field that keeps an elapsed time, such as `const took = Date.now() - begun` or `ms: Date.now() - started`. */
const keptRe = elapsed => new RegExp(String.raw`\b([A-Za-z_$][\w$]*)\s*[:=]\s*(?:Math\s*\.\s*\w+\s*\(\s*)?${elapsed}`, 'g');

const TIMER = '(?:setTimeout|setInterval)';
const CODE_RULES = [
  [new RegExp(String.raw`(?<![\w$.])${TIMER}\b(?!\s*:)`, 'g'), 'a timer'],
  [new RegExp(String.raw`(?<!(?<![\w$.])(?:window|clock)\s*\??)\.\s*${TIMER}\b`, 'g'), 'a timer'],
  // mock.method may have it, to count a timer's calls.
  [/(?<![\w$.])(?<!\bmock\s*\.\s*method\s*\(\s*)(?:globalThis|global)\b(?!\s*\??\.\s*[A-Za-z_$])(?!\s*:)/g, 'the global object handed on whole'],
  [/(?<![\w$.])(?:Atomics|scheduler)\b|\bAbortSignal\s*\.\s*timeout\b/g, 'a timer'],
  [/\bperformance\s*\.\s*now\b|\bhrtime\b|\.\s*timeStamp\b/g, 'a stopwatch'],
  [/\bDate\s*\.\s*now\b(?!\s*(?:\(|\.\s*mock\b))/g, 'the clock handed on uncalled'],
  [new RegExp(String.raw`${NOW}\s*(?:<(?!<)|>(?!>))|(?<![=<>])[<>]=?\s*${NOW}(?!\s*[-+])`, 'g'), 'a moment compared with the clock'],
  [/\b(?:async\s+)?function\s+(?:until|untilEnded|comes|shortTmp)\s*\(|\b(?:const|let|var)\s+(?:until|untilEnded|comes|shortTmp)\s*=/g, 'a copy of a shared helper'],
];

/** The number that an argument's text comes to, through a product or a constant of the file; undefined for any other. */
function numberOf(text, code) {
  const plain = /^[\d_]+(?:\s*\*\s*[\d_]+)*$/;
  let given = text.trim();
  if (/^[A-Za-z_$][\w$]*$/.test(given)) given = new RegExp(String.raw`\bconst\s+${given.replaceAll('$', String.raw`\$`)}\s*=\s*([\d_][\d_\s*]*)[;,\n]`).exec(code)?.[1].trim() ?? '';
  return plain.test(given) ? given.split('*').reduce((all, one) => all * Number(one.trim().replaceAll('_', '')), 1) : undefined;
}

/** Each call of one of `names`, as the offset of its name and its arguments' text. */
function callsOf(code, names) {
  const found = [];
  for (const { index, 0: call } of code.matchAll(new RegExp(String.raw`(?<![\w$.])(?<!function\s+)(?:${names.join('|')})\s*\(`, 'g'))) {
    const given = [''];
    let depth = 0;
    for (let i = index + call.length; i < code.length && (depth > 0 || code[i] !== ')'); i++) {
      if ('([{'.includes(code[i])) depth++;
      if (')]}'.includes(code[i])) depth--;
      if (code[i] === ',' && depth === 0) given.push('');
      else given[given.length - 1] += code[i];
    }
    if (given.at(-1).trim() === '') given.pop();
    found.push({ index, given });
  }
  return found;
}

function scan(rel, raw) {
  const { code, texts } = parse(raw);
  const lineAt = at => raw.slice(0, at).split('\n').length;
  const issues = new Map();
  const found = (at, what) => issues.set(`${lineAt(at)} ${what}`, `${rel}:${lineAt(at)} ${what} (${raw.split(/\r?\n/)[lineAt(at) - 1].trim().slice(0, 120)})`);

  for (const [rule, what] of CODE_RULES) for (const { index } of code.matchAll(rule)) found(index, what);

  const elapsed = elapsedOf([...new Set([...code.matchAll(READ_RE)].map(([, name]) => name))]);
  const kept = [...new Set([...code.matchAll(keptRe(elapsed))].map(([, name]) => name))];
  const time = `(?:${[elapsed, ...kept.map(name => String.raw`(?<![\w$])${name.replaceAll('$', String.raw`\$`)}(?![\w$(])`)].join('|')})`;
  const under = new RegExp(String.raw`${time}\s*\)*\s*(?:<(?!<)|>(?!>))|(?<![=<>])[<>]=?\s*${time}|\bexpect\s*\((?:[^;\n]*[^\w$])?${time}\s*\)*\s*\.\s*toBe(?:Less|Greater)Than(?:OrEqual)?\s*\(`, 'g');
  for (const { index } of code.matchAll(under)) found(index, 'a limit on elapsed time');

  // A wait by any name it was imported or kept under.
  const own = ['until', 'untilEnded', 'comes'];
  for (const [, , as] of code.matchAll(/\b(until|untilEnded|comes)\s+as\s+([\w$]+)/g)) own.push(as);
  for (const { index, given } of callsOf(code, own)) if (given.length > 2) found(index, 'a shared wait given a time');
  for (const { index, given } of callsOf(code, ['ask', 'say', 'within', 'raced'])) {
    if (given.slice(1).some(one => numberOf(one, code) < LONG_MS)) found(index, `an answer that must come in under ${LONG_MS} ms`);
  }

  for (const { index, 1: given } of code.matchAll(/(?<![\w$.])timeout\s*:\s*([^,}\n]+)/g)) {
    // A hook in a harness's settings is a command with a limit in seconds, which no test runs by.
    if (/\{[^{}]*\btype: 'command'[^{}]*(?:\$\{[^{}]*\}[^{}]*)*$/.test(raw.slice(raw.lastIndexOf('\n', index) + 1, index))) continue;
    if (numberOf(given, code) < LONG_MS) found(index, `a timeout under ${LONG_MS} ms`);
  }
  for (const { index, given } of callsOf(code, ['spawnSync', 'execFileSync', 'execSync'])) {
    if (!given.some(one => /(?<![\w$.])timeout\b/.test(one))) found(index, 'an untimed child that this program stands still for');
  }

  for (const { text, at } of texts) {
    if (/^(?:node:)?timers(?:\/promises)?$/.test(text)) found(at, 'the timers module');
    if (new RegExp(`^${TIMER}$`).test(text) && /[\w$)\]]\s*(?:\?\.\s*)?\[\s*$/.test(code.slice(0, at))) found(at, 'a timer');
    const program = text.replace(/\bsetInterval\(\(\) => \{\}, \d+\)/g, '');
    if (new RegExp(String.raw`\b${TIMER}\s*\([^]*?,\s*[\d_]+\s*\)`).test(program) || /\b(?:sleep|Start-Sleep|usleep)\s+(?:-\w+\s+)?[\d.]+|\btime\.sleep\(/.test(program)) found(at, 'a timer in a program written as text');
  }

  return [...issues.values()];
}

test('no file of the tests has a timer, a stopwatch or a deadline of its own, whatever is written beside it (GRIM-301, GRIM-491)', () => {
  const files = ['tests', 'brigade'].flatMap(dir => collectFiles(join(ROOT, dir))).sort((a, b) => a.rel.localeCompare(b.rel));
  for (const rel of ['tests/incantation-listen-fixture.mjs', 'brigade/service/fake-agent.mjs', 'brigade/set-roster.test.ts']) assert.ok(files.some(file => file.rel === rel), `${rel} is read`);

  const failures = files.flatMap(({ rel, full }) => scan(rel, readFileSync(full, 'utf8')));
  if (failures.length > 0) {
    assert.fail(
      `${failures.length} place(s) in the tests depend on how fast the machine is:\n  - ${failures.join('\n  - ')}\n\n` +
        `NEXT: wait for the event with until, untilEnded or comes from brigade/service/wait.mjs; check the order of events (hold the slow part back, ` +
        `and check that the answer comes first); or put the code on a mocked clock with mock.timers. No comment lifts this. ` +
        `If nothing else can show the claim, stop and bring the test to the owner.`,
    );
  }
});

test('the guard catches each way to wait by the clock, and lets the rest by (GRIM-488, GRIM-491)', () => {
  const caught = {
    'a timer': 'await new Promise(done => setTimeout(done, 300));',
    'a timer with a reason': 'setTimeout(done, 300); // wall-clock: the time is the claim.',
    'a timer with a reason above': '// wall-clock: proves absence.\nsetTimeout(done, 300);',
    'a timer over lines': 'setTimeout(\n  done,\n  300,\n);',
    'a timer under another name': 'const later = setTimeout;',
    'a timer off the global object': 'const { later } = { later: globalThis.setTimeout };',
    'a timer in brackets': "globalThis.window['setTimeout'](done, 300);",
    'a timer off another name for the global object': 'const window = globalThis;',
    'a timer after a quote in a regular expression': "const bare = text.replace(/'/g, ''); setTimeout(done, 300);",
    'a timer after a backtick in a regular expression': 'const bare = /`/.test(text);\nsetTimeout(done, 300);\nconst other = /`/;',
    'a timer in a template': 'const a = `${setTimeout(done, 300)}`;',
    'a timer where the clock is mocked for each test': "beforeEach(() => mock.timers.enable({ apis: ['Date'] }));\nsetTimeout(done, 300);",
    "a socket's own timer": 'socket.setTimeout(3000, () => socket.destroy());',
    'the timers module': "import { setTimeout as sleep } from 'node:timers/promises';".replace('setTimeout as sleep', 'default as t'),
    'the timers module, asked for': "const t = process.getBuiltinModule('timers');",
    'a signal with a time': 'await fetch(url, { signal: AbortSignal.timeout(50) });',
    'a blocked thread': 'Atomics.wait(cell, 0, 0, 300);',
    'a timer in a program': "writeFileSync(file, 'setTimeout(() => {}, 10_000);');",
    'a sleep in a shell': "spawn('sh', ['-c', 'sleep 5; true']);",
    'a stopwatch': 'const started = performance.now();',
    'another stopwatch': 'const started = process.hrtime.bigint();',
    'the clock under another name': 'const now = Date.now;',
    'a wait by the clock': 'while (Date.now() < end) await turn();',
    'the difference in place': 'assert.ok(Date.now() - started < 1000);',
    'with a reason': 'assert.ok(Date.now() - started < 1000); // wall-clock: the parse itself is timed.',
    'the other way round': 'assert.ok(1000 > Date.now() - started);',
    'a least time, which a test must wait out': "assert.ok(Date.now() - started >= 4500, 'it waited');",
    'a least time of a kept name': 'const took = Date.now() - started;\nassert.ok(took > 4500);',
    'over lines': 'assert.ok(\n  Date.now() - started\n    < 1000,\n);',
    'a kept name': 'const took = Date.now() - started;\nassert.ok(took < 15000);',
    'a rounded one': 'const took = Math.round(Date.now() - started);\nassert.ok(took <= 500);',
    'a field': 'done({ code, ms: Date.now() - started });\nassert.ok(ran.ms > 2000 && ran.ms < 3000);',
    'two kept reads': 'const started = Date.now();\nconst end = Date.now();\nassert.ok(end - started < 500);',
    'another way to read the clock': 'const started = +new Date();\nconst end = new Date().getTime();\nassert.ok(end - started < 500);',
    'a start kept in a field': 'assert.ok(Date.now() - call.at < 1000);',
    "the mod's tests": 'expect(Date.now() - begun).toBeLessThan(9000)',
    'a deadline': "await until(() => list.length === 1, 'one, and no more', 70);",
    'a long deadline': "await until(() => done, 'it', 60_000);",
    'a deadline over lines': "await until(\n  () => f(1, 2),\n  `turn ${i}`,\n  1_000,\n);",
    'a deadline after a pattern': "import { until } from './wait.mjs';\nawait until(() => /a/.test(said), 'it', 2000);",
    'a deadline under another name': "import { until as wait } from './wait.mjs';\nawait wait(() => done, 'it', 2000);",
    'a deadline in a wrapper': "import { until as wait } from './wait.mjs';\nconst waitFor = (check, what, ms = 2000) => wait(check, what, ms);",
    'a short patience': "await ask(channel, 'ping', 1000);",
    "a short patience in a constant": "const SOON = 2 * 1000;\nawait within(promise, SOON, 'late');",
    'a short time limit': "test('it', { timeout: 5000 }, () => {});",
    'a short time limit in a constant': "const LIMIT = 5_000;\ntest('it', { timeout: LIMIT }, () => {});",
    'an untimed child': "spawnSync(process.execPath, ['-e', ''], { encoding: 'utf8' });",
    'an untimed command': "const git = (...args) => execFileSync('git', args, { stdio: 'ignore' });",
    'a moment that must come after the clock': 'assert.ok(call.deadline - Date.now() < 1000);',
    'a copy of a helper': 'const until = async check => { while (!check()) await turn(); };',
  };
  for (const [what, code] of Object.entries(caught)) assert.equal(scan('a.test.mjs', code).length, 1, `${what}: ${scan('a.test.mjs', code).join('; ') || 'nothing found'}`);

  const passed = {
    'a mocked clock': "t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1 });\nt.mock.timers.tick(60_000);",
    "a made-up window's timers": 'const window = { setTimeout: (act, ms) => timers.push({ act, ms }) };\nwindow.setTimeout(act, 16);',
    'a count of calls': "const looks = t.mock.method(globalThis, 'setInterval').mock;\nDate.now.mock.mockImplementation(() => 5);",
    "a hook's own limit": "const entry = { hooks: [{ type: 'command', command: 'node', timeout: 10 }] };",
    'a program that stays': "spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);",
    'a shared wait': "await until(() => done, 'it');\nawait comes(promise, 'it');",
    'a long patience': "await ask(channel, 'ping', 90_000);\ntest('it', { timeout: 120_000 }, () => {});",
    'a number to say': "await ask(5, 'how many?');\nawait say(12, 'Hello.');",
    'two other numbers': 'const from = Date.now();\nassert.ok(list.end - list.start < 500);',
    'a date': 'assert.ok(Date.now() - Date.parse(when) < HOUR);',
    'a moment in the past': 'const left = { stateAt: Date.now() - HOUR };\nassert.ok(heartbeat >= stateAt);',
    'another number': 'assert.ok(count < 1000);',
    'a division': 'const half = (a + b) / 2, other = c / d;',
    'a timed child': "spawnSync(process.execPath, ['-e', ''], {\n  encoding: 'utf8',\n  timeout: 60_000,\n});",
    'text and comments': "const line = 'assert.ok(Date.now() - started < 1000)'; // setTimeout(done, 300)\n/* performance.now() */",
    'a pattern': 'assert.doesNotMatch(html, /setTimeout\\s*\\(/);',
  };
  for (const [what, code] of Object.entries(passed)) assert.deepEqual(scan('a.test.mjs', code), [], what);
});

test('the guard reads each file to its end: no quote, pattern or template above hides a timer (GRIM-491, GRIM-492)', () => {
  for (const { rel, full } of ['tests', 'brigade'].flatMap(dir => collectFiles(join(ROOT, dir)))) {
    const text = `${readFileSync(full, 'utf8')}\nsetTimeout(done, 300);`;
    assert.deepEqual(scan(rel, text).filter(found => found.startsWith(`${rel}:${text.split('\n').length} `)).length, 1, rel);
  }
});

test('the shared waits take no time from their caller, and nothing else there can wait (GRIM-491)', async () => {
  assert.deepEqual(Object.keys(waits).sort(), ['HANG_MS', 'comes', 'cutShort', 'endLeft', 'hurry', 'isRunning', 'onMockedClock', 'passing', 'shortTmp', 'stayOpen', 'until', 'untilEnded']);
  assert.ok(waits.HANG_MS >= LONG_MS);
  await assert.rejects(waits.until(() => true, 'it', 70), /takes no time of its own/);
  await assert.rejects(waits.comes(Promise.resolve(), 'it', 70), /takes no time of its own/);
  assert.throws(() => waits.onMockedClock(5), /needs mock\.timers\.enable/);
  await assert.rejects(waits.passing({}, Promise.resolve(), 'it'), /needs mock\.timers\.enable/);
});

// --- rule 7: a test runs the code, it does not read it (GRIM-492) ---
//
// The scan finds a read, through `readFile`, `readFileSync`, `createReadStream` or a helper around one, in the file or in
// the tests/ helpers it imports, whose path names a shipped code file or a prompt: in its own text, or in a constant, a loop or a list's
// callback that leads to it. It does not see a path that came from a list of a folder, as a function's
// argument or from a function, a path in a `${...}`, a read through `openSync`, a computed name or a copy of the file, a
// function turned into text with `String`, a helper whose read stands far below its start, a read by another program, a search over a page built from our source, nor a match on prompt text that a
// module exports. A pair names a test file and the file it reads, not what it checks there: a new check of a phrase, in a
// test file already on the list for that file, gets by. CONTRIBUTING.md's rule holds for those all the same.

const TEXT_ALONE = 'only the text shows the rule';
const TWO_COPIES = 'two copies of one thing agree';
const NAMES = 'a name it uses exists there';
const RUN = 'it loads the code and runs it, or runs a copy of it';
const DOCUMENT = 'the document is the input: its commands, its example or its markers are read out and checked';
const PAGE = "a check of a finished page's style, kept by the owner's choice on GRIM-492";
/**
 * Each test file that may read shipped code, with the files it reads and why. The owner said yes to these on 2026-12-14
 * (GRIM-492). A new pair needs the owner's yes to it by name first.
 */
const READS_SOURCE = {
  'brigade/service/panel.test.mjs': { 'brigade/register.tsx': TWO_COPIES },
  'brigade/voice/browser.test.mjs': { 'brigade/voice/page-mic.js': RUN },
  'brigade/voice/popover-fit.test.mjs': { 'brigade/voice/wisp-settings.js': RUN },
  'brigade/voice/qr.test.mjs': { 'brigade/voice/qr.js': RUN },
  'brigade/voice/wizard.test.mjs': {
    'brigade/panel/draw.js': RUN,
    'brigade/voice/wizard.js': RUN,
    'skills/incantation/scripts/runtime/pins.mjs': RUN,
    'skills/incantation/scripts/wizard.mjs': RUN,
  },
  'tests/agent-check-guard.test.mjs': { 'scripts/agent-check-guard.mjs': NAMES },
  // The script names two web hosts and no third, over https: a run shows only the hosts that one path calls.
  'tests/audit.test.mjs': { 'skills/eagle-eye/audit.mjs': TEXT_ALONE },
  'tests/brigade-panel.test.mjs': { 'brigade/panel/panel.css': PAGE },
  'tests/brigade-reminder.test.mjs': { 'skills/head-chef/SKILL.md': NAMES },
  'tests/brigade-roster-rules.test.mjs': { 'skills/head-chef/references/roster.md': DOCUMENT },
  'tests/brigade-test-kit.test.mjs': { 'brigade/test-kit.ts': TEXT_ALONE },
  'tests/check-format.test.mjs': { 'skills/eagle-eye/render.mjs': RUN },
  'tests/contract-interview.test.mjs': { 'scripts/practice.mjs': TWO_COPIES, 'skills/contract/references/template.md': DOCUMENT },
  'tests/contract-page.test.mjs': {
    'skills/contract/assets/template.html': TEXT_ALONE,
    'skills/contract/assets/vellum.behaviours.js': TWO_COPIES,
    'skills/contract/assets/vellum.bundle.css': TWO_COPIES,
  },
  'tests/contract-render.test.mjs': { 'skills/contract/references/hiring.md': DOCUMENT },
  'tests/contract-schedules.test.mjs': { 'skills/head-chef/references/CONTRACT.md': DOCUMENT },
  'tests/groundtrack-render.test.mjs': {
    'skills/groundtrack/assets/template.html': TEXT_ALONE,
    'skills/groundtrack/assets/vellum.behaviours.js': TWO_COPIES,
    'skills/groundtrack/assets/vellum.bundle.css': TWO_COPIES,
    'skills/groundtrack/scripts/groundtrack.js': TEXT_ALONE,
  },
  'tests/head-chef-evals.test.mjs': {
    'skills/head-chef/SKILL.md': TWO_COPIES,
    'skills/head-chef/references/cleanup.md': DOCUMENT,
    'skills/head-chef/references/desktop.md': DOCUMENT,
    'skills/head-chef/references/posting.md': DOCUMENT,
    'skills/head-chef/references/roster.md': DOCUMENT,
    'skills/head-chef/references/starting.md': DOCUMENT,
  },
  'tests/incantation-page.test.mjs': { 'brigade/voice/qr.js': RUN },
  'tests/incantation-skill.test.mjs': {
    'skills/incantation/SKILL.md': DOCUMENT,
    // GRIM-429 S6.2a, the spec the owner approved on 2026-12-11: a test holds BACKCHANNELS and this paragraph to the same words;
    // GRIM-510 S5, the spec approved on 2026-12-18: and the progress beat to KNOBS.progressMs.
    'skills/incantation/references/tuning.md': TWO_COPIES,
    'skills/incantation/references/apps.md': NAMES,
    'skills/incantation/references/codex.md': TWO_COPIES,
  },
  'tests/practice.test.mjs': { 'scripts/practice.mjs': RUN },
  'tests/refusal-next.test.mjs': { 'brigade/register.tsx': TEXT_ALONE, 'brigade/warning.tsx': TEXT_ALONE },
  'tests/registry.test.mjs': { 'skills/groundtrack/scripts/groundtrack.js': RUN },
  'tests/render.test.mjs': {
    'skills/eagle-eye/SKILL.md': NAMES,
    'skills/eagle-eye/assets/vellum.behaviours.js': TWO_COPIES,
    'skills/eagle-eye/assets/vellum.bundle.css': TWO_COPIES,
  },
  'tests/skillspector-scan.test.mjs': { 'skills/eagle-eye/audit.mjs': RUN },
};

/** What a model reads as its prompt: a skill's SKILL.md, its contract and its references, and an agent's instructions. Not a README, a changelog or docs/. */
const PROMPT_FILE = /^skills\/[^/]+\/(?:(?:SKILL|CONTRACT)\.md$|references?\/.*(?<!changelog)\.md$)|(?:^|\/)(?:AGENTS|CLAUDE)\.md$/;
const CODE_FILE = /\.(?:ts|tsx|mjs|cjs|js|css|html|py|ps1|sh)$/;
const SEEN_FILE = new RegExp(`${CODE_FILE.source}|\\.md$`);
const NOT_SHIPPED = /^(?:tests|video)\/|(?:^|\/)node_modules\/|\.test\.|(?:^|\/)(?:fake-[^/]*|stand-in\.mjs)$/;

/** Every shipped code file and prompt, by its path in the repository. */
function shippedCode(dir = ROOT, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    const rel = relative(ROOT, full).replace(/\\/g, '/');
    if (entry.isDirectory()) shippedCode(full, out);
    else if ((CODE_FILE.test(rel) || PROMPT_FILE.test(rel)) && !NOT_SHIPPED.test(rel)) out.push(rel);
  }
  return out;
}

/** The end of the bracket that opens at `from`. */
function closeOf(code, from) {
  let depth = 0;
  for (let i = from; i < code.length; i++) {
    if ('([{'.includes(code[i])) depth++;
    if (')]}'.includes(code[i]) && --depth === 0) return i;
  }
  return code.length;
}

/** The start of the bracket that `to` closes. */
function openOf(code, to) {
  let depth = 0;
  for (let i = to; i >= 0; i--) {
    if (')]}'.includes(code[i])) depth++;
    if ('([{'.includes(code[i]) && --depth === 0) return i;
  }
  return 0;
}

/** Each name a file gives a value, with where it is given and the text of that value: a `const` or a `let`, a loop over a list, a list's callback. */
function valuesIn(code) {
  const values = [];
  const give = (pattern, at, span) => {
    for (const [name] of pattern.matchAll(/[A-Za-z_$][\w$]*/g)) values.push({ name, at, span });
  };
  for (const found of code.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*|[[{][^=;]*?[\]}])\s*(?:=(?![=>])|\bof\b)\s*/g)) {
    const from = found.index + found[0].length;
    let to = from;
    for (; to < code.length && !';\n)'.includes(code[to]); to++) if ('([{'.includes(code[to])) to = closeOf(code, to);
    give(found[1], found.index, [from, to]);
  }
  for (const found of code.matchAll(/(?<=[;{}\n]\s*)([A-Za-z_$][\w$]*)\s*=(?![=>])\s*/g)) {
    const from = found.index + found[0].length;
    let to = from;
    for (; to < code.length && !';\n)'.includes(code[to]); to++) if ('([{'.includes(code[to])) to = closeOf(code, to);
    give(found[1], found.index, [from, to]);
  }
  for (const found of code.matchAll(/([\]\w$])\s*\.(?:map|flatMap|forEach|filter|some|every|find)\(\s*(?:async\s*)?(?:([A-Za-z_$][\w$]*)|\(([^()]*)\))\s*=>/g)) {
    const from = found[1] === ']' ? openOf(code, found.index) : found.index - code.slice(0, found.index).match(/[\w$]*$/)[0].length;
    give(found[2] ?? found[3], found.index, [from, found.index + 1]);
  }
  return values;
}

const NO_PATH = /\b(?:require|import|run|spawn\w*)\s*\(|^(?:async\s*)?(?:\([^()]*\)|[\w$]+)\s*=>|^[\w$]+\([^]*=>/;
const OWN_FOLDER = /\b(?:mkdtemp|mkdtempSync|shortTmp|tmpdir)\b/;

/** The test helpers that a test file imports, as text. */
function helpersOf(rel, raw) {
  const from = [...raw.matchAll(/^(?:import|export)\b[^;]*?\bfrom\s+'(\.[^']+)'/gm)].map(([, path]) => posix.join(posix.dirname(rel), path));
  return from.filter(path => path.startsWith('tests/') && existsSync(join(ROOT, path))).map(path => readFileSync(join(ROOT, path), 'utf8')).join('\n');
}

/** The shipped files that a test file's text reads, in order of their names. `beside` is the text of the helpers it imports. */
function sourceReads(rel, raw, shipped, beside = '') {
  const given = `${beside.replace(/\r\n/g, '\n')}\n`;
  const text = given + raw.replace(/\r\n/g, '\n');
  const code = parse(text).code;
  const plain = name => name.replaceAll('$', '\\$');
  const reads = ['readFile', 'readFileSync', 'createReadStream', ...[...code.matchAll(/\b(?:readFile|readFileSync|createReadStream)\s*(?:as|:)\s*([A-Za-z_$][\w$]*)/g)].map(([, name]) => plain(name)), ...[...code.matchAll(/\b([A-Za-z_$][\w$]*)\s*=\s*(?:[\w$]+\.)?(?:readFile|readFileSync|createReadStream)\s*[;,\n]/g)].map(([, name]) => plain(name))];
  // A helper around a read is a read: `const read = path => readFileSync(join(root, path), 'utf8')`.
  const helpers = [...code.matchAll(new RegExp(String.raw`\b(?:const|let|function)\s+([A-Za-z_$][\w$]*)\s*(?:=\s*(?:async\s*)?(?:\([^()\n]*\)|[\w$]+)\s*=>|\([^()\n]*\)\s*\{)[^\n]*(?:\n[^\n}]*)?\b(?:${reads.join('|')})\s*\(`, 'g'))].map(([, name]) => plain(name));
  const values = valuesIn(code);
  // The value a name has at a place is the last one given before it.
  const valueOf = (name, at) => values.filter(one => one.name === name && one.at < at).sort((a, b) => b.at - a.at)[0];
  const namesIn = ([from, to], seen = new Set()) => [
    ...[...text.slice(from, to).matchAll(/(['"`])([^'"`\n]*)\1/g)].filter(found => "'\"`".includes(code[from + found.index])).map(([, , name]) => name),
    ...[...code.slice(from, to).matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*/g)].flatMap(({ 0: name, index }) => {
      const value = valueOf(name, from + index);
      // A function is no path, nor is what a module, a run or a call given a function gives.
      if (value === undefined || seen.has(value) || NO_PATH.test(code.slice(...value.span))) return [];
      // A path in a folder the test made names no shipped file.
      if (OWN_FOLDER.test(code.slice(...value.span))) return [null];
      const names = namesIn(value.span, new Set([...seen, value]));
      // A path that only starts at a file, such as `join(dirname(script), 'a.css')`, reads another one.
      const isStart = /\bdirname\(\s*$/.test(code.slice(0, from + index)) || /^\s*,\s*'\.\.'/.test(text.slice(from + index + name.length));
      return isStart ? names.filter(one => one === null || !SEEN_FILE.test(one)) : names;
    }),
  ];
  const found = new Set();
  for (const call of code.matchAll(new RegExp(`(?<![\\w$])(?:${[...reads, ...helpers].join('|')})\\s*\\(`, 'g'))) {
    const open = call.index + call[0].length - 1;
    // What a function handed to the call says is no part of the path.
    const end = closeOf(code, open);
    const arrow = code.slice(open, end).search(/(?:\([^()]*\)|[\w$]+)\s*=>/);
    const names = namesIn([open + 1, arrow < 0 ? end : open + arrow]);
    if (names.includes(null)) continue;
    for (const name of names.filter(one => SEEN_FILE.test(one))) {
      // The folders named beside the file tell which of two files with one name it is.
      const folders = names.flatMap(one => one.split('/')).filter(part => /^[\w-]+$/.test(part) && part !== 'utf8');
      const tail = name.replace(/^(?:\.{0,2}\/)+/, '');
      const same = shipped.filter(file => file === tail || file.endsWith(`/${tail}`));
      const named = file => folders.filter(part => file.split('/').includes(part)).length;
      const best = Math.max(0, ...same.map(named));
      const near = same.filter(file => file === `${rel.slice(0, rel.lastIndexOf('/'))}/${tail}`);
      const read = best > 0 ? same.filter(one => named(one) === best) : near.length > 0 ? near : same;
      // Each skill has a SKILL.md: where the folders name no one of them, it is a copy the test made or a list of them all.
      if (read.length > 1 && tail.endsWith('.md')) continue;
      for (const file of read) found.add(file);
    }
  }
  return [...found].sort();
}

test('no test reads shipped code or a prompt as text, but for the pairs the owner named (GRIM-492)', () => {
  const shipped = shippedCode();
  const files = [...collectTestFiles(join(ROOT, 'tests')), ...collectTestFiles(join(ROOT, 'brigade'))];
  const found = new Map(files.map(({ rel, full }) => [rel, sourceReads(rel, readFileSync(full, 'utf8'), shipped, helpersOf(rel, readFileSync(full, 'utf8')))]));
  const isNamed = (rel, file) => Object.hasOwn(READS_SOURCE[rel] ?? {}, file);
  const fresh = [...found].flatMap(([rel, read]) => read.filter(file => !isNamed(rel, file)).map(file => `${rel} reads ${file}`));
  const stale = Object.entries(READS_SOURCE).flatMap(([rel, reads]) => Object.keys(reads).filter(file => !found.get(rel)?.includes(file)).map(file => `${rel}: ${file}`));
  // Both at once, so neither hides the other.
  const problems = [
    fresh.length > 0 && `A test reads our own code, or a prompt, as text:\n  - ${fresh.join('\n  - ')}\n\nNEXT: Run the code and check what comes of it; where the engine's kit can't reach it, move the choice into a function that takes the calls as arguments (CONTRIBUTING.md, "Test what the code does"). If only the text can show the rule, ask the owner for a yes to this pair by name before you add it to READS_SOURCE.`,
    stale.length > 0 && `READS_SOURCE names a pair that no test reads now:\n  - ${stale.join('\n  - ')}\n\nNEXT: Take the pair out of READS_SOURCE.`,
  ].filter(Boolean);
  assert.equal(problems.length, 0, problems.join('\n\n'));
});

test('the guard finds a read of shipped code however its path is written, and lets a made-up file and a name in text by (GRIM-492)', () => {
  const shipped = ['brigade/register.tsx', 'brigade/panel/panel.js', 'skills/one/assets/template.html', 'skills/two/assets/template.html', 'skills/one/scripts/stt.py', 'skills/one/SKILL.md', 'skills/two/SKILL.md'];
  const caught = {
    'a path in one piece': ["readFileSync('brigade/register.tsx', 'utf8')", 'brigade/register.tsx'],
    'a URL': ["const text = readFileSync(new URL('../brigade/register.tsx', import.meta.url), 'utf8');", 'brigade/register.tsx'],
    'folders apart': ["readFileSync(join(root, 'skills', 'two', 'assets', 'template.html'))", 'skills/two/assets/template.html'],
    'a constant': ["const FILE = join(root, 'brigade', 'panel', 'panel.js');\nconst text = readFileSync(FILE, 'utf8');", 'brigade/panel/panel.js'],
    'a helper of its own': ["const read = name => readFileSync(new URL(`../brigade/panel/${name}`, import.meta.url), 'utf8');\nassert.match(read('panel.js'), /x/);", 'brigade/panel/panel.js'],
    'a promise': ["await readFile('../brigade/panel/panel.js')", 'brigade/panel/panel.js'],
    'a loop over a list': ["for (const file of ['brigade/register.tsx']) readFileSync(join(root, file), 'utf8');", 'brigade/register.tsx'],
    "a list's callback": ["['brigade/register.tsx'].map(file => readFileSync(join(root, file), 'utf8'));", 'brigade/register.tsx'],
    'a list kept in a name': ["const FILES = ['brigade/register.tsx'];\nFILES.forEach((file, n) => readFileSync(file));", 'brigade/register.tsx'],
    'a let': ["let file = 'brigade/register.tsx';\nreadFileSync(file);", 'brigade/register.tsx'],
    'a let given its value later': ["let file;\nfile = 'brigade/register.tsx';\nreadFileSync(file);", 'brigade/register.tsx'],
    'a read kept in a name': ["const load = readFileSync;\nload('brigade/register.tsx');", 'brigade/register.tsx'],
    'a read below a pattern that holds a backtick': ["const tick = /`/;\nreadFileSync('brigade/register.tsx');", 'brigade/register.tsx'],
    'constants three deep': ["const a = join(root, 'skills', 'two');\nconst b = join(a, 'assets');\nconst c = join(b, 'template.html');\nreadFileSync(c);", 'skills/two/assets/template.html'],
    'a read under another name': ["import { readFileSync as load } from 'node:fs';\nload('brigade/register.tsx');", 'brigade/register.tsx'],
    'a stream': ["createReadStream('brigade/register.tsx')", 'brigade/register.tsx'],
    'a sentence of a prompt': ["assert.match(readFileSync(join(root, 'skills', 'one', 'SKILL.md'), 'utf8'), /Ask the owner first\\./);", 'skills/one/SKILL.md'],
    'a Python file': ["readFileSync('skills/one/scripts/stt.py')", 'skills/one/scripts/stt.py'],
    'a reason beside it': ["// wall-clock: allowed\nreadFileSync('brigade/register.tsx') // the owner said yes", 'brigade/register.tsx'],
  };
  for (const [what, [code, file]] of Object.entries(caught)) assert.deepEqual(sourceReads('tests/a.test.mjs', code, shipped), [file], what);
  assert.deepEqual(sourceReads('tests/a.test.mjs', "read('brigade/register.tsx');", shipped, "export const read = file => readFileSync(join(root, file), 'utf8');"), ['brigade/register.tsx'], 'a helper it imports');
  assert.deepEqual(sourceReads('tests/a.test.mjs', 'assert.match(SOURCE, /x/);', shipped, "export const SOURCE = readFileSync('brigade/register.tsx', 'utf8');"), ['brigade/register.tsx'], "a helper's own read");
  const passed = {
    'a file of its own': "readFileSync(join(work, 'a.ts'), 'utf8')",
    'a page in a folder it made': "const work = mkdtempSync(join(tmpdir(), 'x-'));\nconst out = join(work, 'panel.js');\nreadFileSync(out, 'utf8');",
    'a name given to another file later': "const file = 'a.json';\nreadFileSync(file);\nconst other = 'brigade/register.tsx';",
    'a script whose folder starts the path': "const script = 'brigade/register.tsx';\nreadFileSync(join(dirname(script), 'notes.md'));\nreadFileSync(join(script, '..', 'notes.md'));",
    "a SKILL.md of the test's own": "readFileSync(join(copy, 'SKILL.md'), 'utf8')",
    'a document': "readFileSync('CONTRIBUTING.md', 'utf8')",
    'an import': "const m = await import('../brigade/register.tsx');",
    'a comment': "// readFileSync('brigade/register.tsx')",
    'text': `const line = "readFileSync('brigade/register.tsx')";`,
  };
  for (const [what, code] of Object.entries(passed)) assert.deepEqual(sourceReads('tests/a.test.mjs', code, shipped), [], what);
});

test('the guard sees to the end of each test file: a quote or a pattern above hides no read (GRIM-492)', () => {
  const shipped = shippedCode();
  const PLANTED = 'brigade/quick.ts';
  for (const { rel, full } of [...collectTestFiles(join(ROOT, 'tests')), ...collectTestFiles(join(ROOT, 'brigade'))]) {
    const text = `${readFileSync(full, 'utf8')}\nreadFileSync('${PLANTED}');\n`;
    assert.ok(sourceReads(rel, text, shipped).includes(PLANTED), rel);
  }
});
