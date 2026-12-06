#!/usr/bin/env node
// Gets the film ready to render. Node built-ins only.
//
//   node make.mjs voices   fetch the two extra voices, Preston and Micah (pinned and checked), then speak every line of
//                          lines.json with Phonon on this machine, into assets/voice/
//   node make.mjs page     copy the page's creature (brigade/voice/creature.js) into assets/page/
//   node make.mjs          both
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

const here = fileURLToPath(new URL('.', import.meta.url));
const runtime = join(homedir(), '.grimoire', 'incantation', 'runtime');
const python = join(runtime, 'py', ...(process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']));

// The voices beside Everly, from the same revision of the voice catalog that Incantation's runtime pins.
const CATALOG = 'https://huggingface.co/gradium/phonon-voices/resolve/da6c9ec0d47be8df5c87c730a3aa97187f3229c3/';
const EXTRA = {
  Preston: ['voices/qIxlZ7Ei8KvWlyQH.safetensors', 256136, '6e04b84d3ae8751b22bca0a4f63936f9cb648f4f2182b2d0788071ea1c0b68a1'],
  Micah: ['voices/40QrMVgAxFiUnP9f.safetensors', 256136, '0de1098d1051686a138d068e83ff09deb5053328bc74ec9541a1fdb90bfc24da'],
};

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function fetchVoices(dir) {
  mkdirSync(dir, { recursive: true });
  for (const [name, [file, size, hash]] of Object.entries(EXTRA)) {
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

async function voices() {
  if (!existsSync(python)) throw new Error('Incantation\'s runtime is missing. Run /incantation install first.');
  const voiceDir = join(here, '.cache', 'voices');
  await fetchVoices(voiceDir);
  const out = join(here, 'assets', 'voice');
  mkdirSync(out, { recursive: true });
  const env = { ...process.env, HF_HOME: join(runtime, 'hf'), HF_HUB_OFFLINE: '1', PYTHONUTF8: '1' };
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
    if (!src.includes(from)) throw new Error(`creature.js no longer has ${from}: look at make.mjs's SWAPS`);
    src = src.replaceAll(from, to);
  }
  const head = '// A copy of brigade/voice/creature.js that make.mjs wrote. Its clock and its frames come from the film.\n';
  writeFileSync(join(out, 'creature.js'), `${head}const createCreatureOn = (clock, nextFrame, dropFrame) => {\n${src}\nreturn createCreature;\n};\n`);
  console.log('copied the creature');
}

const step = process.argv[2] ?? 'all';
if (!['voices', 'page', 'all'].includes(step)) {
  console.error('usage: node make.mjs [voices|page]');
  process.exit(2);
}
if (step !== 'voices') page();
if (step !== 'page') await voices();
