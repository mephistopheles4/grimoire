// What a member on an ACP agent does in its turns, and what it asks: a message mid-work, a pause, an interrupt, a compaction
// and a permission request. These are the service's own decisions, so nothing here starts a program: the service talks to
// the fake agent and to the worktrees of ./fake-machine.mts in this process. The stand-in does not notice a
// worktree unlocked in another checkout, or output still in the pipe at a program's end: ./acp.test.mts has the real ones.
// The claim numbers are spec 0017's, which Git keeps (docs/spec/README.md).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULTS } from './names.ts';
import { MEMBER_CODE_TOOLS } from '../start.ts';
import { connect, request } from './stand-in.mts';
import { cutShort, sleepsAsked } from './wait.mts';
import { FIRST_LINES, INBOX_SAYS, PAUSE_SAYS } from './words.ts';
import type { TestContext } from 'node:test';
import { ADAPTER_INFO, agy, asksVoice, at, becomes, claudeModes, claudeReady, claudeSetup, claudeTrust, codeToolMeta, CODEX_MODES, codexSetup, codexTrust, command, entry, folder, got, harnessesOf, hasEnded, heldByTest, isLocked, LIMIT, logged, machine, OFFERED, offers, opened, OPTIONS, plan, prompts, readUntil, ready, recordOf, RESUMES, run, runClaude, seat, seen, serve, setUp, SPOKEN, statusOf, textsOf, trust, voiceCall, waitFor } from './acp-kit.mts';
import type { Plan } from './acp-kit.mts';

setUp();

/** What the agent was answered to its request `p1` before it read its last prompt: one may refuse a prompt while it waits. */
const answerBeforeLastPrompt = () => {
  const messages = seen();
  return messages.slice(0, messages.findLastIndex(({ method }) => method === 'session/prompt')).find(message => message.id === 'p1' && message.result)?.result.outcome;
};
/** A pause no test could wait out: each test here ends it with `cutShort` (GRIM-528). */
const PAUSE = 7_777_000;

test('claim 38: an Antigravity member\'s first prompt waits for the pause', LIMIT, async t => {
  // The pause ends once the test has looked a few times after the mode is set: a start that did not pause never asks, and one
  // that prompted without waiting has a prompt there by the last look, which is the one counted.
  let isLooked = false;
  let looks = 0;
  let promptsInPause;
  cutShort(
    t,
    PAUSE,
    () => {
      promptsInPause = got('session/prompt').length;
      return (isLooked = got('session/set_mode').length === 1 && ++looks >= 5);
    },
    'the pause before the first prompt is asked for',
  );
  await opened('antigravity', { modes: OFFERED, offers }, {}, PAUSE);
  assert.deepEqual([isLooked, promptsInPause, got('session/prompt').length], [true, 0, 1]);
});

test('claim 38: an added agent\'s first prompt does not wait', LIMIT, async t => {
  // The start races its answers against limits of five seconds at most, and the session's open against one of a minute
  // (GRIM-532); a pause, the real ten-second default too, is none of these.
  const asked = sleepsAsked(t);
  await opened('fake', { modes: OFFERED, offers }, {}, PAUSE);
  assert.ok(asked.length > 0 && asked.every(ms => ms! <= 5000 || ms === 60_000), `the sleeps asked for: ${asked}`);
});

test('claim 38: a stop during the pause ends it at once, and no prompt goes out', LIMIT, async () => {
  // The pause is an hour, so a stop that waited for it would run into this test's time limit.
  const lead = await ready({ modes: OFFERED, offers }, 60 * 60_000);
  const starting = run(lead, { harness: 'antigravity' });
  await waitFor('its mode is set', () => got('session/set_mode').length === 1);
  assert.equal(recordOf().state, 'starting');
  assert.equal(await lead.call('stop', { member: 'worker' }), 'worker is stopped.');
  assert.match(await starting, /^Refused: /);
  assert.deepEqual([prompts(), isLocked()], [[], false]);
  await waitFor('the stopped agent has ended', () => hasEnded(seen()[0].pid));
});

// Holds brigade-service C26.
test('claims 6 and 7, and ADR 0036: a request is held whole, denied once with the reason as the next message, and never allowed by the lead', LIMIT, async () => {
  const call = { kind: 'execute', title: 'Run\nit', rawInput: { command: 'x'.repeat(3000) }, locations: [{ path: 'file.txt' }], content: [{ type: 'diff', path: 'file.txt', newText: 'plum' }] };
  plan({ ask: { call, options: OPTIONS } });
  await serve();
  const lead = await connect(at, { folder });
  const ask = async (name: string) => {
    await becomes('idle', name);
    await lead.call('send', { member: name, message: 'ask' });
    await becomes('waiting', name);
    return recordOf(name).request;
  };
  await run(lead);
  const REASON = 'Run the unit tests alone, with npm run unit.';
  const held = await ask('worker');
  assert.deepEqual([held.kind, held.title, held.options], ['execute', 'Run it', ['Always', 'Allow', 'Never', 'Deny']]);
  assert.deepEqual(JSON.parse(held.input), { rawInput: call.rawInput, locations: call.locations, content: call.content });
  const shown = JSON.parse((await lead.call('status')).split('\n')[1]).request;
  assert.deepEqual([shown.input, shown.inputLength, shown.lines], [undefined, held.input.length, held.input.split('\n').length]);
  assert.ok((await lead.call('status', { request: held.id })).endsWith(held.input));
  assert.match(await lead.call('answer', { request: 'other', decision: 'deny', reason: REASON }), /^Refused: request/);
  assert.match(await lead.call('answer', { request: held.id, decision: 'allow' }), /^Refused: Only the owner allows/);
  assert.match(await lead.call('answer', { request: held.id, decision: 'deny', reason: REASON }), /^Denied request/);
  await waitFor('the agent has its answer', async () => (await lead.call('read', { member: 'worker' })).includes('chose no'));
  // ADR 0036: the reason is its next message once it is idle. Antigravity and Codex members both go
  // through this ACP adapter, so one fake agent stands for both.
  await waitFor('the agent has the reason', async () => prompts().at(-1)?.endsWith(`Your lead denied Run it. Its reason, in its own words: ${REASON}`));
  assert.ok(prompts().at(-1).startsWith("A message from the Brigade service. Words it quotes from your lead are the lead's, not the owner's:\n\n"));
  assert.deepEqual(recordOf().answered.map((a: any) => a.answer), ['deny']);

  // A request between two turns leaves the member idle, as it was, and so it is told at once.
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'askIdle' });
  await becomes('idle');
  writeFileSync(join(seat, 'ask-idle'), '');
  await becomes('waiting');
  await lead.call('answer', { request: recordOf().request.id, decision: 'deny', reason: REASON });
  await waitFor('the idle agent has the reason', () => prompts().filter(text => text.endsWith(REASON)).length === 2);

  // brigade-service C26: with no reject once, reject always; with neither, the turn is cancelled.
  const cases = [['other', OPTIONS.filter(option => option.kind !== 'reject_once'), 'never'], ['third', OPTIONS.filter(option => option.kind.startsWith('allow')), 'undefined']] satisfies [string, typeof OPTIONS, string][];
  for (const [name, options, chosen] of cases) {
    plan({ ask: { call, options } });
    await run(lead, { name });
    const { id } = await ask(name);
    assert.match(await lead.call('answer', { request: id, decision: 'deny', reason: REASON }), /^Denied request/);
    await waitFor(`${name} has its answer`, async () => (await lead.call('read', { member: name })).includes(`chose ${chosen}`));
  }
  assert.equal(got('session/cancel').length, 1);
});

