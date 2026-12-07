// Tests of the Incantation relay's pure rules, brigade/voice-relay.ts: what passes, how a delivery is
// labelled and joined, which shell command counts as the listener's start, and what the relay must not
// hold. The turn-level cases (binding, the mid-turn ride, the retries, the nudge) run in
// brigade/voice-relay.test.ts under `claude plugin test .`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  callWords,
  heardOf,
  homeOf,
  joinPending,
  listenScript,
  nudgeScript,
  onlyProgress,
  relayText,
  runsStart,
  statusFile,
  stepWords,
  worthATurn,
} from '../brigade/voice-relay.ts';
import { stepWords as scriptStepWords } from '../skills/incantation/scripts/nudge.mjs';

const SOURCE = readFileSync(new URL('../brigade/voice-relay.ts', import.meta.url), 'utf8');

test('a heard turn is relayed under the label, timing dropped, plays kept', () => {
  const out = 'Heard (after reply): "go ahead"\ntiming: wait 2500 stt 300\nplays 1\n';
  assert.equal(worthATurn(out), true);
  assert.equal(relayText(out), '[voice] Heard (after reply): "go ahead" · plays 1');
  assert.equal(relayText('timing: wait 1\n'), '');
  assert.equal(relayText(''), '');
});

test('what is worth a turn: heard text and the notices the session acts on, never waiting or ended', () => {
  for (const out of [
    'Heard: "x"\n',
    'interrupted\nHeard: "wait"\n',
    'stt-dropped\n',
    'say-failed\n',
    'dropped\n',
    'mic-muted\n',
    'mic-unmuted\n',
    'ready\n',
    'mic-fallback "USB Mic"\nready\n',
    'progress-due\n',
    'stopped\n',
    'listener error device\n',
    'listener error relay\n',
    'listener error busy\n',
  ]) {
    assert.equal(worthATurn(out), true, out);
  }
  for (const out of ['', 'listener error ended\n', 'listener error waiting\n', 'idle\n', 'hello\n']) {
    assert.equal(worthATurn(out), false, JSON.stringify(out));
  }
});

test('turns that pile up go as one message, in order, joined by | then:', () => {
  assert.equal(joinPending(['[voice] Heard: "a" · plays 0']), '[voice] Heard: "a" · plays 0');
  assert.equal(joinPending(['[voice] Heard: "a" · plays 0', '[voice] Heard: "b" · plays 0']), '[voice] Heard: "a" · plays 0 | then: Heard: "b" · plays 0');
  assert.equal(joinPending(['[voice] a', '[voice] b', '[voice] c']), '[voice] a | then: b | then: c');
});

test('0034 S9.1, claim 13: a phone\'s words come under its tag, never under [voice] alone, joined or not', () => {
  const out = 'from [voice from Ana on "Kitchen"]\nHeard: "check the \\"build\\""\ntiming: wait 1500 stt 200\nplays 0\n';
  assert.equal(worthATurn(out), true);
  assert.equal(relayText(out), '[voice from Ana on "Kitchen"] Heard: "check the \\"build\\"" · plays 0');
  assert.deepEqual(heardOf(out), ['[voice from Ana on "Kitchen"] check the "build"']);
  assert.equal(relayText('from [voice from the owner on "Pixel"]\nHeard: "yes"\n'), '[voice from the owner on "Pixel"] Heard: "yes"');
  // A from line in any other shape is no speaker: the line is dropped from neither, and names no one.
  assert.equal(relayText('from [voice] x\nHeard: "a"\n'), '[voice] from [voice] x · Heard: "a"');
  // The PC's words after a phone's keep [voice], so they do not read as the phone's speaker's.
  assert.equal(joinPending(['[voice from Ana on "Kitchen"] Heard: "a"', '[voice] Heard: "b"']), '[voice from Ana on "Kitchen"] Heard: "a" | then: [voice] Heard: "b"');
  assert.equal(joinPending(['[voice] Heard: "a"', '[voice] Heard: "b"']), '[voice] Heard: "a" | then: Heard: "b"');
  assert.equal(joinPending(['[voice] Heard: "a"', '[voice from Ana on "Kitchen"] Heard: "b"']), '[voice] Heard: "a" | then: [voice from Ana on "Kitchen"] Heard: "b"');
  assert.equal(joinPending(['[voice] a', '[voice from Ana on "Kitchen"] b', '[voice] c', '[voice] d']), '[voice] a | then: [voice from Ana on "Kitchen"] b | then: [voice] c | then: d');
  assert.deepEqual(heardOf('Heard: "a"\n'), ['[voice] a'], 'the PC\'s words keep [voice]');
});

