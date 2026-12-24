// GRIM-652: a new script is TypeScript, and old-scripts.txt, the list of those that are not, only shrinks. And no import is
// left on a name that a move took away: Node says so only when it loads the file. And nothing that ships loads a file of tests/.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { posix, join } from 'node:path';
import { test } from 'node:test';
import { HANG_MS } from '../brigade/service/wait.mts';
import { specifiersOn } from '../scripts/lib/dependencies.mts';
import { isShipped } from '../scripts/lib/shipped.mts';
import { root } from './helpers.mts';

const LIST = 'tests/old-scripts.txt';
const read = (path: string): string => readFileSync(join(root, path), 'utf8');
const tracked = (): string[] => execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', timeout: HANG_MS }).split('\0').filter(Boolean);

/** Where git's tracked files and the list differ, each with what to do about it. */
function problems(files: string[], listed: string[]): string[] {
  const old = files.filter(path => /\.[cm]?js$/i.test(path));
  return [
    ...old.filter(path => !listed.includes(path)).map(path => `${path} is a new script in the old format.\nNEXT: name it .mts and write its types. A script under skills/ stays .mjs and a page's script stays .js: add such a one to ${LIST}, and give the reason in the pull request.`),
    ...listed.filter(path => !old.includes(path)).map(path => `${path} is on the list and gone.\nNEXT: take its line off ${LIST}.`),
  ];
}

/** Imports in text that a test plants, which lead to no file of ours. */
const PLANTED = ['brigade/service/code-typescript.test: ./typescript.js', 'tests/brigade-view-model.test: ./x.mjs'];

/** A script that a URL beside the file names. */
const BESIDE = /new URL\((['"`])(\.[^'"`$]*)\1, import\.meta\.url\)/g;

/** The relative imports of a script, each on one line and with a script's ending, that lead to no file. */
const lost = (path: string, text: string, isThere: (target: string) => boolean): string[] =>
  text.split('\n').flatMap((line, n) =>
    [...specifiersOn(line), ...[...line.matchAll(BESIDE)].map(m => m[2] ?? '')]
      .filter((to: string) => /^\.\.?\/.*\.[cm]?[jt]sx?$/.test(to) && !isThere(posix.join(posix.dirname(path), to)))
      .filter((to: string) => !PLANTED.includes(`${path.replace(/\.\w+$/, '')}: ${to}`))
      .map((to: string) => `${path}:${n + 1} imports ${to}`),
  );

test('every script in the old format is on the list, and every script on the list is there', () => {
  const listed = read(LIST).split(/\r?\n/).filter(line => line && !line.startsWith('#'));
  assert.deepEqual(problems(tracked(), listed), []);
});

test('bad case: a new .mjs, .cjs or .js and a listed script that is gone are each named with a next step', () => {
  const found = problems(['tests/new.mjs', 'scripts/new.cjs', 'brigade/new.js', 'tests/new.mts', 'brigade/new.ts', 'scripts/kept.mjs'], ['scripts/kept.mjs', 'lint/gone.mjs']);
  assert.deepEqual(found.map(one => one.split(' ')[0]), ['tests/new.mjs', 'scripts/new.cjs', 'brigade/new.js', 'lint/gone.mjs']);
  for (const one of found) assert.match(one, /\nNEXT: \S/);
});

/** The quoted relative paths of a file that lead into tests/, which the plugin validator does not read. */
const intoTests = (path: string, text: string): string[] =>
  text.split('\n').flatMap((line, n) =>
    [...line.matchAll(/(['"`])(\.\.?\/[^'"`]*)\1/g)]
      .map(m => posix.join(posix.dirname(path), m[2] ?? ''))
      .filter(to => /^tests(\/|$)/i.test(to))
      .map(to => `${path}:${n + 1} names ${to}`),
  );

test('nothing that ships names a file of tests/', () => {
  const shipped = tracked().filter(path => (isShipped(path) || /^\.[a-z]+-plugin\//.test(path)) && /\.([cm]?[jt]sx?|json|html|py)$/.test(path) && existsSync(join(root, path)));
  assert.ok(shipped.includes('brigade/register.tsx') && shipped.includes('hooks/hooks.json') && shipped.some(path => path.startsWith('skills/')));
  assert.deepEqual(shipped.flatMap(path => intoTests(path, read(path))), [], 'NEXT: move what it loads out of tests/, into the folder that ships');
});

test('bad case: a shipped script and a hooks file that name a file of tests/ are each named', () => {
  assert.deepEqual(intoTests('skills/one/scripts/a.mjs', "import { b } from '../../../tests/b.mjs';\nimport './tests/c.mjs';"), ['skills/one/scripts/a.mjs:1 names tests/b.mjs']);
  assert.deepEqual(intoTests('hooks/hooks.json', '{ "modules": ["../tests/m.mts"] }'), ['hooks/hooks.json:1 names tests/m.mts']);
});

test('every relative import in a script leads to a file', () => {
  const scripts = tracked().filter(path => /\.[cm]?[jt]sx?$/.test(path) && existsSync(join(root, path)));
  const found = scripts.flatMap(path => lost(path, read(path), target => existsSync(join(root, target))));
  assert.deepEqual(found, [], 'NEXT: give each import the name its file has now');
});

test('bad case: an import left on an old name is named, static or dynamic', () => {
  // Put together, so that this file's own text plants no import.
  const text = ["import { a } from './a.mjs';", "import { b } from './b.mjs';", `const c = await ${'import'}('../lib/c.mjs');`, "import { d } from './d.mts';", "import { e } from './e.ts';", "import './f.mjs';", `new ${'URL'}('./g.mjs', import.meta.url);`].join('\n');
  assert.deepEqual(lost('tests/x.mts', text, target => target === 'tests/a.mjs'), ['tests/x.mts:2 imports ./b.mjs', 'tests/x.mts:3 imports ../lib/c.mjs', 'tests/x.mts:4 imports ./d.mts', 'tests/x.mts:5 imports ./e.ts', 'tests/x.mts:6 imports ./f.mjs', 'tests/x.mts:7 imports ./g.mjs']);
});
