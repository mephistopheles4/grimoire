// What was held for a member that ends, and who is told (brigade-service C187 to C190): the service's real members on
// a mocked clock, with a harness that is a stand-in. A crash drops the clock's timers and opens the members again on the
// same folder, with no close.

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import type { Adapter, Caller, Events } from './members.ts';
import { openMembers } from './members.ts';
import { DEFAULTS } from './names.ts';
import { request, standIn } from './stand-in.mts';
import { INBOX_SAYS, NOT_RESUMED, RESUME_SAYS } from './words.ts';

const OWNERS = 'Look at the moon.';

/** Lets what the last step began run on: nothing here waits for the clock or another program. */
const settle = async () => { for (let turn = 0; turn < 6; turn++) await new Promise(done => setImmediate(done)); };

/** A lead with the members `a`, which works, and `b`, and another lead. Each of them, and the owner, sends `a` a message, which is held. */
async function threeHeld(t: TestContext, { hasProgram = true } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'gbl-'));
  const checkout = join(home, 'repo');
  mkdirSync(checkout);
  let now = 1_800_000_000_000;
  const agent = standIn();
  const bothResumed = Promise.withResolvers<void>();
  let resumes = 0;
  const { start } = agent;
  const harness = Object.assign(agent, {
    /** Without a program on record, a member an earlier service left stays live until its heartbeat is stale. */
    async start(given: Parameters<typeof start>[0], events: Events) {
      const { child, ...running } = await start.call(agent, given, events);
      return { ...running, ...(hasProgram ? { child } : {}) };
    },
    refusal: async () => undefined,
    /** Set to leave each resume open until its member is stopped. */
    holdsResume: false,
    /** The member whose resume is held open. */
    resuming: undefined as string | undefined,
    /** Set to fail each resume. */
    failsResume: false,
    /** Set to let the next service's harness resume nobody. */
    hasNoResume: false,
    /** What a resume that was stopped still waits for before it ends. */
    resumeEnds: undefined as Promise<void> | undefined,
    async resume({ id, name, worktree, signal }: Parameters<NonNullable<Adapter['resume']>>[0], events: Events) {
      if (harness.failsResume) throw new Error('no session');
      if (harness.holdsResume) {
        harness.resuming = name;
        await new Promise<void>(stopped => signal.addEventListener('abort', () => stopped()));
        await harness.resumeEnds;
        throw new Error('stopped');
      }
      const running = await harness.start({ id, input: { name } as never, worktree }, events);
      events.state('idle');
      if (++resumes === 2) bothResumed.resolve();
      return running;
    },
  });
  const open = () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now });
    return openMembers({ folder: join(home, 'data'), home, version: '0.0.1', settings: DEFAULTS, harnesses: new Map([['stand-in', harness.hasNoResume ? { ...harness, resume: undefined } : harness]]), changed: () => {} });
  };
  let members = open();
  t.after(async () => {
    await members.close();
    mock.timers.reset();
    rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });
  const never = new AbortController().signal;
  const call = async (who: Caller, tool: string, args: object = {}): Promise<string> => {
    const answer = await members.call(tool, who, args as never, never);
    await settle();
    return 'refused' in answer ? `Refused: ${answer.refused}` : answer.text as string;
  };
  const connect = (folder: string) => members.caller({ version: '0.0.1', folder });
  const lead = connect(home), other = connect(home);
  // `b` first: a restart resumes them in this order, one at a time.
  for (const name of ['b', 'a']) {
    assert.match(await call(lead, 'start', request({ folder: checkout, name })), /^Started/);
    harness.members.get(name)!.events.session(`session-${name}`);
    harness.members.get(name)!.events.state('idle');
  }
  await call(other, 'status');
  const [a, b] = ['a', 'b'].map(name => harness.members.get(name)!);
  const peer = connect(b.worktree);
  a.events.state('working');
  for (const who of [lead, peer, other]) assert.equal(await call(who, 'send', { member: 'a', message: 'Look at the tides.' }), 'held');
  /** The owner's own message to `a`, from the page that goes through this lead. */
  const ownerSends = async (who: Caller, message: string) => {
    const answer = await members.call('send', who, { member: a!.id, message, surface: 'browser' } as never, never, undefined, 'owner');
    return 'refused' in answer ? answer.refused : answer.text;
  };
  assert.equal(await ownerSends(lead, OWNERS), 'held');
  const owners = () => members.messages(a!.id).messages.filter(({ from }) => from === 'owner').map(({ text }) => text);
  const ofOwner = () => members.messages(a!.id).messages.find(({ from }) => from === 'owner')?.delivery;
  /** What waits in a lead's inbox, taken out: the answer that carries it is written. */
  const inbox = (who: Caller) => {
    const { signal } = new AbortController();
    const told = members.inbox(who, undefined, signal).join('\n');
    members.written(signal, true);
    return told;
  };
  /** What a lead's next answer says of the members that a restart resumed, or could not. */
  const notes = (who: Caller) => members.resumeNotes(who, undefined).join('\n');
  /** Ends the service as a signal does, with no restart. */
  const end = () => members.close();
  /** `change` runs while no service does. */
  const crash = async (change = () => {}) => {
    change();
    now = Date.now() + 1000;
    mock.timers.reset();
    members = open();
    await settle();
  };
  const restart = async (change?: () => void) => {
    members.forRestart(true);
    await members.close();
    await crash(change);
  };
  /** That lead's chat, on a connection of its own to the service that runs now. */
  const back = async (id: string) => {
    const who = connect(home);
    assert.match(await call(who, 'join_as_lead', { id }), new RegExp(`^You are Brigade lead ${id}`));
    return who;
  };
  /** Empties both leads' inboxes. */
  const forget = () => { for (const who of [lead, other]) inbox(who); };
  return { bothResumed: bothResumed.promise, call, crash, end, connect: () => connect(home), file: (name: string) => join(home, 'data', name), restart, back, inbox, notes, ownerSends, owners, forget, ofOwner, ids: [lead, other].map(who => members.leadIdOf(who)) as [string, string], harness, lead, other, a: a!, b: b! };
}

