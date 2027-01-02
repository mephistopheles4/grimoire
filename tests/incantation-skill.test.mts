// Tests of the incantation skill's files (docs/spec/incantation/03-modules.md,
// docs/adr/0025-incantation-uses-one-local-speech-runtime.md): the commands its
// prose tells the session to run, the files it names, its frontmatter, and the
// names it shares with the listener and the voice tools. What the prose says
// is not held here (GRIM-397).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAY_REPLIES, waitLines } from '../skills/incantation/scripts/listen.mjs';
import { BACKCHANNELS, KNOBS } from '../skills/incantation/scripts/gate.mjs';
import { ROOM_VOICES, VOICES } from '../skills/incantation/scripts/lib.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SKILL = join(ROOT, 'skills', 'incantation');
const text = readFileSync(join(SKILL, 'SKILL.md'), 'utf8');

const filesUnder = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath ?? (e as unknown as { path: string }).path, e.name));

// The skill's prose files: SKILL.md and every markdown file under references/.
const prose = () => [['SKILL.md', text], ...filesUnder(join(SKILL, 'references')).filter(f => f.endsWith('.md')).map(f => [f.slice(SKILL.length + 1), readFileSync(f, 'utf8')])];
const section = (from: string, to: any) => text.slice(text.indexOf(from), to ? text.indexOf(to) : undefined);

test('claim 1: incantation is a skill of grimoire, not a second plugin, and neither manifest takes a dependency', () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
  const market = JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'marketplace.json'), 'utf8'));
  assert.equal(market.plugins.find((p: any) => p.name === 'incantation'), undefined, 'incantation is a skill of grimoire, not a second plugin');
  const entry = market.plugins.find((p: any) => p.name === 'grimoire');
  for (const holder of [entry, manifest]) for (const key of ['dependencies', 'requires', 'peerDependencies']) assert.equal(holder[key], undefined, key);
});

