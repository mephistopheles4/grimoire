// Random orders of events, held to Brigade's rules on messages and restarts (brigade-service C191 to C195, GRIM-762).
// fast-check makes the orders and shortens one that breaks a rule. Each runs against the service's real members, on a
// mocked clock and a folder of its own, with a stand-in for the agent's program. A small model below says what each
// sender was told and what a member was given, and the rules compare the two.
//
// The known orders are a test of their own with no package, for every system. The random ones need fast-check, the pinned
// one in tests/container/orders/, in the folder GRIMOIRE_ORDERS_DIR names, as athanor's image and CI on Linux set it.
// Elsewhere they are skipped. A failure prints its seed and the shortest order;
// GRIMOIRE_ORDERS_SEED and GRIMOIRE_ORDERS run that seed, or more orders. With neither, the seed is always SEED, so that a
// change goes red for what it changed; CI sets a new one on main. A seed plays the same orders in the same way each time:
// the service's random ids and the order in which it lists its files come from the test. What the model leaves out stands
// above C191 in the claims.

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto, { createHash } from 'node:crypto';
import fs, { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openMembers } from '../brigade/service/members.ts';
import { PROCESSES } from '../brigade/service/processes.ts';
import type { Adapter, Ask, Caller, Events, Members } from '../brigade/service/members.ts';
import { DEFAULTS } from '../brigade/service/names.ts';
import { request, standIn } from '../brigade/service/stand-in.mts';
import { INBOX_SAYS, NOT_RESUMED } from '../brigade/service/words.ts';

/** The seed of a pull request's run, and how many orders it plays. */
const SEED = 8, ORDERS = 900;

const NAMES = ['a', 'b'] as const;
type Name = (typeof NAMES)[number];
type Lead = 0 | 1;
type Event =
  | { do: 'send'; to: Name; from: Lead | 'owner' | 'peer' }
  | { do: 'interrupt' | 'pause' | 'resume' | 'stop' | 'take over'; member: Name; by: Lead }
  /** `asks`: it asks for permission, in a turn or between two, and waits, also past its turn's end, until each request is `answered` elsewhere, and so withdrawn. A cancel of its turn withdraws the request, as ACP's does. */
  | { do: 'turn begins' | 'asks' | 'answered' | 'turn ends' | 'program ends' | 'prompt fails' | 'turn fails'; member: Name }
  | { do: 'tell'; to: Lead; from: Name | 'other lead' }
  | { do: 'read' | 'leave' | 'return'; lead: Lead }
  /** `new chat`: another chat takes that lead's id while the first is still there. `join`: that lead takes the other's id, and the two are one. */
  | { do: 'new chat' | 'join'; lead: Lead }
  | { do: 'restart'; back: [boolean, boolean]; resumes: 'at once' | 'later' | 'never' }
  | { do: 'crash'; back: [boolean, boolean] }
  | { do: 'resumes go on' }
  | { do: 'time'; minutes: number };

/** `a` works, and each kind of sender has sent it a message, which is held. */
const HELD: Event[] = [{ do: 'turn begins', member: 'a' }, ...([0, 'peer', 0, 1, 'owner'] as const).map((from): Event => ({ do: 'send', to: 'a', from }))];
const begins = (member: Name): Event => ({ do: 'turn begins', member });
const asks = (member: Name): Event => ({ do: 'asks', member });
const turnFails = (member: Name): Event => ({ do: 'turn fails', member });
const programEnds = (member: Name): Event => ({ do: 'program ends', member });
const stop = (member: Name, by: Lead = 0): Event => ({ do: 'stop', member, by });
const takeOver = (member: Name, by: Lead): Event => ({ do: 'take over', member, by });
const at = (what: 'read' | 'leave' | 'return' | 'new chat' | 'join', lead: Lead): Event => ({ do: what, lead });
const READ = [at('read', 0), at('read', 1)];
const restart = (resumes: 'at once' | 'later' | 'never' = 'at once', back: [boolean, boolean] = [true, true]): Event => ({ do: 'restart', back, resumes });
const crash = (back: [boolean, boolean] = [true, true]): Event => ({ do: 'crash', back });