/** News of a crash that names `a`: the members come in the order of their ids, which are random. */
const NAMES_A = /had messages held for them: (b, )?a[.,]/;
const count = (text: string, words: string) => text.split(words).length - 1;

for (const [how, ends] of [
  ['its lead stops it', ({ call, lead }) => call(lead, 'stop', { member: 'a' })],
  ['its program fails', async ({ a }) => { a.events.failed('ended'); await settle(); }],
] satisfies [string, (at: Awaited<ReturnType<typeof threeHeld>>) => Promise<unknown>][])
  test(`brigade-service C187 (GRIM-764): when ${how}, each sender of a message held for a member is told once that it never arrived`, async t => {
    const at = await threeHeld(t);
    at.forget();
    await ends(at);
    for (const who of [at.lead, at.other]) assert.equal(count(at.inbox(who), INBOX_SAYS.lostHeld('a', 1)), 1);
    assert.equal(count(at.b.sent.join('\n'), INBOX_SAYS.lostYours('a', 1)), 1);
    assert.equal(at.ofOwner(), 'lost');
    assert.deepEqual(at.a.sent, []);
  });

test('brigade-service C187 (GRIM-764): a restart hands over what is held, so nobody is told that it was lost', async t => {
  const at = await threeHeld(t);
  at.forget();
  await at.restart();
  await at.bothResumed;
  await settle();
  const a = at.harness.members.get('a')!;
  for (let turn = 0; turn < 5; turn++) {
    a.events.state('idle');
    await settle();
  }
  assert.deepEqual([count(a.sent.join('\n'), 'Look at the tides.'), count(a.sent.join('\n'), OWNERS), at.ofOwner()], [3, 1, 'delivered']);
  const told = [...at.harness.members.get('b')!.sent];
  for (const id of at.ids) told.push(at.inbox(await at.back(id)));
  assert.doesNotMatch(told.join('\n'), /never delivered|as after a crash/);
});

test('brigade-service C187 (GRIM-764): a member stopped before a restart has resumed it tells the lead, for the messages of a member that has ended too', async t => {
  const at = await threeHeld(t);
  at.harness.holdsResume = true;
  await at.restart();
  const lead = await at.back(at.ids[0]);
  at.inbox(lead);
  assert.equal(await at.call(lead, 'stop', { member: 'a' }), 'a is stopped.');
  assert.equal(count(at.inbox(lead), INBOX_SAYS.lostHeld('a', 2)), 1);
  assert.equal(count(at.inbox(await at.back(at.ids[1])), INBOX_SAYS.lostHeld('a', 1)), 1, 'the file named the other lead');
  await at.call(lead, 'stop', { member: 'b' });
});