// Claim 15: every command the skill runs, and what it may hold. setup.mjs is
// the install's alone (T1), and takes only the person's typed pick.
const ALLOWED = [
  // Reads run/network and nothing else (incantation C101).
  /^setup\.mjs phone-link$/,
  /^guard\.mjs$/,
  // Prints one fixed word for how the listener stands, when a press opened the mic (incantation C201).
  /^listen\.mjs status$/,
  /^listen\.mjs (start|stop|idle|working|mute|unmute|mute-voice|unmute-voice|dip-off|dip-on)$/,
  /^listen\.mjs (say|ask) <8 hex>$/,
  /^listen\.mjs (pass|remove)( <name>)?$/,
  /^setup\.mjs (devices|profiles)$/,
  /^setup\.mjs runtime (plan|install|verify)$/,
  /^setup\.mjs wizard plan cohere$/,
  /^setup\.mjs choose <index> <stamp> <profile id>$/,
  /^setup\.mjs name( <8 hex>)?$/,
];
export function claim15(name: string, body: any) {
  const out = [];
  for (const m of body.matchAll(/scripts\/([A-Za-z0-9._-]+\.mjs)([^`\n]*)/g)) {
    const [, script, rest] = m;
    const before = body.slice(0, m.index);
    if (!before.endsWith('<skill base>/') || /[^\s`'"(]$/.test(before.slice(0, -'<skill base>/'.length))) out.push(`${name} runs ${script} by a path not under the skill base`);
    const command = `${script}${rest.replace(/[`.,].*$/, '')}`.trim();
    if (!ALLOWED.some(r => r.test(command))) out.push(`${name} builds a command the skill may not run: ${command}`);
  }
  return out;
}

test('claim 15: the skill runs only its own commands, under the skill base, with no heard text or spoken line', () => {
  for (const [name, body] of prose()) {
    if (name.endsWith('contract.changelog.md')) continue;
    assert.deepEqual(claim15(name, body), [], name);
  }
});

test('claim 15: the check fails on each thing it forbids', () => {
  assert.equal(claim15('x', 'node scripts/guard.mjs').length, 1);
  assert.equal(claim15('x', 'node ./scripts/listen.mjs idle').length, 1);
  assert.equal(claim15('x', '`node <skill base>/scripts/setup.mjs devices`').length, 0);
  assert.equal(claim15('x', '`node <skill base>/scripts/setup.mjs choose <index> <stamp> <profile id>`').length, 0);
  assert.equal(claim15('x', '`node <skill base>/scripts/setup.mjs choose "Desk Mic" my-voice`').length, 1, 'a name in place of the typed index');
  assert.equal(claim15('x', '`node <skill base>/scripts/setup.mjs reset`').length, 1);
  assert.equal(claim15('x', '`node <skill base>/scripts/setup.mjs name`').length, 0);
  assert.equal(claim15('x', '`node <skill base>/scripts/setup.mjs name <8 hex>`').length, 0, 'incantation C40: the new name is in a file the session wrote');
  assert.equal(claim15('x', '`node <skill base>/scripts/setup.mjs name Ember`').length, 1, 'incantation C40: never a heard name in the command');
  assert.equal(claim15('x', '`node <skill base>/scripts/observe.mjs add "the build is green"`').length, 1);
  assert.equal(claim15('x', '`node <skill base>/scripts/listen.mjs say hello`').length, 1);
  assert.equal(claim15('x', '`node <skill base>/scripts/listen.mjs say <8 hex>`').length, 0, 'T18: the line is in a file the session wrote, never in the command');
  assert.equal(claim15('x', '`node <skill base>/scripts/listen.mjs say "Got it"`').length, 1);
  assert.equal(claim15('x', '`node <skill base>/scripts/listen.mjs wait`').length, 1, 'docs/spec/incantation/03-modules.md: the session runs no wait of its own');
  assert.equal(claim15('x', '`node <skill base>/scripts/listen.mjs idle`').length, 0);
  assert.equal(claim15('x', '`node <skill base>/scripts/listen.mjs working`').length, 0);
  assert.equal(claim15('x', '`node <skill base>/scripts/listen.mjs mute-voice`').length, 0);
  assert.equal(claim15('x', '`node <skill base>/scripts/setup.mjs runtime plan`').length, 0);
  assert.equal(claim15('x', '`node <skill base>/scripts/setup.mjs runtime install`').length, 0);
  assert.equal(claim15('x', '`node <skill base>/scripts/setup.mjs runtime verify`').length, 0);
  assert.equal(claim15('x', '`node <skill base>/scripts/setup.mjs runtime plan <engine>`').length, 1);
  assert.equal(claim15('x', '`node <skill base>/scripts/setup.mjs runtime install <engine>`').length, 1);
  assert.equal(claim15('x', '`node <skill base>/scripts/setup.mjs runtime verify <engine>`').length, 1, 'verify takes no engine');
});

test('setup.mjs is run in the Install section, and elsewhere only for the name (incantation C45); Install stops the listener before the plan (incantation C57)', () => {
  const install = section('## Install', '## Start');
  const start = section('## Start', '## Speaking');
  const runs = (body: any) => [...body.matchAll(/`node <skill base>\/scripts\/(setup\.mjs[^`]*)`/g)].map(m => m[1]);
  // The one other is the read of the room's address (incantation C101).
  assert.deepEqual(runs(text.replace(install, '').replace(start, '')), ['setup.mjs phone-link'], 'no other setup.mjs run outside Install and Start');
  assert.deepEqual(runs(start).filter(s => !/^setup\.mjs name( <8 hex>)?$/.test(s)), [], 'Start runs setup.mjs only for the name');
  // The chat runs two commands: the listener's stop and the plan that says whether uv is there.
  assert.deepEqual([...install.matchAll(/`node <skill base>\/scripts\/([^`]+)`/g)].map(m => m[1]), ['listen.mjs stop', 'setup.mjs wizard plan cohere']);
});

test('every script and reference the skill names exists', () => {
  // The change log is history, and may name a retired file.
  for (const [name, body] of prose().filter(([name]) => !name.endsWith('contract.changelog.md'))) {
    for (const m of body.matchAll(/scripts\/([A-Za-z0-9._-]+\.mjs)/g)) assert.equal(existsSync(join(SKILL, 'scripts', m[1])), true, `${name}: scripts/${m[1]}`);
    for (const m of body.matchAll(/references\/([A-Za-z0-9._-]+\.md)/g)) assert.equal(existsSync(join(SKILL, 'references', m[1])), true, `${name}: references/${m[1]}`);
  }
});

test('T18: the Speaking section reads every reply the listener gives to a say', () => {
  const speaking = section('## Speaking', '## Hearing');
  for (const reply of SAY_REPLIES) assert.ok(speaking.includes(`\`${reply}\``), reply);
});

