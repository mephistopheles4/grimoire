// A conversation in French (GRIM-823): which voice says each line, over the rig's fakes, with a stand-in for the French
// worker. No sound is made or heard here. The real model speaks in CI, through tests/incantation-pocket-live.mts.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { byNow, cli, quiet, spoken, until, wait, written } from './incantation-listen-fixture.mts';
import { frenchPart, roomRig, voicedEngine } from './incantation-room-fixture.mts';
import type { RoomRig, RoomRigOptions } from './incantation-room-fixture.mts';
import { FRENCH } from '../skills/incantation/scripts/languages/french.mjs';
import { lostLine } from '../skills/incantation/scripts/languages/index.mjs';
import { readChannel, sendProgress } from '../skills/incantation/scripts/listen.mjs';
import { SHAPES } from '../brigade/progress.ts';
import { HANG_MS } from '../brigade/service/wait.mts';

const FRENCH_LOST = lostLine(FRENCH);
const { cues: FRENCH_CUES, progress: FRENCH_PROGRESS } = FRENCH.words;
const fr = (text: string) => ({ text, lang: 'fr' });
const en = (text: string) => ({ text, lang: 'en' });

type French = ReturnType<typeof frenchPart>;
async function talk(t: TestContext, part: French | null = frenchPart(), options: RoomRigOptions = {}): Promise<RoomRig & { part: French; tells: (said: object) => Promise<void>; hears: (said: object) => Promise<string>; chat: (line: string, voice: string) => Promise<void> }> {
  const said: object[] = [];
  const engine = Object.assign(voicedEngine({ text: () => said.shift() }), { pocket: () => part });
  const r = (await roomRig(t, { ...options, engine })) as any;
  r.part = part;
  let turns = 0;
  r.tells = async (words: object) => {
    said.push(words);
    r.turn();
    await written(r, ++turns);
  };
  /** The person says it, and the delivery that the chat gets. */
  r.hears = async (words: object) => (await r.tells(words), wait(r.home));
  /** The chat says a line, which plays in that voice to its end. */
  r.chat = async (line: string, voice: string) => {
    const answer = spoken(r, line);
    await r.plays(`${voice}: ${line}`);
    assert.equal(await answer, 'speaking\n');
    await r.ends();
  };
  return r;
}

// Holds incantation C156.
test('GRIM-823: a French turn gets a French line, an English one an English line, and the delivery says which', async t => {
  const r = await talk(t);
  await r.chat('Hello, I am ready when you are.', 'everly');
  await r.hears(en('good morning'));
  assert.equal(r.part.loads, 0, 'no French process before the first French turn');
  assert.match(await r.hears(fr('lance les tests')), /^spoken fr answer fr$/m);
  await r.chat("J'ai lancé les tests et ils sont tous au vert.", 'estelle');
  assert.match(await r.hears(fr('et le build')), /^spoken fr answer fr$/m, 'each time');
  await r.chat("C'est fait.", 'estelle');
  await r.chat('The build is green now.', 'everly'); // by its own words
  assert.deepEqual(r.part.asked, ["J'ai lancé les tests et ils sont tous au vert.", 'The build is green now.']);
  await r.chat('That is all done.', 'estelle'); // four words or fewer go by the language last heard
  assert.doesNotMatch(await r.hears(en('and what about the docs')), /^spoken /m);
  await r.chat('The docs are up to date as well.', 'everly');
  await r.chat('All done.', 'everly');
  assert.equal(r.part.loads, 1);
});

// Holds incantation C156.
test('GRIM-823: the first French line waits until French has loaded', async t => {
  let loaded!: (ok: boolean) => void;
  const r = await talk(t, frenchPart({ load: () => new Promise(res => (loaded = res)) }), { settings: { preset: 'crisp', cues: ['One sec.'], nameGatedCues: false } });
  await r.hears(fr('bonjour'));
  r.push(1000, 100);
  const answer = spoken(r, 'Bonjour, je suis là pour toi.');
  assert.equal(await cli(r.home, 'ping'), 'alive\n');
  assert.equal(await byNow(answer), 'pending');
  assert.deepEqual([r.played(), r.player.spinners.map(spin => spin.word)], [[], ['everly']], 'an English word fills the wait');
  loaded(true);
  await r.plays('estelle: Bonjour, je suis là pour toi.');
  assert.equal(await answer, 'speaking\n');
});

// Holds incantation C157.
test('GRIM-823: without French a French turn gets the English answer of before, and no word about it', async t => {
  const r = await talk(t, null);
  await r.chat('Do you want me to run the tests?', 'everly');
  assert.match(await r.hears(fr('Je regarde.')), /je regarde/i, 'which is no echo: no French word has played');
  assert.match(await r.hears(fr('lance les tests')), /^spoken fr answer en$/m);
  await r.chat('The tests are running now.', 'everly');
  assert.ok(r.played().every(line => !line.endsWith(FRENCH_LOST)));
});