test('only a delivery that is nothing but progress-due is the mod\'s to speak for', () => {
  assert.equal(onlyProgress('progress-due\n'), true);
  assert.equal(onlyProgress('progress-due\ntiming: wait 90000\n'), true);
  assert.equal(onlyProgress('Heard: "x"\nprogress-due\n'), false);
  assert.equal(onlyProgress('interrupted\nprogress-due\n'), false);
  assert.equal(onlyProgress(''), false);
});

const ROOT_WIN = 'C:\\Users\\owner\\.claude\\plugins\\grimoire';
const ROOT_POSIX = '/home/owner/.claude/plugins/grimoire';

test('the listener\'s start is the plugin\'s own listen.mjs with start as the word right after it, quotes and slashes either way', () => {
  const win = `${ROOT_WIN}\\skills\\incantation\\scripts\\listen.mjs`;
  assert.equal(runsStart(`node "${win}" start`, ROOT_WIN), true);
  assert.equal(runsStart(`node '${win.replace(/\\/g, '/')}' start`, ROOT_WIN), true);
  assert.equal(runsStart(`node ${win.replace(/\\/g, '/')} start &`, ROOT_WIN), true);
  // The drive letter's case is the host's to spell either way.
  assert.equal(runsStart(`node "${win.replace('C:', 'c:')}" start`, ROOT_WIN), true);
  assert.equal(runsStart(`node ${ROOT_POSIX}/skills/incantation/scripts/listen.mjs start`, ROOT_POSIX), true);
  assert.equal(runsStart(`node ${ROOT_POSIX}/skills/incantation/scripts/listen.mjs   start`, ROOT_POSIX), true);
  // PowerShell's call operator, node.exe, space in front, and anything after `start`.
  assert.equal(runsStart(`& node "${win}" start`, ROOT_WIN), true);
  assert.equal(runsStart(`  node.exe "${win}" start 2>&1`, ROOT_WIN), true);
});

test('anything else is not a start: stop, wait, say, another script, another folder, start as part of a longer word, no root', () => {
  const base = `${ROOT_POSIX}/skills/incantation/scripts`;
  for (const command of [
    `node ${base}/listen.mjs stop`,
    `node ${base}/listen.mjs wait`,
    `node ${base}/listen.mjs say 0a1b2c3d`,
    `node ${base}/listen.mjs starter`,
    `node ${base}/listen.mjs start-now`,
    `node ${base}/setup.mjs start`,
    `node /elsewhere/skills/incantation/scripts/listen.mjs start`,
    `node ${ROOT_POSIX}/skills/incantation/scripts/listen.mjs`,
    // The command must begin with the run itself, so text that only holds it is no start.
    `echo node ${base}/listen.mjs start`,
    `grep -r "node ${base}/listen.mjs start" .`,
    `cd x && node ${base}/listen.mjs start`,
    `"node ${base}/listen.mjs start"`,
    `${base}/listen.mjs start`,
    `node --check ${base}/listen.mjs start`,
    'ls',
    '',
  ]) {
    assert.equal(runsStart(command, ROOT_POSIX), false, command);
  }
  assert.equal(runsStart(`node ${base}/listen.mjs start`, ''), false);
  assert.equal(runsStart(`node ${base}/listen.mjs start`, undefined), false);
  assert.equal(runsStart(undefined, ROOT_POSIX), false);
  assert.equal(runsStart({ toString: () => `node ${base}/listen.mjs start` }, ROOT_POSIX), false);
});

test('the paths are built from the plugin root and the person\'s home, in the host\'s own spelling', () => {
  assert.equal(listenScript(ROOT_WIN), 'C:/Users/owner/.claude/plugins/grimoire/skills/incantation/scripts/listen.mjs');
  assert.equal(nudgeScript(`${ROOT_POSIX}/`), `${ROOT_POSIX}/skills/incantation/scripts/nudge.mjs`);
  assert.equal(statusFile('C:\\Users\\owner'), 'C:\\Users\\owner\\.grimoire\\incantation\\run\\status');
  assert.equal(statusFile('/home/owner/'), '/home/owner/.grimoire/incantation/run/status');
  assert.equal(homeOf('C:\\Users\\owner', undefined), 'C:\\Users\\owner');
  assert.equal(homeOf(undefined, '/home/owner'), '/home/owner');
  assert.equal(homeOf('relative/path', undefined), undefined);
  assert.equal(homeOf('C:\\Users\\owner\nx', undefined), undefined);
  assert.equal(homeOf(undefined, undefined), undefined);
});