// The listener's own grammar decides: waitLines drops a line it does not send. That it sends each one at its moment
// is in incantation-listen, -listen-live and -dip. SKILL.md's Hearing keeps `interrupted`; the other notices moved to
// tuning.md (GRIM-506), which no test reads as text but for its Backchannels, a pair the owner named in GRIM-429 S6.2a (GRIM-492).
test('T8, T11 and T14: the notices SKILL.md reads are ones the listener sends', () => {
  const hearing = section('## Hearing', '## Requests');
  const inSkill = [...hearing.slice(hearing.indexOf('**Notices,**'), hearing.indexOf('- **Is it for me?**')).matchAll(/^  - ((?:`[^`]+`(?: and | or )?)+):/gm)].flatMap(m => [...m[1].matchAll(/`([^`]+)`/g)].map(([, name]) => name));
  assert.ok(inSkill.includes('interrupted heard "<text>"') && inSkill.includes('interrupted heard nothing'), 'interrupted, with what was heard, stays in SKILL.md (incantation C81)');
  for (const name of [...inSkill, 'stopped']) {
    const line = name.replace(/<\w+>/g, '2');
    assert.equal(waitLines(line), `${line}\n`, name);
    assert.ok(hearing.includes(name), name);
  }
});

// Holds incantation C47.
test('the skill is under 500 lines and its frontmatter holds only the keys the check allows', () => {
  assert.ok(text.split('\n').length < 500);
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text)![1];
  const keys = [...front.matchAll(/^([A-Za-z-]+):/gm)].map(m => m[1]);
  assert.deepEqual(keys, ['name', 'description', 'argument-hint', 'disable-model-invocation']);
  // The frontmatter keeps the model from starting the skill on its own.
  assert.match(front, /^disable-model-invocation: true$/m);
  // Codex doesn't read that key: this file is its switch (GRIM-642).
  assert.equal(readFileSync(join(SKILL, 'agents', 'openai.yaml'), 'utf8').replaceAll('\r\n', '\n'), 'policy:\n  allow_implicit_invocation: false\n');
  // GRIM-172: the hint after the typed name holds the words the description says start it, in order. Then come the mod's own, for the page in a browser (GRIM-176, GRIM-304).
  const words = /typed \/incantation, \/incantation ([^.]+)\./.exec(front)![1].split(/, | or /);
  assert.equal(/^argument-hint: "(.+)"$/m.exec(front)![1], `[${[...words, 'browser', 'browser default', 'browser off', 'browser on', 'browser sign-out'].join(' | ')}]`);
  assert.ok(/description: (.+)/.exec(front)![1].length <= 1024);
});

// docs/spec/incantation/03-modules.md: where an app shows the Incantation page, references/apps.md takes the place of the listener's steps.
test('references/apps.md names every voice tool and every voice_control act the server offers', async () => {
  const apps = readFileSync(join(SKILL, 'references', 'apps.md'), 'utf8');
  const { modelTools } = await import('../brigade/voice/tools.ts');
  const tools = modelTools('antigravity');
  for (const { name } of tools) assert.ok(apps.includes(`\`${name}\``), name);
  for (const act of tools.find(({ name }) => name === 'voice_control')!.inputSchema.properties.act.enum!) assert.ok(apps.includes(`\`${act}\``), act);
});

// docs/spec/incantation/03-modules.md: what differs in Codex. The sentence is the server's, so the reference holds the server's own.
test('references/codex.md holds the owner\'s sentence as the server makes it', async () => {
  const codex = readFileSync(join(SKILL, 'references', 'codex.md'), 'utf8').replace(/\s+/g, ' ');
  const { sentenceOf } = await import('../brigade/voice/tools.ts');
  assert.ok(codex.includes(sentenceOf('<code>')));
});

// Holds incantation C127.
test('GRIM-429 claim 17: BACKCHANNELS and tuning.md\'s Backchannels hold the same words, and "yeah" and "yep" are in neither', () => {
  const tuning = readFileSync(join(SKILL, 'references', 'tuning.md'), 'utf8');
  const part = tuning.slice(tuning.indexOf('## Backchannels'), tuning.indexOf('\n## ', tuning.indexOf('## Backchannels') + 3));
  const listed = part.slice(part.indexOf('never a yes:'), part.indexOf('After a say-back'));
  const words = [...listed.matchAll(/"([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual([...words].sort(), [...BACKCHANNELS].sort());
  for (const yes of ['yeah', 'yep']) assert.equal(BACKCHANNELS.includes(yes), false, yes);
});

// Holds incantation C131.
test('GRIM-510 claim 7: tuning.md\'s progress beat is the listener\'s progressMs, 12 seconds', () => {
  const tuning = readFileSync(join(SKILL, 'references', 'tuning.md'), 'utf8');
  assert.equal(KNOBS.progressMs, 12_000);
  assert.match(tuning, new RegExp(`\\*\\*Progress beat:\\*\\* ${KNOBS.progressMs / 1000} seconds\\.`));
});

// Holds incantation C83.
test('GRIM-510 claim 9: a held line, and a line cut by a turn, become one new merged line with the turn answered first, voiced anew', () => {
  const held = section('- **A held line.**', '- **The latest words first.**').replace(/\s+/g, ' ');
  assert.match(held, /merge: write one new line that answers the turn first and then keeps what still matters of the held line/);
  assert.match(held, /in a new say file, so it is voiced anew; never replay or reuse the held line/);
  const cut = section('`interrupted heard "<text>"`', '- **Is it for me?**').replace(/\s+/g, ' ');
  assert.match(cut, /answer them in one new line: their turn first, then only what still matters/);
});

// Holds incantation C77.
test('GRIM-510 claim 11: speech names work by what it is, and numbers go in chat', () => {
  const rule = section('- **Names, not numbers.**', '## Mute and unmute').replace(/\s+/g, ' ');
  assert.match(rule, /never by its issue, pull request or ticket number or id\. Numbers, ids, paths and versions go in chat\./);
});

test('GRIM-749: the docs name the voices of the voice room as the code has them', () => {
  const names = ROOM_VOICES.map(id => (VOICES as Record<string, string>)[id]);
  const list = (word: string) => `${names.slice(0, -1).join(', ')} ${word} ${names.at(-1)}`;
  const read = (...path: string[]) => readFileSync(join(ROOT, ...path), 'utf8').replace(/\s+/g, ' ');
  assert.ok(read('skills', 'incantation', 'README.md').includes(`**Each chat has a voice of its own:** ${list('or')}`));
  assert.ok(read('docs', 'adr', '0095-the-listener-decides-who-answers-in-a-voice-room.md').includes(`${list('and')}.`));
  assert.ok(read('docs', 'spec', 'incantation', '04-claims.md').includes(`the free one of ${list('and')} that is`));
});
