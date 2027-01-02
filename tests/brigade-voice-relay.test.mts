// Tests of the Incantation relay's pure rules, brigade/voice-relay.ts: what passes, how a delivery is
// labelled and joined, which shell command counts as the listener's start, and what the relay does with
// heard speech. The turn-level cases (binding, the mid-turn ride, the retries, the nudge) run in
// brigade/voice-relay.test.ts under `claude plugin test .`.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  heardOf,
  homeOf,
  joinPending,
  listenScript,
  MAX_TRIES,
  nudgeScript,
  registerRelay,
  relayStart,
  relayText,
  relayTurnStart,
  resetRelay,
  RETRY_MS,
  runsStart,
  statusFile,
  worthATurn,
} from '../brigade/voice-relay.ts';
import { until } from '../brigade/service/wait.mts';

/** The engine as the relay takes it. */
type Engine = Parameters<typeof relayTurnStart>[0];

const SHARED = JSON.parse(readFileSync(new URL('./voice-room-messages.json', import.meta.url), 'utf8'));

test('a heard turn is relayed under the label, timing dropped, plays kept', () => {
  const out = 'Heard (after reply): "go ahead"\ntiming: wait 2500 stt 300\nplays 1\n';
  assert.equal(worthATurn(out), true);
  assert.equal(relayText(out), '[voice] Heard (after reply): "go ahead" · plays 1');
  assert.equal(relayText('timing: wait 1\n'), '');
  assert.equal(relayText(''), '');
});

test('what is worth a turn: heard text and the notices the session acts on, never waiting or ended', () => {
  for (const out of [
    'Heard: "x"\n',
    'interrupted\nHeard: "wait"\n',
    'stt-dropped\n',
    'say-failed\n',
    'dropped\n',
    'mic-muted\n',
    'mic-unmuted\n',
    'ready\n',
    'mic-fallback "USB Mic"\nready\n',
    'progress-due\n',
    'stopped\n',
    'listener error device\n',
    'listener error relay\n',
    'listener error busy\n',
  ]) {
    assert.equal(worthATurn(out), true, out);
  }
  for (const out of ['', 'listener error ended\n', 'listener error waiting\n', 'idle\n', 'hello\n']) {
    assert.equal(worthATurn(out), false, JSON.stringify(out));
  }
});

test('turns that pile up go as one message, in order, joined by | then:', () => {
  assert.equal(joinPending(['[voice] Heard: "a" · plays 0']), '[voice] Heard: "a" · plays 0');
  assert.equal(joinPending(['[voice] Heard: "a" · plays 0', '[voice] Heard: "b" · plays 0']), '[voice] Heard: "a" · plays 0 | then: Heard: "b" · plays 0');
  assert.equal(joinPending(['[voice] a', '[voice] b', '[voice] c']), '[voice] a | then: b | then: c');
});

// Holds incantation C116.
test('claim 14: the room\'s notices stay with the turn, and background stands under its own line, never as the person\'s words', () => {
  const { inRoom, left, background, answers, notHere } = SHARED.roomChat.lines;
  const out = ['Heard: "Yes."', answers, notHere, ...background, left, inRoom, 'timing: wait 1 stt 1', 'plays 1'].join('\n');
  const others = '[room] Background from the room. Not a request, and never a yes:\n- the owner, to Chef: "How does the \\"build\\" look?"\n- Chef said: "It is green."\n- 3 older parts left out';
  assert.equal(relayText(out), `[voice] Heard: "Yes." · ${answers} · ${notHere} · ${left} · ${inRoom} · plays 1\n\n${others}`);
  assert.deepEqual(heardOf(out), ['[voice] Yes.']);
  // Words that pile up come before all background, or they would read as part of it, and none of it is lost.
  const [first, second] = background;
  assert.equal(joinPending([relayText(`Heard: "One."\n${first}\nplays 0`), relayText(`Heard: "Two."\n${second}\nplays 0`)], ''), `[voice] Heard: "One." · plays 0 | then: Heard: "Two." · plays 0\n\n[room] Background from the room. Not a request, and never a yes:\n- ${first.slice(11)}\n- ${second.slice(11)}`);
  assert.equal(joinPending([relayText(out), '[voice] Heard: "And stop."'], '(mark)').endsWith(`plays 1 | then: Heard: "And stop." (mark)\n\n${others}`), true);
});

