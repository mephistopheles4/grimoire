// A conversation in French (GRIM-823): which voice says each line, over the rig's fakes, with a stand-in for the French
// worker. No sound is made or heard here. The real model speaks in CI, through tests/incantation-pocket-live.mts.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { asked, byNow, cli, quiet, rig, spoken, until, wait, written } from './incantation-listen-fixture.mts';
import { frenchPart, roomRig, voicedEngine } from './incantation-room-fixture.mts';
import type { RoomRig, RoomRigOptions } from './incantation-room-fixture.mts';
import { FRENCH } from '../skills/incantation/scripts/languages/french.mjs';
import { GERMAN } from '../skills/incantation/scripts/languages/german.mjs';
import { FAMILIAR_PRESETS } from '../skills/incantation/scripts/lib.mjs';
import { ASK_WORDS } from '../skills/incantation/scripts/listener/ask-turn.mjs';
import { LANGUAGES, lostLine } from '../skills/incantation/scripts/languages/index.mjs';
import { looksLike } from '../skills/incantation/scripts/listener/languages.mjs';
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

const de = (text: string) => ({ text, lang: 'de' });
const both = (options = {}) => frenchPart({ german: ['juergen', 'marius', 'michael'], ...options });
// Holds incantation C156 and C159 for two languages in one talk.
test('GRIM-823: a talk that goes from French to German has each in its own voice and words, and each loads once', async t => {
  const r = await talk(t, both(), { settings: { preset: 'crisp', cues: ['One sec.'], customCues: [], nameGatedCues: false } });
  const thinks = async (voice: string, words: readonly string[]) => {
    const before = r.player.spinners.length;
    r.push(1000, 100);
    assert.equal(await cli(r.home, 'ping'), 'alive\n');
    await until(() => r.player.spinners.length > before, 'a word plays while it thinks');
    assert.ok(words.some(word => r.player.spinners.at(-1)!.word === `${voice} ${word}`), String(r.player.spinners.at(-1)!.word));
  };
  assert.match(await r.hears(fr('lance les tests')), /^spoken fr answer fr$/m);
  await r.chat("J'ai lancé les tests et ils sont tous au vert.", 'estelle');
  await until(() => r.part.cues === FRENCH_CUES.crisp.length, 'the French words are made');
  assert.match(await r.hears(de('und wie steht es mit dem Build')), /^spoken de answer de$/m);
  await r.chat('Der Build ist fertig und die Tests sind grün.', 'juergen');
  await until(() => r.part.cues === 2 * FRENCH_CUES.crisp.length, 'the German words are made');
  await r.hears(de('mach bitte weiter'));
  await thinks('juergen', GERMAN.words.cues.crisp);
  await r.chat('Alles klar.', 'juergen'); // four words or fewer go by the language last heard
  await r.hears(fr('et maintenant en français'));
  await thinks('estelle', FRENCH_CUES.crisp);
  await r.chat('Alles klar.', 'estelle');
  await r.chat('Der Build ist fertig und die Tests sind grün.', 'juergen'); // a longer one by its own words
  assert.deepEqual(r.part.loaded, ['fr', 'de']);
});

// Holds incantation C61 and C156.
test('GRIM-823: "okay" over a German line keeps the talk in German, and turns in both languages are answered in English', async t => {
  const r = await talk(t, both());
  await r.hears(de('starte die Tests'));
  const line = 'Ich starte die Tests und sage dir dann, was dabei herauskommt.';
  for (const word of ['Okay.', 'Alles klar.', 'Genau.']) {
    const answer = spoken(r, line);
    await r.plays(`juergen: ${line}`);
    await answer;
    assert.match(await r.hears(de(word)), /^spoken de answer de$/m, word);
    assert.equal(r.player.stops, 0, word);
    await r.ends();
  }
  await r.tells(de('und wie steht es mit dem Build'));
  await r.tells(fr('et les tests'));
  assert.match(await wait(r.home), /^spoken de fr answer en$/m);
});

// Holds incantation C158 and C159.
test('GRIM-823: a joined chat keeps a voice of its own in each language, and a long job gives its line in the one last heard', async t => {
  const r = await talk(t, both());
  const chef = await r.join();
  const lines = { fr: 'Les tests sont finis et tout est au vert.', de: 'Der Build ist fertig und die Tests sind grün.' };
  const voices = { fr: 'marius', de: 'marius' }; // the one furthest from Estelle's pitch, and from Juergen's
  for (const [n, said] of [fr('Chef, où en sont les tests'), de('Chef, wie steht es mit dem Build'), fr('Chef, et maintenant')].entries()) {
    await r.tells(said);
    const turn = await chef.turn(n + 1);
    assert.deepEqual(turn.language, [said.lang, said.lang]);
    const lang = said.lang as 'fr' | 'de';
    assert.equal(await chef.say(lines[lang], turn.n), 'speaking');
    await r.plays(`${voices[lang]}: ${lines[lang]}`);
    await r.ends();
  }
  const own = await talk(t, both());
  await own.hears(de('behebe diesen Fehler'));
  await until(() => own.part.cues > 0, 'German has loaded');
  assert.equal(await cli(own.home, 'working'), 'working\n');
  await until(async () => (own.push(1000, 400), (await sendProgress(readChannel(own.home), { text: "I'm reading the issue.", plain: "I'm still working on it." }, HANG_MS)) === 'speaking'), 'the progress line is due');
  assert.deepEqual(own.played(), [`juergen: ${GERMAN.words.progress[0]}`]);
});