test('brigade-service C188 (GRIM-764): after a crash each lead is told once which members were live, and no wait ends for it', async t => {
  const at = await threeHeld(t);
  await at.call(at.lead, 'stop', { member: 'b' });
  at.forget();
  await at.crash();
  for (const id of at.ids) {
    const lead = await at.back(id);
    const waits = at.call(lead, 'wait');
    await settle();
    mock.timers.tick(60_000);
    assert.equal(await waits, INBOX_SAYS.none);
    assert.equal(count(at.inbox(lead), INBOX_SAYS.lostInCrash(['a'])), 1);
  }
});

test('brigade-service C187 (GRIM-764): a held message whose prompt fails as it is handed on is told as lost with the rest', async t => {
  const at = await threeHeld(t);
  at.forget();
  at.a.problem = new Error('the prompt was refused');
  at.a.events.state('idle');
  await settle();
  for (const who of [at.lead, at.other]) assert.equal(count(at.inbox(who), INBOX_SAYS.lostHeld('a', 1)), 1);
  assert.deepEqual([at.a.sent, at.ofOwner()], [[], 'lost']);
});

test('brigade-service C188 (GRIM-764): a restart after a crash is told as no second one', async t => {
  const at = await threeHeld(t, { hasProgram: false });
  await at.crash();
  const [id] = at.ids;
  assert.equal(count(at.inbox(await at.back(id)), 'as after a crash'), 1);
  await at.restart();
  assert.equal(at.inbox(await at.back(id)), '');
});

test('brigade-service C188 (GRIM-764): after a service that ended with no live member, no lead is told of a crash', async t => {
  const at = await threeHeld(t);
  for (const member of ['a', 'b']) await at.call(at.lead, 'stop', { member });
  at.forget();
  await at.crash();
  for (const id of at.ids) assert.equal(at.inbox(await at.back(id)), '');
});

test('brigade-service C189 (GRIM-768): news of lost messages that no lead has taken crosses a restart, a second one too', async t => {
  const at = await threeHeld(t);
  at.forget();
  await at.call(at.lead, 'stop', { member: 'a' });
  await at.restart();
  await at.restart();
  for (const id of at.ids) assert.equal(count(at.inbox(await at.back(id)), INBOX_SAYS.lostHeld('a', 1)), 1);
});

test('brigade-service C189 (GRIM-768): news of a crash that no lead has taken crosses a restart', async t => {
  const at = await threeHeld(t);
  await at.crash();
  await at.restart();
  for (const id of at.ids) {
    const told = at.inbox(await at.back(id));
    assert.deepEqual([count(told, 'as after a crash'), NAMES_A.test(told), told.includes('b')], [1, true, true]);
  }
});

test('brigade-service C189 (GRIM-768): a stop still under way as a restart begins tells each sender\'s lead', async t => {
  const at = await threeHeld(t);
  at.forget();
  const { promise, resolve } = Promise.withResolvers<void>();
  at.a.onStop = () => promise;
  const stops = at.call(at.lead, 'stop', { member: 'a' });
  await settle();
  const restarts = at.restart();
  await settle();
  resolve();
  await Promise.all([stops, restarts]);
  // The member that sent one ends with the service, so its lead hears for it.
  for (const [n, id] of at.ids.entries()) assert.equal(count(at.inbox(await at.back(id)), INBOX_SAYS.lostHeld('a', 2 - n)), 1);
  assert.equal(at.ofOwner(), 'lost');
});

for (const [how, isWorking, ends] of [
  ['its lead stops it', true, ({ call, lead }) => call(lead, 'stop', { member: 'b' })],
  ['a restart ends it', true, ({ restart }) => restart()],
  ['its program refuses the news', false, async () => {}],
] satisfies [string, boolean, (at: Awaited<ReturnType<typeof threeHeld>>) => Promise<unknown>][])
  test(`brigade-service C189 (GRIM-768): a member that ends before it reads that its message was lost leaves that to its lead: ${how}`, async t => {
    const at = await threeHeld(t);
    at.forget();
    if (isWorking) at.b.events.state('working');
    else at.b.problem = new Error('the prompt was refused');
    await at.call(at.lead, 'stop', { member: 'a' });
    await ends(at);
    const told = [];
    for (const id of at.ids) told.push(count(at.inbox(await at.back(id)), INBOX_SAYS.lostHeld('a', 1)));
    // The lead's own message, and its member's.
    assert.deepEqual(told, [2, 1]);
  });