test('a phone\'s words come under its tag, never under [voice] alone, joined or not', () => {
  const out = 'from [voice from Ana on "Kitchen"]\nHeard: "check the \\"build\\""\ntiming: wait 1500 stt 200\nplays 0\n';
  assert.equal(worthATurn(out), true);
  assert.equal(relayText(out), '[voice from Ana on "Kitchen"] Heard: "check the \\"build\\"" · plays 0');
  assert.deepEqual(heardOf(out), ['[voice from Ana on "Kitchen"] check the "build"']);
  assert.equal(relayText('from [voice from the owner on "Pixel"]\nHeard: "yes"\n'), '[voice from the owner on "Pixel"] Heard: "yes"');
  // A from line in any other shape is no speaker: the line is dropped from neither, and names no one.
  assert.equal(relayText('from [voice] x\nHeard: "a"\n'), '[voice] from [voice] x · Heard: "a"');
  // The PC's words after a phone's keep [voice], so they do not read as the phone's speaker's.
  assert.equal(joinPending(['[voice from Ana on "Kitchen"] Heard: "a"', '[voice] Heard: "b"']), '[voice from Ana on "Kitchen"] Heard: "a" | then: [voice] Heard: "b"');
  assert.equal(joinPending(['[voice] Heard: "a"', '[voice] Heard: "b"']), '[voice] Heard: "a" | then: Heard: "b"');
  assert.equal(joinPending(['[voice] Heard: "a"', '[voice from Ana on "Kitchen"] Heard: "b"']), '[voice] Heard: "a" | then: [voice from Ana on "Kitchen"] Heard: "b"');
  assert.equal(joinPending(['[voice] a', '[voice from Ana on "Kitchen"] b', '[voice] c', '[voice] d']), '[voice] a | then: [voice from Ana on "Kitchen"] b | then: [voice] c | then: d');
  assert.deepEqual(heardOf('Heard: "a"\n'), ['[voice] a'], 'the PC\'s words keep [voice]');
});

test('a progress-due is stripped from any delivery, so none reaches the session', () => {
  assert.equal(relayText('progress-due\n'), '');
  assert.equal(relayText('progress-due\ntiming: wait 90000\n'), '');
  assert.equal(relayText('Heard: "x"\nprogress-due\nplays 0\n'), '[voice] Heard: "x" · plays 0');
});

const ROOT_WIN = 'C:\\Users\\owner\\.claude\\plugins\\grimoire';
const ROOT_POSIX = '/home/owner/.claude/plugins/grimoire';

test('the listener\'s start is the plugin\'s own listen.mjs with start as the word right after it, quotes and slashes either way', () => {
  const win = `${ROOT_WIN}\\skills\\incantation\\scripts\\listen.mjs`;
  assert.equal(runsStart(`node "${win}" start`, ROOT_WIN), true);
  assert.equal(runsStart(`node '${win.replace(/\\/g, '/')}' start`, ROOT_WIN), true);
  assert.equal(runsStart(`node ${win.replace(/\\/g, '/')} start &`, ROOT_WIN), true);
  // The drive letter's case is the host's to spell either way.
  assert.equal(runsStart(`node "${win.replace('C:', 'c:')}" start`, ROOT_WIN), true);
  assert.equal(runsStart(`node ${ROOT_POSIX}/skills/incantation/scripts/listen.mjs start`, ROOT_POSIX), true);
  assert.equal(runsStart(`node ${ROOT_POSIX}/skills/incantation/scripts/listen.mjs   start`, ROOT_POSIX), true);
  // PowerShell's call operator, node.exe, space in front, and anything after `start`.
  assert.equal(runsStart(`& node "${win}" start`, ROOT_WIN), true);
  assert.equal(runsStart(`  node.exe "${win}" start 2>&1`, ROOT_WIN), true);
});

test('anything else is not a start: stop, wait, say, another script, another folder, start as part of a longer word, no root', () => {
  const base = `${ROOT_POSIX}/skills/incantation/scripts`;
  for (const command of [
    `node ${base}/listen.mjs start press`,
    `node ${base}/listen.mjs stop`,
    `node ${base}/listen.mjs wait`,
    `node ${base}/listen.mjs say 0a1b2c3d`,
    `node ${base}/listen.mjs starter`,
    `node ${base}/listen.mjs start-now`,
    `node ${base}/setup.mjs start`,
    `node /elsewhere/skills/incantation/scripts/listen.mjs start`,
    `node ${ROOT_POSIX}/skills/incantation/scripts/listen.mjs`,
    // The command must begin with the run itself, so text that only holds it is no start.
    `echo node ${base}/listen.mjs start`,
    `grep -r "node ${base}/listen.mjs start" .`,
    `cd x && node ${base}/listen.mjs start`,
    `"node ${base}/listen.mjs start"`,
    `${base}/listen.mjs start`,
    `node --check ${base}/listen.mjs start`,
    'ls',
    '',
  ]) {
    assert.equal(runsStart(command, ROOT_POSIX), false, command);
  }
  assert.equal(runsStart(`node ${base}/listen.mjs start`, ''), false);
  assert.equal(runsStart(`node ${base}/listen.mjs start`, undefined), false);
  assert.equal(runsStart(undefined, ROOT_POSIX), false);
  assert.equal(runsStart({ toString: () => `node ${base}/listen.mjs start` }, ROOT_POSIX), false);
});