/** Orders that once broke a rule, or that chance makes too seldom. They need no fast-check, so every system plays them. A bug that is fixed adds its order here. */
const KNOWN: Event[][] = [
  // A member ends with messages held for it: its lead stops it, its program ends, or it refuses the first of them.
  [...HELD, stop('a')],
  [...HELD, { do: 'program ends', member: 'a' }],
  [...HELD, { do: 'prompt fails', member: 'a' }],
  [begins('a'), { do: 'send', to: 'a', from: 'owner' }, { do: 'prompt fails', member: 'a' }],
  [stop('a'), ...([0, 1, 'peer', 'owner'] as const).map((from): Event => ({ do: 'send', to: 'a', from }))],
  // The member that sent one ends before it hears that it was lost, or is led by another.
  [begins('b'), ...HELD, stop('a'), stop('b')],
  [begins('b'), ...HELD, stop('a'), restart()],
  [begins('b'), ...HELD, stop('a'), { do: 'prompt fails', member: 'b' }],
  [begins('b'), ...HELD, { do: 'program ends', member: 'a' }, crash()],
  [at('leave', 0), takeOver('b', 1), at('return', 0), ...HELD, stop('b', 1), stop('a')],
  // What is held goes over a restart, or its senders hear.
  [...HELD, restart()],
  [{ do: 'pause', member: 'a', by: 0 }, restart()],
  // A pause of a member that waits on a request, asked in a turn or between two, holds its messages.
  [begins('a'), asks('a'), { do: 'send', to: 'a', from: 1 }, { do: 'pause', member: 'a', by: 0 }, { do: 'send', to: 'a', from: 'peer' }],
  // A turn ends behind a request: what is held is neither lost nor given twice, and what the turn began with has arrived.
  [{ do: 'send', to: 'a', from: 0 }, asks('a'), { do: 'turn ends', member: 'a' }, turnFails('a')],
  [begins('a'), asks('a'), { do: 'send', to: 'a', from: 1 }, { do: 'turn ends', member: 'a' }, { do: 'send', to: 'a', from: 'peer' }, { do: 'answered', member: 'a' }],
  [asks('a'), { do: 'send', to: 'a', from: 1 }, { do: 'pause', member: 'a', by: 0 }, restart()],
  // An interrupt of a member that waits on a request between two turns begins a turn with its message, which then breaks off.
  [asks('a'), { do: 'interrupt', member: 'a', by: 0 }, turnFails('a')],
  [restart('later'), { do: 'send', to: 'b', from: 0 }, stop('b')],
  [begins('b'), { do: 'send', to: 'b', from: 0 }, ...HELD, restart('later'), stop('a'), stop('b')],
  [...HELD, restart('never'), restart()],
  [begins('b'), { do: 'send', to: 'b', from: 0 }, ...HELD, restart('later'), ...READ, crash()],
  [...HELD, restart('never'), ...READ, crash()],
  [...HELD, stop('a'), restart(), { do: 'resume', member: 'a', by: 0 }, { do: 'send', to: 'a', from: 'owner' }],
  [{ do: 'tell', to: 0, from: 'a' }, { do: 'tell', to: 1, from: 'b' }, restart(), ...READ, ...READ],
  [{ do: 'tell', to: 1, from: 'a' }, at('read', 1), restart()],
  // A crash takes what waits in a lead's inbox, with no member live.
  [{ do: 'tell', to: 0, from: 'a' }, restart('never'), crash()],
  [{ do: 'tell', to: 1, from: 'a' }, stop('a'), stop('b'), at('read', 0), crash(), crash()],
  [{ do: 'tell', to: 1, from: 'a' }, stop('a'), stop('b'), ...READ, crash()],
  [stop('a'), stop('b'), ...READ, { do: 'tell', to: 0, from: 'other lead' }, crash()],
  // News that no lead has read outlives a restart and a crash, and is told once.
  [...HELD, stop('a'), restart(), restart()],
  [...HELD, stop('a'), stop('b'), crash(), crash(), ...READ, crash()],
  [...HELD, crash(), restart()],
  [...HELD, crash(), crash()],
  [stop('a'), stop('b'), ...READ, crash()],
  [...HELD, restart('later'), stop('a'), stop('b'), ...READ, crash()],
  // A member that did not come back is told of once, and listed with why until it is resumed.
  [restart('never'), restart(), ...READ, restart(), { do: 'resume', member: 'a', by: 0 }, stop('a'), restart()],
  [restart('never'), crash(), ...READ, crash(), { do: 'resume', member: 'a', by: 0 }, stop('a'), crash()],
  [restart('later'), crash(), ...READ, ...READ],
  [at('leave', 0), takeOver('b', 1), at('return', 0), restart('never'), ...READ, ...READ],
  // A lead leaves, and another takes over or the first comes back.
  [at('leave', 0), restart('at once', [false, true])],
  [...HELD, stop('a'), restart('at once', [false, true]), takeOver('b', 1), at('read', 1), restart('at once', [false, true]), takeOver('a', 1), at('return', 0)],
  [...HELD, crash([false, true]), takeOver('a', 1), at('return', 0)],
  [{ do: 'tell', to: 0, from: 'other lead' }, restart('later', [false, true]), takeOver('a', 1), at('return', 0)],
  [restart('at once', [false, true]), { do: 'time', minutes: 11 }, takeOver('a', 1), at('return', 0), takeOver('a', 0)],
  // Another chat takes a lead's id, or two leads become one: its members, its messages and its news come along.
  [...HELD, at('new chat', 0), stop('a'), restart()],
  [{ do: 'tell', to: 0, from: 'a' }, { do: 'tell', to: 1, from: 'b' }, at('join', 1), { do: 'tell', to: 1, from: 'a' }, restart()],
  [{ do: 'tell', to: 0, from: 'a' }, { do: 'tell', to: 0, from: 'a' }, at('join', 0)],
  [...HELD, at('join', 0), stop('a', 1), restart()],
  [...HELD, stop('a'), at('leave', 0), at('join', 1), restart('later'), at('return', 1)],
  // Two leads that heard of one crash become one, which hears of it once, also after the next crash.
  [crash(), at('join', 0)],
  [crash(), at('join', 0), crash()],
  // One had heard of the crash before the next, so each line names other members, and the one that is left names all.
  [crash(), at('read', 0), { do: 'resume', member: 'b', by: 0 }, crash(), at('join', 1)],
  // News that was copied as a lead took over, and then the two leads become one.
  [...HELD, stop('a'), at('leave', 0), takeOver('b', 1), takeOver('a', 1), at('join', 1)],
  [...HELD, stop('a'), at('leave', 0), takeOver('b', 1), takeOver('a', 1), at('return', 0), at('join', 0)],
  // News that was copied as a lead took over outlives a crash that comes before anything else is saved.
  [{ do: 'send', to: 'a', from: 0 }, programEnds('a'), at('leave', 0), takeOver('b', 1), crash()],
  // Both had read the copied news, so the join hides no later loss.
  [...HELD, stop('a'), at('leave', 0), takeOver('b', 1), takeOver('a', 1), at('return', 0), ...READ, { do: 'resume', member: 'a', by: 1 }, begins('a'), { do: 'send', to: 'a', from: 0 }, stop('a', 1), at('join', 0)],
  // A message of the lead's own is lost after another took the member over: the one that sent it hears.
  [begins('a'), { do: 'send', to: 'a', from: 0 }, restart('later', [false, true]), takeOver('a', 1), stop('a', 1)],
  [begins('a'), { do: 'send', to: 'a', from: 0 }, at('leave', 0), takeOver('a', 1), restart('later'), stop('a', 1)],
  // A turn breaks off, by an error or as its program ends, and what went into it may not have been read: a message of
  // each sender that began it or was put into it, or news of a loss.
  ...[turnFails, programEnds].flatMap(breaks => [
    ...([0, 1, 'peer', 'owner'] as const).flatMap((from): Event[][] => [[{ do: 'send', to: 'a', from }, breaks('a')], [begins('a'), { do: 'send', to: 'a', from }, breaks('a')]]),
    [...HELD, { do: 'turn ends', member: 'a' }, breaks('a'), restart(), ...READ],
    [begins('a'), { do: 'send', to: 'a', from: 'peer' }, stop('a'), breaks('b')],
  ] satisfies Event[][]),
  [begins('b'), { do: 'send', to: 'a', from: 'peer' }, turnFails('a'), stop('b')],
  [begins('b'), { do: 'send', to: 'a', from: 'peer' }, turnFails('a'), crash()],
  [{ do: 'send', to: 'a', from: 1 }, turnFails('a'), at('leave', 1), takeOver('a', 0), restart(), at('return', 1)],
  // `b` has read that its message was lost, so no crash names the member that it was for.
  [begins('a'), begins('b'), { do: 'send', to: 'a', from: 'peer' }, stop('a'), { do: 'turn ends', member: 'b' }, crash()],
];