test('brigade-service C31: an Antigravity member\'s request named for a member code tool is allowed once at once, and any other, or another harness\'s, is held', LIMIT, async t => {
  const { command: codexCommand } = codexSetup(t);
  trust([folder]);
  codexTrust(entry(folder));
  const call = { kind: 'other', title: 'Run it', rawInput: { file: 'a.ts' } };
  const named = (name: string) => ({ call, options: OPTIONS, request: { name } });
  const allowed = MEMBER_CODE_TOOLS.map(tool => named(`mcp_brigade_${tool}`));
  const held = [
    ...['mcp_brigade_start', 'mcp_brigade_answer', 'mcp_other_code_rename', 'mcp_brigade_code_rename_extra'].map(named),
    // The name only in a tool call the agent told of before, under the same id.
    { call: { ...call, name: 'mcp_brigade_code_rename' }, options: OPTIONS },
    { call, options: OPTIONS.filter(option => option.kind !== 'allow_once'), request: { name: 'mcp_brigade_code_rename' } },
    named('mcp_brigade_code_rename'),
  ];
  plan({ modes: CODEX_MODES, asks: [...allowed, ...held] });
  await serve(harnessesOf({ fake: command(), codex: codexCommand }).set('antigravity', agy()));
  const lead = await connect(at, { folder });
  const answers = () => seen().filter(message => message.id === 'p1' && message.result).map(message => message.result.outcome.optionId);
  const ask = async (name: string, n: number) => {
    await becomes('idle', name);
    await lead.call('send', { member: name, message: `ask ${n}` });
  };

  assert.match(await run(lead, { harness: 'antigravity' }), /^Started worker/);
  for (const [n] of allowed.entries()) {
    await ask('worker', n);
    // Nobody answers here, so a request that is held never gets its answer.
    await waitFor(`ask ${n} is answered`, () => answers().length === n + 1);
    assert.equal(answers().at(-1), 'yes');
    assert.deepEqual([recordOf().request, recordOf().answered ?? []], [undefined, []]);
  }
  assert.doesNotMatch(await lead.call('status'), /"request"/);

  const deny = async (name: string) => {
    await becomes('waiting', name);
    const { id } = recordOf(name).request;
    assert.match(await lead.call('answer', { request: id, decision: 'deny', reason: 'Not now.' }), /^Denied request/);
  };
  for (const n of held.slice(0, -1).keys()) {
    const denied = prompts().filter(text => text.endsWith('Not now.')).length;
    await ask('worker', allowed.length + n);
    await deny('worker');
    await waitFor('the reason is given', () => prompts().filter(text => text.endsWith('Not now.')).length === denied + 1);
  }
  assert.ok(!answers().slice(allowed.length).includes('yes'));

  // Claim 5: a Codex member's and a named agent's request of the same name is held for the lead.
  for (const [name, harness] of [['named', 'fake'], ['codexer', 'codex']]) {
    assert.match(await run(lead, { harness, name }), new RegExp(`^Started ${name}`));
    await ask(name, allowed.length + held.length - 1);
    await deny(name);
  }
});

test("brigade-service C27: a request nobody answers, a Codex file change among them, is denied at its deadline and is on the owner's list", LIMIT, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // Codex's adapter offers a file change one option alone, cancel, of kind reject_once (M6).
  const call = { kind: 'edit', title: 'Edit file.txt', rawInput: { path: 'file.txt' }, locations: [{ path: 'file.txt' }], content: [{ type: 'diff', path: 'file.txt', newText: 'plum' }] };
  plan({ ask: { call, options: [{ optionId: 'cancel', name: 'No, and tell Codex what to do differently', kind: 'reject_once' }] } });
  await serve();
  const lead = await connect(at, { folder });
  await run(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'ask' });
  await becomes('waiting');
  t.mock.timers.tick(DEFAULTS.answerMs);
  await waitFor('the agent has its answer', async () => (await lead.call('read', { member: 'worker' })).includes('chose cancel'));
  await waitFor('the reason reaches it', () => prompts().at(-1)?.endsWith('Nobody answered within 5 minutes, so this did not run. Go another way, or stop and say in your report what you need.'));
  assert.deepEqual(recordOf().answered.map(({ answer, who }: any) => [answer, who]), [['deny', 'timeout']]);
  const [entry] = JSON.parse(readFileSync(join(at.folder, 'owner-list.json'), 'utf8'));
  // The file holds no title: it is part of the input, which stays in the service's memory.
  assert.deepEqual([entry.why, entry.kind, entry.title], ['timed out', 'edit', undefined]);
});

// Holds brigade-service C192.
test('GRIM-773: a prompt that the agent refuses fails the member\'s turn, and the news of a loss in it goes to the lead', LIMIT, async () => {
  await serve();
  const lead = await connect(at, { folder });
  await run(lead, { name: 'busy' });
  await becomes('idle', 'busy');
  plan({ refuses: 'busy has ended' });
  await run(lead, { name: 'sender' });
  await becomes('idle', 'sender');
  await lead.call('send', { member: 'busy', message: 'hang' });
  const sender = await connect(at, { folder: recordOf('sender').worktree });
  assert.match(await sender.call('send', { member: 'busy', message: 'say hello' }), /held/);
  const told = [await lead.call('stop', { member: 'busy' })];
  await becomes('failed', 'sender');
  assert.equal(recordOf('sender').reason, 'turn');
  await waitFor('the lead hears of the loss', async () => {
    told.push(...(await textsOf(lead, 'status')));
    return told.some(text => text.includes(INBOX_SAYS.lostHeld('busy', 1)));
  });
});

// Holds brigade-service C192.
test('GRIM-774: a message that the agent refuses as a prompt is told to the lead that sent it, and one in a turn that a stop ends is not', LIMIT, async () => {
  await serve();
  const lead = await connect(at, { folder });
  await run(lead, { name: 'busy' });
  await becomes('idle', 'busy');
  await lead.call('send', { member: 'busy', message: 'hang' });
  plan({ refuses: 'say hello' });
  await run(lead, { name: 'refuser' });
  await becomes('idle', 'refuser');
  const told = [await lead.call('stop', { member: 'busy' }), await lead.call('send', { member: 'refuser', message: 'say hello' })];
  await becomes('failed', 'refuser');
  assert.equal(recordOf('refuser').reason, 'turn');
  await waitFor('the lead hears of it', async () => {
    told.push(...(await textsOf(lead, 'status')));
    return told.some(text => text.includes(INBOX_SAYS.unsureHeld('refuser', 1)));
  });
  assert.ok(!told.some(text => text.includes('busy has ended')), 'nothing is told of the stopped one');
});

