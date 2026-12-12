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
import { REASONS, SAY_REPLIES } from '../skills/incantation/scripts/listen.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SKILL = join(ROOT, 'skills', 'incantation');
const text = readFileSync(join(SKILL, 'SKILL.md'), 'utf8');

const filesUnder = dir => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath ?? e.path, e.name));

// The skill's prose files: SKILL.md and every markdown file under references/.
const prose = () => [['SKILL.md', text], ...filesUnder(join(SKILL, 'references')).filter(f => f.endsWith('.md')).map(f => [f.slice(SKILL.length + 1), readFileSync(f, 'utf8')])];
const section = (from, to) => text.slice(text.indexOf(from), to ? text.indexOf(to) : undefined);

test('claim 1: incantation is a skill of grimoire, not a second plugin, and neither manifest takes a dependency', () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
  const market = JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'marketplace.json'), 'utf8'));
  assert.equal(market.plugins.find(p => p.name === 'incantation'), undefined, 'incantation is a skill of grimoire, not a second plugin');
  const entry = market.plugins.find(p => p.name === 'grimoire');
  for (const holder of [entry, manifest]) for (const key of ['dependencies', 'requires', 'peerDependencies']) assert.equal(holder[key], undefined, key);
});

// Claim 15: every command the skill runs, and what it may hold. setup.mjs is
// the install's alone (T1), and takes only the person's typed pick.
const ALLOWED = [
  /^guard\.mjs$/,
  /^listen\.mjs (start|stop|idle|working|mute|unmute|mute-voice|unmute-voice|dip-off|dip-on)$/,
  /^listen\.mjs say <8 hex>$/,
  /^observe\.mjs add <8 hex>$/,
  /^observe\.mjs freeze <n>$/,
  /^setup\.mjs (devices|profiles)$/,
  /^setup\.mjs runtime (plan|install|verify)$/,
  /^setup\.mjs wizard plan cohere$/,
  /^setup\.mjs choose <index> <stamp> <profile id>$/,
  /^setup\.mjs name( <8 hex>)?$/,
];
export function claim15(name, body) {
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
  assert.equal(claim15('x', '`node <skill base>/scripts/observe.mjs add <8 hex>`').length, 0);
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
  const runs = body => [...body.matchAll(/`node <skill base>\/scripts\/(setup\.mjs[^`]*)`/g)].map(m => m[1]);
  assert.deepEqual(runs(text.replace(install, '').replace(start, '')), [], 'no setup.mjs run outside Install and Start');
  assert.deepEqual(runs(start).filter(s => !/^setup\.mjs name( <8 hex>)?$/.test(s)), [], 'Start runs setup.mjs only for the name');
  // The chat runs two commands: the listener's stop and the plan that says whether uv is there.
  assert.deepEqual([...install.matchAll(/`node <skill base>\/scripts\/([^`]+)`/g)].map(m => m[1]), ['listen.mjs stop', 'setup.mjs wizard plan cohere']);
});

test('every script and reference the skill names exists', () => {
  for (const [name, body] of prose()) {
    for (const m of body.matchAll(/scripts\/([A-Za-z0-9._-]+\.mjs)/g)) assert.equal(existsSync(join(SKILL, 'scripts', m[1])), true, `${name}: scripts/${m[1]}`);
    for (const m of body.matchAll(/references\/([A-Za-z0-9._-]+\.md)/g)) assert.equal(existsSync(join(SKILL, 'references', m[1])), true, `${name}: references/${m[1]}`);
  }
});

test('T18: the Speaking section reads every reply the listener gives to a say', () => {
  const speaking = section('## Speaking', '## Hearing');
  for (const reply of SAY_REPLIES) assert.ok(speaking.includes(`\`${reply}\``), reply);
});

