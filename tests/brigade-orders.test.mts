// Random orders of events, held to Brigade's rules on messages and restarts (brigade-service C191 to C195, GRIM-762).
// fast-check makes the orders and shortens one that breaks a rule. Each runs against the service's real members, on a
// mocked clock and a folder of its own, with a stand-in for the agent's program. A small model below says what each
// sender was told and what a member was given, and the rules compare the two.
//
// fast-check is the pinned one in tests/container/orders/, in the folder GRIMOIRE_ORDERS_DIR names, as athanor's image
// and CI set it. A host with neither that nor CI set skips the test. A failure prints its seed and the shortest order;
// GRIMOIRE_ORDERS_SEED and GRIMOIRE_ORDERS run that seed, or more orders. Members' ids are random, so a rare order needs a
// second run of its seed. What the model leaves out stands above C191 in the claims.

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openMembers } from '../brigade/service/members.ts';
import type { Adapter, Caller, Events, Members } from '../brigade/service/members.ts';
import { DEFAULTS } from '../brigade/service/names.ts';
import { request, standIn } from '../brigade/service/stand-in.mts';

const NAMES = ['a', 'b'] as const;
type Name = (typeof NAMES)[number];
type Lead = 0 | 1;
type Event =
  | { do: 'send'; to: Name; from: Lead | 'owner' | 'peer' }
  | { do: 'interrupt' | 'pause' | 'resume' | 'stop' | 'take over'; member: Name; by: Lead }
  | { do: 'turn begins' | 'turn ends' | 'program ends' | 'prompt fails'; member: Name }
  | { do: 'read' | 'leave' | 'return'; lead: Lead }
  | { do: 'restart' | 'crash'; back: [boolean, boolean]; resumes: 'at once' | 'later' | 'never' }
  | { do: 'resumes go on' }
  | { do: 'time'; minutes: number };

const said = (event: Event) => JSON.stringify(event);
const turn = () => new Promise(done => setImmediate(done));
const NEVER = new AbortController().signal;

type Sent = { text: string; from: string; isFirst: boolean };
type Seen = { state: string; heldMessages: number; paused?: true; leadGone: boolean };

