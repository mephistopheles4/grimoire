// What the voice room's test files share (GRIM-622, GRIM-625): a listener over the rig's fakes, and the test
// as the Brigade service on its link. Tones and silence only.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { SPINNERS, readChannel } from '../skills/incantation/scripts/listen.mjs';
import { VOICES } from '../skills/incantation/scripts/lib.mjs';
import { fakeEngine, rig, statusOf, until, wait, written } from './incantation-listen-fixture.mts';

export const SHARED = JSON.parse(readFileSync(new URL('./voice-room-messages.json', import.meta.url), 'utf8'));
export const CHEF = SHARED.fromService.invite;
export const MINUTE = 60_000;

/** The test as the Brigade service: `sent` is all the listener wrote, parsed, and `asks` sends one message and gives its word. */
export function openRoom(home, { version = SHARED.version, token } = {}) {
  const channel = readChannel(home);
  const socket = connect({ host: '127.0.0.1', port: channel.port });
  const s = { socket, sent: [], isClosed: false };
  socket.on('error', () => {});
  socket.once('close', () => (s.isClosed = true));
  let rest = '';
  socket.setEncoding('utf8');
  socket.on('data', d => {
    const lines = (rest + d).split('\n');
    rest = lines.pop();
    s.sent.push(...lines.map(l => JSON.parse(l)));
  });
  s.raw = text => socket.write(text);
  s.send = message => s.raw(`${JSON.stringify(message)}\n`);
  s.of = type => s.sent.filter(m => m.type === type);
  let ids = 0;
  s.asks = async message => {
    const id = `t${++ids}`;
    s.send({ ...message, id });
    const answer = () => s.sent.find(m => m.type === 'answer' && m.id === id);
    await until(answer, `an answer to ${message.type}`);
    return answer().word;
  };
  s.say = (text, after, isAsk = false) => s.asks({ type: 'say', id: '', text, ask: isAsk, after });
  s.working = after => s.asks({ type: 'working', id: '', after });
  s.turn = async count => {
    await until(() => s.of('turn').length >= count, `turn ${count} for Chef`);
    return s.of('turn')[count - 1];
  };
  /** The listener has read all that was sent: it answers a line with a made-up number at once. */
  s.read = async () => assert.equal(await s.say('Read?', 999), 'unknown');
  s.closes = () => until(() => s.isClosed, 'the link closes');
  s.raw(`${SHARED.first.replace(/0{64}/, token ?? channel.token).replace(/1$/, version)}\n`);
  return s;
}

/** Each line's sound names its voice and its words, so what played can be read back. */
export function voicedEngine({ voices = Object.keys(VOICES), ...options } = {}) {
  const engine = fakeEngine(options);
  engine.profiles = async () => voices.map(id => ({ id, name: VOICES[id] }));
  engine.synthesize = async (text, voice = 'everly') => {
    engine.synthesized.push(text);
    await engine.holds?.(text);
    return Buffer.from(SPINNERS.includes(text) ? `RIFF-spin-${voice}` : `RIFF-line ${voice}: ${text}`);
  };
  return engine;
}

/** A listener, warmed up; `says` has the owner say each text as a turn of its own. */
export async function roomRig(t, { settings, engineOptions, make = rig, ...options } = {}) {
  const words = [];
  const r = make({ settings, engine: voicedEngine({ text: () => words.shift(), ...engineOptions }), ...options, knobs: { perMinute: 1000, ...options.knobs } });
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  r.listener = l;
  let turns = 0;
  r.says = async text => {
    words.push(text);
    r.turn();
    await written(r, ++turns);
  };
  r.words = words;
  r.played = () => r.player.plays.map(p => p.wav.toString().slice('RIFF-line '.length));
  r.plays = async line => {
    await until(() => r.played().at(-1) === line, `"${line}" plays`);
    return r.player.plays.at(-1);
  };
  // A line that waited can start in the same moment, so the next play also shows that this one is over: `quiet` alone could
  // miss the gap between them, and then wait for a line that nobody ends (GRIM-648).
  r.ends = async () => {
    const plays = r.player.plays.length;
    r.player.plays.at(-1).end();
    await until(() => r.player.plays.length > plays || statusOf(r.home) !== 'speaking', 'the listener hears that the line is over');
  };
  r.join = async (more = {}) => {
    const s = openRoom(r.home);
    t.after(() => s.socket.destroy());
    assert.equal(await s.asks({ ...CHEF, ...more }), 'in');
    await r.plays(`preston: ${more.name ?? 'Chef'} here.`);
    await r.ends();
    return s;
  };
  if (make === rig) assert.match(await wait(r.home), /^ready /m);
  return r;
}
