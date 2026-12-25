// The canary lint/check.mts lints before the tests (GRIM-554): each case the guard before it held, moved here unchanged,
// so a package bump or a config edit that stops a rule from seeing one fails the check. Never imported by a test, never run.
// Each case is a file of its own, as tests/a.test.mjs and again as tests/a.test.mts; the first of CAUGHT also under brigade/.

/** Each way to wait by the clock, as [what, family, code]: each must give one finding, of that family. */
export const CAUGHT = [
  ['a timer', 'timer', 'await new Promise(done => setTimeout(done, 300));'],
  ['a timer with a reason', 'timer', 'setTimeout(done, 300); // wall-clock: the time is the claim.'],
  ['a timer with a reason above', 'timer', '// wall-clock: proves absence.\nsetTimeout(done, 300);'],
  ['a timer over lines', 'timer', 'setTimeout(\n  done,\n  300,\n);'],
  ['a timer under another name', 'timer', 'const later = setTimeout;'],
  ['a timer off the global object', 'timer', 'const { later } = { later: globalThis.setTimeout };'],
  ['a timer in brackets', 'timer', "globalThis.window['setTimeout'](done, 300);"],
  ['a timer off another name for the global object', 'timer', 'const window = globalThis;'],
  ['a timer after a quote in a regular expression', 'timer', "const bare = text.replace(/'/g, ''); setTimeout(done, 300);"],
  ['a timer after a backtick in a regular expression', 'timer', 'const bare = /`/.test(text);\nsetTimeout(done, 300);\nconst other = /`/;'],
  ['a timer in a template', 'timer', 'const a = `${setTimeout(done, 300)}`;'],
  ['a timer where the clock is mocked for each test', 'timer', "beforeEach(() => mock.timers.enable({ apis: ['Date'] }));\nsetTimeout(done, 300);"],
  ["a socket's own timer", 'timer', 'socket.setTimeout(3000, () => socket.destroy());'],
  ['the timers module', 'timer', "import { default as t } from 'node:timers/promises';"],
  ['the timers module, asked for', 'timer', "const t = process.getBuiltinModule('timers');"],
  ['a signal with a time', 'timer', 'await fetch(url, { signal: AbortSignal.timeout(50) });'],
  ['a blocked thread', 'timer', 'Atomics.wait(cell, 0, 0, 300);'],
  ['a timer in a program', 'timer', "writeFileSync(file, 'setTimeout(() => {}, 10_000);');"],
  ['a sleep in a shell', 'timer', "spawn('sh', ['-c', 'sleep 5; true']);"],
  ['a stopwatch', 'stopwatch', 'const started = performance.now();'],
  ['another stopwatch', 'stopwatch', 'const started = process.hrtime.bigint();'],
  ['the clock under another name', 'stopwatch', 'const now = Date.now;'],
  ['a wait by the clock', 'limit', 'while (Date.now() < end) await turn();'],
  ['the difference in place', 'limit', 'assert.ok(Date.now() - started < 1000);'],
  ['with a reason', 'limit', 'assert.ok(Date.now() - started < 1000); // wall-clock: the parse itself is timed.'],
  ['the other way round', 'limit', 'assert.ok(1000 > Date.now() - started);'],
  ['a least time, which a test must wait out', 'limit', "assert.ok(Date.now() - started >= 4500, 'it waited');"],
  ['a least time of a kept name', 'limit', 'const took = Date.now() - started;\nassert.ok(took > 4500);'],
  ['over lines', 'limit', 'assert.ok(\n  Date.now() - started\n    < 1000,\n);'],
  ['a kept name', 'limit', 'const took = Date.now() - started;\nassert.ok(took < 15000);'],
  ['a rounded one', 'limit', 'const took = Math.round(Date.now() - started);\nassert.ok(took <= 500);'],
  ['a field', 'limit', 'done({ code, ms: Date.now() - started });\nassert.ok(ran.ms > 2000 && ran.ms < 3000);'],
  ['two kept reads', 'limit', 'const started = Date.now();\nconst end = Date.now();\nassert.ok(end - started < 500);'],
  ['another way to read the clock', 'limit', 'const started = +new Date();\nconst end = new Date().getTime();\nassert.ok(end - started < 500);'],
  ['a start kept in a field', 'limit', 'assert.ok(Date.now() - call.at < 1000);'],
  ["the mod's tests", 'limit', 'expect(Date.now() - begun).toBeLessThan(9000)'],
  ['a deadline', 'deadline', "await until(() => list.length === 1, 'one, and no more', 70);"],
  ['a long deadline', 'deadline', "await until(() => done, 'it', 60_000);"],
  ['a deadline over lines', 'deadline', "await until(\n  () => f(1, 2),\n  `turn ${i}`,\n  1_000,\n);"],
  ['a deadline after a pattern', 'deadline', "import { until } from './wait.mts';\nawait until(() => /a/.test(said), 'it', 2000);"],
  ['a deadline under another name', 'deadline', "import { until as wait } from './wait.mts';\nawait wait(() => done, 'it', 2000);"],
  ['a deadline in a wrapper', 'deadline', "import { until as wait } from './wait.mts';\nconst waitFor = (check, what, ms = 2000) => wait(check, what, ms);"],
  ['a short patience', 'deadline', "await ask(channel, 'ping', 1000);"],
  ["a short patience in a constant", 'deadline', "const SOON = 2 * 1000;\nawait within(promise, SOON, 'late');"],
  ['a short time limit', 'timeout', "test('it', { timeout: 5000 }, () => {});"],
  ['a short time limit in a constant', 'timeout', "const LIMIT = 5_000;\ntest('it', { timeout: LIMIT }, () => {});"],
  ['an untimed child', 'timeout', "spawnSync(process.execPath, ['-e', ''], { encoding: 'utf8' });"],
  ['an untimed command', 'timeout', "const git = (...args) => execFileSync('git', args, { stdio: 'ignore' });"],
  ['a moment that must come after the clock', 'limit', 'assert.ok(call.deadline - Date.now() < 1000);'],
  ['a copy of a helper', 'copy', 'const until = async check => { while (!check()) await turn(); };'],
  // Each family once more, for checks no case above shows (GRIM-554).
  ['a scheduler', 'timer', 'await scheduler.wait(50);'],
  ['a console timer (the pact)', 'stopwatch', "console.time('parse');"],
  ['a timer in a template program', 'timer', 'const child = `setTimeout(() => process.exit(1), 500);`;'],
];

