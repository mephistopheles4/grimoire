// The rig the two listener test files share: a fake engine, a fake recorder
// and a fake player, passed in through startListener's options. Tones and
// silence only, never recorded speech, and made-up device listings.

import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { connect } from 'node:net';
import type { Socket } from 'node:net';
import { PassThrough } from 'node:stream';
import type { TestContext } from 'node:test';
import { stampOf } from '../skills/incantation/scripts/capture/ffmpeg.mjs';
import { fileURLToPath } from 'node:url';
import { SPINNERS, ask, readChannel, say, startListener } from '../skills/incantation/scripts/listen.mjs';
import type { KNOBS } from '../skills/incantation/scripts/gate.mjs';
import { runDir, ensureState, settingsPath, writeWhole } from '../skills/incantation/scripts/lib.mjs';

export const LISTEN = fileURLToPath(new URL('../skills/incantation/scripts/listen.mjs', import.meta.url));

export const RECORDER = process.platform === 'win32' ? 'C:\\fake\\bin\\ffmpeg.exe' : '/fake/bin/ffmpeg';
// A made-up listing in the Windows format; the Linux and macOS rows read their own.
const LISTINGS: Partial<Record<NodeJS.Platform, string>> & { linux: string } = {
  win32: '[in#0 @ 0000] "Desk Mic One" (audio)\n[in#0 @ 0000]   Alternative name "@device_cm_{MADEUP}\\wave_{0001}"\n',
  darwin: '[AVFoundation indev @ 0x1] AVFoundation audio devices:\n[AVFoundation indev @ 0x1] [0] Desk Mic One\n',
  linux: 'Auto-detected sources for pulse:\n* made_up_source.analog [Desk Mic One]\n',
};
const listing = LISTINGS[process.platform] ?? LISTINGS.linux;
// A listing with nothing but a device that records what plays: never opened as a mic (S5.5).
export const LOOPBACK_ONLY: Partial<Record<NodeJS.Platform, string>> & { linux: string } = {
  win32: '[in#0 @ 0000] "Stereo Mix (Made Up)" (audio)\n[in#0 @ 0000]   Alternative name "@device_cm_{LOOP}\\wave_{0002}"\n',
  darwin: '[AVFoundation indev @ 0x1] AVFoundation audio devices:\n[AVFoundation indev @ 0x1] [0] BlackHole 2ch\n',
  linux: 'Auto-detected sources for pulse:\n* made_up_source.analog-stereo.monitor [Monitor of Made Up Speakers]\n',
};
export const PARSED: Partial<Record<NodeJS.Platform, { name: string; id: string }[]>> & { linux: { name: string; id: string }[] } = { win32: [{ name: 'Desk Mic One', id: '@device_cm_{MADEUP}\\wave_{0001}' }], darwin: [{ name: 'Desk Mic One', id: ':0' }], linux: [{ name: 'Desk Mic One', id: 'made_up_source.analog' }] };
const STAMP = stampOf(PARSED[process.platform] ?? PARSED.linux);

const frame = (amp: number) => {
  const b = Buffer.alloc(960);
  for (let i = 0; i < 480; i++) b.writeInt16LE(i % 2 ? amp : -amp, i * 2);
  return b;
};

// The phone pipe's socket sits in the home's run folder, some 70 bytes below the temp folder: `shortTmp` keeps it under macOS's limit.
import { HANG_MS, comes, shortTmp, until } from '../brigade/service/wait.mts';
import { pipeSide, sidesAt } from '../brigade/service/stand-in.mts';
export { HANG_MS, comes, onMockedClock, passing, shortTmp, until } from '../brigade/service/wait.mts';