/** One service after another on one folder, driven by the events, with the model of what was said and given. */
async function world(isSteering: boolean) {
  const home = mkdtempSync(join(tmpdir(), 'gbo-'));
  const checkout = join(home, 'repo');
  mkdirSync(checkout);
  /** The mocked clock's time: only the events move it. */
  let now = 1_800_000_000_000;
  /** Each text a member's program was given, in order, over every service. */
  const given: Record<Name, string[]> = { a: [], b: [] };
  /** The members whose program refused a prompt, until the test has seen it. */
  const refused = new Set<Name>();
  /** What went wrong where no assertion of the test's own can say so. */
  const wrong: string[] = [];
  const gone = new Set<number>();
  let pid = 2 ** 30;
  let resumes: 'at once' | 'later' | 'never' = 'at once';
  let gate = Promise.withResolvers<void>();
  const agent = standIn();
  agent.midWork = isSteering;
  const { start } = agent;
  const harness = Object.assign(agent, {
    async start(asked: Parameters<typeof start>[0], events: Events) {
      const { child, send, steer, ...running } = await start.call(agent, asked, events) as Awaited<ReturnType<typeof start>> & { steer?: (message: string, firstLine?: string) => Promise<'injected' | 'idle' | 'none'> };
      const name = asked.input.name as Name;
      return {
        ...running,
        child: { ...child, pid: ++pid },
        send: async (message: string, firstLine?: string) => {
          await send(message, firstLine).catch(problem => {
            refused.add(name);
            throw problem;
          });
          given[name].push(message);
        },
        ...(steer ? { steer: async (message: string, firstLine?: string) => {
          const how = await steer(message, firstLine);
          if (how === 'injected') given[name].push(message);
          return how;
        } } : {}),
      };
    },
    refusal: async () => undefined,
    async resume({ id, name, worktree, session, signal }: Parameters<NonNullable<Adapter['resume']>>[0], events: Events) {
      if (resumes === 'later') await Promise.race([gate.promise, new Promise(done => signal.addEventListener('abort', done))]);
      if (session !== `session-${name}` || id !== memberIds[name as Name]) wrong.push(`C193: ${name} was resumed as member ${id} on ${session}`);
      if (signal.aborted) throw new Error('stopped');
      if (resumes === 'never') throw new Error('no session');
      const running = await harness.start({ id, input: { name } as never, worktree }, events);
      events.state('idle');
      return running;
    },
  });
  const processes = { isGone: (child: { pid: number }) => gone.has(child.pid), isEnded: async (child: { pid: number }) => gone.has(child.pid) } as never;
  const open = (): Members => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now });
    return openMembers({ folder: join(home, 'data'), home, version: '0.0.1', settings: DEFAULTS, harnesses: new Map([['stand-in', harness as unknown as Adapter]]), changed: () => {}, processes });
  };
  let members = open();
  const connect = (folder: string) => members.caller({ version: '0.0.1', folder });
  const call = async (who: Caller, tool: string, args: object = {}, presser?: 'owner') => {
    const answer = await members.call(tool, who, args as never, NEVER, undefined, presser);
    return 'refused' in answer ? { refused: answer.refused, text: '' } : { text: answer.text };
  };

  const leads: (Caller | undefined)[] = [connect(home), connect(home)];
  for (const name of NAMES) {
    assert.match((await call(leads[0]!, 'start', request({ folder: checkout, name }))).text, /^Started/);
    harness.members.get(name)!.events.session(`session-${name}`);
    harness.members.get(name)!.events.state('idle');
  }
  await call(leads[1]!, 'status');
  const ids = leads.map(lead => members.leadIdOf(lead!));
  const memberIds = Object.fromEntries(NAMES.map(name => [name, harness.members.get(name)!.id])) as Record<Name, string>;
  const worktrees = Object.fromEntries(NAMES.map(name => [name, harness.members.get(name)!.worktree])) as Record<Name, string>;

  // --- the model ---
  let sends = 0;
  /** Told as held or delivered, and not given yet. */
  const pending: Record<Name, Sent[]> = { a: [], b: [] };
  /** How many messages were lost as the member ended, and how many of them each lead sent itself. */
  const lost: Record<Name, number> = { a: 0, b: 0 };
  const lostOf: Record<Name, number>[] = [{ a: 0, b: 0 }, { a: 0, b: 0 }];
  /** How many of them each lead was told of, and `b`, the one member that sends any. */
  const heard: Record<Name, number>[] = [{ a: 0, b: 0 }, { a: 0, b: 0 }, { a: 0, b: 0 }];
  const PEER = 2;
  const heardOf = (name: Name) => heard.reduce((sum, one) => sum + one[name], 0);
  /** A lead that takes over hears of what the gone lead lost, too. */
  let isTakenOver = false;
  /** The members whose lost messages were not heard of yet as a crash came: its news may name them in place of the count. */
  const unsure = new Set<Name>();
  const named = new Set<Name>();
  /** The members that a crash took messages from, until each lead heard their names. */
  const crashed: Set<Name>[] = [new Set(), new Set()];
  const isLive: Record<Name, boolean> = { a: true, b: true };
  const leadOf: Record<Name, Lead> = { a: 0, b: 0 };
  const isPaused: Record<Name, boolean> = { a: false, b: false };
  /** From when a member counts as having no lead: at once when its lead leaves, and after 10 minutes when a restart cut it off. */
  const goneFrom: Record<Name, number | undefined> = { a: undefined, b: undefined };
  /** The members that a restart could not bring back, until a lead heard of each. */
  const untold = new Set<Name>();
  const lostOwner: Record<Name, string[]> = { a: [], b: [] };

  /** What the service says of the members, asked by the lead of each, or by another when that one is gone. */
  const look = async (): Promise<Record<Name, Seen>> => {
    const seen = {} as Record<Name, Seen>;
    for (const name of NAMES) {
      const by = leads[leadOf[name]] ?? leads.find(lead => lead);
      const lines = by ? (await call(by, 'status')).text.split('\n').filter(line => line.startsWith('{')) : [];
      const line = lines.map(one => JSON.parse(one)).find(one => one.name === name);
      if (line) seen[name] = line;
    }
    return seen;
  };
  const ENDED = new Set(['stopped', 'failed', 'done']);
  /** Lets what began run on, until the service is quiet: no resume waits, but for one that the test holds. */
  const settle = async () => {
    for (let n = 0; n < 12; n++) await turn();
    for (let n = 0; ; n++) {
      const states = Object.values(await look()).map(({ state }) => state);
      if (resumes === 'later' || !states.some(state => state === 'resuming' || state === 'starting')) return;
      if (n > 5000) throw new Error(`the service never came to rest: ${states}`);
      await turn();
    }
  };

  const hear = (text: string, by?: Lead) => {
    for (const [, name, count] of text.matchAll(/\b([ab]) has ended, and (\d+) messages? /g)) heard[by ?? PEER]![name as Name] += Number(count);
    if (by === undefined) return;
    for (const [, names] of text.matchAll(/had messages held for them: ([ab, ]+)\./g)) for (const name of names!.split(', ')) {
      crashed[by]!.delete(name as Name);
      if (unsure.delete(name as Name)) named.add(name as Name);
    }
  };
  const read = (lead: Lead) => {
    const who = leads[lead];
    if (!who) return;
    const { signal } = new AbortController();
    const notes = members.resumeNotes(who, undefined).join('\n');
    for (const [, name] of notes.matchAll(/\b([ab]) could not be resumed/g)) untold.delete(name as Name);
    hear(members.inbox(who, undefined, signal).join('\n'), lead);
    members.written(signal, true);
  };
  const back = async (lead: Lead) => {
    if (leads[lead]) return;
    leads[lead] = connect(home);
    assert.match((await call(leads[lead]!, 'join_as_lead', { id: ids[lead] })).text, /^You are Brigade lead/);
    for (const name of NAMES) if (leadOf[name] === lead) goneFrom[name] = undefined;
  };

  /** How many of the texts in `given` the model has seen. */
  const seenOf: Record<Name, number> = { a: 0, b: 0 };
  /** Brings the model up to what the programs were given, each message once and in its sender's order. */
  function takeGiven(): void {
    for (const name of NAMES) {
      const news = given[name].slice(seenOf[name]);
      seenOf[name] = given[name].length;
      for (const text of news) {
        hear(text);
        const of = /^message \d+$/.exec(text.split('\n')[0]!)?.[0];
        if (of === undefined) continue;
        const at = pending[name].findIndex(one => one.text === of);
        assert.notEqual(at, -1, `C191: ${name} was given "${of}" again, or after its sender was told that it was lost`);
        const [taken] = pending[name].splice(at, 1);
        const before = pending[name].slice(0, at).find(one => one.from === taken!.from && !taken!.isFirst);
        assert.equal(before, undefined, `C191: ${name} was given "${of}" before "${before?.text}" of the same sender`);
      }
    }
  }
  /** The member has ended: what it was not given is lost. */
  function ended(name: Name): void {
    takeGiven();
    isLive[name] = isPaused[name] = false;
    lost[name] += pending[name].filter(({ from }) => from !== 'owner').length;
    for (const lead of [0, 1] as const) lostOf[lead]![name] += pending[name].filter(({ from }) => from === String(lead)).length;
    lostOwner[name].push(...pending[name].filter(({ from }) => from === 'owner').map(({ text }) => text));
    pending[name] = [];
  }

  /** The rules that can be seen after every event. */
  async function check(): Promise<void> {
    takeGiven();
    assert.deepEqual(wrong, []);
    if (!leads.some(lead => lead)) return;
    const seen = await look();
    for (const name of NAMES) {
      const one = seen[name];
      assert.ok(one, `C193: ${name} is not listed`);
      const isOver = ENDED.has(one.state);
      assert.equal(!isOver, isLive[name], `C193 and C195: ${name} is ${one.state}, and should be ${isLive[name] ? 'live' : 'ended'}`);
      const from = goneFrom[name];
      if (isLive[name]) assert.equal(one.leadGone, from !== undefined && now >= from, `C194: whether ${name} has no lead`);
      if (one.heldMessages !== undefined) {
        assert.equal(one.heldMessages, pending[name].length, `C192: ${name} holds ${one.heldMessages} messages, and senders were told of ${pending[name].length}`);
        if (isLive[name] && one.state !== 'resuming') assert.equal(one.paused === true, isPaused[name], `C193: whether ${name} is paused`);
      }
      for (const one of heard) assert.ok(one[name] <= lost[name], `C192: ${one[name]} messages for ${name} were told as lost, and ${lost[name]} were`);
    }
  }

  async function reopen(event: Extract<Event, { do: 'restart' | 'crash' }>) {
    now += 1000;
    mock.timers.reset();
    resumes = event.resumes;
    gate = Promise.withResolvers<void>();
    members = open();
    leads[0] = leads[1] = undefined;
    for (const name of NAMES) goneFrom[name] = now + 10 * 60_000;
    await turn();
    for (const lead of [0, 1] as const) if (event.back[lead]) await back(lead);
  }

  async function run(event: Event): Promise<void> {
    if (event.do === 'send' || event.do === 'interrupt') {
      const to = event.do === 'send' ? event.to : event.member;
      const from = event.do === 'send' ? event.from : event.by;
      const text = `message ${++sends}`;
      const isOwner = from === 'owner';
      // The owner's page acts through the chat of the member's lead.
      const who = isOwner ? leads[leadOf[to]] : from === 'peer' ? (to !== 'b' && isLive.b && resumes !== 'later' ? connect(worktrees.b) : undefined) : leads[from];
      if (!who) return;
      const isLeads = typeof from === 'number' && leadOf[to] === from;
      const one: Sent = { text, from: String(from), isFirst: event.do === 'interrupt' || (isLeads && isPaused[to]) };
      // Put down first: a member may be given it before its sender hears.
      if (one.isFirst) pending[to].unshift(one);
      else pending[to].push(one);
      const answer = await call(who, event.do, { member: isOwner ? memberIds[to] : to, message: text, ...(isOwner ? { surface: 'browser' } : {}) }, isOwner ? 'owner' : undefined);
      if (event.do === 'interrupt' && !isLeads) assert.ok(answer.refused, `C194: lead ${from} interrupted ${to}, which it does not lead`);
      if (event.do === 'send' && isLive[to]) assert.match(answer.refused ?? 'taken', /^taken$|has been idle for over an hour/, `C192: ${from}'s message to ${to}, which is live`);
      if (answer.refused !== undefined) pending[to] = pending[to].filter(other => other !== one);
      else if (isLeads) isPaused[to] = false;
      return;
    }
    if (event.do === 'pause' || event.do === 'stop' || event.do === 'resume') {
      const { member, by } = event;
      const who = leads[by];
      // The stand-in holds back the restart's resumes alone.
      if (!who || (event.do === 'resume' && resumes === 'later')) return;
      const isDone = (await call(who, event.do, { member })).refused === undefined;
      if (leadOf[member] !== by) return assert.ok(!isDone, `C194: lead ${by} could ${event.do} ${member}, which it does not lead`);
      if (!isDone) return;
      if (event.do === 'pause') isPaused[member] = true;
      if (event.do === 'stop') ended(member);
      if (event.do === 'resume') {
        isLive[member] = true;
        // That lead knows that it had not come back.
        untold.delete(member);
      }
    } else if (event.do === 'take over') {
      const { member, by } = event;
      const who = leads[by];
      if (!who) return;
      const isTaken = (await call(who, 'take_over', { member })).refused === undefined;
      assert.equal(isTaken, leadOf[member] === by || leads[leadOf[member]] === undefined, `C194: whether lead ${by} could take over ${member}, which lead ${leadOf[member]} leads`);
      if (!isTaken) return;
      if (leadOf[member] !== by) isTakenOver = true;
      leadOf[member] = by;
      goneFrom[member] = undefined;
    } else if (event.do === 'turn begins' || event.do === 'turn ends' || event.do === 'program ends' || event.do === 'prompt fails') {
      const { member } = event;
      const fake = harness.members.get(member)!;
      if (!isLive[member] || resumes === 'later') return;
      if (event.do === 'turn begins') {
        fake.events.state('working');
        // A turn that its program begins of itself ends the pause.
        isPaused[member] = false;
      }
      if (event.do === 'turn ends') fake.events.state('idle');
      if (event.do === 'program ends') {
        fake.events.failed('ended');
        ended(member);
      }
      if (event.do === 'prompt fails') {
        fake.problem = new Error('the prompt was refused');
        fake.events.state('idle');
        await settle();
        fake.problem = undefined;
        if (refused.delete(member)) ended(member);
      }
    } else if (event.do === 'read') read(event.lead);
    else if (event.do === 'return') await back(event.lead);
    else if (event.do === 'leave') {
      const who = leads[event.lead];
      if (!who) return;
      members.left(who);
      leads[event.lead] = undefined;
      for (const name of NAMES) if (leadOf[name] === event.lead) goneFrom[name] = now;
    } else if (event.do === 'resumes go on') {
      resumes = 'at once';
      gate.resolve();
    } else if (event.do === 'time') {
      now += event.minutes * 60_000;
      mock.timers.tick(event.minutes * 60_000);
    } else if (event.do === 'restart') {
      const wasLive = NAMES.filter(name => isLive[name]);
      // What one that did not come back from an earlier restart held back ends here.
      for (const name of NAMES) if (!isLive[name]) ended(name);
      members.forRestart(true);
      await members.close();
      await reopen(event);
      if (event.resumes === 'never') for (const name of wasLive) {
        // It holds its messages back, and its pause, until a lead resumes it (C141).
        isLive[name] = false;
        untold.add(name);
      }
    } else if (event.do === 'crash') {
      for (let n = 2 ** 30; n <= pid; n++) gone.add(n);
      for (const name of NAMES) {
        // The news of an earlier loss may have been on its way to the member that sent the message.
        if (heardOf(name) < lost[name]) unsure.add(name);
        if (pending[name].some(({ from }) => from !== 'owner')) for (const names of crashed) names.add(name);
        pending[name] = [];
        isLive[name] = isPaused[name] = false;
      }
      await reopen(event);
    }
  }

  /** Lets everything end: every turn, every member and every inbox. Then nothing may be left untold. */
  async function finish(): Promise<void> {
    await run({ do: 'resumes go on' });
    for (const lead of [0, 1] as const) await back(lead);
    await settle();
    await check();
    for (const member of NAMES) if (!isLive[member] && pending[member].length > 0) await run({ do: 'resume', member, by: leadOf[member] });
    for (let n = 0; n < 24; n++) {
      for (const member of NAMES) await run({ do: 'turn ends', member });
      await settle();
    }
    await check();
    for (const member of NAMES) await run({ do: 'stop', member, by: leadOf[member] });
    await settle();
    await check();
    for (const lead of [0, 1] as const) read(lead);
    assert.deepEqual(pending, { a: [], b: [] }, 'C192: these were held to the end, and nobody was told');
    for (const name of NAMES) {
      for (const lead of [0, 1] as const) assert.ok(heard[lead]![name] >= lostOf[lead]![name], `C192: lead ${lead} was told that ${heard[lead]![name]} messages for ${name} were lost, and it sent ${lostOf[lead]![name]} of the lost ones`);
      // News that a crash cut off on its way to `b` names the member alone.
      if (named.has(name)) continue;
      assert.ok(isTakenOver ? heardOf(name) >= lost[name] : heardOf(name) === lost[name], `C192: ${heardOf(name)} messages for ${name} were told as lost, and ${lost[name]} were`);
    }
    for (const [lead, names] of crashed.entries()) assert.deepEqual([...names], [], `C192: lead ${lead} never heard that a crash took what was held for these`);
    assert.deepEqual([...untold], [], 'C193: no lead was told that these could not be resumed');
    for (const name of NAMES) for (const text of lostOwner[name]) assert.equal(members.messages(memberIds[name]).messages.find(one => one.text === text)?.delivery, 'lost', `C192: the owner's "${text}" to ${name}`);
  }

  async function close(): Promise<void> {
    gate.resolve();
    resumes = 'at once';
    await members.close();
    mock.timers.reset();
    rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
  return { run, settle, check, finish, close };
}

