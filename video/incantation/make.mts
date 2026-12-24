#!/usr/bin/env node
// Gets the film ready to render.
//
//   node make.mts voices   fetch any extra Phonon voice lines.json uses (pinned and checked), have OpenRouter speak
//                          the roles in its "cloud" block (needs OPENROUTER_API_KEY for lines not cached yet), then
//                          speak the rest with Phonon on this machine, and write every line into assets/voice/
//   node make.mts page     copy the page's creature (brigade/voice/creature.js) into assets/page/
//   node make.mts          both
//
// The model and Everly come from Incantation's own runtime, which `/incantation install` puts in
// ~/.grimoire/incantation/runtime. Nothing made here is committed: .gitignore holds assets/voice/,
// assets/page/, .cache/ and out/.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** How OpenRouter speaks one speaker's lines. */
type Role = { voice: string; instructions: string };
type Line = { id: string; who: string; text: string };
/** lines.json, as far as it is read here. */
type Script = { voices: Record<string, string>; cloud?: { model: string; roles: Record<string, Role> }; lines: Line[] };
/** One spoken line, as the log of what it cost keeps it. */
type Generation = { id: string; generation: string | null; characters: number };

const here = fileURLToPath(new URL('.', import.meta.url));
const runtime = join(homedir(), '.grimoire', 'incantation', 'runtime');
const python = join(runtime, 'py', ...(process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']));

// Phonon voices beside Everly, pinned to the revision of the voice catalog that Incantation's runtime pins.
// Fetched only when lines.json names one: Preston and Micah spoke the narrator and you in cut 2.
const CATALOG = 'https://huggingface.co/gradium/phonon-voices/resolve/da6c9ec0d47be8df5c87c730a3aa97187f3229c3/';
const EXTRA: Record<string, [file: string, size: number, hash: string]> = {
  Preston: ['voices/qIxlZ7Ei8KvWlyQH.safetensors', 256136, '6e04b84d3ae8751b22bca0a4f63936f9cb648f4f2182b2d0788071ea1c0b68a1'],
  Micah: ['voices/40QrMVgAxFiUnP9f.safetensors', 256136, '0de1098d1051686a138d068e83ff09deb5053328bc74ec9541a1fdb90bfc24da'],
};

const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

async function fetchVoices(dir: string) {
  mkdirSync(dir, { recursive: true });
  const used = new Set(Object.values(script().voices));
  for (const [name, [file, size, hash]] of Object.entries(EXTRA)) {
    if (!used.has(name)) continue;
    const dest = join(dir, `${name}.safetensors`);
    if (existsSync(dest) && sha256(readFileSync(dest)) === hash) continue;
    const res = await fetch(CATALOG + file, { redirect: 'follow' });
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length !== size || sha256(bytes) !== hash) throw new Error(`${name}: the file is not the pinned one`);
    writeFileSync(dest, bytes);
    console.log(`fetched ${name}`);
  }
}

// The roles that lines.json's "cloud" block gives to OpenRouter. Each line goes once, its WAV is kept
// in .cache/cloud under a hash of what was asked, and voices.py reads it from there. Only this step
// needs OPENROUTER_API_KEY, and only for a line not yet in the cache. Tests and CI never run it.
const script = (): Script => JSON.parse(readFileSync(join(here, 'lines.json'), 'utf8'));
const cloudKey = (model: string, role: Role, text: string) => sha256(JSON.stringify([model, role.voice, role.instructions, text])).slice(0, 24);

async function cloud() {
  const { cloud: plan, lines } = script();
  if (!plan) return;
  const dir = join(here, '.cache', 'cloud');
  mkdirSync(dir, { recursive: true });
  const all = lines
    .filter(line => plan.roles[line.who])
    .map(line => ({ line, file: join(dir, `${cloudKey(plan.model, plan.roles[line.who], line.text)}.wav`) }));
  // voices.py reads this map, line id to WAV, so it never has to know how a file is named.
  writeFileSync(join(dir, 'index.json'), JSON.stringify(Object.fromEntries(all.map(({ line, file }) => [line.id, file]))));
  const todo = all.filter(({ file }) => !existsSync(file));
  if (!todo.length) return;
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error(`${todo.length} line(s) need OpenRouter, and OPENROUTER_API_KEY is not set`);
  const auth = { Authorization: `Bearer ${key}` };
  const log = join(dir, 'generations.json');
  const generations: Generation[] = existsSync(log) ? JSON.parse(readFileSync(log, 'utf8')) : [];
  for (const { line, file } of todo) {
    const role = plan.roles[line.who];
    const res = await fetch('https://openrouter.ai/api/v1/audio/speech', {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: plan.model, input: line.text, voice: role.voice, instructions: role.instructions, response_format: 'wav' }),
    });
    if (!res.ok) throw new Error(`${line.id}: OpenRouter answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    generations.push({ id: line.id, generation: res.headers.get('x-generation-id'), characters: line.text.length });
    console.log(`spoke ${line.id} with ${role.voice}`);
  }
  writeFileSync(log, JSON.stringify(generations, null, 2));
  // The cost, line by line. The key's running total lags behind, so each generation is asked for
  // its own cost, which takes a few seconds to be known.
  await new Promise(done => setTimeout(done, 10000));
  let total = 0;
  let known = 0;
  for (const g of generations.slice(-todo.length)) {
    if (!g.generation) continue;
    const res = await fetch(`https://openrouter.ai/api/v1/generation?id=${encodeURIComponent(g.generation)}`, { headers: auth });
    const cost = res.ok ? (await res.json())?.data?.total_cost : undefined;
    if (typeof cost === 'number') { total += cost; known++; }
  }
  console.log(`OpenRouter cost of this run: $${total.toFixed(4)} (${known} of ${todo.length} lines priced)`);
}

