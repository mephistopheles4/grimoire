// Tests of brigade/mic-view.ts: what the Incantation mic band reads from the
// listener's levels file and how it draws it (docs/spec/incantation.md, T16).
// The band's own behaviour under the engine is in brigade/mic-band.test.tsx.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BARS, EASE_STEPS, FRESH_MS, HUES, WORDS, bars, colorAt, commandFile, homeFrom, labelOf, levelsFile, micFile, micNote, mix, parseLevels, toggleFor, voicesFile, voicesNote } from '../brigade/mic-view.ts';
import { micPath, voicesPath } from '../skills/incantation/scripts/phone.mjs';

const NOW = 1_700_000_000_000;
const ROW = '000012345678765432100000';

test('a levels line is read only in the listener\'s one shape, and only while fresh', () => {
  assert.deepEqual(parseLevels(`${NOW} hearing ${ROW}\n`, NOW), { stamp: NOW, word: 'hearing', digits: ROW });
  assert.deepEqual(parseLevels(`${NOW} muted ${ROW}`, NOW + 1000), { stamp: NOW, word: 'muted', digits: ROW });
  assert.ok(parseLevels(`${NOW} listening ${ROW}\r\n`, NOW), 'a line ending of either kind');
  for (const bad of [
    `${NOW} shouting ${ROW}`,
    `${NOW} hearing ${ROW.slice(1)}`,
    `${NOW} hearing ${ROW}0`,
    `${NOW} hearing ${'9'.repeat(24)}`,
    `${NOW} hearing ${ROW} extra`,
    `${NOW} hearing ${ROW}\n${NOW} muted ${ROW}`,
    `hearing ${ROW}`,
    '',
    'x'.repeat(200),
  ]) assert.equal(parseLevels(bad, NOW), null, JSON.stringify(bad.slice(0, 30)));
  assert.equal(parseLevels(`${NOW} hearing ${ROW}`, NOW + FRESH_MS + 1), null, 'a stamp from a listener that has gone');
  assert.equal(parseLevels(`${NOW} hearing ${ROW}`, NOW - FRESH_MS - 1), null, 'nor one from far ahead');
  assert.equal(parseLevels(undefined, NOW), null);
  assert.equal(parseLevels(`${NOW} hearing ${ROW}`, Number.NaN), null);
});

test('the wave is one block a bar, smoothed, and a muted mic is a flat line of dots', () => {
  const wave = bars(ROW, 'hearing');
  assert.equal([...wave].length, BARS);
  assert.match(wave, /^[▁▂▃▄▅▆▇█]{24}$/);
  assert.equal(bars('0'.repeat(24), 'listening'), '▁'.repeat(24));
  assert.equal(bars('8'.repeat(24), 'listening'), '█'.repeat(24));
  assert.equal(bars(ROW, 'muted'), '·'.repeat(24));
  const rise = [...bars('012345678'.padEnd(24, '8'), 'hearing')];
  for (let i = 1; i < 9; i++) assert.ok(rise[i] >= rise[i - 1], 'a rising row never draws a lower block');
});