// The claims of brigade-service C21 and C22 over ACP: a steer into the turn, a pause and an interrupt.
test('brigade-service C22: an agent that offers steering takes a message mid-work; a pause and an interrupt end the turn with session/cancel and keep the session', LIMIT, async () => {
  plan({ steering: true, cancels: true });
  await serve();
  const lead = await connect(at, { folder });
  await run(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'hang' });
  await becomes('working');
  assert.equal(await lead.call('send', { member: 'worker', message: 'Leave the mute buttons.' }), INBOX_SAYS.midWork('worker'));
  const steers = got('_session/steering').map(({ params }) => params);
  assert.deepEqual([steers.length, steers[0].prompt[0].text, steers[0]._meta], [1, `${FIRST_LINES.lead}\n\nLeave the mute buttons.`, { steering: { idleBehavior: 'promptRequired' } }]);
  await readUntil(lead, 'steered Leave the mute buttons.');
  assert.equal(recordOf().state, 'working', 'its turn goes on');

  assert.equal(await lead.call('pause', { member: 'worker' }), PAUSE_SAYS.paused('worker'));
  assert.equal(got('session/cancel').length, 1);
  assert.equal(recordOf().state, 'idle');
  assert.equal((await statusOf(lead)).paused, true);
  assert.equal(await lead.call('send', { member: 'worker', message: 'hang' }), 'delivered', 'the lead\'s send unpauses it');
  await becomes('working');
  assert.equal(await lead.call('interrupt', { member: 'worker', message: 'say Fixed.' }), INBOX_SAYS.interrupted('worker'));
  assert.equal(got('session/cancel').length, 2);
  await readUntil(lead, 'Fixed.');
  assert.ok(prompts().at(-1).endsWith('say Fixed.'));
  assert.equal(new Set(got('session/prompt').map(({ params }) => params.sessionId)).size, 1, 'one session throughout');
});

test('a pause of a member waiting on a request answers the request as cancelled, and the turn ends', LIMIT, async () => {
  plan({ cancels: true, ask: { call: { title: 'Run', rawInput: 'npm test' }, options: OPTIONS } });
  await serve();
  const lead = await connect(at, { folder });
  await run(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'ask' });
  await becomes('waiting');
  assert.equal(await lead.call('pause', { member: 'worker' }), PAUSE_SAYS.paused('worker'));
  assert.equal(recordOf().state, 'idle');
  await waitFor('the request was answered as cancelled', () => seen().some(message => message.id === 'p1' && message.result?.outcome?.outcome === 'cancelled'));
  assert.equal((await statusOf(lead)).request, undefined, 'the lead sees the request no more');
});

test('an agent that offers no steering is never asked, and a message to it while it works is held with why', LIMIT, async () => {
  plan({ cancels: true });
  await serve();
  const lead = await connect(at, { folder });
  await run(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'hang' });
  await becomes('working');
  assert.equal(await lead.call('send', { member: 'worker', message: 'say Later.' }), INBOX_SAYS.noSteer('worker'));
  assert.equal(got('_session/steering').length, 0);
  assert.equal(await lead.call('interrupt', { member: 'worker', message: 'say Now.' }), INBOX_SAYS.interrupted('worker'));
  await readUntil(lead, 'Now.');
  await becomes('idle');
  await waitFor('the held one went out after it', () => prompts().at(-1)?.endsWith('say Later.'));
});

/** An idle Antigravity member on an `agy` of `version`, whose agent takes a second prompt as `agy` does, and its lead. */
async function agyIdle(version: string | undefined, planned?: Plan) {
  const lead = await ready({ modes: OFFERED, agentInfo: { name: 'Antigravity ACP Server', version }, promptSteers: true, cancels: true, ...planned });
  await run(lead, { harness: 'antigravity' });
  await becomes('idle');
  return lead;
}

for (const version of ['1.6.3', '1.7.0']) {
  test(`brigade-service C21: a working Antigravity member on agy ${version} takes a message as a second prompt, cancels no tool call, and works until its last prompt is answered`, LIMIT, async t => {
    const lead = await agyIdle(version);
    await lead.call('send', { member: 'worker', message: 'calls' });
    await readUntil(lead, 'Calls are open.');
    // The wait for agy's answer can't end before the calls do, so only the answer itself says that agy took the message.
    cutShort(t, 5000, () => existsSync(join(seat, 'calls-end')), 'the calls end');
    for (const message of ['Leave the mute buttons.', 'Leave the icons.']) {
      assert.equal(await lead.call('send', { member: 'worker', message }), INBOX_SAYS.midWork('worker'));
      assert.equal(prompts().at(-1), `${FIRST_LINES.lead}\n\n${message}`);
      assert.equal(recordOf().state, 'working', 'the answer to the prompt before it ends no turn');
    }
    writeFileSync(join(seat, 'calls-end'), '');
    const text = await readUntil(lead, 'steered Leave the icons.');
    const at = ['Call 2 ran.', 'steered Leave the mute buttons.', 'steered Leave the icons.'].map(part => text.indexOf(part));
    assert.ok(at[0] >= 0 && at[0] < at[1] && at[1] < at[2], text);
    await becomes('idle');
  });
}

test('brigade-service C21: a message that agy neither takes nor refuses in time counts as delivered, and goes out once', LIMIT, async t => {
  const lead = await agyIdle('1.6.3', { promptSteers: 'late' });
  await lead.call('send', { member: 'worker', message: 'calls' });
  await readUntil(lead, 'Calls are open.');
  const isSent = (message: string) => prompts().filter(prompt => prompt.endsWith(message)).length;
  cutShort(t, 5000, () => isSent('Leave the icons.') === 1, 'agy has the message');
  assert.equal(await lead.call('send', { member: 'worker', message: 'Leave the icons.' }), INBOX_SAYS.midWork('worker'));
  writeFileSync(join(seat, 'calls-end'), '');
  await readUntil(lead, 'steered Leave the icons.');
  await lead.call('send', { member: 'worker', message: 'say Last.' });
  await readUntil(lead, 'Last.');
  assert.equal(isSent('Leave the icons.'), 1);
});

test('brigade-service C192 (GRIM-783): when agy ends in a turn, the lead whose message began it and the one whose message was put into it both hear', LIMIT, async () => {
  const lead = await agyIdle('1.6.3');
  const other = await connect(at, { folder });
  await lead.call('send', { member: 'worker', message: 'hang' });
  await becomes('working');
  assert.equal(await other.call('send', { member: 'worker', message: 'Leave the icons.' }), INBOX_SAYS.midWork('worker'));
  machine!.kill(recordOf().child.pid);
  await becomes('failed');
  assert.equal(recordOf().reason, 'ended');
  for (const who of [lead, other]) await waitFor('it hears of its message', async () => (await textsOf(who, 'status')).some(text => text.includes(INBOX_SAYS.unsureHeld('worker', 1))));
});

for (const [what, method, planned] of [
  ['agy', 'session/prompt', { agentInfo: { name: 'Antigravity ACP Server', version: '1.6.3' }, promptSteers: 'late' }],
  ['an agent that offers steering', '_session/steering', { steering: 'never' }],
] as const)
  test(`brigade-service C192 (GRIM-783): when ${what} ends with a message that it has and did not confirm, the sender hears that it may not have been read`, LIMIT, async () => {
    const lead = await ready({ modes: OFFERED, ...planned });
    await run(lead, what === 'agy' ? { harness: 'antigravity' } : {});
    await becomes('idle');
    await lead.call('send', { member: 'worker', message: 'calls' });
    await readUntil(lead, 'Calls are open.');
    const other = await connect(at, { folder });
    const sent = other.call('send', { member: 'worker', message: 'Leave the icons.' });
    await waitFor('the agent has the message', () => got(method).some(({ params }) => params.prompt[0].text.endsWith('Leave the icons.')));
    machine!.kill(recordOf().child.pid);
    assert.equal(await sent, INBOX_SAYS.midWork('worker'));
    await becomes('failed');
    await waitFor('it hears of its message', async () => (await textsOf(other, 'status')).some(text => text.includes(INBOX_SAYS.unsureHeld('worker', 1))));
  });

