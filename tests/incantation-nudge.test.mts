// Tests of nudge.mjs: the spoken permission nudge, one line, only while a listener's status file is
// fresh and at most once every 20 s; and the progress line, passed on from stdin. The listener itself is never started: the test hands the script its `speak`,
// or runs it beside a stand-in `listen.mjs`.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HANG_MS } from '../brigade/service/wait.mts';
import { EVERY_MS, FRESH_MS, LINE, MARKER, nudge } from '../skills/incantation/scripts/nudge.mjs';
import { observeDir, runDir, ensureState, statusPath } from '../skills/incantation/scripts/lib.mjs';

const SCRIPT = fileURLToPath(new URL('../skills/incantation/scripts/nudge.mjs', import.meta.url));

function home(t: TestContext) {
  const h = mkdtempSync(join(tmpdir(), 'incantation-nudge-'));
  t.after(() => rmSync(h, { recursive: true, force: true }));
  ensureState(h);
  return h;
}
const fresh = (h: any, ago = 0) => {
  writeFileSync(statusPath(h), 'listening\n');
  const at = new Date(Date.now() - ago);
  utimesSync(statusPath(h), at, at);
};
const sayFile = (h: any, hex: string) => join(observeDir(h), `say-${hex}.txt`);

test('with a fresh status file a nudge writes its fixed line to a say file and speaks it once', t => {
  const h = home(t);
  fresh(h);
  const heard: any = [];
  assert.equal(nudge(h, (hex: string) => heard.push(hex)), 'spoke');
  assert.equal(heard.length, 1);
  assert.match(heard[0], /^[0-9a-f]{8}$/);
  assert.equal(readFileSync(sayFile(h, heard[0]), 'utf8'), 'I need your OK on screen.');
  assert.equal(LINE, 'I need your OK on screen.');
});

// Holds incantation C132.
test('GRIM-602: drop deletes the say files it is given, and nothing that is not 8 hex digits', t => {
  const h = home(t);
  for (const hex of ['0123abcd', 'deadbeef', '89abcdef']) writeFileSync(sayFile(h, hex), 'A held line.');
  mkdirSync(sayFile(h, 'aaaaaaaa')); // cannot be deleted as a file: the names after it still go
  execFileSync(process.execPath, [SCRIPT, 'drop', 'aaaaaaaa', 'ffffffff', '0123abcd', 'x/../say-deadbeef', '89abcdef'], { env: { ...process.env, HOME: h, USERPROFILE: h }, stdio: 'ignore', timeout: HANG_MS });
  assert.deepEqual(['0123abcd', 'deadbeef', '89abcdef'].map(hex => existsSync(sayFile(h, hex))), [false, true, false]);
  assert.equal(existsSync(sayFile(h, 'aaaaaaaa')), true, 'a folder is left');
});

test('no listener, no nudge: a missing status file and one older than 10 s speak nothing and write nothing', t => {
  const h = home(t);
  const heard: any = [];
  assert.equal(nudge(h, (hex: string) => heard.push(hex)), 'no-listener');
  fresh(h, FRESH_MS + 1_000);
  assert.equal(nudge(h, (hex: string) => heard.push(hex)), 'no-listener');
  assert.deepEqual(heard, []);
  assert.equal(existsSync(join(runDir(h), MARKER)), false);
  assert.deepEqual(readdirSync(observeDir(h)), [], 'no say file');
});

// Holds incantation C21.
test('a nudge speaks at most once every 20 s; the second within the window is silent, one after it speaks', t => {
  const h = home(t);
  fresh(h);
  const heard = [];
  const now = Date.now();
  assert.equal(nudge(h, (hex: string) => heard.push(hex), now), 'spoke');
  assert.equal(nudge(h, (hex: string) => heard.push(hex), now + 5_000), 'too-soon');
  assert.equal(heard.length, 1);
  // The marker is older than the window: the status file is touched again, as the listener would.
  const old = new Date(now - EVERY_MS - 1_000);
  utimesSync(join(runDir(h), MARKER), old, old);
  fresh(h);
  assert.equal(nudge(h, (hex: string) => heard.push(hex), now), 'spoke');
  assert.equal(heard.length, 2);
});

test('progress hands the JSON it reads to the listener as it came and prints the answer; more than 1,000 bytes, anything else and a listener that fails are a dropped line', t => {
  // The script beside a stand-in for listen.mjs, which keeps what it is given.
  const scripts = realpathSync(home(t));
  for (const f of ['nudge.mjs', 'lib.mjs']) copyFileSync(fileURLToPath(new URL(`../skills/incantation/scripts/${f}`, import.meta.url)), join(scripts, f));
  writeFileSync(
    join(scripts, 'listen.mjs'),
    `import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
export const readChannel = home => home;
export const sendProgress = async (home, given) => {
  writeFileSync(join(home, 'given.json'), JSON.stringify(given));
  if (given.text === 'break') throw new Error('made up');
  return 'speaking';
};
`,
  );
  const line = { text: "I'm reading the issue.", plain: "I'm still working on it." };
  const long = (more: number) => JSON.stringify({ text: 'x', plain: 'y'.repeat(1000 - 23 + more) });
  assert.equal(long(0).length, 1000);
  for (const [args, input, given, answer] of [
    [['progress'], JSON.stringify(line), line, 'speaking\n'],
    [['progress'], JSON.stringify({ ...line, command: 'cat /x' }), line, 'speaking\n'],
    [['progress'], long(0), JSON.parse(long(0)), 'speaking\n'],
    [['progress'], long(1), undefined, 'progress-dropped\n'],
    [['progress'], 'not json', undefined, 'progress-dropped\n'],
    [['progress'], '', undefined, 'progress-dropped\n'],
    [['progress'], JSON.stringify({ text: 'break', plain: 'p' }), { text: 'break', plain: 'p' }, 'progress-dropped\n'],
    [['progress', 'extra'], JSON.stringify(line), undefined, ''],
    [['hello'], JSON.stringify(line), undefined, ''],
  ] satisfies [string[], string, unknown, string][]) {
    const h = home(t);
    fresh(h);
    const out = execFileSync(process.execPath, [join(scripts, 'nudge.mjs'), ...args], { env: { ...process.env, HOME: h, USERPROFILE: h }, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], timeout: 90_000 });
    assert.equal(out, answer, `${args} < ${input.slice(0, 30)}`);
    assert.deepEqual(existsSync(join(h, 'given.json')) ? JSON.parse(readFileSync(join(h, 'given.json'), 'utf8')) : undefined, given);
    assert.equal(existsSync(join(runDir(h), MARKER)), false, "the nudge's own limit is not touched");
  }
});

test('run from the command line with no listener it exits 0 and touches nothing, whatever it is given', t => {
  const h = home(t);
  const env = { ...process.env, HOME: h, USERPROFILE: h };
  for (const args of [[], ['progress'], ['hello'], ['progress', 'extra']]) {
    execFileSync(process.execPath, [SCRIPT, ...args], { env, stdio: 'ignore', timeout: HANG_MS });
  }
  assert.deepEqual([readdirSync(runDir(h)), readdirSync(observeDir(h))], [[], []]);
});