test('the state word changes colour in steps from the old word\'s colour to the new one\'s', () => {
  assert.equal(colorAt('listening', 'hearing', 0), HUES.listening);
  assert.equal(colorAt('listening', 'hearing', EASE_STEPS), HUES.hearing);
  const mid = colorAt('listening', 'hearing', EASE_STEPS / 2);
  assert.match(mid, /^#[0-9a-f]{6}$/);
  assert.notEqual(mid, HUES.listening);
  assert.notEqual(mid, HUES.hearing);
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(mix('#102030', '#102030', 0.3), '#102030');
  assert.equal(mix('#000000', '#ffffff', 7), '#ffffff', 'k is held to 0..1');
  for (const w of WORDS) assert.match(HUES[w], /^#[0-9a-f]{6}$/);
});

test('the button says what it will do, and a click writes one word: mute, or unmute while muted', () => {
  assert.deepEqual(toggleFor('listening'), { label: 'Mute mic', command: 'mute' });
  assert.deepEqual(toggleFor('hearing'), { label: 'Mute mic', command: 'mute' });
  assert.deepEqual(toggleFor('muted'), { label: 'Unmute mic', command: 'unmute' });
  assert.equal(labelOf('thinking'), 'mic: thinking');
});

test('the two files are in the listener\'s run folder under the person\'s home, spelled the way the home is', () => {
  assert.equal(levelsFile('C:\\Users\\someone'), 'C:\\Users\\someone\\.grimoire\\incantation\\run\\levels');
  assert.equal(commandFile('C:\\Users\\someone\\'), 'C:\\Users\\someone\\.grimoire\\incantation\\run\\command');
  assert.equal(levelsFile('/home/someone'), '/home/someone/.grimoire/incantation/run/levels');
  assert.equal(commandFile('/home/someone/'), '/home/someone/.grimoire/incantation/run/command');
});

test('0034 S8.3, claim 7: once the phone left, the band says how to get the PC\'s mic back, from the file the listener writes', () => {
  const home = process.platform === 'win32' ? 'C:\\Users\\someone' : '/home/someone';
  assert.equal(micFile(home), micPath(home), 'the band reads the file the listener writes');
  assert.equal(micNote('left\n'), "The phone left. Unmute here to use this PC's mic.");
  assert.equal(micNote('phone'), null, 'a phone that holds the mic gets no line');
  // The PC's page let go, and ffmpeg holds the mic again (docs/spec/0044, S4.5).
  assert.equal(micNote('page-left\n'), "The page let go of the mic, so the PC's mic is used.");
  assert.equal(micNote('page'), null, 'the page that holds the mic gets no line');
  assert.equal(micNote(''), null);
  assert.equal(micNote(undefined), null);
});

test('0034 S8.2, claim 19: the band says the versions differ from the word the listener writes in run/voices, and nothing for any other', () => {
  const home = process.platform === 'win32' ? 'C:\\Users\\someone' : '/home/someone';
  assert.equal(voicesFile(home), voicesPath(home), 'the band reads the file the listener writes');
  const line = 'Voice and the Brigade service are from different versions. Stop voice and start it again.';
  assert.equal(voicesNote('mismatch\n'), line);
  assert.equal(voicesNote('heard\nmismatch\n'), line, 'among the other words, it alone: nothing else works');
  assert.equal(voicesNote('mismatched\n'), null);
  assert.equal(voicesNote(undefined), null);
});

test('0034 S8.7.2, claims 17 and 20: the band says what the voices\' words in run/voices mean, in one line, and nothing for an unknown word', () => {
  const heard = 'Joined phones hear this mic.';
  const noEcho = "This PC has no echo canceller, so phones don't hear this mic.";
  const unmixed = "This PC can't play the phones' voices here; the lines still play.";
  assert.equal(voicesNote('heard\n'), heard);
  assert.equal(voicesNote('no-echo\n'), noEcho);
  assert.equal(voicesNote('unmixed\n'), unmixed);
  assert.equal(voicesNote('unmixed\nheard\n'), `${heard} ${unmixed}`, 'in a fixed order, whatever the file\'s');
  assert.equal(voicesNote('heard\nheard\n'), heard, 'a word twice is one line');
  assert.equal(voicesNote('loud\n'), null);
  assert.equal(voicesNote(`heard\n${'x'.repeat(300)}\n`), null, 'a file too long to be the listener\'s says nothing');
});

test('the home is an absolute path of sane length from the engine\'s environment, the profile first', () => {
  assert.equal(homeFrom('C:\\Users\\a', '/home/b'), 'C:\\Users\\a');
  assert.equal(homeFrom(undefined, '/home/b'), '/home/b');
  assert.equal(homeFrom('relative\\path', '/home/b'), '/home/b');
  assert.equal(homeFrom('', ''), undefined);
  assert.equal(homeFrom(42, null), undefined);
  assert.equal(homeFrom('/home/' + 'x'.repeat(300), undefined), undefined);
  assert.equal(homeFrom('/home/a\nb', undefined), undefined);
});
