// Brigade turns on Antigravity's Remote Control (GRIM-449), against a stand-in for `agy`.
// The service's own side of it is in ./acp.test.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { antigravityRemote } from './antigravity-remote.ts';

const LIMIT = { timeout: 120_000 };
const PROGRAM = ['stand-in-agy'];
const ran = (stdout, exitCode = 0) => ({ exitCode, stdout, stderr: 'someone@example.com', isStdoutTruncated: false });
const OFF = ran('Daemon status: not registered\nInstance name: desk\n');
const ON = ran('Daemon status: running\nSigned in as someone@example.com\n');

/** A stand-in for `agy`: what it was asked, and what the log was told. `answers` has one for each command, by its second word. */
function agy(answers, options = {}) {
  const calls = [];
  const noted = [];
  const turnOn = antigravityRemote({
    folder: tmpdir(),
    command: PROGRAM,
    env: () => ({ SEEN: 'yes' }),
    noted: line => noted.push(line),
    runs: async (argv, init) => {
      calls.push({ argv, init });
      const answer = answers[argv[2]];
      return typeof answer === 'function' ? answer() : answer;
    },
    ...options,
  });
  return { turnOn, calls, noted, asked: () => calls.map(({ argv }) => argv.slice(1).join(' ')) };
}
const WHAT = 'antigravity remote control';

test('GRIM-449: with Remote Control off, it asks for the status, then starts it until logout', LIMIT, async () => {
  const { turnOn, asked, calls, noted } = agy({ status: OFF, start: ran('') });
  assert.equal(await turnOn(), true);
  assert.deepEqual(asked(), ['remote-control status', 'remote-control start --session']);
  assert.deepEqual(calls.map(({ argv, init }) => [argv[0], init.cwd, init.timeoutMs]), [['stand-in-agy', tmpdir(), 10_000], ['stand-in-agy', tmpdir(), 15_000]]);
  assert.deepEqual(noted, [{ what: WHAT, end: 'started' }]);
});

test('GRIM-449: with it already on, it does not start it', LIMIT, async () => {
  const { turnOn, asked, noted } = agy({ status: ON });
  assert.equal(await turnOn(), true);
  assert.deepEqual(asked(), ['remote-control status']);
  assert.deepEqual(noted, [{ what: WHAT, end: 'already on' }]);
});

test('GRIM-449: calls made together share one check, and a later one asks again', LIMIT, async () => {
  let release;
  const held = new Promise(resolve => (release = resolve));
  const { turnOn, asked } = agy({ status: () => held });
  let settled = 0;
  const both = [turnOn(), turnOn()].map(call => call.finally(() => settled++));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, 0, 'each waits for the check');
  release(ON);
  assert.deepEqual(await Promise.all(both), [true, true]);
  assert.deepEqual(asked(), ['remote-control status']);
  await turnOn();
  assert.equal(asked().length, 2);
});

test('GRIM-449: a command that fails, runs too long or throws is noted in fixed words alone, and nothing is thrown', LIMIT, async () => {
  const thrown = async () => {
    throw new Error('someone@example.com');
  };
  for (const [answers, end] of [
    [{ status: ran('someone@example.com', 1) }, 'status failed'],
    [{ status: undefined }, 'status failed'],
    [{ status: thrown }, 'status failed'],
    [{ status: OFF, start: ran('someone@example.com', 1) }, 'start failed'],
    [{ status: OFF, start: undefined }, 'start failed'],
    [{ status: OFF, start: thrown }, 'start failed'],
  ]) {
    const { turnOn, noted } = agy(answers);
    assert.equal(await turnOn(), false);
    assert.deepEqual(noted, [{ what: WHAT, end }]);
  }
});

test('GRIM-449: with no `agy` to find, it runs nothing and notes that', LIMIT, async t => {
  const path = process.env.PATH;
  t.after(() => (process.env.PATH = path));
  process.env.PATH = '';
  const { turnOn, calls, noted } = agy({}, { command: undefined });
  assert.equal(await turnOn(), false);
  assert.deepEqual(calls, []);
  assert.deepEqual(noted, [{ what: WHAT, end: 'no program' }]);
});

test('GRIM-449: its commands get what the service gives them, and no update check', LIMIT, async () => {
  const { turnOn, calls } = agy({ status: OFF, start: ran('') });
  await turnOn();
  assert.equal(calls.length, 2);
  for (const { init } of calls) assert.deepEqual(init.env, { SEEN: 'yes', AGY_CLI_DISABLE_AUTO_UPDATE: 'true' });
});