// Holds incantation C157.
test('GRIM-823: French that is damaged, or that can not load, is said once, and Wisp goes on in English', async t => {
  for (const part of [frenchPart({ isWhole: false }), frenchPart({ load: async () => false })]) {
    const r = await talk(t, part);
    await r.hears(fr('lance les tests'));
    await r.plays(`everly: ${FRENCH_LOST}`);
    await r.ends();
    assert.match(await r.hears(fr('et le build')), /^spoken fr answer en$/m);
    for (const line of ['Tests passed.', 'All done.', 'The build is green and the branch is pushed.']) await r.chat(line, 'everly');
    assert.equal(await spoken(r, 'La branche est prête et je la pousse.'), 'say-failed\n', 'the English voice does not read French');
    assert.equal(r.played().filter(line => line.endsWith(FRENCH_LOST)).length, 1);
    assert.equal(part.loads, part.languages[0].isWhole ? 1 : 0, 'and it is not tried again');
  }
});

// Holds incantation C157.
test('GRIM-823: French that stops in the middle of a talk fails its line, and the next answer is in English', async t => {
  const r = await talk(t);
  await r.hears(fr('lance les tests'));
  await r.chat("J'ai lancé les tests et ils sont au vert.", 'estelle');
  r.part.isDead = true;
  assert.equal(await spoken(r, 'La branche est prête et je la pousse.'), 'say-failed\n', 'the English voice does not read French');
  await r.plays(`everly: ${FRENCH_LOST}`);
  await r.ends();
  assert.match(await r.hears(fr('et le build')), /^spoken fr answer en$/m);
  await r.chat('The build is green and the branch is pushed.', 'everly');
  // One that stops between two turns is known before the next answer is promised.
  const idle = await talk(t);
  await idle.hears(fr('lance les tests'));
  await idle.chat("J'ai lancé les tests et ils sont au vert.", 'estelle');
  idle.part.isDead = true;
  assert.match(await idle.hears(fr('et le build')), /^spoken fr answer en$/m);
});

// Holds incantation C157.
test('GRIM-823: when French is lost, the French answer on its way is not read in English, and a muted voice says why later', async t => {
  let loaded!: (ok: boolean) => void;
  const r = await talk(t, frenchPart({ load: () => new Promise(res => (loaded = res)) }));
  await r.hears(fr('bonjour'));
  assert.equal(await cli(r.home, 'mute-voice'), 'voice-muted\n');
  loaded(false);
  assert.equal(await cli(r.home, 'unmute-voice'), 'voice-unmuted\n');
  for (const line of ['Bonjour !', 'Parfait, on continue demain matin.', "J'ai fusionné la branche « Fix the login page »."]) assert.equal(await spoken(r, line), 'say-failed\n', line);
  assert.deepEqual(r.played(), []);
  await r.hears(fr('et le build'));
  await r.plays(`everly: ${FRENCH_LOST}`);
  await r.ends();
  await r.chat('All done.', 'everly');
});

// Holds incantation C157.
test('GRIM-823: in a room, a chat told to answer in French is not read in English once French is lost, whoever is spoken to next', async t => {
  let loaded!: (ok: boolean) => void;
  const r = await talk(t, frenchPart({ load: () => new Promise(res => (loaded = res)) }));
  const chef = await r.join();
  await r.tells(fr('Chef, où en sont les tests'));
  const turn = await chef.turn(1);
  assert.deepEqual(turn.language, ['fr', 'fr']);
  await r.tells(en('Wisp, how is the build'));
  loaded(false);
  await r.plays(`everly: ${FRENCH_LOST}`);
  await r.ends();
  assert.equal(await chef.say('Parfait, merci beaucoup.', turn.n), 'say-failed');
  await wait(r.home);
  await r.chat('All done.', 'everly');
});

// Holds incantation C61 and C156.
test('GRIM-823: French words over a line stop it, "d\'accord" does not, and another language still does not', async t => {
  for (const [said, stops] of [[fr('non, pas ça'), 1], [fr("D'accord."), 0], [{ text: 'わかるわかる', lang: 'ja' }, 0]] satisfies [object, number][]) {
    const r = await talk(t);
    await r.hears(fr('lance les tests'));
    const answer = spoken(r, 'Je lance les tests et je te dis ce que ça donne.');
    await r.plays('estelle: Je lance les tests et je te dis ce que ça donne.');
    await answer;
    const out = await r.hears(said);
    assert.equal(r.player.stops, stops, JSON.stringify(said));
    assert.equal(/^interrupted heard /m.test(out), stops === 1);
    assert.match(out, /^spoken fr answer fr$/m, 'and the talk stays in French');
  }
  // As the first French words of a talk, "d'accord" promises no French: nothing has loaded it.
  const r = await talk(t);
  await spoken(r, 'Shall I run the tests for you now?');
  assert.doesNotMatch(await r.hears(fr("D'accord.")), /^spoken /m);
  assert.equal(r.part.loads, 0);
});