test('brigade-service C22: a pause and an interrupt end the turn of an Antigravity member that took a message mid-work', LIMIT, async () => {
  const lead = await agyIdle('1.6.3');
  await lead.call('send', { member: 'worker', message: 'hang' });
  await becomes('working');
  assert.equal(await lead.call('send', { member: 'worker', message: 'Leave the mute buttons.' }), INBOX_SAYS.midWork('worker'));
  assert.equal(await lead.call('pause', { member: 'worker' }), PAUSE_SAYS.paused('worker'));
  assert.deepEqual([got('session/cancel').length, recordOf().state], [1, 'idle']);
  await lead.call('send', { member: 'worker', message: 'hang' });
  await becomes('working');
  assert.equal(await lead.call('send', { member: 'worker', message: 'Leave the icons.' }), INBOX_SAYS.midWork('worker'));
  assert.equal(await lead.call('interrupt', { member: 'worker', message: 'say Fixed.' }), INBOX_SAYS.interrupted('worker'));
  await readUntil(lead, 'Fixed.');
});

test('brigade-service C21: a message that agy refuses while a permission request waits is held, ends nothing, and goes at the next idle', LIMIT, async () => {
  const lead = await agyIdle('1.6.3', { ask: { call: { title: 'Run', rawInput: 'npm test' }, options: OPTIONS } });
  await lead.call('send', { member: 'worker', message: 'ask' });
  await becomes('waiting');
  assert.equal(await lead.call('send', { member: 'worker', message: 'say Later.' }), 'held');
  const { state, request } = await statusOf(lead);
  assert.equal(state, 'waiting');
  assert.match(await lead.call('answer', { request: request.id, decision: 'deny', reason: 'Run the unit tests alone.' }), /^Denied request/);
  const text = await readUntil(lead, 'Later.');
  assert.ok(text.indexOf('chose no') >= 0 && text.indexOf('chose no') < text.indexOf('Later.'), text);
  await lead.call('send', { member: 'worker', message: 'say Last.' });
  await readUntil(lead, 'Last.');
  assert.equal(prompts().filter(prompt => prompt.endsWith('say Later.')).length, 2, 'refused once, then taken once');
});

for (const version of ['1.6.2', undefined]) {
  test(`brigade-service C21: a message to a working Antigravity member on agy ${version} is held with why, and goes at the next idle`, LIMIT, async () => {
    const lead = await agyIdle(version);
    await lead.call('send', { member: 'worker', message: 'calls' });
    await readUntil(lead, 'Calls are open.');
    assert.equal(await lead.call('send', { member: 'worker', message: 'say After.' }), INBOX_SAYS.noSteer('worker'));
    assert.ok(prompts().at(-1).endsWith('calls'), 'no second prompt went out');
    writeFileSync(join(seat, 'calls-end'), '');
    await readUntil(lead, 'After.');
  });
}

test('a send prompts an idle Claude Code member, and a turn it starts with no prompt open makes it working, then idle at its last usage', LIMIT, async t => {
  const { lead } = await claudeReady(t);
  await runClaude(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'peer' });
  await becomes('idle');
  writeFileSync(join(seat, 'peer'), '');
  await waitFor('the peer turn has written', async () => (await lead.call('read', { member: 'worker' })).includes('A peer turn.'));
  assert.equal(recordOf().state, 'working');
  assert.equal(await lead.call('send', { member: 'worker', message: 'say After.' }), INBOX_SAYS.noSteer('worker'), 'its adapter offers no steering');
  // A usage of the turn's middle carries no cost and ends nothing, so the message stays held.
  writeFileSync(join(seat, 'peer-mid'), '');
  await waitFor('the turn has gone on past it', async () => (await lead.call('read', { member: 'worker' })).includes('Mid.'));
  const view = JSON.parse((await lead.call('status')).split('\n')[1]);
  assert.deepEqual([view.state, view.heldMessages], ['working', 1]);
  writeFileSync(join(seat, 'peer-end'), '');
  await waitFor('the held message went out once it was idle', () => prompts().at(-1)?.endsWith('say After.'));
  await waitFor('it answered', async () => (await lead.call('read', { member: 'worker' })).endsWith('After.'));
  await becomes('idle');

  await lead.call('send', { member: 'worker', message: 'hang' });
  await becomes('working');
  await waitFor('the agent has the prompt', () => prompts().at(-1).endsWith('hang'));
  assert.equal(recordOf().state, 'working');
});

/** A Claude Code member with two tool calls under way, the second waiting, on an adapter of `version` that steers at `steering`. */
async function claudeInCalls(t: TestContext, version: string | undefined, steering?: string) {
  const { lead } = await claudeReady(t, { agentInfo: { ...ADAPTER_INFO, version }, steering, cancels: true });
  await runClaude(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'calls' });
  await readUntil(lead, 'Calls are open.');
  return lead;
}

for (const version of ['0.99.0', '0.116.0', undefined]) {
  test(`brigade-service C21: a message to a working Claude Code member on adapter ${version}, whose steer cancels, is held with why, and cancels no tool call`, LIMIT, async t => {
    const lead = await claudeInCalls(t, version, 'now');
    const said = await lead.call('send', { member: 'worker', message: 'say After.' });
    writeFileSync(join(seat, 'calls-end'), '');
    const text = await readUntil(lead, 'After.');
    assert.ok(text.includes('Call 2 ran.') && !text.includes('refused'), text);
    assert.deepEqual([said, got('_session/steering').length], [INBOX_SAYS.noSteer('worker'), 0]);
  });
}

test('brigade-service C21: a working Claude Code member on the shipped adapter takes a message into its turn, read once its tool calls have ended', LIMIT, async t => {
  const lead = await claudeInCalls(t, '0.117.1', 'next');
  assert.equal(await lead.call('send', { member: 'worker', message: 'Leave the mute buttons.' }), INBOX_SAYS.midWork('worker'));
  writeFileSync(join(seat, 'calls-end'), '');
  const text = await readUntil(lead, 'steered Leave the mute buttons.');
  assert.ok(text.indexOf('Call 2 ran.') >= 0 && text.indexOf('Call 2 ran.') < text.indexOf('steered') && !text.includes('refused'), text);
  await becomes('idle');
  assert.ok(prompts().at(-1).endsWith('calls'), 'it went into the turn, as no prompt of its own');
});

test('a costed usage inside a prompted turn ends nothing: the member stays working and a held message stays held until the answer', LIMIT, async t => {
  const { lead } = await claudeReady(t);
  await runClaude(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'costed' });
  await waitFor('the mode that follows its usage was heard', async () => /bypass/i.test(await lead.call('status')));
  assert.equal(await lead.call('send', { member: 'worker', message: 'say After.' }), INBOX_SAYS.noSteer('worker'), 'its adapter offers no steering');
  // That mode came after its usage and sets no member working, so a wrong idle would still stand here.
  const view = await statusOf(lead);
  assert.deepEqual([recordOf().state, view.heldMessages, prompts().at(-1).endsWith('costed')], ['working', 1, true]);
  writeFileSync(join(seat, 'costed-end'), '');
  await waitFor('the held message went out once it was answered', () => prompts().at(-1)?.endsWith('say After.'));
  await becomes('idle');
});

