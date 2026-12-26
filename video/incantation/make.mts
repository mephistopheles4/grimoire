#!/usr/bin/env node
// Gets the film ready to render.
//
//   node make.mts voices   fetch any extra Phonon voice lines.json uses (pinned and checked), have OpenRouter speak
//                          the roles in its "cloud" block (needs OPENROUTER_API_KEY for lines not cached yet), then
//                          speak the rest with Phonon on this machine, and write every line into assets/voice/
//   node make.mts times    write each line's time into index.html, from the lines' real lengths and lines.json's gaps
//   node make.mts page <tools folder> <QR folder>
//                          have the real voice page (page.html) drawn in each state the film shows, into assets/page/
//
// The model and Everly come from Incantation's own runtime, which `/incantation install` puts in
// ~/.grimoire/incantation/runtime. Nothing made here is committed: .gitignore holds assets/voice/,
// assets/page/, .cache/ and out/.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** How OpenRouter speaks one speaker's lines. */
type Role = { voice: string; instructions: string };
/** `gap` is the quiet before the line in seconds, `scene` stands on the first line of each scene, and `seed` picks another take of a Phonon line. */
type Line = { id: string; who: string; text: string; gap: number; scene?: number; seed?: number };
/** lines.json, as far as it is read here. */
type Script = { voices: Record<string, string>; cloud?: { model: string; roles: Record<string, Role> }; tail: number; lines: Line[] };
/** One spoken line, as the log of what it cost keeps it. */
type Generation = { id: string; generation: string | null; characters: number };