test('T8, T11 and T14: the notices the listener sends are the ones the skill reads', () => {
  const hearing = section('## Hearing', '## Requests');
  const source = readFileSync(join(SKILL, 'scripts', 'listen.mjs'), 'utf8');
  for (const [line, sent] of [['interrupted'], ['mic-muted'], ['mic-unmuted'], ['quiet <n>', '`quiet '], ['stt-dropped'], ['say-failed'], ['dip-none'], ['dropped <n>', '`dropped '], ['mic-fallback', '`mic-fallback '], ['progress-due']]) {
    assert.ok(source.includes(sent ?? `'${line}'`), `listen.mjs sends ${line}`);
    assert.ok(hearing.includes(line), line);
  }
  assert.ok(REASONS.includes('relay'), 'listen.mjs ends with listener error relay');
  assert.ok(hearing.includes('listener error relay'), 'listener error relay');
});

test('the skill is under 500 lines and its frontmatter holds only the keys the check allows', () => {
  assert.ok(text.split('\n').length < 500);
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text)[1];
  const keys = [...front.matchAll(/^([A-Za-z-]+):/gm)].map(m => m[1]);
  assert.deepEqual(keys, ['name', 'description', 'argument-hint', 'disable-model-invocation']);
  // The frontmatter keeps the model from starting the skill on its own.
  assert.match(front, /^disable-model-invocation: true$/m);
  // GRIM-172: the hint after the typed name holds the words the description says start it, in order. Then come the mod's own, for the page in a browser (GRIM-176, GRIM-304) and its mic (GRIM-269).
  const words = /typed \/incantation, \/incantation ([^.]+)\./.exec(front)[1].split(/, | or /);
  assert.equal(/^argument-hint: "(.+)"$/m.exec(front)[1], `[${[...words, 'browser', 'browser default', 'browser off', 'browser on', 'page-mic on', 'page-mic off'].join(' | ')}]`);
  assert.ok(/description: (.+)/.exec(front)[1].length <= 1024);
});

// Claim 5: no wait before listening is estimated from the text. No timer in a
// shipped script takes its delay from text, words or a length.
export function claim5(name, body) {
  const out = [];
  for (const line of body.split('\n')) {
    if (/setTimeout|setInterval/.test(line) && /\btext\b|\bwords?\b|\.length\b/.test(line)) out.push(`${name}: a timer from text: ${line.trim()}`);
  }
  if (/\bwait(?:s|ing)? (?:about |for |roughly )?\d+(?:\.\d+)? ?(?:ms|s|seconds?)\b/i.test(body)) out.push(`${name}: a fixed wait`);
  return out;
}

test('claim 5: no wait before listening is estimated from the text', () => {
  for (const f of filesUnder(join(SKILL, 'scripts')).filter(f => f.endsWith('.mjs'))) assert.deepEqual(claim5(f.slice(SKILL.length + 1), readFileSync(f, 'utf8')), []);
});

test('claim 5: the check fails on each thing it forbids', () => {
  assert.equal(claim5('x', 'setTimeout(listen, text.split(" ").length * 300);').length, 1);
  assert.equal(claim5('x', 'const t = setTimeout(go, words * 250);').length, 1);
  assert.equal(claim5('x', '// wait about 9 seconds before listening').length, 1);
  assert.equal(claim5('x', 'setTimeout(serve, knobs.quietMs);').length, 0);
});

// docs/spec/incantation/03-modules.md: where an app shows the Incantation page, references/apps.md takes the place of the listener's steps.
test('references/apps.md names every voice tool and every voice_control act the server offers', async () => {
  const apps = readFileSync(join(SKILL, 'references', 'apps.md'), 'utf8');
  const { modelTools } = await import('../brigade/voice/tools.ts');
  const tools = modelTools('antigravity');
  for (const { name } of tools) assert.ok(apps.includes(`\`${name}\``), name);
  for (const act of tools.find(({ name }) => name === 'voice_control').inputSchema.properties.act.enum) assert.ok(apps.includes(`\`${act}\``), act);
});

// docs/spec/incantation/03-modules.md: what differs in Codex. The sentence is the server's, so the reference holds the server's own.
test('references/codex.md holds the owner\'s sentence as the server makes it', async () => {
  const codex = readFileSync(join(SKILL, 'references', 'codex.md'), 'utf8').replace(/\s+/g, ' ');
  const { sentenceOf } = await import('../brigade/voice/tools.ts');
  assert.ok(codex.includes(sentenceOf('<code>')));
});