/** What the fake engine is told: the words of a turn, or what gives them, and the audio of a line. */
export type EngineOptions = { text?: string | (() => unknown); warm?: () => Promise<unknown>; health?: unknown; synth?: any };
export type Engine = ReturnType<typeof fakeEngine> & {
  profiles?: () => Promise<{ id: string; name: string }[]>;
  /** The pitch of the voice that speaks in place of the room's own. */
  ownPitch?: () => number | undefined;
  /** A test's own hold on a line's audio. */
  holds?: (text: string) => unknown;
};
/** One play of the fake player, which ends when the test says so. */
export type Play = {
  wav: any; done: Promise<string>; stopped: boolean; ended: boolean; word?: string; played?: () => number;
  levels: [db: number, ms: number][]; level: (db: number, ms: number) => number; end: (outcome?: string) => void; stop: () => unknown;
};
export type Player = { available: boolean; plays: Play[]; spinners: Play[]; stops: number; play: (wav: any) => Play | null };
export type Recorder = {
  path: string | null; spawned: { file: string; args: string[] }[]; killed: boolean; exited: boolean; listed: number; signals?: string[];
  list: () => Promise<string>; spawn: (file: string, args: string[]) => any; exit: () => void; child: any;
};
/** What a test gives `rig`: its own parts in place of the fakes, and the listener's options. */
export type RigOptions = {
  home?: string; settings?: object; engine?: any; engineOptions?: EngineOptions; recorder?: any; player?: any; knobs?: Partial<Record<keyof typeof KNOBS, number>>;
  defaultSource?: boolean; parentPid?: number; ppid?: () => number; parentAlive?: () => boolean;
  dip?: any; aec?: any; output?: any; speech?: any; phoneSpeech?: any; turnJudge?: any; pipe?: any; phone?: any; source?: any; press?: boolean; chat?: number | null;
};
export type Rig = {
  home: string; engine: Engine; recorder: Recorder; player: Player; t: number;
  start: () => Promise<any>; push: (amp: number, n?: number) => void; turn: () => void; cleanup: () => void;
};
/** A rig whose listener a pipe holds: `lines` is all it wrote, and `ask` sends one line and gives its answer. */
export type HeldRig = Rig & { pipe: { input: PassThrough; output: PassThrough }; lines: any[]; ask: (verb: string, more?: object) => Promise<any> };

export function makeHome(overrides: object = {}) {
  const home = mkdtempSync(join(shortTmp(), 'incantation-home-'));
  ensureState(home);
  const settings = { engine: 'sherpa', profile: 'everly', device: { index: 0, stamp: STAMP }, recorder: RECORDER, endOfSpeechMs: 300, ...overrides };
  writeWhole(settingsPath(home), JSON.stringify(settings));
  return home;
}

export function fakeEngine({ text = 'hello there', warm = async () => 42, health = true, synth }: EngineOptions = {}) {
  const engine = {
    calls: 0, // turns it was asked for
    answered: 0, // and those it has answered, or failed
    spun: 0, // spinner words asked for; they are kept out of `synthesized`
    synthesized: [] as string[],
    wav: Buffer.from('RIFF-made-up-audio'),
    // The spinner words are made once after ready (S5.2); each is its own small buffer, and none is a reply.
    synthesize: async (text: string) => {
      if (SPINNERS.includes(text)) {
        engine.spun++;
        return Buffer.from(`RIFF-spin-${text}`);
      }
      engine.synthesized.push(text);
      return synth === undefined ? engine.wav : typeof synth === 'function' ? synth(text) : synth;
    },
    tailMs: 300,
    health: async () => health,
    warm,
    transcribe: async () => {
      engine.calls++;
      try {
        return await (typeof text === 'function' ? text() : text);
      } finally {
        engine.answered++;
      }
    },
  };
  return engine;
}

// A player the test drives: each play is a handle that ends when the test says so.
// A spinner word is not a reply: it is kept apart in `spinners`, and ends by itself at the loop's next turn, as a short clip
// does, or with `spins: 'held'` when the test ends it.
export function fakePlayer({ available = true, spins = 'short' } = {}): Player {
  const p = { available, plays: [], spinners: [], stops: 0 } as unknown as Player;
  p.play = wav => {
    if (!available) return null;
    let resolve!: (outcome: string) => void;
    const done = new Promise<string>(r => (resolve = r));
    const h: Play = { wav, done, stopped: false, ended: false, levels: [], level: (db, ms) => h.levels.push([db, ms]), end: outcome => resolve(outcome ?? 'ended'), stop: () => ((h.stopped = true), p.stops++, resolve('killed')) };
    done.then(() => (h.ended = true));
    if (Buffer.isBuffer(wav) && wav.toString().startsWith('RIFF-spin-')) {
      h.word = wav.toString().slice('RIFF-spin-'.length);
      h.stop = () => ((h.stopped = true), resolve('killed'));
      p.spinners.push(h);
      if (spins === 'short') setImmediate(() => h.end());
      return h;
    }
    p.plays.push(h);
    return h;
  };
  return p;
}