test('brigade-service C189 (GRIM-768): what a member that did not resume holds back is told as lost at the next restart', async t => {
  const at = await threeHeld(t);
  at.harness.failsResume = true;
  await at.restart();
  for (const id of at.ids) assert.match(at.inbox(await at.back(id)), /a did not resume, and holds back/);
  await at.restart();
  for (const [n, id] of at.ids.entries()) assert.equal(count(at.inbox(await at.back(id)), INBOX_SAYS.lostHeld('a', 2 - n)), 1);
  assert.equal(at.ofOwner(), 'lost');
});

for (const [how, set] of [['waits its turn to resume', 'holdsResume'], ['did not resume', 'failsResume']] as const)
  test(`brigade-service C190 (GRIM-768): after a crash soon after a restart, a member that ${how} and holds messages is named too`, async t => {
    const at = await threeHeld(t);
    at.harness[set] = true;
    await at.restart();
    await settle();
    for (const id of at.ids) at.inbox(await at.back(id));
    await at.crash();
    for (const id of at.ids) assert.match(at.inbox(await at.back(id)), NAMES_A);
    at.harness[set] = false;
    await at.crash();
    assert.doesNotMatch(at.inbox(await at.back(at.ids[0])), NAMES_A, 'the next crash names it no more');
  });

test('brigade-service C190 (GRIM-768): after a service that a signal ended, the members that held messages are named, and no other', async t => {
  const at = await threeHeld(t);
  at.forget();
  await at.end();
  assert.deepEqual(JSON.parse(readFileSync(at.file('holding.json'), 'utf8')), { members: [at.a.id], leads: [] });
  await at.crash();
  for (const id of at.ids) assert.equal(count(at.inbox(await at.back(id)), INBOX_SAYS.lostInCrash(['a'])), 1);
});

test('brigade-service C190 (GRIM-768): a member stopped while it waited to resume is named by no later crash', async t => {
  const at = await threeHeld(t);
  at.harness.holdsResume = true;
  await at.restart();
  const lead = await at.back(at.ids[0]);
  for (const member of ['a', 'b']) await at.call(lead, 'stop', { member });
  for (const id of at.ids) at.inbox(await at.back(id));
  await at.crash();
  for (const id of at.ids) assert.equal(at.inbox(await at.back(id)), '');
});

test('brigade-service C190 (GRIM-768): news no lead has taken outlives crashes, once, and goes once it is taken', async t => {
  const at = await threeHeld(t);
  at.forget();
  for (const member of ['a', 'b']) await at.call(at.lead, 'stop', { member });
  await at.crash();
  await at.crash();
  for (const id of at.ids) assert.equal(count(at.inbox(await at.back(id)), INBOX_SAYS.lostHeld('a', 1)), 1);
  await at.crash();
  for (const id of at.ids) assert.equal(at.inbox(await at.back(id)), '');
});

test('brigade-service C190 (GRIM-768): two crashes before a lead looks are told in one line', async t => {
  const at = await threeHeld(t);
  at.forget();
  await at.crash();
  await at.crash();
  for (const id of at.ids) {
    const told = at.inbox(await at.back(id));
    assert.deepEqual([count(told, 'as after a crash'), NAMES_A.test(told)], [1, true]);
  }
});

test('brigade-service C190 (GRIM-768): a damaged holding.json stops no start and tells nobody', async t => {
  const at = await threeHeld(t);
  for (const member of ['a', 'b']) await at.call(at.lead, 'stop', { member });
  at.forget();
  const write = (text: string) => () => writeFileSync(at.file('holding.json'), text);
  for (const change of [write('{'), write('{}'), write('{"members":["a name"],"leads":[]}'), () => mkdirSync(at.file('holding.json'))]) {
    await at.crash(change);
    for (const id of at.ids) assert.equal(at.inbox(await at.back(id)), '');
  }
});

for (const [how, before, change] of [
  ['too old to use', () => {}, file => {
    const given = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...given, at: 1 }));
  }],
  ['never written', file => void mkdirSync(file), file => rmSync(file, { recursive: true })],
] satisfies [string, (file: string) => void, (file: string) => void][])
  test(`brigade-service C190 (GRIM-768): each lead is told what was held when the hand-over file is ${how}`, async t => {
    const at = await threeHeld(t);
    at.forget();
    const file = at.file('hand-over.json');
    before(file);
    await at.restart(() => change(file));
    for (const id of at.ids) assert.equal(count(at.inbox(await at.back(id)), INBOX_SAYS.lostInCrash(['a'])), 1);
  });

