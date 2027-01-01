// What the voice room's test files share (GRIM-622, GRIM-625): a listener over the rig's fakes, and the test
// as the Brigade service on its link. Tones and silence only.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import type { Socket } from 'node:net';
import type { TestContext } from 'node:test';
import { SPINNERS, readChannel } from '../skills/incantation/scripts/listen.mjs';
import { FRENCH } from '../skills/incantation/scripts/languages/french.mjs';
import { GERMAN } from '../skills/incantation/scripts/languages/german.mjs';
import { VOICES } from '../skills/incantation/scripts/lib.mjs';
import { looksLike } from '../skills/incantation/scripts/listener/languages.mjs';
import { fakeEngine, rig, statusOf, until, wait, written } from './incantation-listen-fixture.mts';
import type { Engine, EngineOptions, Play, Rig, RigOptions } from './incantation-listen-fixture.mts';

export const SHARED = JSON.parse(readFileSync(new URL('./voice-room-messages.json', import.meta.url), 'utf8'));
export const CHEF = SHARED.fromService.invite;
export const MINUTE = 60_000;

/** The test as the Brigade service on a listener's link. */
export type Room = {
  socket: Socket; sent: any[]; isClosed: boolean;
  raw: (text: string) => unknown; send: (message: object) => void; of: (type: string) => any[]; asks: (message: { type: string; [part: string]: unknown }) => Promise<any>;
  say: (text: string, after?: string | number, isAsk?: boolean) => Promise<any>; working: (after?: string | number) => Promise<any>;
  turn: (count: number) => Promise<any>; read: () => Promise<void>; closes: () => Promise<unknown>;
};
export type RoomRigOptions = RigOptions & { engineOptions?: EngineOptions & { voices?: string[] }; make?: (options: RigOptions) => Rig };
export type RoomRig = Rig & { listener: any; words: string[]; says: (text: string) => Promise<void>; played: () => string[]; plays: (line: string) => Promise<Play>; ends: () => Promise<void>; join: (more?: { name?: string | null; [key: string]: unknown }, voice?: string) => Promise<Room> };

/** The test as the Brigade service: `sent` is all the listener wrote, parsed, and `asks` sends one message and gives its word. */
export function openRoom(home: string, { version = SHARED.version, token }: { version?: unknown; token?: string } = {}): Room {
  const channel = readChannel(home);
  const socket = connect({ host: '127.0.0.1', port: channel.port });
  const s = { socket, sent: [], isClosed: false } as unknown as Room;
  socket.on('error', () => {});
  socket.once('close', () => (s.isClosed = true));
  let rest = '';
  socket.setEncoding('utf8');
  socket.on('data', d => {
    const lines = (rest + d).split('\n');
    rest = lines.pop()!;
    s.sent.push(...lines.map(l => JSON.parse(l)));
  });
  s.raw = (text: string) => socket.write(text);
  s.send = (message: any) => s.raw(`${JSON.stringify(message)}\n`);
  s.of = (type: string) => s.sent.filter(m => m.type === type);
  let ids = 0;
  s.asks = async (message: any) => {
    const id = `t${++ids}`;
    s.send({ ...message, id });
    const answer = () => s.sent.find(m => m.type === 'answer' && m.id === id);
    // A link that closed brings no answer: one that a test left open would hold its file until the deadline.
    const found = await until(() => answer() || s.isClosed, `an answer to ${message.type}`);
    if (found === true) throw new Error(`the link closed before an answer to ${message.type}`);
    return found.word;
  };
  s.say = (text: string, after?: string | number, isAsk = false) => s.asks({ type: 'say', id: '', text, ask: isAsk, after });
  s.working = (after?: string | number) => s.asks({ type: 'working', id: '', after });
  s.turn = async (count: number) => {
    await until(() => s.of('turn').length >= count, `turn ${count} for Chef`);
    return s.of('turn')[count - 1];
  };
  /** The listener has read all that was sent: it answers a line with a made-up number at once. */
  s.read = async () => assert.equal(await s.say('Read?', 999), 'unknown');
  s.closes = () => until(() => s.isClosed, 'the link closes');
  s.raw(`${SHARED.first.replace(/0{64}/, token ?? channel.token).replace(/\d+$/, version)}\n`);
  return s;
}