// The recorder exits at the loop's next turn after it is told to, or with `exits: 'held'` when the test calls `exit`.
export function fakeRecorder({ path = RECORDER, list = listing, exits = 'soon' }: { path?: string | null; list?: any; exits?: string } = {}): Recorder {
  const r: any = { path, spawned: [], killed: false, exited: false, listed: 0 };
  r.list = async () => (r.listed++, list);
  r.spawn = (file: string, args: string[]) => {
    const child: any = new EventEmitter();
    child.stdout = new PassThrough();
    r.exit = () => {
      r.exited = true;
      child.emit('exit', 0);
    };
    child.kill = (signal: string) => {
      r.killed = true;
      r.signals = [...(r.signals ?? []), signal];
      if (exits === 'soon') setImmediate(r.exit);
    };
    r.child = child;
    r.spawned.push({ file, args });
    return child;
  };
  return r;
}

// A clock the test moves: each pushed frame is 30 ms.
export function rig(options: RigOptions = {}): Rig {
  const home = options.home ?? makeHome(options.settings);
  const engine = options.engine ?? fakeEngine(options.engineOptions);
  const recorder = options.recorder ?? fakeRecorder();
  const player = options.player ?? fakePlayer();
  const r: any = { home, engine, recorder, player, t: 0 };
  r.start = () =>
    startListener({
      home,
      engine,
      recorder,
      player,
      dip: options.dip,
      aec: options.aec,
      output: options.output,
      speech: options.speech,
      phoneSpeech: options.phoneSpeech,
      turnJudge: options.turnJudge,
      pipe: options.pipe,
      phone: options.phone,
      press: options.press,
      chat: options.chat,
      // No phone pipe unless a test opens one (docs/spec/incantation/03-modules.md), on every platform alike;
      // `defaultSource` leaves the listener its own choice (incantation C28).
      source: options.defaultSource ? undefined : (options.source ?? null),
      clock: () => r.t,
      parentPid: options.parentPid ?? 1234,
      // A listener that a press started is no child of the chat's, so it keeps its own look at the parent.
      ppid: options.ppid ?? (options.press ? undefined : () => 1234),
      parentAlive: options.parentAlive ?? (() => true),
      // Each of these limits is the shared deadline, so no test has to beat it unless it sets one of its own. The cut turn's is far
      // past it: at the deadline it would send a part that was held by mistake, and the test would pass.
      knobs: { parentPollMs: 20, joinMs: 0, cutJoinMs: 10 * HANG_MS, handshakeMs: HANG_MS, commandFreshMs: HANG_MS, phoneQuietMs: HANG_MS, sttTimeoutMs: HANG_MS, relayWaitMs: HANG_MS, ...options.knobs },
    });
  r.push = (amp: number, n = 1) => {
    for (let i = 0; i < n; i++) {
      recorder.child.stdout.write(frame(amp));
      r.t += 30;
    }
  };
  r.turn = () => {
    r.push(1000, 34); // the room's level
    r.push(3163, 15); // voice, 10 dB over it
    r.push(1000, 15); // the end of the turn
  };
  r.cleanup = () => rmSync(home, { recursive: true, force: true });
  return r;
}

/** A rig with its listener started: the test's end stops the listener and clears the rig's home. */
export async function listening(t: TestContext, options?: RigOptions) {
  const r = rig(options);
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  return { r, l };
}