test('a turn the agent starts by itself goes working at its first update that is not a setting or usage, a thought included', LIMIT, async t => {
  const { lead } = await claudeReady(t);
  await runClaude(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'thinker' });
  await becomes('idle');
  writeFileSync(join(seat, 'thought'), '');
  await becomes('working');
  writeFileSync(join(seat, 'thought-end'), '');
  await becomes('idle');
});

// Holds brigade-service C93.
test("GRIM-452: a compaction that the adapter runs in an idle member makes it working, then idle at Claude Code's own word, and what was held goes out", LIMIT, async t => {
  const { lead } = await claudeReady(t);
  await runClaude(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'compacts' });
  await becomes('idle');
  writeFileSync(join(seat, 'compact'), '');
  await becomes('working');
  assert.equal(await lead.call('send', { member: 'worker', message: 'say After.' }), INBOX_SAYS.noSteer('worker'));
  writeFileSync(join(seat, 'compact-end'), '');
  await waitFor('the held message went out', () => prompts().at(-1)?.endsWith('say After.'));
  await becomes('idle');

  // Within a prompt only its answer ends the turn: the word on an earlier turn can come late.
  await lead.call('send', { member: 'worker', message: 'late' });
  await waitFor('the turn has written', async () => (await lead.call('read', { member: 'worker' })).includes('Late.'));
  assert.equal(recordOf().state, 'working');
  writeFileSync(join(seat, 'late-end'), '');
  await becomes('idle');

  // The end of a call that an earlier turn began starts no turn, which nothing would end.
  await lead.call('send', { member: 'worker', message: 'stray' });
  await becomes('idle');
  writeFileSync(join(seat, 'stray'), '');
  await waitFor('the mode that follows it was heard', async () => /bypass/i.test(await lead.call('status')));
  assert.equal(recordOf().state, 'idle');
});

// Holds brigade-service C93, C199.
test('GRIM-840: an idle Claude Code member waits on its run until the run ends, it works, it is stopped or its program is new', LIMIT, async t => {
  const { lead } = await claudeReady(t, { capabilities: RESUMES });
  await runClaude(lead);
  await becomes('idle');
  const shown = async () => (({ state, waitsOn }) => [state, waitsOn])(await statusOf(lead));
  assert.deepEqual(await shown(), ['idle', undefined]);
  await lead.call('send', { member: 'worker', message: 'leavesTask' });
  await waitFor('it waits on its run', async () => (await statusOf(lead)).waitsOn === 'its run');
  assert.deepEqual(await shown(), ['idle', 'its run']);
  assert.ok(!(await lead.call('status')).includes('PLANTED_COMMAND'), 'what runs is not told');

  // A message reaches it as it reaches any idle member, and it waits on nothing while it works.
  await lead.call('send', { member: 'worker', message: 'costed' });
  await waitFor('it works', async () => (await lead.call('read', { member: 'worker' })).includes('Costs.'));
  assert.deepEqual(await shown(), ['working', undefined]);
  writeFileSync(join(seat, 'costed-end'), '');
  await becomes('idle');
  assert.deepEqual(await shown(), ['idle', 'its run'], 'the run goes on past that turn');
  writeFileSync(join(seat, 'run-end'), '');
  await waitFor('it reads of the end', async () => (await lead.call('read', { member: 'worker' })).includes('The run has ended.'));
  assert.deepEqual(await shown(), ['working', undefined], 'the end of its run starts a turn of its own');
  writeFileSync(join(seat, 'run-read'), '');
  await becomes('idle');
  assert.deepEqual(await shown(), ['idle', undefined], 'a task that is no work is left');

  rmSync(join(seat, 'run-end'));
  await lead.call('send', { member: 'worker', message: 'leavesTask' });
  await waitFor('it waits again', async () => (await statusOf(lead)).waitsOn === 'its run');
  await lead.call('stop', { member: 'worker' });
  await becomes('stopped');
  assert.deepEqual(await shown(), ['stopped', undefined]);
  await lead.call('resume', { member: 'worker' });
  await becomes('idle');
  assert.deepEqual(await shown(), ['idle', undefined], 'its run ended with the program before');
});

// Holds brigade-service C199.
test('GRIM-840: an idle Codex member waits on its run while a command it started has not ended', LIMIT, async t => {
  const { command } = codexSetup(t);
  codexTrust(entry(folder));
  plan({ modes: CODEX_MODES });
  await serve(harnessesOf({ codex: command }));
  const lead = await connect(at, { folder });
  await run(lead, { harness: 'codex' });
  await becomes('idle');
  assert.equal((await statusOf(lead)).waitsOn, undefined);
  const onCard = async () => JSON.parse((await lead.call('view')).split('\n').at(-1)!).cards[0].waitsOn;
  for (const status of ['completed', 'failed']) {
    rmSync(join(seat, 'run-end'), { force: true });
    await lead.call('send', { member: 'worker', message: `leavesCall ${status}` });
    await waitFor('it waits on its run', async () => (await statusOf(lead)).waitsOn === 'its run');
    assert.deepEqual([recordOf().state, await onCard()], ['idle', 'its run'], status);
    writeFileSync(join(seat, 'run-end'), '');
    await waitFor(`its run has ended as ${status}`, async () => (await statusOf(lead)).waitsOn === undefined);
    assert.deepEqual([recordOf().state, await onCard()], ['idle', undefined], status);
  }
});

// Holds brigade-service C105.
test('C105: an ACP member says that it is idle or works, and suspects an idle one only after two silent minutes of an open prompt', LIMIT, async t => {
  const { lead, seat: held } = await heldByTest(t);
  const status = () => held.running.status!();
  assert.equal(status(), 'idle');
  await lead.call('send', { member: 'worker', message: 'unanswered' });
  await waitFor('its turn has written', async () => (await lead.call('read', { member: 'worker' })).includes('Over.'));
  assert.equal(status(), 'working', 'the word alone is no proof');
  // The word came right after the text: the clock's start is after both once the agent has had an answer to a later call.
  await waitFor('the word has been read', () => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 2 * 60 * 1000 + 1000 });
    const said = status();
    t.mock.timers.reset();
    return said === 'suspected-idle';
  });
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 90 * 1000 });
  assert.equal(status(), 'working', 'not before two minutes');
  t.mock.timers.reset();
  const before = held.active;
  writeFileSync(join(seat, 'more'), '');
  await waitFor('a thought is a sign of life', () => held.active > before);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 60 * 60 * 1000 });
  assert.equal(status(), 'working', 'what it did after the word outdates it');
  t.mock.timers.reset();
  assert.equal(recordOf().state, 'working');
});

// Holds brigade-service C106.
test('C106: text, a thought, a plan and a tool call are each a sign of life, and usage is none', LIMIT, async t => {
  const { lead, seat: held } = await heldByTest(t, { updates: [{ update: { sessionUpdate: 'plan', entries: [] } }] });
  // The first turn: a plan, a thought, two pieces of text, a call, its input, its end and a last text.
  assert.equal(held.active, 8);
  await lead.call('send', { member: 'worker', message: 'costed' });
  await waitFor('the mode that follows its usage was heard', async () => /bypass/i.test(await lead.call('status')));
  writeFileSync(join(seat, 'costed-end'), '');
  await becomes('idle');
  assert.equal(held.active, 10, 'its two texts, and not its usage or its mode');
});