/** What fast-check says after its runs. */
type Run = { failed: boolean; numRuns: number; numShrinks: number; counterexample: [boolean, Event[]]; errorInstance: unknown };

const dir = process.env.GRIMOIRE_ORDERS_DIR?.trim();
test('brigade-service C191 to C195 (GRIM-762): no random order of events breaks a rule on messages and restarts', { skip: !dir && !process.env.CI && 'GRIMOIRE_ORDERS_DIR is not set: athanor run check has fast-check' }, async t => {
  assert.ok(dir, 'GRIMOIRE_ORDERS_DIR names the folder with the locked fast-check');
  const from = createRequire(join(dir, 'package.json'));
  const fc = await import(pathToFileURL(from.resolve('fast-check')).href);
  // Lead 0 starts both members, and `b` sends to `a` alone: most events are ones that can do something.
  const lead = fc.constantFrom(0, 1), steering = fc.constantFrom(0, 0, 0, 1), member = fc.constantFrom('a', 'a', 'b'), isBack = fc.constantFrom(true, true, false);
  const ends = (what: string, weight: number) => ({ weight, arbitrary: fc.record({ do: fc.constant(what), back: fc.tuple(isBack, isBack), resumes: fc.constantFrom('at once', 'later', 'never') }) });
  const event = fc.oneof(
    { weight: 8, arbitrary: fc.record({ do: fc.constant('send'), to: member, from: fc.constantFrom(0, 1, 'owner', 'peer') }) },
    { weight: 5, arbitrary: fc.record({ do: fc.constantFrom('interrupt', 'pause', 'resume', 'stop', 'stop', 'take over'), member, by: steering }) },
    { weight: 6, arbitrary: fc.record({ do: fc.constantFrom('turn begins', 'turn begins', 'turn begins', 'turn ends', 'program ends', 'prompt fails'), member }) },
    { weight: 4, arbitrary: fc.record({ do: fc.constantFrom('read', 'leave', 'return', 'return'), lead }) },
    ends('restart', 2), ends('crash', 1),
    { weight: 2, arbitrary: fc.constant({ do: 'resumes go on' }) },
    { weight: 1, arbitrary: fc.record({ do: fc.constant('time'), minutes: fc.constantFrom(1, 11, 61) }) },
  );
  const seed = Number(process.env.GRIMOIRE_ORDERS_SEED?.trim() || Date.now() % 2 ** 31);
  const numRuns = Number(process.env.GRIMOIRE_ORDERS?.trim() || 300);
  t.diagnostic(`${numRuns} orders from seed ${seed}`);
  /** Tells a failure with its seed, its shortest order and the rule that broke, in place of fast-check's own report. */
  const report = () => ({ onAllRunsComplete(run: Run) {
    if (!run.failed) return;
    const [isSteering, events] = run.counterexample;
    const why = run.errorInstance as Error | null;
    assert.fail(`${why?.stack ?? why}\n\nThe shortest order, on a harness that ${isSteering ? 'steers' : 'does not steer'} (seed ${seed}, order ${run.numRuns}, shortened ${run.numShrinks} times):\n${events.map(said).join('\n') || 'no event at all'}\nNEXT: Run it again with GRIMOIRE_ORDERS_SEED=${seed}. A rule that breaks is a bug in the service, or an event this model has wrong: fix that, never the rule.`);
  } });
  await fc.assert(fc.asyncProperty(fc.boolean(), fc.array(event, { maxLength: 25, size: 'max' }), async (isSteering: boolean, events: Event[]) => {
    const at = await world(isSteering);
    try {
      for (const one of events) {
        await at.run(one);
        await at.settle();
        await at.check();
      }
      await at.finish();
    } finally {
      await at.close();
    }
  }), { seed, numRuns, plugins: [report], noDefaultPlugins: true });
});