/** What the guard lets by: each must give nothing. */
export const PASSED = [
  ['a mocked clock', "t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1 });\nt.mock.timers.tick(60_000);"],
  ["a made-up window's timers", 'const window = { setTimeout: (act, ms) => timers.push({ act, ms }) };\nwindow.setTimeout(act, 16);'],
  ['a count of calls', "const looks = t.mock.method(globalThis, 'setInterval').mock;\nDate.now.mock.mockImplementation(() => 5);"],
  ["a hook's own limit", "const entry = { hooks: [{ type: 'command', command: 'node', timeout: 10 }] };"],
  ['a program that stays', "spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);"],
  ['a shared wait', "await until(() => done, 'it');\nawait comes(promise, 'it');"],
  ['a long patience', "await ask(channel, 'ping', 90_000);\ntest('it', { timeout: 120_000 }, () => {});"],
  ['a number to say', "await ask(5, 'how many?');\nawait say(12, 'Hello.');"],
  ['two other numbers', 'const from = Date.now();\nassert.ok(list.end - list.start < 500);'],
  ['a date', 'assert.ok(Date.now() - Date.parse(when) < HOUR);'],
  ['a moment in the past', 'const left = { stateAt: Date.now() - HOUR };\nassert.ok(heartbeat >= stateAt);'],
  ['another number', 'assert.ok(count < 1000);'],
  ['a division', 'const half = (a + b) / 2, other = c / d;'],
  ['a timed child', "spawnSync(process.execPath, ['-e', ''], {\n  encoding: 'utf8',\n  timeout: 60_000,\n});"],
  ['text and comments', "const line = 'assert.ok(Date.now() - started < 1000)'; // setTimeout(done, 300)\n/* performance.now() */"],
  ['a pattern', 'assert.doesNotMatch(html, /setTimeout\\s*\\(/);'],
];