const here = fileURLToPath(new URL('.', import.meta.url));
const runtime = join(homedir(), '.grimoire', 'incantation', 'runtime');
const python = join(runtime, 'py', ...(process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']));

// Phonon voices beside Everly, pinned to the revision of the voice catalog that Incantation's runtime pins.
// Fetched only when lines.json names one: Preston is Chef and Pippa is Pippa, the voices Incantation gives them.
const CATALOG = 'https://huggingface.co/gradium/phonon-voices/resolve/da6c9ec0d47be8df5c87c730a3aa97187f3229c3/';
const EXTRA: Record<string, [file: string, size: number, hash: string]> = {
  Preston: ['voices/qIxlZ7Ei8KvWlyQH.safetensors', 256136, '6e04b84d3ae8751b22bca0a4f63936f9cb648f4f2182b2d0788071ea1c0b68a1'],
  Pippa: ['voices/uem82D50GRv2Dwma.safetensors', 256136, 'd41a8f01d6e33450f1ce062d332914da10beee99e585dab531750706f187c48a'],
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
  ['devicePixelRatio', 'clock.ratio'],
];

const brigade = join(here, '..', '..', 'brigade');
const assets = join(here, 'assets', 'page');

function creature() {
  let src = readFileSync(join(brigade, 'voice', 'creature.js'), 'utf8');
  for (const [from, to] of SWAPS) {
    if (!src.includes(from)) throw new Error(`creature.js no longer has ${from}: look at make.mts's SWAPS`);
    src = src.replaceAll(from, to);
  }
  const head = '// A copy of brigade/voice/creature.js that make.mts wrote. Its clock and its frames come from the film.\n';
  writeFileSync(join(assets, 'creature.js'), `${head}const createCreatureOn = (clock, nextFrame, dropFrame) => {\n${src}\nreturn createCreature;\n};\n`);
}

/** One state of the page, as page.html drew it. */
type Drawn = { word: string; touch: boolean; html: string; popScroll: number; home: { x: number; y: number; w: number; h: number }; addTop: number };

/** Has page.html draw the real page in each state the film shows, and keeps what it drew. */
async function page([tools, qr]: string[]) {
  const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(path => path && existsSync(path));
  if (!tools || !qr || !chrome) throw new Error(`${chrome ? 'The two folders were not given' : 'Chrome was not found'}.\nNEXT: ${chrome ? 'run node make.mts page <tools folder> <QR folder>, as README.md says' : 'set CHROME_PATH to the Chrome program and run this again'}.`);
  const { appsScript, popoverScript, qrPackage, readPart, sharedStyle } = await import('../../brigade/panel/assemble.ts');
  const voice = (name: string) => readPart(join(brigade, 'voice'), name);
  mkdirSync(assets, { recursive: true });
  creature();
  const css = sharedStyle() + ['page.css', 'pop.css', 'wisp-settings.css', 'multiplayer.css', 'phone.css'].map(voice).join('\n');
  writeFileSync(join(assets, 'ui.css'), css);
  writeFileSync(join(assets, 'ui.js'), [appsScript(), popoverScript(), readPart(join(brigade, 'panel'), 'draw.js'), qrPackage(qr), ...['qr.js', 'multiplayer.js', 'chat-list.js', 'wisp-settings.js', 'page.js'].map(voice)].join('\n'));

  // Only this folder is served, only to this computer, and only while the page is drawn.
  const types: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
  const server = createServer((request, response) => {
    const file = resolve(here, `.${new URL(request.url ?? '/', 'http://localhost').pathname}`);
    if (!file.startsWith(resolve(here) + sep) || !existsSync(file) || !types[extname(file)]) return void response.writeHead(404).end();
    response.writeHead(200, { 'content-type': types[extname(file)] }).end(readFileSync(file));
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  const url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/page.html`;
  const browser = await createRequire(join(resolve(tools), 'package.json'))('puppeteer-core').launch({ executablePath: chrome, headless: true });
  try {
    const first = await browser.newPage();
    await first.goto(url);
    const names: Record<string, { w: number; h: number; word: string }> = await first.evaluate('STATES');
    const states: Record<string, Drawn> = {};
    // One after the other: a tab that is not in front opens no popup.
    first.on('pageerror', (error: Error) => console.error(`page.html: ${error.message}`));
    for (const [name, { w, h, word }] of Object.entries(names)) {
      await first.setViewport({ width: w, height: h });
      await first.goto(`${url}?state=${name}`);
      await first.waitForFunction('window.isDrawn', { timeout: 8000, polling: 50 }).catch(() => { throw new Error(`page.html did not draw ${name}`); });
      states[name] = await first.evaluate(`(() => {
        const word = ${JSON.stringify(word)};
        document.querySelectorAll('input').forEach(input => input.setAttribute('value', input.value));
        const pop = document.getElementById('multiplayer'), main = document.querySelector('.join, #page'), home = document.querySelector('.home')?.getBoundingClientRect();
        const isOpen = pop?.matches(':popover-open'), popScroll = pop?.scrollTop ?? 0;
        const add = document.querySelector('[aria-label^="Add order-form"]')?.getBoundingClientRect();
        if (isOpen) pop.removeAttribute('popover');
        return { word, touch: document.body.classList.contains('touch'), html: main.outerHTML + (isOpen ? pop.outerHTML : ''), popScroll, home: home ? { x: home.x, y: home.y, w: home.width, h: home.height } : { x: 0, y: 0, w: 0, h: 0 }, addTop: add ? add.y + add.height / 2 : 0 };
      })()`);
    }
    // The frames of the film lie over the creature, so their own ground is left out.
    const clear = ':root { color-scheme: dark; } html, body { background: transparent !important; overflow: hidden; } ::-webkit-scrollbar { display: none; } .lines, .pop { scrollbar-width: none !important; }';
    writeFileSync(join(assets, 'pages.js'), `// Written by make.mts page: the real voice page in each state the film shows.\nwindow.PAGES = ${JSON.stringify({ css: `${css}\n${clear}`, addTop: states['sofa.list']?.addTop, states }).replaceAll('</', '<\\/')};\n`);
    console.log(`drew ${Object.keys(states).length} states of the page`);
  } finally {
    await browser.close();
    server.close();
  }
}

/** Writes the lines' times into index.html: each starts its `gap` after the one before has ended. */
function times() {
  const { lines, tail } = script();
  const voice = readFileSync(join(here, 'assets', 'voice', 'voice.js'), 'utf8');
  const spoken: Record<string, { seconds: number }> = JSON.parse(voice.slice(voice.indexOf('{'), voice.lastIndexOf('}') + 1)).lines;
  let now = 0;
  let scene = 0;
  const tags = lines.map(({ id, who, text, gap, scene: opens }) => {
    scene = opens ?? scene;
    const start = now + gap;
    const long = spoken[id]!.seconds;
    now = start + long;
    return `<audio id="${id}" class="clip" src="assets/voice/${id}.wav" data-start="${start.toFixed(2)}" data-duration="${long.toFixed(2)}" data-volume="1" data-track-index="1" data-scene="${scene}" data-gap="${gap}" data-who="${who}" data-text="${text}"></audio>`;
  });
  const total = (now + tail).toFixed(1);
  const file = join(here, 'index.html');
  const put = (html: string, name: string, inside: string) => html.replace(new RegExp(`(<!-- ${name}: begin -->\\n)[^]*?(<!-- ${name}: end -->)`), (_, begin, end) => `${begin}${inside}\n${end}`);
  let html = readFileSync(file, 'utf8');
  html = put(html, 'times', `<div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="1920" data-height="1080">`);
  html = put(html, 'lines', tags.join('\n'));
  writeFileSync(file, html);
  console.log(`the film is ${total} s long`);
}

const [step = '', ...folders] = process.argv.slice(2);
if (step === 'voices') await voices();
else if (step === 'times') times();
else if (step === 'page') await page(folders);
else {
  console.error('No step was named.\nNEXT: run node make.mts voices, node make.mts times or node make.mts page <tools folder> <QR folder>.');
  process.exit(2);
}