test('the relay writes no file, reads no file, and keeps no heard text: its only state is flags, a queue, three counts and the binding a reload keeps', () => {
  for (const banned of [/\$\.fs\.write/, /\$\.fs\.read/, /\$\.store\./, /\$\.state\.(?!get\(kept\)|get\(startKey\)|set\(kept, \{ session(?:: '', at: 0|, at) \}\))/, /\$\.ui\.log/, /writeFile/, /appendFile/, /console\./]) {
    assert.doesNotMatch(SOURCE, banned, String(banned));
  }
  // It reads the chat's start (an id and a transcript path) only to find the config folder for the
  // voice page's calls (spec 0035, S3.2), which keep no heard text here.
  assert.match(SOURCE, /const startKey = \{ plugin: 'grimoire', key: 'start' \} as const/);
  // The one file it names is the listener's status file, which it stats and never opens.
  assert.match(SOURCE, /\$\.fs\.stat\(statusFile/);
});

test('claim 4: the step filter passes plain words only, and the mod and the script give the same answers', () => {
  const w = n => 'a'.repeat(n);
  for (const [said, words] of [
    ['Run the whole test suite', 'run the whole test suite'],
    ['  Run the CI checks.  ', 'run the CI checks'],
    ['CI, then the docs', 'CI, then the docs'],
    ["Check the owner's follow-up, again", "check the owner's follow-up, again"],
    ['Fix', 'fix'],
    ['E-Mail the weekly report', 'E-Mail the weekly report'],
    [w(20), w(20)],
    [`${`${w(19)} `.repeat(3)}${w(20)}`, `${`${w(19)} `.repeat(3)}${w(20)}`], // 80 characters
    ['Find the mail from Maria', undefined],
    ['Find the mail,Maria', undefined],
    ['GitHub search', undefined],
    ['Check the SECRET', undefined],
    ['Read src/app', undefined],
    ['Read src\\app', undefined],
    ['Open issue 12', undefined],
    ['Run with --force', undefined],
    ['Run it --all', undefined],
    ['Run a | b', undefined],
    ['Run $HOME', undefined],
    ['Run `ls`', undefined],
    ['Run it; stop', undefined],
    ['Run it\nnow', undefined],
    ['Run it..', undefined],
    ['Lire le résumé', undefined],
    ['a-b-c word', undefined],
    ['-a word', undefined],
    ['List it -a', undefined],
    ['Go', undefined],
    [w(21), undefined],
    [`${`${w(19)} `.repeat(4)}a`, undefined], // 81 characters
    ['', undefined],
    [undefined, undefined],
    [{ toString: () => 'Run it' }, undefined],
  ]) {
    assert.equal(stepWords(said), words, String(said));
    assert.equal(scriptStepWords(said), words, `nudge.mjs: ${String(said)}`);
    // The script filters what the mod already filtered.
    assert.equal(scriptStepWords(words), words, `twice: ${String(said)}`);
  }
});

test('claim 3: a call is named by its description where it has one, else by its tool, and a tool not in the table has no words', () => {
  for (const [tool, described, stopped] of [
    ['Bash', 'look around', 'run a command'],
    ['PowerShell', 'look around', 'run a command'],
    ['Agent', 'look around', 'hand work to a helper'],
    ['Edit', 'change a file', 'change a file'],
    ['Write', 'change a file', 'change a file'],
    ['NotebookEdit', 'change a file', 'change a file'],
    ['Read', 'read some files', 'read some files'],
    ['Grep', 'read some files', 'read some files'],
    ['Glob', 'read some files', 'read some files'],
    ['WebFetch', 'look something up', 'look something up'],
    ['WebSearch', 'look something up', 'look something up'],
    ['TaskList', undefined, undefined],
    ['toString', undefined, undefined],
    [undefined, undefined, undefined],
  ]) {
    assert.equal(callWords(tool, 'Look around'), described, String(tool));
    assert.equal(callWords(tool, 'Read /etc/passwd'), stopped, String(tool));
  }
});

test('every spawn and run is node by name with no shell, and the spawn is a stdout-only wait', () => {
  const spawns = [...SOURCE.matchAll(/\$\.process\.(spawn|run)\(\{?\s*\[?(argv: \[)?'node'/g)];
  assert.ok(spawns.length >= 3, 'the wait, the nudge and the progress line');
  assert.doesNotMatch(SOURCE, /shell:\s*true|'cmd'|'powershell'|'bash'|'sh'/);
  assert.match(SOURCE, /piece\.stream === 'stdout'/);
});