async function voices() {
  if (!existsSync(python)) throw new Error('Incantation\'s runtime is missing. Run /incantation install first.');
  const voiceDir = join(here, '.cache', 'voices');
  await fetchVoices(voiceDir);
  await cloud();
  const out = join(here, 'assets', 'voice');
  mkdirSync(out, { recursive: true });
  const env: NodeJS.ProcessEnv = { ...process.env, HF_HOME: join(runtime, 'hf'), HF_HUB_OFFLINE: '1', PYTHONUTF8: '1' };
  delete env.OPENROUTER_API_KEY;
  const run = spawnSync(python, ['-I', join(here, 'voices.py'), join(here, 'lines.json'), out, voiceDir], { stdio: 'inherit', env });
  if (run.status !== 0) throw new Error('Phonon did not finish');
}

// The creature keeps its own clock and asks the browser for frames. A film is drawn one seek at a
// time, so the copy takes both from the film instead: createCreatureOn(clock, nextFrame, dropFrame).
const SWAPS = [
  ['performance.now()', 'clock.now()'],
  ['cancelAnimationFrame(', 'dropFrame('],
  ['requestAnimationFrame(', 'nextFrame('],
];

function page() {
  const out = join(here, 'assets', 'page');
  mkdirSync(out, { recursive: true });
  let src = readFileSync(join(here, '..', '..', 'brigade', 'voice', 'creature.js'), 'utf8');
  for (const [from, to] of SWAPS) {
    if (!src.includes(from)) throw new Error(`creature.js no longer has ${from}: look at make.mts's SWAPS`);
    src = src.replaceAll(from, to);
  }
  const head = '// A copy of brigade/voice/creature.js that make.mts wrote. Its clock and its frames come from the film.\n';
  writeFileSync(join(out, 'creature.js'), `${head}const createCreatureOn = (clock, nextFrame, dropFrame) => {\n${src}\nreturn createCreature;\n};\n`);
  console.log('copied the creature');
}

const step = process.argv[2] ?? 'all';
if (!['voices', 'page', 'all'].includes(step)) {
  console.error('usage: node make.mts [voices|page]');
  process.exit(2);
}
if (step !== 'voices') page();
if (step !== 'page') await voices();