/** The files the rule-7 cases resolve against, in place of the repository's; the lint leaves out those that do not ship. */
export const FILES_THERE = ['brigade/one.mts', 'brigade/service/stand-in.mts', 'brigade/service/fake-agent.mts', 'brigade/register.tsx', 'brigade/panel/panel.js', 'skills/one/assets/template.html', 'skills/two/assets/template.html', 'skills/one/scripts/stt.py', 'skills/one/SKILL.md', 'skills/two/SKILL.md'];

/** The same through a cast, in TypeScript alone, as [what, family, code]. The pact's selectors alone see those of the console. */
export const CAST = [
  ['a short time limit under a cast', 'timeout', "test('it', { timeout: 5000 as number } as object, () => {});"],
  ['a stopwatch under a cast', 'stopwatch', "(console as any).time('x');"],
  ['a stopwatch taken out of a cast', 'stopwatch', 'const { time } = console as any;'],
  ["a wait on the scheduler's cast", 'timer', '(Atomics as any).wait(cell, 0, 0);'],
  ['the global object under a cast', 'timer', '(globalThis as any).setTimeout(done, 300);'],
  ["a stopwatch's name under a cast", 'stopwatch', "console['time' as string]('x');"],
  ["a type that takes a timer's name", 'timer', 'declare const setTimeout: (done: () => void, ms: number) => void;'],
  ["an imported type that takes a timer's name", 'timer', "import type { setInterval } from './fake.mts';"],
  ["a timer's name taken out of a type", 'timer', 'declare const { setTimeout }: { setTimeout: () => void };'],
  ["a timer's name given to a type by an import with an equals sign", 'timer', "import type setInterval = require('./fake.cts');"],
];

/** What a type names, in TypeScript alone: no timer runs. */
export const TYPED = [
  ["the type of a timer's handle", 'export let a: ReturnType<typeof setTimeout> | undefined;'],
];

/** Each read of shipped code, as [what, code, the file it reads]. */
export const READ = [
  ['a path in one piece', "readFileSync('brigade/register.tsx', 'utf8')", 'brigade/register.tsx'],
  ['a URL', "const text = readFileSync(new URL('../brigade/register.tsx', import.meta.url), 'utf8');", 'brigade/register.tsx'],
  ['folders apart', "readFileSync(join(root, 'skills', 'two', 'assets', 'template.html'))", 'skills/two/assets/template.html'],
  ['a constant', "const FILE = join(root, 'brigade', 'panel', 'panel.js');\nconst text = readFileSync(FILE, 'utf8');", 'brigade/panel/panel.js'],
  ['a helper of its own', "const read = name => readFileSync(new URL(`../brigade/panel/${name}`, import.meta.url), 'utf8');\nassert.match(read('panel.js'), /x/);", 'brigade/panel/panel.js'],
  ['a promise', "await readFile('../brigade/panel/panel.js')", 'brigade/panel/panel.js'],
  ['a loop over a list', "for (const file of ['brigade/register.tsx']) readFileSync(join(root, file), 'utf8');", 'brigade/register.tsx'],
  ["a list's callback", "['brigade/register.tsx'].map(file => readFileSync(join(root, file), 'utf8'));", 'brigade/register.tsx'],
  ['a list kept in a name', "const FILES = ['brigade/register.tsx'];\nFILES.forEach((file, n) => readFileSync(file));", 'brigade/register.tsx'],
  ['a let', "let file = 'brigade/register.tsx';\nreadFileSync(file);", 'brigade/register.tsx'],
  ['a let given its value later', "let file;\nfile = 'brigade/register.tsx';\nreadFileSync(file);", 'brigade/register.tsx'],
  ['a read kept in a name', "const load = readFileSync;\nload('brigade/register.tsx');", 'brigade/register.tsx'],
  ['a read below a pattern that holds a backtick', "const tick = /`/;\nreadFileSync('brigade/register.tsx');", 'brigade/register.tsx'],
  ['constants three deep', "const a = join(root, 'skills', 'two');\nconst b = join(a, 'assets');\nconst c = join(b, 'template.html');\nreadFileSync(c);", 'skills/two/assets/template.html'],
  ['a read under another name', "import { readFileSync as load } from 'node:fs';\nload('brigade/register.tsx');", 'brigade/register.tsx'],
  ['a stream', "createReadStream('brigade/register.tsx')", 'brigade/register.tsx'],
  ['a sentence of a prompt', "assert.match(readFileSync(join(root, 'skills', 'one', 'SKILL.md'), 'utf8'), /Ask the owner first\\./);", 'skills/one/SKILL.md'],
  ['a TypeScript module', "readFileSync('brigade/one.mts')", 'brigade/one.mts'],
  ['a Python file', "readFileSync('skills/one/scripts/stt.py')", 'skills/one/scripts/stt.py'],
  ['a reason beside it', "// wall-clock: allowed\nreadFileSync('brigade/register.tsx') // the owner said yes", 'brigade/register.tsx'],
];