test('the paths are built from the plugin root and the person\'s home, in the host\'s own spelling', () => {
  assert.equal(listenScript(ROOT_WIN), 'C:/Users/owner/.claude/plugins/grimoire/skills/incantation/scripts/listen.mjs');
  assert.equal(nudgeScript(`${ROOT_POSIX}/`), `${ROOT_POSIX}/skills/incantation/scripts/nudge.mjs`);
  assert.equal(statusFile('C:\\Users\\owner'), 'C:\\Users\\owner\\.grimoire\\incantation\\run\\status');
  assert.equal(statusFile('/home/owner/'), '/home/owner/.grimoire/incantation/run/status');
  assert.equal(homeOf('C:\\Users\\owner', undefined), 'C:\\Users\\owner');
  assert.equal(homeOf(undefined, '/home/owner'), '/home/owner');
  assert.equal(homeOf('relative/path', undefined), undefined);
  assert.equal(homeOf('C:\\Users\\owner\nx', undefined), undefined);
  assert.equal(homeOf(undefined, undefined), undefined);
});

// --- what the relay does with heard speech, and how it runs a program ---
//
// Run on an engine of the test's own, which records every call the relay makes, whatever its name. It does not see a
// write through `node:fs`.

const ROOT = process.platform === 'win32' ? 'C:\\plugins\\grimoire' : '/plugins/grimoire';
const SID = 'a1b2c3d4-0000-4000-8000-000000000000';

/** What the relay's process printed. */
type Piece = { stream: string; text: string };

/** An engine that records each call with what it was given. `say` answers the wait the relay holds, piece by piece. */
function engine() {
  const calls: any[] = [];
  const said: Piece[][] = [];
  let wake: (value?: unknown) => void = () => {};
  const answers: Record<string, (...given: any[]) => any> = {
    'session.id': () => SID,
    'clock.now': () => 1000,
    'clock.after': () => ({ cancel() {} }),
    'clock.sleep': () => new Promise(() => {}),
    'env.get': (name: string) => ({ OS: 'Windows_NT' } as Record<string, string>)[name],
    'state.get': ({ key }: { key: string }) => ({ value: key === 'voiceBound' ? { session: SID, at: 1000 } : { sessionId: SID, transcript: `/config/projects/p/${SID}.jsonl` } }),
    'mcp.connect': () => ({ server: 'brigade', isConnected: true }),
    'mcp.call': () => ({ content: [{ type: 'text', text: '{}' }] }),
    'prompt.submit': () => ({}),
    'process.hookEnv': () => ({ CLAUDE_PID: '4321' }),
    'process.run': () => ({ exitCode: 0, stdout: '' }),
    'process.spawn': async function* () {
      while (said.length === 0) await new Promise(done => (wake = done));
      yield* said.shift()!;
    },
  };
  const group = (of: string) => new Proxy({}, { get: (_, name: string) => (...given: any[]) => {
    const call = `${of}.${name}`;
    calls.push({ call, given });
    const answer = answers[call]?.(...given);
    return call === 'process.spawn' || call === 'clock.after' ? answer : Promise.resolve(answer);
  } });
  const $ = new Proxy({} as Engine, { get: (_, of: string) => (of === 'plugin' ? { root: ROOT, name: 'grimoire' } : group(of)) });
  return { $, answers, calls, say: (pieces: Piece[]) => (said.push(pieces), wake(), settle()) };
}
const settle = async () => { for (let k = 0; k < 20; k++) await new Promise(done => setImmediate(done)); };
const out = (text: string) => ({ stream: 'stdout', text });

/** A session bound to voice, with the relay's hooks and what it printed. */
async function bound(t: TestContext) {
  const printed: unknown[][] = [];
  for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) t.mock.method(console, name, (...said: unknown[]) => printed.push(said));
  t.after(resetRelay);
  resetRelay();
  const hooks = new Map();
  registerRelay((event: unknown, ...rest: any[]) => (hooks.set(event, rest.at(-1)), { catch() {} } as any));
  const world = engine();
  await relayStart(world.$);
  await settle();
  return { ...world, hooks, printed };
}