// Holds brigade-service C107.
test('C107: a program that has just ended is neither idle nor at work, so the monitor leaves it to its own end', LIMIT, async t => {
  const { lead, seat: held } = await heldByTest(t);
  await lead.call('send', { member: 'worker', message: 'idleExit' });
  await becomes('done');
  assert.equal(held.running.status!(), 'unknown');
});

// Holds brigade-service C93.
test("GRIM-452: a compaction leaves a paused member paused, and a turn of its own that follows ends the pause", LIMIT, async t => {
  const { lead } = await claudeReady(t);
  await runClaude(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'compacts' });
  await becomes('idle');
  await lead.call('pause', { member: 'worker' });
  const other = await connect(at, { folder });
  assert.equal(await other.call('send', { member: 'worker', message: 'say Other.' }), INBOX_SAYS.paused('worker'));
  const isPaused = async () => /"paused":true/.test(await lead.call('status'));
  writeFileSync(join(seat, 'compact'), '');
  await becomes('working');
  writeFileSync(join(seat, 'compact-end'), '');
  await becomes('idle');
  writeFileSync(join(seat, 'compact-on'), '');
  await becomes('working');
  assert.deepEqual([await isPaused(), prompts().at(-1).endsWith('compacts')], [true, true], 'nothing was handed to it');

  writeFileSync(join(seat, 'compact-turn'), '');
  await waitFor('it is paused no more', async () => !(await isPaused()));
  writeFileSync(join(seat, 'compact-turn-end'), '');
  await waitFor('the held message went out', () => prompts().at(-1)?.endsWith('say Other.'));
});

test("a Claude Code member's request is held, denied with a reason, never allowed by the lead, and one the agent cancels ends answered elsewhere", LIMIT, async t => {
  const call = { kind: 'execute', title: 'Run the tests', rawInput: { command: 'npm test' } };
  const { lead } = await claudeReady(t, { ask: { call, options: OPTIONS } });
  await runClaude(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'ask' });
  await becomes('waiting');
  const held = recordOf().request;
  assert.deepEqual([held.kind, held.title, held.harness], ['execute', 'Run the tests', 'claude-code']);
  assert.match(await lead.call('answer', { request: held.id, decision: 'allow' }), /^Refused: Only the owner allows/);
  const REASON = 'Run the unit tests alone.';
  assert.match(await lead.call('answer', { request: held.id, decision: 'deny', reason: REASON }), /^Denied request/);
  // A read gives what is new since the last: one can hold both of the agent's answers.
  let heard = '';
  const hear = async () => (heard += await lead.call('read', { member: 'worker' }));
  await waitFor('the agent has its answer', async () => (await hear()).includes('chose no'));
  await waitFor('the reason is its next message', () => prompts().at(-1)?.endsWith(`Your lead denied Run the tests. Its reason, in its own words: ${REASON}`));
  await becomes('idle');

  // The agent cancels the next one, as Claude Code does when it is answered elsewhere or its turn is cancelled.
  await waitFor('the agent has said back the reason', async () => (await hear()).includes('Its reason'));
  await lead.call('send', { member: 'worker', message: 'cancelled' });
  await becomes('waiting');
  const cancelled = recordOf().request;
  const answers = () => seen().filter(message => message.id === 'p1' && message.result);
  assert.equal(answers().length, 1);
  writeFileSync(join(seat, 'cancel'), '');
  await becomes('idle');
  assert.equal(recordOf().request, undefined);
  assert.deepEqual(recordOf().answered.at(-1), { id: cancelled.id, answer: 'deny', who: 'elsewhere', at: recordOf().answered.at(-1).at });
  const [entry] = JSON.parse(readFileSync(join(at.folder, 'owner-list.json'), 'utf8'));
  assert.deepEqual([entry.id, entry.why], [cancelled.id, 'answered elsewhere or cancelled']);
  const view = JSON.parse((await lead.call('status')).split('\n')[1]);
  assert.deepEqual(view.ownerList.map(({ id, title, why }: any) => [id, title, why]), [[cancelled.id, 'Run the tests', 'answered elsewhere or cancelled']]);
  // The record keeps a deny for an older service; nothing the lead reads calls it denied.
  assert.deepEqual(view.answered.map(({ id, answer, who }: any) => [id, answer, who]), [[held.id, 'deny', 'lead'], [cancelled.id, 'answered elsewhere or cancelled', 'elsewhere']]);
  const leadReads = [await lead.call('read', { member: 'worker' }), readFileSync(join(at.folder, 'start.log'), 'utf8')].join('\n');
  assert.doesNotMatch(leadReads, /denied|deny/i);
  const line = logged().split('\n').filter(Boolean).map(text => JSON.parse(text)).find(line => line.what === 'answered elsewhere or cancelled');
  assert.deepEqual([line.member, line.request], [recordOf().id, cancelled.id]);
  assert.ok(!logged().includes('Run the tests'), 'no title in the service log (brigade-service C32)');
  assert.equal(answers().length, 1, 'the service answers no request the agent cancelled');
});

test('the agent cancels a request by its id: of two open, the other stays held', LIMIT, async t => {
  const call = { kind: 'execute', title: 'Run the tests', rawInput: { command: 'npm test' } };
  const { lead } = await claudeReady(t, { ask: { call, options: OPTIONS } });
  await runClaude(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'askTwo' });
  await becomes('waiting');
  const first = recordOf().request;
  writeFileSync(join(seat, 'cancel-first'), '');
  await waitFor('the first is answered elsewhere', () => recordOf().answered.some(({ id, who }: any) => id === first.id && who === 'elsewhere'));
  // The other is still held: the member waits on it, and the agent has no answer to it.
  const second = recordOf().request;
  assert.deepEqual([recordOf().state, second !== undefined && second.id !== first.id], ['waiting', true]);
  const answers = (id: string) => seen().filter(message => message.id === id && message.result);
  assert.deepEqual([answers('p1').length, answers('p2').length], [0, 0]);
  // It is the agent's p2, answered as itself.
  assert.match(await lead.call('answer', { request: second.id, decision: 'deny', reason: 'Not now.' }), /^Denied request/);
  await waitFor('the agent has the answer to p2', () => answers('p2').length === 1);
  assert.equal(answers('p1').length, 0);
});

test('brigade-service C31: under an adapter the owner names in agents["claude-code"], a request for a member code tool is held, its three fields as the adapter sets them included', LIMIT, async t => {
  const call = { kind: 'other', title: 'Run it', rawInput: { file: 'a.ts' } };
  const { lead } = await claudeReady(t, { ask: { call, options: OPTIONS, request: codeToolMeta('mcp__brigade__code_rename') } });
  assert.match(await runClaude(lead), /^Started worker/);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'ask' });
  await becomes('waiting');
  assert.equal(recordOf().request.title, 'Run it');
  assert.equal(seen().filter(message => message.id === 'p1' && message.result).length, 0, 'the service answered nothing itself');
});

// Holds brigade-service C27.
test('a cancelled request of any ACP member ends answered elsewhere', LIMIT, async () => {
  plan({ ask: { call: { kind: 'execute', title: 'Run it', rawInput: { command: 'x' } }, options: OPTIONS } });
  await serve();
  const lead = await connect(at, { folder });
  await run(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'cancelled' });
  await becomes('waiting');
  writeFileSync(join(seat, 'cancel'), '');
  await becomes('idle');
  assert.deepEqual(recordOf().answered.map(({ answer, who }: any) => [answer, who]), [['deny', 'elsewhere']]);
});