/** Each line's sound names its voice and its words, so what played can be read back. */
export function voicedEngine({ voices = Object.keys(VOICES), ...options }: EngineOptions & { voices?: string[] } = {}): Engine {
  const engine: Engine = fakeEngine(options);
  engine.profiles = async () => voices.map(id => ({ id, name: (VOICES as Record<string, string>)[id] }));
  engine.synthesize = async (text, voice = 'everly') => {
    engine.synthesized.push(text);
    await engine.holds?.(text);
    return Buffer.from(SPINNERS.includes(text) ? `RIFF-spin-${voice}` : `RIFF-line ${voice}: ${text}`);
  };
  return engine;
}

const CUES: string[] = [FRENCH, GERMAN].flatMap(language => Object.values(language.words.cues).flat());
/** French on disk, as the engine gives it, and German beside it with `german`, its voices. `load` holds the loading until the
 *  test lets it go. */
export function frenchPart({ isWhole = true, voices = ['estelle', 'fantine', 'marius'], german, load = async () => true }: { isWhole?: boolean; voices?: string[]; german?: string[]; load?: (lang: string) => Promise<boolean> } = {}) {
  const languages = [{ id: 'french', code: 'fr', isWhole, voices, voice: voices[0] }, ...(german ? [{ id: 'german', code: 'de', isWhole: true, voices: german, voice: german[0] }] : [])];
  const isHere = (lang: string) => assert.ok(languages.some(language => language.code === lang), 'the worker is asked for a language that is on disk');
  const part = {
    languages,
    loads: 0, loaded: [] as string[], asked: [] as string[], cues: 0, isDead: false,
    isOver: () => part.isDead,
    load: (lang: string) => (isHere(lang), part.loads++, part.loaded.push(lang), load(lang)),
    which: async (text: string) => (part.asked.push(text), part.isDead ? null : languages.find(({ code }) => looksLike(code, text))?.code ?? 'en'),
    say: async (text: string, lang: string, voice: string) => {
      isHere(lang);
      assert.ok(languages.find(({ code }) => code === lang)!.voices.includes(voice));
      if (part.isDead) return null;
      if (CUES.includes(text)) part.cues++;
      return Buffer.from(CUES.includes(text) ? `RIFF-spin-${voice} ${text}` : `RIFF-line ${voice}: ${text}`);
    },
  };
  return part;
}

/** A listener, warmed up; `says` has the owner say each text as a turn of its own. */
export async function roomRig(t: TestContext, { settings, engineOptions, make = rig, ...options }: RoomRigOptions = {}): Promise<RoomRig> {
  const words: string[] = [];
  const r = make({ settings, engine: voicedEngine({ text: () => words.shift(), ...engineOptions }), ...options, knobs: { perMinute: 1000, ...options.knobs } }) as RoomRig;
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  r.listener = l;
  let turns = 0;
  r.says = async (text: string) => {
    words.push(text);
    r.turn();
    await written(r, ++turns);
  };
  r.words = words;
  r.played = () => r.player.plays.map((p: { wav: Buffer }) => p.wav.toString().slice('RIFF-line '.length));
  r.plays = async (line: string) => {
    await until(() => r.played().at(-1) === line, `"${line}" plays`);
    return r.player.plays.at(-1)!;
  };
  // A line that waited can start in the same moment, so the next play also shows that this one is over: `quiet` alone could
  // miss the gap between them, and then wait for a line that nobody ends (GRIM-648).
  r.ends = async () => {
    const plays = r.player.plays.length;
    r.player.plays.at(-1)!.end();
    await until(() => r.player.plays.length > plays || statusOf(r.home) !== 'speaking', 'the listener hears that the line is over');
  };
  /** A chat joins, and says hello in the voice that it should get. */
  r.join = async (more: { name?: string | null } = {}, voice = 'preston') => {
    const name = more.name === undefined ? CHEF.name : more.name ?? VOICES[voice];
    const s = openRoom(r.home);
    t.after(() => s.socket.destroy());
    assert.equal(await s.asks({ ...CHEF, ...more }), `in ${name}`);
    await r.plays(`${voice}: ${name} here.`);
    await r.ends();
    return s;
  };
  if (make === rig) assert.match(await wait(r.home), /^ready /m);
  return r;
}