// Holds incantation C157.
test('GRIM-823: German that can not load is lost alone, by its name, and French goes on', async t => {
  const r = await talk(t, both({ load: async (lang: string) => lang === 'fr' }));
  await r.hears(fr('lance les tests'));
  await r.chat("J'ai lancé les tests et ils sont au vert.", 'estelle');
  await r.hears(de('und wie steht es mit dem Build'));
  await r.plays(`everly: ${lostLine(GERMAN)}`);
  await r.ends();
  r.push(1000, 200); // the room, until a turn is no longer one said over that line
  assert.match(await r.hears(de('sag es noch einmal')), /^spoken de answer en$/m);
  assert.match(await r.hears(fr('et le build')), /^spoken fr answer fr$/m);
  await r.chat('La branche est prête et je la pousse.', 'estelle');
});

// Holds incantation C163.
test("GRIM-823: a picked voice of Pocket TTS's English that is late takes over the lines and the waiting words once it has loaded, and none is said when it can't", async t => {
  for (const isUp of [true, false]) {
    let ends!: (ok: boolean) => void;
    const engine = voicedEngine({ text: () => 'run the tests' }) as any;
    const phonon = engine.synthesize;
    let own = 'everly';
    engine.synthesize = (text: string, voice = own) => phonon(text, voice);
    engine.loadEnglish = () => new Promise<boolean>(res => (ends = ok => (ok && (own = 'alba'), res(ok))));
    const r = (await roomRig(t, { engine, knobs: { ownVoiceMs: 0 }, settings: { preset: 'crisp', cues: ['One sec.'], customCues: [], nameGatedCues: false } })) as any;
    const says = async (line: string, voice: string) => {
      const answer = spoken(r, line);
      await r.plays(`${voice}: ${line}`);
      assert.equal(await answer, 'speaking\n');
      await r.ends();
    };
    await says('The build is still running.', 'everly');
    ends(isUp);
    if (isUp) await until(() => engine.synthesized.filter((text: string) => text === 'One sec.').length === 2, 'the waiting word is made again');
    await says('The build is green now.', own);
    r.turn();
    await written(r, 1);
    await wait(r.home);
    r.push(1000, 100);
    await until(() => r.player.spinners.length > 0, 'a word plays while it thinks');
    assert.equal(r.player.spinners[0].word, `${own}`);
    assert.equal(r.player.plays.length, 2, 'Wisp says nothing about it');
  }
});

// Holds incantation C163.
test("GRIM-841: `ready` waits for the picked voice of Pocket TTS's English and names the one that speaks, and words heard meanwhile go at once", async t => {
  for (const isUp of [true, false]) {
    let ends!: () => void;
    let own: string | undefined;
    const engine = voicedEngine() as any;
    const phonon = engine.synthesize;
    engine.synthesize = (text: string, voice = own) => phonon(text, voice);
    engine.loadEnglish = () => new Promise<boolean>(res => (ends = () => (isUp && (own = 'caro_davy'), res(isUp))));
    engine.ownVoice = () => own;
    const words = ['Run the tests.'];
    engine.transcribe = async () => words.shift();
    const r = (await roomRig(t, { engine, knobs: { ownVoiceMs: HANG_MS }, make: options => rig(options) })) as any;
    r.turn();
    const heard = await wait(r.home);
    assert.match(heard, /^Heard: "Run the tests\."$/m);
    assert.doesNotMatch(heard, /^ready /m);
    const answer = spoken(r, 'The tests are running.');
    await asked(r.home);
    assert.deepEqual(engine.synthesized, [], 'the answer waits for the voice too');
    ends();
    await r.plays(`${isUp ? 'caro_davy' : 'everly'}: The tests are running.`);
    assert.equal(await answer, 'speaking\n');
    assert.match(await wait(r.home), new RegExp(`^ready 42 voice ${isUp ? 'caro_davy' : 'everly'}$`, 'm'));
  }
});

// Holds incantation C157 for each language, and what index.mjs says a language is.
test('GRIM-823: each language has its parts, and its small words tell its lines from English and from the others', () => {
  const lines: Record<string, string[]> = {
    fr: ["J'ai ouvert la pull request et les tests sont au vert.", 'Le build est prêt, tu veux que je continue ?'],
    de: ['Ich habe den Pull Request geöffnet und die Tests sind grün.', 'Der Build ist fertig, soll ich das jetzt für dich machen?'],
    es: ['He abierto la pull request y las pruebas están en verde.', 'El build ya está listo, pero falta una prueba.'],
    pt: ['Eu abri a pull request e os testes não falham mais.', 'O build já está pronto, você quer que eu continue?'],
    it: ['Ho aperto la pull request e i test sono più veloci adesso.', 'Il build è pronto, puoi dirmi di più?'],
    nl: ['Ik heb de pull request geopend en het werkt nu.', 'De build is klaar, maar er is nog een test die niet slaagt.'],
    en: ['I opened the pull request and all the tests are green.', 'Do you want me to go on? In the end it was a test of the listener.'],
  };
  const codes = LANGUAGES.map(language => language.code);
  for (const [code, said] of Object.entries(lines)) for (const line of said) assert.deepEqual(codes.filter(other => looksLike(other, line)), code === 'en' ? [] : [code], line);
  const engines = new URL('../skills/incantation/scripts/engines/pocket/', import.meta.url);
  for (const language of LANGUAGES) {
    assert.deepEqual(Object.keys(language.words.cues).sort(), Object.keys(FAMILIAR_PRESETS).sort(), language.id);
    assert.equal(language.words.ask.length, ASK_WORDS.length, language.id);
    assert.ok(language.words.progress.length > 1 && language.words.hello.includes('{name}'), language.id);
    assert.deepEqual([`${language.id}.yaml`, `spoken_${language.code}.py`].filter(file => !existsSync(new URL(file, engines))), [], language.id);
  }
});