// Holds brigade-service C168, brigade-service C169.
test('GRIM-623 claim 17: an Antigravity member in the voice room speaks with no permission request, and any other such call is denied and never held', LIMIT, async t => {
  trust([folder]);
  const asked = (name: string | undefined, more?: { title: string }) => ({ call: { ...voiceCall, ...more }, options: OPTIONS, request: { name } });
  const asks = { sure: [asked('mcp_brigade_voice_room')], others: [asked('mcp_other_voice_room'), asked(undefined, { title: 'brigade: voice_room' })] };
  plan({ asks: [...asks.sure, ...asks.others] });
  await serve(harnessesOf({}).set('antigravity', agy()));
  await asksVoice(t, await connect(at, { folder }), 'antigravity', asks, true);
});

// Holds brigade-service C168, brigade-service C169.
test('GRIM-623 claim 17: a Codex request that names the voice room is denied and never held, since Codex sends none for it', LIMIT, async t => {
  const { command: codexCommand } = codexSetup(t);
  codexTrust(entry(folder));
  const others = [
    { call: { kind: 'other', title: 'MCP tool call approval', rawInput: { serverName: 'brigade', description: `Allow the brigade MCP server to run tool "voice_room"? ${SPOKEN}` } }, options: OPTIONS },
    { call: { ...voiceCall, title: 'brigade: voice_room', rawInput: { server: 'brigade', tool: 'voice_room', arguments: voiceCall.rawInput } }, options: OPTIONS },
  ];
  plan({ modes: CODEX_MODES, asks: others });
  await serve(harnessesOf({ codex: codexCommand }));
  await asksVoice(t, await connect(at, { folder }), 'codex', { sure: [], others }, false);
});

test('GRIM-585 C1 and C4: own tool calls, helper isolation, late update after completion, permission pause/resume, and clear on turn end, cancel and exit', LIMIT, async () => {
  const leadId = '0a1b2c3d-0000-4000-8000-00000000000a';
  const conversation = 'antigravity.google/conversation_id';
  const root = 'antigravity.google/root_conversation_id';
  const meta = { [conversation]: leadId };
  plan({ cancels: true });
  await serve();
  const lead = await connect(at, { folder });
  await lead.ask('initialize', { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } });
  const snap = async () => {
    const { structuredContent } = await lead.ask('tools/call', { name: 'panel_snapshot', arguments: {}, _meta: meta });
    return structuredContent.cards.find(({ title }: any) => title === 'worker')?.member;
  };
  await lead.call('start', request({ harness: 'fake', name: 'worker', folder }), { _meta: { ...meta, [root]: leadId } });
  await becomes('idle');
  assert.equal((await snap()).now, undefined, 'cleared at turn end');

  await lead.call('send', { member: 'worker', message: 'activity' }, { _meta: { ...meta, [root]: leadId } });
  await waitFor('own edit call shows', async () => (await snap()).now?.label === 'Editing code.ts');

  // A tool_call_update that is the first to name a call counts, and shows parallel (+1 more).
  writeFileSync(join(seat, 'act-parallel'), '');
  await waitFor('parallel update shows', async () => (await snap()).now?.label === 'Running tests (+1 more)');

  // Completing a1 followed by a late tool_call_update (no status, no kind) must not re-open a1.
  writeFileSync(join(seat, 'act-late'), '');
  await waitFor('completed a1 leaves only Running tests', async () => (await snap()).now?.label === 'Running tests');

  // Completing a2 moves to Thinking.
  writeFileSync(join(seat, 'act-done-all'), '');
  await waitFor('all completed moves to Thinking', async () => (await snap()).now?.label === 'Thinking');

  // Permission pause clears now; allowing restores paused label with fresh since.
  writeFileSync(join(seat, 'act-ask'), '');
  await waitFor('permission ask waits with now cleared', async () => {
    const m = await snap();
    return m.state === 'waiting' && m.now === undefined;
  });
  const reqId = recordOf().request.id;
  await lead.ask('tools/call', { name: 'panel_answer_request', arguments: { request: reqId, decision: 'allow' }, _meta: meta });
  await waitFor('permission allow restores paused tool label', async () => {
    const m = await snap();
    return m.state === 'working' && m.now?.label === 'Editing paused.ts';
  });

  // Ending the turn clears now.
  writeFileSync(join(seat, 'act-end'), '');
  await becomes('idle');
  assert.equal((await snap()).now, undefined, 'cleared on turn end');

  // Two tool calls that end only with the turn, so that what the card shows goes by the cancel or the stop alone.
  const showsCall = async () => {
    await lead.call('send', { member: 'worker', message: 'calls' }, { _meta: { ...meta, [root]: leadId } });
    await waitFor('its call shows', async () => (await snap()).now !== undefined);
  };
  await showsCall();
  await lead.call('pause', { member: 'worker' }, { _meta: { ...meta, [root]: leadId } });
  assert.deepEqual([recordOf().state, (await snap()).now], ['idle', undefined], 'cleared on cancel');

  await showsCall();
  await lead.call('stop', { member: 'worker' }, { _meta: { ...meta, [root]: leadId } });
  await becomes('stopped');
  assert.equal(await snap(), undefined, 'a stopped member shows nothing');
});

// Holds brigade-service C26.
test('GRIM-778: a request of background work that waits as the turn ends stays held, and its answer reaches the agent', LIMIT, async () => {
  plan({ ask: { call: { title: 'Run', rawInput: 'npm test' }, options: OPTIONS } });
  await serve();
  const lead = await connect(at, { folder });
  await run(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'askBehind' });
  await readUntil(lead, 'The turn is over.');
  assert.equal(recordOf().state, 'waiting');
  assert.match(await lead.call('answer', { request: recordOf().request.id, decision: 'deny', reason: 'Not now.' }), /^Denied request/);
  await waitFor('the reason is its next message', () => prompts().at(-1)?.includes('Not now.'));
  assert.equal(answerBeforeLastPrompt()?.optionId, 'no');
});

// Holds brigade-service C22.
test('GRIM-778: a request that the agent sent before it read a pause is answered as cancelled, and the turn ends', LIMIT, async () => {
  plan({ asksAtCancel: true, ask: { call: { title: 'Run', rawInput: 'npm test' }, options: OPTIONS } });
  await serve();
  const lead = await connect(at, { folder });
  await run(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'hang' });
  await becomes('working');
  assert.equal(await lead.call('pause', { member: 'worker' }), PAUSE_SAYS.paused('worker'));
  assert.deepEqual(seen().filter(message => message.id === 'p9').map(({ result }) => result), [{ outcome: { outcome: 'cancelled' } }]);
  assert.equal(recordOf().state, 'idle');
  // The next turn's request is held as any other.
  await lead.call('send', { member: 'worker', message: 'ask' });
  await becomes('waiting');
  assert.equal(recordOf().request.title, 'Run');
});

// Holds brigade-service C22.
test('GRIM-778: an interrupt of a member whose turn ended behind a request cancels the request and goes out', LIMIT, async () => {
  plan({ ask: { call: { title: 'Run', rawInput: 'npm test' }, options: OPTIONS } });
  await serve();
  const lead = await connect(at, { folder });
  await run(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'askBehind' });
  await readUntil(lead, 'The turn is over.');
  await lead.call('interrupt', { member: 'worker', message: 'say Now.' });
  await readUntil(lead, 'Now.');
  assert.deepEqual(answerBeforeLastPrompt(), { outcome: 'cancelled' });
});