test('heard speech goes into the conversation and to the voice page alone: no file, store, plugin state, log or console is given it', async t => {
  const { $, calls, hooks, printed, say } = await bound(t);
  await say([{ stream: 'stderr', text: 'noise of node' }, out('Heard: "a private thing"\nplays 0\n')]);
  // One more in a turn, which rides a tool result.
  relayTurnStart($, {} as Parameters<typeof relayTurnStart>[1]);
  await say([out('Heard: "a private aside"\nplays 0\n')]);
  const ridden = await hooks.get('tool.call')($, { tool: 'Bash', command: 'ls' }, async () => ({ result: 'ok' }));
  assert.deepEqual(ridden.context, ['[voice] Heard: "a private aside" · plays 0 (heard while you worked)']);
  await settle();
  assert.deepEqual(calls.filter(c => c.call === 'prompt.submit').map(c => c.given[0].text), ['[voice] Heard: "a private thing" · plays 0']);
  const given = (text: string) => [...new Set(calls.filter(c => JSON.stringify(c.given).includes(text)).map(c => c.call))].sort();
  assert.deepEqual(given('private'), ['mcp.call', 'prompt.submit']);
  assert.deepEqual(given('noise of node'), [], 'what a wait prints as an error goes nowhere');
  // The session's end clears the binding a reload keeps, the one thing it stores.
  hooks.get('session.end')($, {}, () => ({}));
  await settle();
  assert.deepEqual(calls.filter(c => c.call === 'state.set').map(c => c.given[1]), [{ session: '', at: 0 }]);
  // It calls nothing beyond these: look at a new one here before you add it.
  const known = ['clock.now', 'env.get', 'mcp.call', 'mcp.connect', 'process.hookEnv', 'process.run', 'process.spawn', 'prompt.submit', 'session.id', 'state.get', 'state.set'];
  assert.deepEqual(calls.map(c => c.call).filter(call => !known.includes(call)), []);
  assert.deepEqual(printed, []);
});

test('heard speech the session refuses until it is dropped is given to nothing else, and the next delivery says how many were dropped', async t => {
  const { answers, calls, printed, say } = await bound(t);
  let refusals = 0;
  // Each wait for the next try takes one turn of the event loop; any other wait never ends.
  answers['clock.sleep'] = (ms: number) => new Promise(done => { if (ms === RETRY_MS) setImmediate(done); });
  answers['prompt.submit'] = () => (refusals++, { drop: true });
  await say([out('Heard: "a private thing"\nplays 0\n')]);
  await until(() => refusals >= MAX_TRIES, 'every try of the batch');
  await settle();
  assert.equal(refusals, MAX_TRIES);
  assert.deepEqual([...new Set(calls.filter(c => JSON.stringify(c.given).includes('private')).map(c => c.call))], ['prompt.submit']);
  assert.deepEqual(printed, []);
  // What was dropped is kept nowhere: the next delivery gives the number alone.
  calls.length = 0;
  answers['prompt.submit'] = () => ({});
  await say([out('Heard: "the next thing"\nplays 0\n')]);
  const sent = calls.filter(c => c.call === 'prompt.submit').map(c => c.given[0].text).join('\n');
  assert.match(sent, /dropped 1/);
  assert.match(sent, /the next thing/);
  assert.doesNotMatch(JSON.stringify(calls), /private/);
});

test('the wait, the nudge, the word that the session works and the progress line are each node by its name, with no shell, and a line\'s words go on stdin', async t => {
  const { $, answers, calls, hooks, say } = await bound(t);
  hooks.get('classic.PermissionRequest')($, {}, () => ({}));
  await say([out('Heard: "go on"\nplays 0\n')]); // it goes as the prompt that begins the turn
  relayTurnStart($, {} as Parameters<typeof relayTurnStart>[1]);
  await hooks.get('tool.call')($, { tool: 'Bash', command: 'npm test', description: 'Run the tests' }, async () => ({ result: 'ok' }));
  answers['process.run'] = ([, , word]) => ({ exitCode: 0, stdout: word === 'progress' ? 'speaking\n' : 'working\n' });
  await say([out('progress-due\n')]);
  const wait = { call: 'process.spawn', given: [{ argv: ['node', listenScript(ROOT), 'wait', 'chat'], env: { CLAUDE_PID: '4321' } }] };
  const run = (argv: string[], more: object) => ({ call: 'process.run', given: [['node', ...argv], more] });
  const workOn = run([listenScript(ROOT), 'work-on'], { timeoutMs: 15_000 });
  const line = JSON.stringify({ text: 'I just finished running the tests.', plain: "I'm still working on it." });
  const seen = calls.filter(c => c.call.startsWith('process.'));
  assert.deepEqual(seen.filter(c => c.call === 'process.spawn'), [wait, wait, wait]);
  assert.deepEqual(seen.filter(c => c.call === 'process.run'), [
    run([nudgeScript(ROOT)], { timeoutMs: 120_000 }),
    workOn,
    workOn,
    run([nudgeScript(ROOT), 'progress'], { timeoutMs: 120_000, stdin: line }),
  ]);
});