/** Each read through a helper the test imports, as [what, code, helper's text, the file it reads]. */
export const READ_THROUGH = [
  ['a helper it imports', "import { read } from './h.mjs';\nread('brigade/register.tsx');", "export const read = file => readFileSync(join(root, file), 'utf8');", 'brigade/register.tsx'],
  ["a helper's own read", "import { SOURCE } from './h.mjs';\nassert.match(SOURCE, /x/);", "export const SOURCE = readFileSync('brigade/register.tsx', 'utf8');", 'brigade/register.tsx'],
];

/** What reads no shipped file. */
export const NOT_READ = [
  ['a file of its own', "readFileSync(join(work, 'a.ts'), 'utf8')"],
  ['a page in a folder it made', "const work = mkdtempSync(join(tmpdir(), 'x-'));\nconst out = join(work, 'panel.js');\nreadFileSync(out, 'utf8');"],
  ['a name given to another file later', "const file = 'a.json';\nreadFileSync(file);\nconst other = 'brigade/register.tsx';"],
  ['a script whose folder starts the path', "const script = 'brigade/register.tsx';\nreadFileSync(join(dirname(script), 'notes.md'));\nreadFileSync(join(script, '..', 'notes.md'));"],
  ["a SKILL.md of the test's own", "readFileSync(join(copy, 'SKILL.md'), 'utf8')"],
  ["the tests' stand-ins", "readFileSync('brigade/service/stand-in.mts');\nreadFileSync('brigade/service/fake-agent.mts');"],
  ['a document', "readFileSync('CONTRIBUTING.md', 'utf8')"],
  ['an import', "const m = await import('../brigade/register.tsx');"],
  ['a comment', "// readFileSync('brigade/register.tsx')"],
  ['text', `const line = "readFileSync('brigade/register.tsx')";`],
];

/**
 * Comments that try to set a rule, as [what, the families reported, code]. Each is refused. ESLint's leave the rule holding;
 * Oxlint's silence it, and the comment itself is what fails.
 */
export const DISABLED = [
  ["ESLint's comment for the next line", 'comment, timer', '// eslint-disable-next-line no-restricted-globals -- a comment lifts no rule\nsetInterval(() => {}, 10);'],
  ["ESLint's comment for a file", 'comment, timer', '/* eslint-disable */\nsetInterval(() => {}, 10);'],
  ["ESLint's comment that sets a rule", 'comment, timer', '/* eslint no-restricted-globals: "off" */\nsetInterval(() => {}, 10);'],
  ["ESLint's comment that names a global", 'comment, timer', '/* global setInterval */\nsetInterval(() => {}, 10);'],
  ["Oxlint's comment for the next line", 'comment', '// oxlint-disable-next-line -- a comment lifts no rule\nsetInterval(() => {}, 10);'],
  ["Oxlint's comment on the line", 'comment', 'setInterval(() => {}, 10); // oxlint-disable-line'],
  ["Oxlint's comment for a file", 'comment', '/* oxlint-disable */\nsetInterval(() => {}, 10);'],
  ["Oxlint's comment for each rule by name", 'comment', '/* oxlint-disable eslint-js/no-restricted-globals, hygiene/timer, hygiene/record */\nsetInterval(() => {}, 10);'],
  ["Oxlint's comment after a sign that trim keeps", 'comment', '/*\u0085oxlint-disable*/\nsetInterval(() => {}, 10);'],
  ["Oxlint's comment that hides nothing", 'comment', '/* oxlint-enable */\nconst a = 1;'],
];