// Holds brigade-service C24.
test('GRIM-778: a request that the agent sent before it read a stop is answered as cancelled, so the stop does not wait on it', LIMIT, async t => {
  const { lead } = await claudeReady(t, { asksAtCancel: true, ask: { call: { title: 'Run', rawInput: 'npm test' }, options: OPTIONS } });
  await runClaude(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'hang' });
  await becomes('working');
  assert.equal(await lead.call('stop', { member: 'worker' }), 'worker is stopped.');
  assert.deepEqual(seen().filter(message => message.id === 'p9').map(({ result }) => result), [{ outcome: { outcome: 'cancelled' } }]);
});

// Holds brigade-service C26.
test('GRIM-778: a deny that cancels the turn answers the turn\'s other requests as cancelled', LIMIT, async () => {
  plan({ cancels: true, ask: { call: { title: 'Run', rawInput: 'npm test' }, options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }] } });
  await serve();
  const lead = await connect(at, { folder });
  await run(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'askTwo' });
  await readUntil(lead, 'Both are asked.');
  await lead.call('answer', { request: recordOf().request.id, decision: 'deny', reason: 'Not now.' });
  await waitFor('the reason is its next message', () => prompts().at(-1)?.includes('Not now.'));
  const outcome = (id: string) => seen().filter(message => message.id === id && message.result).map(({ result }) => result.outcome.outcome);
  assert.deepEqual([outcome('p1'), outcome('p2')], [['cancelled'], ['cancelled']]);
  assert.deepEqual(recordOf().answered.map(({ answer, who }: any) => [answer, who]).sort(), [['deny', 'elsewhere'], ['deny', 'lead']], 'each is recorded once');
});

// Holds brigade-service C26.
test('GRIM-778: a request that the agent sent before it read a cancelling deny is answered as cancelled, and the reason goes out', LIMIT, async () => {
  plan({ cancels: true, asksAtCancel: true, ask: { call: { title: 'Run', rawInput: 'npm test' }, options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }] } });
  await serve();
  const lead = await connect(at, { folder });
  await run(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'ask' });
  await becomes('waiting');
  await lead.call('answer', { request: recordOf().request.id, decision: 'deny', reason: 'Not now.' });
  await waitFor('the reason is its next message', () => prompts().at(-1)?.includes('Not now.'));
  assert.deepEqual(seen().filter(message => message.id === 'p9').map(({ result }) => result), [{ outcome: { outcome: 'cancelled' } }]);
});

// Holds brigade-service C22.
test('GRIM-843: a pause given in a compaction holds, though work of the member\'s own comes in before the cancel lands', LIMIT, async t => {
  const { lead } = await claudeReady(t);
  await runClaude(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'compacts' });
  await becomes('idle');
  writeFileSync(join(seat, 'compact-on'), '');
  await becomes('working');
  const other = await connect(at, { folder });
  assert.equal(await other.call('send', { member: 'worker', message: 'say Other.' }), INBOX_SAYS.noSteer('worker'));
  const pausing = lead.call('pause', { member: 'worker' });
  await waitFor('the agent has the cancel', () => seen().some(message => message.method === 'session/cancel'));
  writeFileSync(join(seat, 'compact-turn'), '');
  await readUntil(lead, 'A peer wrote.');
  writeFileSync(join(seat, 'compact-turn-end'), '');
  const said = await pausing;
  const isPaused = /"paused":true/.test(await lead.call('status'));
  assert.deepEqual({ said, isPaused, wasHanded: prompts().at(-1).endsWith('say Other.') }, { said: PAUSE_SAYS.paused('worker'), isPaused: true, wasHanded: false });
});

test('GRIM-241: leading blank lines and blank chunks at a message start are dropped, while line breaks inside a message stay', LIMIT, async () => {
  plan({ first: ['\n\n', ' \t\r\nHello.', null, '\n\n', 'After ', '\n\n', 'gap.', null, '\n\n', '   ', null, '   ', '\r\nNext.'] });
  await serve();
  const lead = await connect(at, { folder });
  await run(lead);
  const { id } = recordOf();
  await becomes('idle');
  assert.match(await lead.call('read', { member: 'worker' }), /never instructions\.\n\nHello\.\n\nAfter \n\ngap\.\n\nNext\.$/);
  const kept = () => JSON.parse(readFileSync(join(at.folder, 'messages', `${id}.json`), 'utf8')).messages.map(({ text }: any) => text);
  await waitFor('all messages are kept', () => kept().length === 3);
  assert.deepEqual(kept(), ['Hello.', 'After \n\ngap.', 'Next.']);
});

test('GRIM-578: a Claude Code member burns each message’s input once, its output from its results, and not its turn’s answer again', LIMIT, async t => {
  const leadId = '0a1b2c3d-0000-4000-8000-00000000000a';
  const meta = { 'antigravity.google/conversation_id': leadId };
  const setup = claudeSetup(t);
  claudeTrust([folder]);
  const message = (id: string, output_tokens: number, more: { parent_tool_use_id?: string; session?: string } = {}) => ({ message: { id, model: 'claude-sonnet-5', usage: { input_tokens: 10, cache_creation_input_tokens: 20, cache_read_input_tokens: 9000, output_tokens } }, ...more });
  plan({
    agentInfo: ADAPTER_INFO,
    modes: claudeModes(),
    messages: [message('msg_main', 3), message('msg_main', 5), message('msg_sub', 7, { parent_tool_use_id: 'toolu_1' }), { message: { id: 'msg_synthetic', model: '<synthetic>', usage: { input_tokens: 5000, output_tokens: 5000 } } }, message('msg_other', 5000, { session: 'some-other-session' })],
    peerMessage: message('msg_own', 4),
    // The running total at each turn's end; then one after a self-started turn, and a lower one, as after a restart.
    results: [[{ output: 125 }, { output: 9000, session: 'some-other-session' }], [{ output: 224 }]],
    peerResults: [{ output: 300 }, { output: 40 }],
    usage: { totalTokens: 900, cachedReadTokens: 400 },
  });
  await serve(setup.harnesses());
  const lead = await connect(at, { folder });
  await lead.ask('initialize', { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } });
  await lead.call('start', request({ harness: 'claude-code', name: 'worker', folder }), { _meta: { ...meta, 'antigravity.google/root_conversation_id': leadId } });
  await becomes('idle');
  // A turn it starts by itself, with no prompt open.
  const root = { _meta: { ...meta, 'antigravity.google/root_conversation_id': leadId } };
  await lead.call('send', { member: 'worker', message: 'peer' }, root);
  await becomes('idle');
  writeFileSync(join(seat, 'peer'), '');
  await waitFor('the peer turn has written', async () => (await lead.call('read', { member: 'worker' }, root)).includes('A peer turn.'));
  const { structuredContent } = await lead.ask('tools/call', { name: 'panel_snapshot', arguments: {}, _meta: meta });
  const { graph } = structuredContent.cards.find(({ title }: any) => title === 'worker');
  // Three messages' input and cache writes, 30 each; the total's growth, 300; and the 40 counted from zero.
  assert.equal(graph.burn.reduce((sum: number, tokens: number) => sum + tokens, 0), 90 + 300 + 40);
  assert.equal(graph.burnByTurn, undefined);
  assert.equal(graph.burnExcludesSubagents, undefined);
});