test('brigade-service C189 (GRIM-768): a carried member that the next service cannot resume at all is told of to the other leads too', async t => {
  const at = await threeHeld(t);
  at.forget();
  at.harness.hasNoResume = true;
  await at.restart();
  assert.equal(count(at.inbox(await at.back(at.ids[1])), INBOX_SAYS.lostHeld('a', 1)), 1);
});

test('brigade-service C141 (GRIM-768): another lead\'s message that the file gives no lead for counts as nobody\'s', async t => {
  const at = await threeHeld(t);
  at.forget();
  at.harness.holdsResume = true;
  await at.restart(() => {
    const file = at.file('hand-over.json');
    const text = readFileSync(file, 'utf8');
    const without = text.replace(`"from":"${at.ids[1]}",`, '');
    assert.notEqual(without, text);
    writeFileSync(file, without);
  });
  const lead = await at.back(at.ids[0]);
  await at.call(lead, 'stop', { member: 'a' });
  assert.equal(count(at.inbox(lead), INBOX_SAYS.lostHeld('a', 2)), 1);
  assert.equal(at.inbox(await at.back(at.ids[1])), '');
  await at.call(lead, 'stop', { member: 'b' });
});

test('brigade-service C187 (GRIM-768): a lead that has since joined under another id is still told', async t => {
  const at = await threeHeld(t);
  at.forget();
  const third = at.connect();
  await at.call(third, 'status');
  const id = /You are Brigade lead ([0-9a-f]+)/.exec(await at.call(third, 'join_as_lead', { name: 'third' }))![1];
  await at.call(at.other, 'join_as_lead', { id });
  await at.call(at.lead, 'stop', { member: 'a' });
  assert.equal(count(at.inbox(at.other), INBOX_SAYS.lostHeld('a', 1)), 1);
});

test('brigade-service C189 (GRIM-768): a member stopped during its resume stays stopped over a restart, and what it held is told as lost', async t => {
  const at = await threeHeld(t);
  at.forget();
  at.harness.holdsResume = true;
  await at.restart();
  const lead = await at.back(at.ids[0]);
  assert.match(await at.call(lead, 'send', { member: 'b', message: 'Look at the tides.' }), /resuming/);
  const { promise, resolve } = Promise.withResolvers<void>();
  at.harness.resumeEnds = promise;
  const stops = at.call(lead, 'stop', { member: 'b' });
  await settle();
  const restarts = at.restart();
  await settle();
  resolve();
  await Promise.all([stops, restarts]);
  const next = await at.back(at.ids[0]);
  assert.equal(count(at.inbox(next), INBOX_SAYS.lostHeld('b', 1)), 1);
  assert.match(await at.call(next, 'send', { member: 'b', message: 'Still there?' }), /^Refused/);
  await at.call(next, 'stop', { member: 'a' });
});

test('brigade-service C190 (GRIM-768): a service killed while it still ends its members leaves which of them held messages', async t => {
  const at = await threeHeld(t);
  at.forget();
  at.b.onStop = () => new Promise(() => {});
  void at.end();
  await settle();
  await at.crash();
  for (const id of at.ids) assert.match(at.inbox(await at.back(id)), NAMES_A);
});

for (const how of ['restart', 'crash'] as const)
  test(`brigade-service C193 (GRIM-770): a member that did not come back is told of after a second ${how} too, once, and listed with why`, async t => {
    const at = await threeHeld(t);
    at.harness.failsResume = true;
    await at.restart();
    await at[how]();
    const lead = await at.back(at.ids[0]);
    const told = at.notes(lead);
    for (const name of ['a', 'b']) assert.equal(count(told, RESUME_SAYS.notResumed(name, NOT_RESUMED.program)), 1);
    assert.equal(at.notes(lead), '');
    await at[how]();
    const again = await at.back(at.ids[0]);
    assert.equal(at.notes(again), '', 'a lead that has heard is told no more');
    assert.equal(count(await at.call(again, 'status'), NOT_RESUMED.program), 2);
    at.harness.failsResume = false;
    assert.match(await at.call(again, 'resume', { member: 'a' }), /^Resumed a/);
    await at.call(again, 'stop', { member: 'a' });
    await at[how]();
    assert.equal(count(await at.call(await at.back(at.ids[0]), 'status'), NOT_RESUMED.program), 1, 'one that was resumed since is listed with no reason');
  });