const said = (event: Event) => JSON.stringify(event);
const turn = () => new Promise(done => setImmediate(done));
const NEVER = new AbortController().signal;

/** Until it is called back: the service's random ids come from `salt`, and it lists a folder in the order of the names. */
function sameEachTime(salt: number): () => void {
  let count = 0;
  const { readdirSync } = fs;
  const mocks = [
    mock.method(crypto, 'randomBytes', (size: number) => createHash('sha256').update(`${salt} ${count++}`).digest().subarray(0, size)),
    mock.method(fs, 'readdirSync', (...given: Parameters<typeof readdirSync>) => (readdirSync(...given) as unknown[]).sort()),
  ];
  syncBuiltinESMExports();
  return () => {
    for (const one of mocks) one.mock.restore();
    syncBuiltinESMExports();
  };
}

/** `by` keeps apart who sent it, and `from` says who hears of it, which a join changes. */
type Sent = { text: string; by: string; from: string; isFirst: boolean };
type Seen = { state: string; heldMessages: number; paused?: true; leadGone: boolean; notResumed?: string };

/** One service after another on one folder, driven by the events, with the model of what was said and given. */
async function world(isSteering: boolean, salt: number) {
  const restore = sameEachTime(salt);
  const home = mkdtempSync(join(tmpdir(), 'gbo-'));
  const checkout = join(home, 'repo');
  mkdirSync(checkout);
  /** The mocked clock's time: only the events move it. */
  let now = 1_800_000_000_000;
  /** Each text a member's program was given, in order, over every service. */
  const given: Record<Name, string[]> = { a: [], b: [] };
  /** What went into the turn under way of each: what it began with, and what was put into it. */
  const opened: Record<Name, string[]> = { a: [], b: [] };
  /** Who has a turn under way, as its program knows it: a turn can end behind a request. */
  const isInTurn: Record<Name, boolean> = { a: false, b: false };
  /** What each still waits on an answer to. */
  const asked: Record<Name, Ask[]> = { a: [], b: [] };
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
    async start(member: Parameters<typeof start>[0], events: Events) {
      const name = member.input.name as Name;
      const seen: Events = { ...events, state(state, ...more) {
        if (state === 'idle') opened[name] = [];
        isInTurn[name] = state === 'working';
        events.state(state, ...more);
      } };
      opened[name] = [];
      isInTurn[name] = false;
      asked[name] = [];
      const { child, send, steer, cancel, ...running } = await start.call(agent, member, seen) as Awaited<ReturnType<typeof start>> & { steer?: (message: string, firstLine?: string) => Promise<'injected' | 'idle' | 'none'>; cancel?: () => Promise<void> };
      return {
        ...running,
        child: { ...child, pid: ++pid },
        send: async (message: string, firstLine?: string) => {
          await send(message, firstLine).catch(problem => {
            refused.add(name);
            throw problem;
          });
          opened[name] = [message];
          isInTurn[name] = true;
          given[name].push(message);
        },
        ...(steer ? { steer: async (message: string, firstLine?: string) => {
          if (!isInTurn[name]) return 'idle';
          const how = await steer(message, firstLine);
          if (how === 'injected') {
            opened[name].push(message);
            given[name].push(message);
          }
          return how;
        } } : {}),
        ...(cancel ? { cancel: async () => {
          // With no turn under way, ACP's cancel withdraws the request and ends nothing. The service may begin one as it hears of that.
          const wasInTurn = isInTurn[name];
          for (const one of asked[name].splice(0)) events.withdrawn(one);
          if (wasInTurn) await cancel();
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
  const processes = { ...PROCESSES, isGone: (pid: number) => gone.has(pid), isEnded: async (child: { pid: number }) => gone.has(child.pid) };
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
  /** Each lead's Brigade id: none once it joined as the other and nobody has come in its place. `aliases` is the id it had. */
  const ids: (string | undefined)[] = leads.map(lead => members.leadIdOf(lead!));
  const aliases: (string | undefined)[] = [undefined, undefined];
  const memberIds = Object.fromEntries(NAMES.map(name => [name, harness.members.get(name)!.id])) as Record<Name, string>;
  const worktrees = Object.fromEntries(NAMES.map(name => [name, harness.members.get(name)!.worktree])) as Record<Name, string>;

  // --- the model ---
  let sends = 0;
  /** Told as held or delivered, and not given yet. */
  const pending: Record<Name, Sent[]> = { a: [], b: [] };
  /** What each was given, by its text. */
  const taken: Record<Name, Map<string, Sent>> = { a: new Map(), b: new Map() };
  /** The owner's messages that went into a turn which broke off. */
  const unsureOwner: Record<Name, string[]> = { a: [], b: [] };
  /** What waits in each lead's inbox, by its sender. */
  const waiting: { text: string; from: string }[][] = [[], []];
  /** The leads that have to hear of a crash, for a message to a lead was lost in it. */
  const unheard = new Set<Lead>();
  /** How many messages were lost as the member ended, and of how many each lead has to hear: its own, and those of `b` once that has ended. */
  const lost: Record<Name, number> = { a: 0, b: 0 };
  const lostOf: Record<Name, number>[] = [{ a: 0, b: 0 }, { a: 0, b: 0 }];
  /** How many of them each lead was told of, and `b`, the one member that sends any. */
  const heard: Record<Name, number>[] = [{ a: 0, b: 0 }, { a: 0, b: 0 }, { a: 0, b: 0 }];
  const PEER = 2;
  const heardOf = (name: Name) => heard.reduce((sum, one) => sum + one[name], 0);
  /** Of how many of its lost messages `b` has still to hear. */
  const owedPeer: Record<Name, number> = { a: 0, b: 0 };
  /** How much of the news was copied to a lead that took over, which has to hear it too, and how much of each lead's was: that is copied once. */
  const copies: Record<Name, number> = { a: 0, b: 0 };
  const copied: Record<Name, number>[] = [{ a: 0, b: 0 }, { a: 0, b: 0 }];
  /** How much of the news both leads were owed, and, once they are one, how much of that lead's news is there twice: it has to hear that once. */
  const shared: Record<Name, number> = { a: 0, b: 0 };
  const twice: Record<Name, number>[] = [{ a: 0, b: 0 }, { a: 0, b: 0 }];
  /** The leads that have read their part of `shared`. */
  const hasRead: Record<Name, Set<Lead>> = { a: new Set(), b: new Set() };
  /** The members that a crash took messages from, until each lead heard their names. */
  const crashed: Set<Name>[] = [new Set(), new Set()];
  /** Those that its news may name: one that waited to resume, when its turn had come, and one that held the owner's messages alone. */
  const mayName: Set<Name>[] = [new Set(), new Set()];
  const isLive: Record<Name, boolean> = { a: true, b: true };
  const leadOf: Record<Name, Lead> = { a: 0, b: 0 };
  const isPaused: Record<Name, boolean> = { a: false, b: false };
  /** From when a member counts as having no lead: at once when its lead leaves, and after 10 minutes when a restart cut it off. */
  const goneFrom: Record<Name, number | undefined> = { a: undefined, b: undefined };
  /** Why a restart, or a lead, could not bring a member back, until it is resumed. The set: those whose lead has not heard. */
  const left = new Map<Name, string>();
  const untold = new Set<Name>();
  /** The members that waited to resume as a crash came: its news names them, or their lead is told that they did not come back. */
  const queued = new Set<Name>();
  const isNamed = new Set<Name>();
  const lostOwner: Record<Name, string[]> = { a: [], b: [] };
  /** The same for a crash. The page tells those by the service that held them, which is one and the same process here. */
  const cutOwner: Record<Name, string[]> = { a: [], b: [] };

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
    for (const [, name, count] of text.matchAll(/\b([ab]) has ended, and (\d+) messages? /g)) {
      heard[by ?? PEER]![name as Name] += Number(count);
      const says = by === undefined ? INBOX_SAYS.lostYours : INBOX_SAYS.lostHeld;
      assert.ok(text.includes(says(name!, Number(count))), `C192: ${by === undefined ? 'b' : `lead ${by}`} was told of ${name} in words for another`);
      if (by === undefined) owedPeer[name as Name] -= Number(count);
    }
    for (const [, name, count] of text.matchAll(/\b([ab]) has ended: its turn broke off, and (\d+) messages? /g)) {
      heard[by ?? PEER]![name as Name] += Number(count);
      assert.ok(text.includes((by === undefined ? INBOX_SAYS.unsureYours : INBOX_SAYS.unsureHeld)(name!, Number(count))), `C192: ${by === undefined ? 'b' : `lead ${by}`} was told of ${name}'s broken turn in words for another`);
      if (by === undefined) owedPeer[name as Name] -= Number(count);
    }
    if (by === undefined) return;
    assert.ok(text.split('as after a crash').length <= 2, `C192: lead ${by} was told of crashes in more than one line`);
    // A crash that hit no member is told of only for a message to a lead.
    if (text.includes('as after a crash') && !text.includes('held for them:')) assert.ok(unheard.has(by), `C192: lead ${by} was told of a crash that took nothing`);
    if (text.includes('a message to a lead')) unheard.delete(by);
    for (const [, names] of text.matchAll(/had messages held for them: ([ab, ]+)\./g)) for (const name of names!.split(', ')) {
      assert.ok(crashed[by]!.delete(name as Name) || mayName[by]!.delete(name as Name), `C192: lead ${by} was told again that a crash hit ${name}, or none did`);
      isNamed.add(name as Name);
    }
    if (text.includes('as after a crash')) mayName[by]!.clear();
  };
  const read = (lead: Lead) => {
    const who = leads[lead];
    if (!who) return;
    const { signal } = new AbortController();
    const notes = members.resumeNotes(who, undefined).join('\n');
    for (const [, name] of notes.matchAll(/\b([ab]) could not be resumed/g)) {
      assert.equal(leadOf[name as Name], lead, `C193: lead ${lead} was told that ${name} did not come back, and does not lead it`);
      assert.ok(untold.delete(name as Name) || queued.delete(name as Name), `C193: lead ${lead} was told again that ${name} did not come back, or it had`);
      if (!left.has(name as Name)) left.set(name as Name, NOT_RESUMED.handOver);
    }
    const told = members.inbox(who, undefined, signal).join('\n');
    hear(told, lead);
    for (const [text] of told.matchAll(/\bnote \d+\b/g)) {
      const at = waiting[lead]!.findIndex(one => one.text === text);
      assert.notEqual(at, -1, `C191: lead ${lead} was given "${text}" again, or it was not for that lead`);
      const [taken] = waiting[lead]!.splice(at, 1);
      const before = waiting[lead]!.slice(0, at).find(one => one.from === taken!.from);
      assert.equal(before, undefined, `C191: lead ${lead} was given "${text}" before "${before?.text}" of the same sender`);
    }
    assert.deepEqual(waiting[lead], [], `C192: what lead ${lead} was sent and its inbox did not give it`);
    members.written(signal, true);
    for (const name of NAMES) {
      // What was there twice was told, once or twice.
      twice[lead]![name] = Math.max(0, Math.min(twice[lead]![name], lostOf[lead]![name] - heard[lead]![name]));
      if (hasRead[name].add(lead).size === 2) shared[name] = 0;
    }
  };
  /** A chat with no id of its own is a new lead from its first call on. */
  const begin = async (lead: Lead) => {
    await call(leads[lead]!, 'status');
    ids[lead] = members.leadIdOf(leads[lead]!);
    assert.ok(ids[lead] && !ids.includes(ids[lead], lead + 1) && ids.indexOf(ids[lead]) === lead, 'C194: a new chat got the id of a lead');
  };
  /** Lead `by` has taken the id of `to`: what was the one's is the other's. */
  const joined = (by: Lead, to: Lead) => {
    for (const name of NAMES) {
      if (leadOf[name] === by) leadOf[name] = to;
      if (leadOf[name] === to) goneFrom[name] = undefined;
      for (const one of [...pending[name], ...taken[name].values()]) if (one.from === String(by)) one.from = String(to);
      copied[to]![name] = Math.max(copied[to]![name], heard[to]![name]) + Math.max(copied[by]![name], heard[by]![name]);
      heard[to]![name] += heard[by]![name];
      lostOf[to]![name] += lostOf[by]![name];
      twice[to]![name] += twice[by]![name] + shared[name];
      copied[by]![name] = heard[by]![name] = lostOf[by]![name] = twice[by]![name] = shared[name] = 0;
    }
    waiting[to]!.push(...waiting[by]!);
    waiting[by] = [];
    for (const names of [crashed, mayName]) {
      for (const name of names[by]!) names[to]!.add(name);
      names[by]!.clear();
    }
    if (unheard.delete(by)) unheard.add(to);
    aliases[by] = ids[by];
    aliases[to] = undefined;
    ids[by] = undefined;
  };
  const back = async (lead: Lead) => {
    if (leads[lead]) return;
    leads[lead] = connect(home);
    if (ids[lead] === undefined) return begin(lead);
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
        const [one] = pending[name].splice(at, 1);
        taken[name].set(of, one!);
        const before = pending[name].slice(0, at).find(other => other.by === one!.by && !one!.isFirst);
        assert.equal(before, undefined, `C191: ${name} was given "${of}" before "${before?.text}" of the same sender`);
      }
    }
  }
  /** `b` can hear no more, so its lead does. */
  function peerEnded(): void {
    for (const name of NAMES) {
      lostOf[leadOf.b]![name] += owedPeer[name];
      owedPeer[name] = 0;
    }
  }
  /** The member has ended: what it was not given is lost. */
  function ended(name: Name, unsure: readonly Sent[] = []): void {
    takeGiven();
    if (name === 'b') peerEnded();
    isLive[name] = isPaused[name] = false;
    const untaken = [...pending[name], ...unsure];
    lost[name] += untaken.filter(({ from }) => from !== 'owner').length;
    for (const lead of [0, 1] as const) lostOf[lead]![name] += untaken.filter(({ from }) => from === String(lead)).length;
    const ofPeer = untaken.filter(({ from }) => from === 'peer').length;
    if (isLive.b && resumes !== 'later') owedPeer[name] += ofPeer;
    else lostOf[leadOf.b]![name] += ofPeer;
    lostOwner[name].push(...pending[name].filter(({ from }) => from === 'owner').map(({ text }) => text));
    pending[name] = [];
  }

  /** The turn of a member breaks off, and nobody knows whether it had read what went into the turn. */
  function broken(name: Name): void {
    takeGiven();
    const unsure = opened[name].flatMap(text => taken[name].get(/^message \d+$/.exec(text.split('\n')[0]!)?.[0] ?? '') ?? []);
    unsureOwner[name].push(...unsure.filter(({ from }) => from === 'owner').map(({ text }) => text));
    // News goes on to the lead, which hears it beside `b`.
    for (const [, of, count] of opened[name].join('\n').matchAll(/\b([ab]) has ended(?:, and|: its turn broke off, and) (\d+) messages? /g)) {
      lostOf[leadOf[name]]![of as Name] += Number(count);
      copies[of as Name] += Number(count);
    }
    ended(name, unsure);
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
      if (leads[leadOf[name]]) {
        assert.notEqual(one.heldMessages, undefined, `C194: the lead of ${name} sees it as another's`);
        if (left.has(name) || !queued.has(name)) assert.equal(one.notResumed, left.get(name), `C193: why ${name} did not come back`);
        assert.equal(one.heldMessages, pending[name].length, `C192: ${name} holds ${one.heldMessages} messages, and senders were told of ${pending[name].length}`);
        if (isLive[name] && one.state !== 'resuming') assert.equal(one.paused === true, isPaused[name], `C193: whether ${name} is paused`);
      }
      for (const one of heard) assert.ok(one[name] <= lost[name], `C192: ${one[name]} messages for ${name} were told as lost, and ${lost[name]} were`);
    }
  }

  async function reopen(event: { back: [boolean, boolean]; resumes: typeof resumes }) {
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
    if (event.do === 'tell') {
      const { from } = event;
      // The id that a lead had before it joined as the other reaches that one.
      const id = ids[event.to] ?? aliases[event.to];
      const to = ids[event.to] === undefined ? (1 - event.to) as Lead : event.to;
      const who = from === 'other lead' ? leads[1 - to] : isLive[from] && resumes !== 'later' ? connect(worktrees[from]) : undefined;
      if (!who) return;
      const text = `note ${++sends}`;
      const answer = await call(who, 'send', { member: id, message: text });
      assert.equal(answer.refused, undefined, `C192: the message of ${from} to lead ${to}`);
      waiting[to]!.push({ text, from: from === 'other lead' ? ids[1 - to]! : from });
      return;
    }
    if (event.do === 'send' || event.do === 'interrupt') {
      const to = event.do === 'send' ? event.to : event.member;
      const from = event.do === 'send' ? event.from : event.by;
      const text = `message ${++sends}`;
      const isOwner = from === 'owner';
      // The owner's page acts through the chat of the member's lead.
      const who = isOwner ? leads[leadOf[to]] : from === 'peer' ? (to !== 'b' && isLive.b && resumes !== 'later' ? connect(worktrees.b) : undefined) : leads[from];
      if (!who) return;
      const isLeads = typeof from === 'number' && leadOf[to] === from;
      const one: Sent = { text, by: typeof from === 'number' ? ids[from]! : from, from: String(from), isFirst: event.do === 'interrupt' || (isLeads && isPaused[to]) };
      // Put down first: a member may be given it before its sender hears.
      if (one.isFirst) pending[to].unshift(one);
      else pending[to].push(one);
      const answer = await call(who, event.do, { member: isOwner ? memberIds[to] : to, message: text, ...(isOwner ? { surface: 'browser' } : {}) }, isOwner ? 'owner' : undefined);
      if (event.do === 'interrupt' && !isLeads) assert.ok(answer.refused, `C194: lead ${from} interrupted ${to}, which it does not lead`);
      if (event.do === 'send' && isLive[to]) assert.match(answer.refused ?? 'taken', /^taken$|has been idle for over an hour/, `C192: ${from}'s message to ${to}, which is live`);
      if (!isLive[to]) assert.ok(answer.refused, `C195: ${to} has ended, and took a message of ${from}`);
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
      if (event.do === 'stop') assert.equal(isDone, isLive[member], `C195: whether ${member} could be stopped`);
      if (event.do === 'resume') assert.equal(isDone, !isLive[member] && resumes === 'at once', `C195: whether ${member} could be resumed`);
      if (event.do === 'resume' && !isDone && !isLive[member]) left.set(member, NOT_RESUMED.program);
      if (!isDone) return;
      if (event.do === 'pause') isPaused[member] = true;
      if (event.do === 'stop') ended(member);
      if (event.do === 'resume') {
        isLive[member] = true;
        // That lead knows that it had not come back.
        untold.delete(member);
        queued.delete(member);
        left.delete(member);
      }
    } else if (event.do === 'take over') {
      const { member, by } = event;
      const who = leads[by];
      if (!who) return;
      const isTaken = (await call(who, 'take_over', { member })).refused === undefined;
      assert.equal(isTaken, leadOf[member] === by || leads[leadOf[member]] === undefined, `C194: whether lead ${by} could take over ${member}, which lead ${leadOf[member]} leads`);
      if (!isTaken) return;
      const before = leadOf[member];
      leadOf[member] = by;
      if (before !== by) {
        // A gone lead's inbox goes with its members: theirs with each, and the rest with the last live one (C122).
        const isLast = !NAMES.some(name => isLive[name] && leadOf[name] === before);
        if (isLast) for (const name of NAMES) {
          const owed = lostOf[before]![name] - Math.max(heard[before]![name], copied[before]![name]);
          if (owed > 0) {
            copies[name] += owed;
            lostOf[by]![name] += owed;
            shared[name] += owed;
            hasRead[name].clear();
            twice[by]![name] += Math.min(owed, twice[before]![name]);
          }
          copied[before]![name] = Math.max(copied[before]![name], lostOf[before]![name]);
        }
        waiting[by]!.push(...waiting[before]!.filter(({ from }) => isLast || from === member));
        waiting[before] = waiting[before]!.filter(({ from }) => !isLast && from !== member);
      }
      goneFrom[member] = undefined;
    } else if (event.do === 'turn begins' || event.do === 'asks' || event.do === 'answered' || event.do === 'turn ends' || event.do === 'program ends' || event.do === 'prompt fails' || event.do === 'turn fails') {
      const { member } = event;
      const fake = harness.members.get(member)!;
      if (!isLive[member] || resumes === 'later') return;
      if (event.do === 'turn begins') {
        fake.events.state('working');
        // A turn that its program begins of itself ends the pause.
        isPaused[member] = false;
      }
      if (event.do === 'asks') {
        const one: Ask = { kind: 'execute', title: 'Run npm test', input: '{}', options: ['Allow once', 'Reject'], answer: () => true };
        asked[member].push(one);
        fake.events.asks(one);
      }
      if (event.do === 'answered') for (const one of asked[member].splice(0)) fake.events.withdrawn(one);
      if (event.do === 'turn ends') fake.events.state('idle');
      if (event.do === 'program ends') {
        broken(member);
        fake.events.failed('ended');
      }
      if (event.do === 'turn fails') {
        broken(member);
        fake.events.failed('turn');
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
    } else if (event.do === 'new chat') {
      const first = leads[event.lead];
      if (!first || ids[event.lead] === undefined) return;
      leads[event.lead] = undefined;
      await back(event.lead);
      // The first one closes later, and that takes no member from the lead.
      members.left(first);
    } else if (event.do === 'join') {
      const by = event.lead, to = (1 - by) as Lead;
      const who = leads[by], first = leads[to];
      if (!who || ids[to] === undefined) return;
      assert.match((await call(who, 'join_as_lead', { id: ids[to] })).text, /^You are Brigade lead/);
      assert.equal(members.leadIdOf(who), ids[to], 'C194: the lead that joined has the id that it named');
      joined(by, to);
      leads[to] = who;
      // The chat that was that lead goes on as a new one.
      leads[by] = first;
      if (first) await begin(by);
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
      takeGiven();
      peerEnded();
      await reopen(event);
      if (event.resumes === 'never') for (const name of wasLive) {
        // It holds its messages back, and its pause, until a lead resumes it (C193).
        isLive[name] = false;
        untold.add(name);
        left.set(name, NOT_RESUMED.program);
      }
    } else if (event.do === 'crash') {
      for (let n = 2 ** 30; n <= pid; n++) gone.add(n);
      if (waiting.some(one => one.length > 0)) for (const lead of [0, 1] as const) if (ids[lead] !== undefined) unheard.add(lead);
      waiting[0] = [];
      waiting[1] = [];
      // A lead that has made no call yet has no id, and is told of nothing.
      const known = (all: Set<Name>[]) => all.filter((_, lead) => ids[lead] !== undefined);
      for (const name of NAMES) {
        // News on its way to `b` is cut off, and the crash's names the member in its place.
        const isCut = owedPeer[name] > 0;
        lost[name] -= owedPeer[name];
        owedPeer[name] = 0;
        if (isLive[name] && resumes === 'later') {
          queued.add(name);
          isNamed.delete(name);
          for (const names of known(mayName)) names.add(name);
        }
        if (isCut || (isLive[name] && resumes !== 'later') || pending[name].some(({ from }) => from !== 'owner')) for (const names of known(crashed)) names.add(name);
        else if (pending[name].length > 0) for (const names of known(mayName)) names.add(name);
        cutOwner[name].push(...pending[name].filter(({ from }) => from === 'owner').map(({ text }) => text));
        pending[name] = [];
        isLive[name] = isPaused[name] = false;
      }
      // The service resumes nobody after a crash.
      await reopen({ back: event.back, resumes: 'at once' });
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
      for (const member of NAMES) {
        await run({ do: 'answered', member });
        await run({ do: 'turn ends', member });
      }
      await settle();
    }
    await check();
    for (const member of NAMES) await run({ do: 'stop', member, by: leadOf[member] });
    await settle();
    await check();
    for (const lead of [0, 1] as const) read(lead);
    assert.deepEqual(pending, { a: [], b: [] }, 'C192: these were held to the end, and nobody was told');
    for (const name of NAMES) {
      for (const lead of [0, 1] as const) assert.ok(heard[lead]![name] >= lostOf[lead]![name] - twice[lead]![name], `C192: lead ${lead} was told that ${heard[lead]![name]} messages for ${name} were lost, and it had to hear of ${lostOf[lead]![name] - twice[lead]![name]}`);
      assert.ok(heardOf(name) >= lost[name] && heardOf(name) <= lost[name] + copies[name], `C192: ${heardOf(name)} messages for ${name} were told as lost, and ${lost[name]} were`);
    }
    for (const [lead, names] of crashed.entries()) assert.deepEqual([...names], [], `C192: lead ${lead} never heard that a crash ended these, or took what was held for them`);
    assert.deepEqual([...queued].filter(name => !isNamed.has(name)), [], 'C193: a crash came while these waited to resume, and no lead was told');
    assert.deepEqual([...unheard], [], 'C192: these leads never heard that a crash took messages to a lead');
    assert.deepEqual([...untold], [], 'C193: no lead was told that these could not be resumed');
    for (const name of NAMES) {
      const delivery = (text: string) => members.messages(memberIds[name]).messages.find(one => one.text === text)?.delivery;
      for (const text of lostOwner[name]) assert.equal(delivery(text), 'lost', `C192: the owner's "${text}" to ${name}`);
      for (const text of unsureOwner[name]) assert.equal(members.messages(memberIds[name]).messages.find(one => one.text === text)?.unsure, true, `C192: the owner's "${text}" to ${name}, whose turn broke off`);
      for (const text of cutOwner[name]) assert.match(delivery(text) ?? 'gone', /^(held|paused|lost)$/, `C192: the owner's "${text}" to ${name}, which a crash took`);
    }
  }

  async function close(): Promise<void> {
    gate.resolve();
    resumes = 'at once';
    await members.close();
    mock.timers.reset();
    restore();
    rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
  return { run, settle, check, finish, close };
}

/** What fast-check says after its runs. */
type Run = { failed: boolean; numRuns: number; numShrinks: number; counterexample: [boolean, number, Event[]]; errorInstance: unknown };

/** Plays the events one by one, and holds the service to the rules after each and at the end. */
async function play(isSteering: boolean, salt: number, events: readonly Event[]): Promise<void> {
  const played = await world(isSteering, salt);
  try {
    for (const one of events) {
      await played.run(one);
      await played.settle();
      await played.check();
    }
    await played.finish();
  } finally {
    await played.close();
  }
}

// Holds brigade-service C36, brigade-service C122, brigade-service C192, brigade-service C193, brigade-service C194, brigade-service C195.
test('brigade-service C191 to C195 (GRIM-762): no known order of events breaks a rule on messages and restarts', async () => {
  for (const [n, events] of KNOWN.entries()) for (const isSteering of [false, true])
    await play(isSteering, 0, events).catch(why => assert.fail(`${why?.stack ?? why}\n\nKnown order ${n + 1}, on a harness that ${isSteering ? 'steers' : 'does not steer'}:\n${events.map(said).join('\n')}`));
});

const dir = process.env.GRIMOIRE_ORDERS_DIR?.trim();
// Holds brigade-service C192, brigade-service C193, brigade-service C194, brigade-service C195.
test('brigade-service C191 to C195 (GRIM-762): no random order of events breaks a rule on messages and restarts', { skip: !dir && !(process.env.CI && process.platform === 'linux') && 'GRIMOIRE_ORDERS_DIR is not set: athanor run check has fast-check, and CI has it on Linux' }, async t => {
  assert.ok(dir, 'GRIMOIRE_ORDERS_DIR names the folder with the locked fast-check');
  const from = createRequire(join(dir, 'package.json'));
  const fc = await import(pathToFileURL(from.resolve('fast-check')).href);
  // Lead 0 starts both members, and `b` sends to `a` alone: most events are ones that can do something.
  const lead = fc.constantFrom(0, 1), steering = fc.constantFrom(0, 0, 0, 1), member = fc.constantFrom('a', 'a', 'b'), isBack = fc.constantFrom(true, true, false);
  const event = fc.oneof(
    { weight: 8, arbitrary: fc.record({ do: fc.constant('send'), to: member, from: fc.constantFrom(0, 1, 'owner', 'peer') }) },
    { weight: 5, arbitrary: fc.record({ do: fc.constantFrom('interrupt', 'pause', 'resume', 'stop', 'stop', 'take over'), member, by: steering }) },
    { weight: 6, arbitrary: fc.record({ do: fc.constantFrom('turn begins', 'turn begins', 'turn begins', 'asks', 'answered', 'turn ends', 'program ends', 'prompt fails', 'turn fails'), member }) },
    { weight: 3, arbitrary: fc.record({ do: fc.constant('tell'), to: lead, from: fc.constantFrom('a', 'b', 'other lead') }) },
    { weight: 4, arbitrary: fc.record({ do: fc.constantFrom('read', 'leave', 'return', 'return'), lead }) },
    { weight: 2, arbitrary: fc.record({ do: fc.constantFrom('new chat', 'join', 'join'), lead }) },
    { weight: 2, arbitrary: fc.record({ do: fc.constant('restart'), back: fc.tuple(isBack, isBack), resumes: fc.constantFrom('at once', 'later', 'never') }) },
    { weight: 1, arbitrary: fc.record({ do: fc.constant('crash'), back: fc.tuple(isBack, isBack) }) },
    { weight: 2, arbitrary: fc.constant({ do: 'resumes go on' }) },
    { weight: 1, arbitrary: fc.record({ do: fc.constant('time'), minutes: fc.constantFrom(1, 11, 61) }) },
  );
  const seed = Number(process.env.GRIMOIRE_ORDERS_SEED?.trim() || SEED) % 2 ** 31;
  const numRuns = Number(process.env.GRIMOIRE_ORDERS?.trim() || ORDERS);
  t.diagnostic(`${numRuns} orders from seed ${seed}`);
  /** Tells a failure with its seed, its shortest order and the rule that broke, in place of fast-check's own report. */
  const report = () => ({ onAllRunsComplete(run: Run) {
    if (!run.failed) return;
    const [isSteering, salt, events] = run.counterexample;
    const why = run.errorInstance as Error | null;
    assert.fail(`${why?.stack ?? why}\n\nThe shortest order, on a harness that ${isSteering ? 'steers' : 'does not steer'} (seed ${seed}, ids ${salt}, order ${run.numRuns}, shortened ${run.numShrinks} times):\n${events.map(said).join('\n') || 'no event at all'}\nNEXT: Run it again with GRIMOIRE_ORDERS_SEED=${seed}. A rule that breaks is a bug in the service, or an event this model has wrong: fix that, never the rule.`);
  } });
  await fc.assert(fc.asyncProperty(fc.boolean(), fc.nat({ max: 3 }), fc.array(event, { maxLength: 25, size: 'max' }), play), { seed, numRuns, plugins: [report], noDefaultPlugins: true });
});