// Holds incantation C158.
test('GRIM-823: two chats in a room speak French in voices far apart, and share one when there is only one', async t => {
  for (const [voices, chef, second] of [[['estelle', 'fantine', 'marius'], 'marius', 'fantine'], [['estelle', 'fantine'], 'fantine', 'estelle'], [['estelle'], 'estelle', 'estelle']] satisfies [string[], string, string][]) {
    const r = await talk(t, frenchPart({ voices }));
    const line = 'Les tests sont finis et tout est au vert.';
    const rooms: Awaited<ReturnType<typeof r.join>>[] = [];
    for (const [chat, name, own, voice] of [['c2', 'Chef', 'preston', chef], ['c4', 'Cook', 'pippa', second]]) {
      const room = await r.join({ chat, name }, own);
      await r.tells(fr(`${name}, où en sont les tests`));
      const turn = await room.turn(1);
      assert.deepEqual(turn.language, ['fr', 'fr']);
      assert.equal(await room.say(line, turn.n), 'speaking');
      await r.plays(`${voice}: ${line}`);
      await r.ends();
      rooms.push(room);
    }
    await r.tells(fr('Chef, et le build'));
    const again = await rooms[0].turn(2);
    assert.equal(await rooms[0].say(line, again.n), 'speaking');
    await r.plays(`${chef}: ${line}`); // it keeps its voice
    await r.ends();
  }
});

const STEPS = ["I'm reading the issue.", "I'm running the tests.", "I'm changing a file."];
// Holds incantation C159.
test('GRIM-823: a long job in French gives a French line at the first check, a minute later, and then each two minutes', async t => {
  const r = await talk(t);
  await r.hears(fr('répare ce bug'));
  await until(() => r.part.cues > 0, 'French has loaded');
  assert.equal(await cli(r.home, 'working'), 'working\n');
  const at: number[] = [];
  let step = 0;
  const began = r.t;
  while (r.t - began < 400_000) {
    r.push(1000, 400);
    assert.equal(await cli(r.home, 'working'), 'working\n');
    const plays = r.player.plays.length;
    if ((await sendProgress(readChannel(r.home), { text: STEPS[step++ % STEPS.length], plain: "I'm still working on it." }, HANG_MS)) !== 'speaking') continue;
    at.push(Math.round((r.t - began) / 12_000));
    assert.equal(r.player.plays.length, plays + 1);
    r.player.plays.at(-1)!.end();
    await quiet(r);
  }
  assert.deepEqual(r.played(), [...FRENCH_PROGRESS, FRENCH_PROGRESS[0]].map(line => `estelle: ${line}`));
  assert.deepEqual(at.map(n => n - at[0]), [0, 5, 15, 25]);
  // A line that sends the person to the screen is not replaced.
  for (const text of SHAPES.question) {
    r.push(1000, 400);
    assert.equal(await sendProgress(readChannel(r.home), { text, plain: text }, HANG_MS), 'speaking');
    await r.plays(`everly: ${text}`);
    r.player.plays.at(-1)!.end();
    await quiet(r);
  }
});

// Holds incantation C159.
test('GRIM-823: while it thinks, a French talk hears the preset\'s French words, and none with every English one off', async t => {
  for (const [cues, plays] of [[['One sec.'], true], [[], false]] satisfies [string[], boolean][]) {
    const r = await talk(t, frenchPart(), { settings: { preset: 'crisp', cues, customCues: plays ? [] : [{ text: 'Hang on a tick.', on: true }], nameGatedCues: false } });
    await r.hears(fr('bonjour'));
    await r.chat("Bonjour, qu'est-ce que je fais pour toi ?", 'estelle');
    if (plays) await until(() => r.part.cues === FRENCH_CUES.crisp.length, 'the French words are made');
    if (plays) {
      // The settings change, and the new French words are still being made: the old ones play, not English ones.
      r.part.say = () => new Promise(() => {});
      assert.equal(await cli(r.home, 'reload'), 'reloaded\n');
    }
    await r.hears(fr('regarde le build'));
    r.push(1000, 100);
    assert.equal(await cli(r.home, 'ping'), 'alive\n');
    assert.equal(r.part.cues > 0, plays);
    assert.equal(r.player.spinners.some(spin => FRENCH_CUES.crisp.some(cue => spin.word === `estelle ${cue}`)), plays);
    assert.ok(r.player.spinners.every(spin => spin.word!.startsWith('estelle ')), 'and no English one, now that French has loaded');
    assert.equal(r.played().includes('everly: Hang on a tick.'), !plays, "the person's own words stay in the English voice");
  }
});