test('brigade-service C193 (GRIM-770): what a carried member that cannot be resumed at all lost is still told after a second restart', async t => {
  const at = await threeHeld(t);
  at.harness.hasNoResume = true;
  await at.restart();
  await at.restart();
  assert.equal(count(at.notes(await at.back(at.ids[0])), RESUME_SAYS.notCarried('a')), 1);
});

test('brigade-service C190 (GRIM-770): a crash before a sender that works has heard of its loss names the member that its message was for', async t => {
  const at = await threeHeld(t);
  at.b.events.state('working');
  at.a.events.failed('ended');
  await settle();
  at.forget();
  await at.crash();
  for (const id of at.ids) assert.match(at.inbox(await at.back(id)), NAMES_A);
});

test('brigade-service C192 (GRIM-770): a lead that comes back after another took its members over still hears what it lost, and the other hears it once', async t => {
  const at = await threeHeld(t);
  at.forget();
  await at.call(at.lead, 'stop', { member: 'a' });
  await at.restart();
  const other = await at.back(at.ids[1]);
  at.inbox(other);
  for (const member of ['b', 'a']) await at.call(other, 'take_over', { member });
  await at.call(other, 'stop', { member: 'b' });
  await at.call(other, 'take_over', { member: 'a' });
  const lost = INBOX_SAYS.lostHeld('a', 1);
  assert.equal(count(at.inbox(other), lost), 1);
  assert.equal(count(at.inbox(await at.back(at.ids[0])), lost), 1);
});

test('brigade-service C192 (GRIM-770): news of a crash stays with the lead that is away, when another takes its member over', async t => {
  const at = await threeHeld(t);
  await at.crash();
  const other = await at.back(at.ids[1]);
  await at.call(other, 'take_over', { member: 'a' });
  assert.equal(count(at.inbox(other), 'had messages held for them'), 1);
  assert.match(at.inbox(await at.back(at.ids[0])), NAMES_A);
});

test('brigade-service C192 (GRIM-770): a lead that took over gets no second copy of the news after a restart', async t => {
  const at = await threeHeld(t);
  at.forget();
  await at.call(at.lead, 'stop', { member: 'a' });
  await at.restart();
  let other = await at.back(at.ids[1]);
  at.inbox(other);
  await at.call(other, 'take_over', { member: 'b' });
  const lost = INBOX_SAYS.lostHeld('a', 1);
  assert.equal(count(at.inbox(other), lost), 1);
  await at.restart();
  other = await at.back(at.ids[1]);
  await at.call(other, 'take_over', { member: 'a' });
  assert.equal(count(at.inbox(other), lost), 0);
  assert.equal(count(at.inbox(await at.back(at.ids[0])), lost), 1);
});

test('brigade-service C190 (GRIM-770): a holding.json with a reason that no copy writes tells nobody', async t => {
  const at = await threeHeld(t);
  at.harness.failsResume = true;
  await at.restart();
  const file = at.file('holding.json');
  await at.crash(() => writeFileSync(file, readFileSync(file, 'utf8').replaceAll('"why":"program"', '"why":"a word"')));
  const lead = await at.back(at.ids[0]);
  assert.equal(at.notes(lead), '');
  assert.equal(count(await at.call(lead, 'status'), 'notResumed'), 0);
});

test('brigade-service C193 (GRIM-770): a member that waited its turn to resume as the service crashed is listed with why, and its lead is told', async t => {
  const at = await threeHeld(t);
  at.harness.holdsResume = true;
  await at.restart();
  // The one before it in the queue is starting, so the news of the crash names that one.
  const waits = at.harness.resuming === 'a' ? 'b' : 'a';
  await at.crash();
  const lead = await at.back(at.ids[0]);
  assert.equal(at.notes(lead), RESUME_SAYS.notResumed(waits, NOT_RESUMED.handOver));
  assert.equal(count(await at.call(lead, 'status'), NOT_RESUMED.handOver), 1);
});

test('brigade-service C192 (GRIM-770): what a member was sent before a restart stays in its messages once a lead has resumed it', async t => {
  const at = await threeHeld(t);
  await at.call(at.lead, 'stop', { member: 'a' });
  await at.restart();
  const lead = await at.back(at.ids[0]);
  await at.call(lead, 'resume', { member: 'a' });
  await at.ownerSends(lead, 'Look at the sun.');
  assert.deepEqual(at.owners(), [OWNERS, 'Look at the sun.']);
});