// A listener held by a pipe (docs/spec/incantation/03-modules.md), with the test as its holder. `ask`
// sends one line and resolves its answer; `lines` is all the listener wrote, parsed.
export function heldRig(options: RigOptions = {}): HeldRig {
  const pipe = { input: new PassThrough(), output: new PassThrough() };
  const r = rig({ ...options, pipe }) as HeldRig;
  const waiting = new Map<number, (answer: any) => void>();
  let next = 0;
  let rest = '';
  r.pipe = pipe;
  r.lines = [];
  pipe.output.setEncoding('utf8');
  pipe.output.on('data', d => {
    const parts = (rest + d).split('\n');
    rest = parts.pop()!;
    for (const line of parts.map(l => JSON.parse(l))) {
      r.lines.push(line);
      waiting.get(line.id)?.(line.answer);
    }
  });
  r.ask = (verb: string, more: object = {}) => {
    const id = ++next;
    const answer = new Promise(resolve => waiting.set(id, resolve));
    // As over a real pipe, an ask never comes in the same turn of the loop as the answer before it.
    setImmediate(() => pipe.input.write(`${JSON.stringify({ id, do: verb, ...more })}\n`));
    return comes(answer, `an answer to ${verb}`);
  };
  return r;
}

export const wait = (home: string) => ask(readChannel(home), 'wait', HANG_MS);

/** What `promise` has come to already, or `none`. Ask this only once the event that would have settled it is past. */
export const byNow = (promise: Promise<unknown>, none: unknown = 'pending') => Promise.race([promise, new Promise(r => setImmediate(r, none))]);

/**
 * Waits until the listener has read what `count` connections ask of it and has answered none of them, and gives its sides of
 * them. One that it has answered since has `socket.writableEnded`.
 */
export async function asked(home: string, count = 1) {
  const { port } = readChannel(home);
  const open = () => (sidesAt(port) as { socket: Socket }[]).filter(({ socket }) => socket.bytesRead > 0 && !socket.writableEnded);
  await until(() => open().length === count, `the listener holds ${count} unanswered`);
  return open();
}

/**
 * Waits until the engine has written out `count` turns and the listener has acted on the last: it answers a later ask.
 * The turn may still wait for its second half then, so a `wait` that must bring it comes after one that took the ready line.
 */
export async function written(r: Rig, count: number) {
  await until(() => r.engine.answered >= count, `turn ${count} is written out`);
  if ((await cli(r.home, 'ping')) !== 'alive\n') throw new Error('the listener is not there');
}

/** Shows that a line whose audio is made is kept from the player: the listener answers a later ask, and not the line's. */
export async function heldBack(r: Rig, text: string) {
  await until(() => r.engine.synthesized.includes(text), `the audio of "${text}" is made`);
  const plays = r.player.plays.length;
  if ((await cli(r.home, 'ping')) !== 'alive\n') throw new Error('the listener is not there');
  const [{ socket }] = await asked(r.home);
  return plays === r.player.plays.length && !socket.writableEnded;
}

/**
 * Connects to the listener's phone pipe. `side` is the listener's side of it, and `heard()` waits until the listener has
 * read, and so acted on, all that was sent: it acts on a message as it reads it. `settled()` waits until the PC's frames are
 * worked through too, and all that the listener has sent down by then has come.
 */
export async function joinPipe(home: string, address: string) {
  const { client: socket, side } = await pipeSide(address, () => connect(address));
  socket.on('error', () => {});
  // A test asks this after each frame it sends, so it looks on every turn of the loop: `until` would add 10 ms to each.
  const heard = async () => {
    let isOver = false;
    const read = new Promise<void>(done => {
      const look = () => {
        if (side.bytesRead === socket.bytesWritten) done();
        else if (!isOver) setImmediate(look);
      };
      look();
    });
    try {
      await comes(read, 'the listener has read all that was sent');
    } finally {
      isOver = true;
    }
  };
  const settled = async () => {
    await heard();
    if ((await cli(home, 'ping')) !== 'alive\n') throw new Error('the listener is not there');
    const sent = side.bytesWritten;
    await until(() => socket.bytesRead >= sent, 'all that the listener sent has come');
  };
  return { socket, side, heard, settled, gone: () => until(() => side.closed, 'the listener hears that the service left') };
}

/** Waits until a line that ended is over for the listener too. */
export const quiet = (r: Rig) => until(() => statusOf(r.home) !== 'speaking', 'the listener hears that the line is over');

export const statusOf = (home: string) => readFileSync(join(runDir(home), 'status'), 'utf8').trim();
export const texts = (...list: string[]) => () => list.shift() ?? 'hello there';
export const cli = (home: string, command: string) => ask(readChannel(home), command, HANG_MS);
export const spoken = (r: Rig, text: string) => say(readChannel(r.home), text, HANG_MS);
