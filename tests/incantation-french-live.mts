// The French part, for real, on the machine it runs on: check.yml runs this on Linux, macOS and Windows after
// `runtime install cohere`. It adds French through setup.mjs, holds the plan's size to what is on disk, speaks and hears
// the number lines back, then removes French and checks that the English runtime is whole.
//
//   node tests/incantation-french-live.mts
//
// It downloads about 500 MB into ~/.grimoire/incantation/runtime/french, so it runs in CI alone: it refuses elsewhere.

import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { FRENCH_VOICES } from '../skills/incantation/scripts/french-voices.mjs';
import { makeEngine } from '../skills/incantation/scripts/engines/sherpa.mjs';
import { frenchDir, frenchPython } from '../skills/incantation/scripts/runtime/french.mjs';
import { pythonExe, runtimeDir } from '../skills/incantation/scripts/runtime/install.mjs';

const home = homedir();
const root = join(import.meta.dirname, '..');
const engines = join(root, 'skills', 'incantation', 'scripts', 'engines');

function run(file: string, args: string[]) {
  const r = spawnSync(file, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], timeout: 900_000 });
  process.stdout.write(r.stdout ?? '');
  if (r.status !== 0) throw new Error(`${args.slice(0, 4).join(' ')} ended with ${r.status}`);
  return r.stdout;
}
const setup = (...args: string[]) => run(process.execPath, [join('skills', 'incantation', 'scripts', 'setup.mjs'), 'runtime', ...args]);
const bytesIn = (folder: string): number =>
  readdirSync(folder, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? bytesIn(join(folder, e.name)) : lstatSync(join(folder, e.name)).size), 0);

if (!process.env.CI) {
  console.error('REFUSED: this downloads and deletes the French voice of the person who runs it.\nNEXT: Run check.yml by hand on your branch.');
  process.exit(1);
}
const said = Number(/on disk about (\d+) MB/.exec(setup('plan', 'french'))?.[1]);
const began = Date.now();
// In this order: the cost and the hosts, then the download, then the result.
if (!/^total download [^]*^hosts [^]*^fetched french [^]*^french ok$/m.test(setup('add', 'french'))) throw new Error('add did not show its cost, fetch and end `french ok`, in that order');
const got = Math.round(bytesIn(frenchDir(home)) / 1e6);
console.log(`added in ${Math.round((Date.now() - began) / 1000)} s, ${got} MB on disk, the plan said ${said} MB`);
const python = frenchPython(home);
run(python, ['-I', 'tests/incantation-french-words.py', join(engines, 'french-worker.py')]);
run(python, ['-I', 'tests/incantation-french-live.py', engines, runtimeDir(home), pythonExe(home), FRENCH_VOICES[0].id]);
// As a conversation has it: the listener's own engine starts the worker, tells the languages apart and gets the sound.
const engine = makeEngine({ profile: 'everly', hearing: 'cohere' } as object);
const french = engine.french();
if (!french?.isWhole || !(await french.load())) throw new Error('the engine does not load French');
const heard = [await french.which('Les tests sont finis et tout est au vert.'), await french.which('The tests are done and the build is green.')];
if (heard.join() !== 'fr,en') throw new Error(`the engine takes the two languages for ${heard}`);
if (((await french.say('Les tests sont finis.'))?.length ?? 0) < 24_000) throw new Error('the engine gives no sound for a French line');
engine.close();
if (!/^french ok$/m.test(setup('verify'))) throw new Error('verify does not name French');
setup('remove', 'french');
if (['french', 'french.next', 'french.old'].some(name => existsSync(join(runtimeDir(home), name)))) throw new Error('a French folder is left');
if (/french/.test(setup('verify'))) throw new Error('verify still names French');
// Not true for a plan with no size either, as when French was there before the add.
if (!(Math.abs(got - said) <= said * 0.1)) throw new Error(`french-pins.mjs says ${said} MB on disk, and it is ${got} MB`);
