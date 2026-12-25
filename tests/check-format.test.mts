// Tests of scripts/check.mjs: dependencies. The fixture they share, and why every case copies the tree,
// is in check-fixture.mts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tree, modFile, importLine, calls } from './check-fixture.mts';
import { dependencyProblems } from '../scripts/lib/dependencies.mts';
import { textShapeProblems } from '../scripts/lib/text-shapes.mts';
import { skillFileProblems } from '../scripts/lib/skill-files.mts';
import { fixedPathProblems } from '../scripts/lib/fixed-paths.mts';

// The rules that the cases here break, called on the copy with no start of the script.
const { passes, fails } = calls(dependencyProblems, textShapeProblems, skillFileProblems, fixedPathProblems);

test('the single-pass tag strip cannot come back', () => {
  // CodeQL raised this shape twice on the first scan. The guard holds the
  // shape, not the hole, and this test holds the guard.
  const dir = tree();
  const p = join(dir, 'skills', 'eagle-eye', 'render.mjs');
  // Assembled from two pieces on purpose. Written whole, this line would match
  // the guard in this file as well, and the suite would fail its own check.
  const singlePass = '\nconst naive = s => s.replace(/<[^' + '>]+>/g, "");\n';
  writeFileSync(p, readFileSync(p, 'utf8') + singlePass);
  fails(dir, /strips tags in one pass/);
});

test('the single-pass tag strip cannot come back in the mod, which draws untrusted text', () => {
  // The guard read .mjs, .js and .html. The mod is TypeScript and shows text
  // other sessions wrote, so its suffixes are read as well.
  const dir = tree();
  const singlePass = 'const naive = s => s.replace(/<[^' + '>]+>/g, "");\n';
  modFile(dir, 'brigade/hooks/card.tsx', singlePass);
  fails(dir, /brigade\/hooks\/card\.tsx:1 strips tags in one pass/);
});

// ---- locked dependencies only ----
// Rule 6 once held "zero dependencies". The owner lifted that (GRIM-519, the
// lead's decisions 144 and 145): a package comes in only as a package.json with
// its package-lock.json beside it, nothing that runs at install, and none at a
// plugin root, which the engine installs into every session.

test('a dependency manifest anywhere in the tree fails', () => {
  const dir = tree();
  writeFileSync(join(dir, 'package.json'), '{"name":"grimoire","private":true,"dependencies":{}}\n');
  fails(dir, /package\.json: root package\.json/);
});

// Issue 362, moved by issue 520: athanor reads its configuration from a root
// athanor.json. Rule 6 holds that file's image build folder, and refuses a root
// package.json as any other manifest, so no exemption opens a route for a package.
const athanorOnly = { dockerfile: 'tests/container/Dockerfile', context: 'tests/container', commands: { check: 'node scripts/check.mjs' } };

test('each name of a manifest or a lockfile fails', () => {
  const names = ['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'bun.lock', 'bun.lockb'];
  const dir = tree();
  for (const name of names) modFile(dir, `docs/${name}`, '\n');
  const r = fails(dir, /a dependency manifest or lockfile/);
  for (const name of names) assert.ok(r.includes(`- docs/${name}: a dependency manifest or lockfile`), name);
});

test('a root athanor.json that keeps the image build to tests/container passes', () => {
  const dir = tree();
  writeFileSync(join(dir, 'athanor.json'), JSON.stringify(athanorOnly));
  modFile(dir, 'tests/container/Dockerfile', 'FROM node:24\n');
  passes(dir);
});

test('a scripts-only root package.json passes', () => {
  const dir = tree();
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: 'grimoire', private: true, scripts: { check: 'node scripts/check.mjs', test: 'node scripts/check.mjs' } }),
  );
  passes(dir);
});

test('a root package.json that is not scripts-only fails, printed safely', () => {
  const bodies = [
    JSON.stringify({ athanor: athanorOnly }),
    '{}\n',
    '[]\n',
    'not json at all\n',
    '/home/zq-acct/oops\n',
    JSON.stringify({ name: 'grimoire', private: false, scripts: {} }),
    JSON.stringify({ name: 'grimoire', private: true, dependencies: { x: '1.0.0' } }),
    JSON.stringify({ name: 'grimoire', private: true, devDependencies: { x: '1.0.0' } }),
    JSON.stringify({ name: 'grimoire', private: true, scripts: { postinstall: 'echo hi' } }),
    JSON.stringify({ name: 'grimoire', private: true, scripts: { check: 123 } }),
    JSON.stringify({ name: 'grimoire', private: true, 'a\u001bb': {}, '/home/zq-acct/x': {} }),
  ];
  const dir = tree();
  for (const body of bodies) {
    writeFileSync(join(dir, 'package.json'), body);
    const r = fails(dir, /package\.json: root package\.json/);
    assert.doesNotMatch(r, /zq-acct/, `body ${JSON.stringify(body)}`);
    assert.equal(r.includes(String.fromCodePoint(0x1b)), false);
  }
});

test('a root athanor.json that is not an object, or does not parse, fails without quoting the file', () => {
  const bodies = ['[]\n', '"x"\n', 'null\n', '1\n', 'not json at all\n', '/home/zq-acct/oops\n',
    // A home path early, then a long stretch, then the error: Node's message
    // quotes only a window around the error, which holds the name and no home
    // root for a mask to find.
    `{"p":"/home/zq-acct/x","pad":"${'a'.repeat(400)}" zq-acct}\n`];
  const dir = tree();
  for (const body of bodies) {
    writeFileSync(join(dir, 'athanor.json'), body);
    const r = fails(dir, /athanor\.json: athanor's configuration (is not a JSON object|does not parse as JSON)/);
    // A parse error can quote the file, and the file is not this check's text.
    assert.doesNotMatch(r, /zq-acct/, `body ${JSON.stringify(body)}`);
  }
});

test('an athanor.json that widens the image build folder fails, because the build has network access', () => {
  // The build receives the tracked files under the folder "context" names,
  // uncommitted edits included, and a branch sets the key. "inputs" adds files
  // from outside it. A key left out is refused too: athanor takes a missing
  // "context" from wherever a linked Dockerfile really is.
  const { context, dockerfile, ...rest } = athanorOnly;
  const widenings = [
    ['context', { ...rest, dockerfile, context: '.' }],
    ['context', { ...rest, dockerfile, context: '' }],
    ['context', { ...rest, dockerfile, context: 'tests/container/..' }],
    ['dockerfile', { ...rest, context, dockerfile: 'Dockerfile' }],
    ['context', { ...rest, dockerfile }],
    ['dockerfile', { ...rest, context }],
    ['inputs', { ...rest, dockerfile, context, inputs: ['.env'] }],
    ['inputs', { ...rest, dockerfile, context, inputs: [] }],
  ];
  const dir = tree();
  for (const [key, athanor] of widenings) {
    writeFileSync(join(dir, 'athanor.json'), JSON.stringify(athanor));
    const r = fails(dir, /athanor\.json: athanor's configuration does not keep the image build/);
    assert.match(r, new RegExp(`keep the image build[^)]*"${key}"`), JSON.stringify(athanor));
  }
});

test('a symbolic link at the build folder, or a Dockerfile that is one, fails, because athanor follows links', t => {
  // The pinned strings still read right while the build goes wherever the link
  // points: at the repository root, with every tracked file in it.
  const dir = tree();
  writeFileSync(join(dir, 'athanor.json'), JSON.stringify(athanorOnly));
  writeFileSync(join(dir, 'Dockerfile'), 'FROM node:24\n');
  try {
    symlinkSync('..', join(dir, 'tests'), 'dir');
  } catch {
    t.skip('this file system or account cannot make symbolic links');
    return;
  }
  fails(dir, /tests is a symbolic link where the image build folder is held/);
  const other = tree();
  writeFileSync(join(other, 'athanor.json'), JSON.stringify(athanorOnly));
  writeFileSync(join(other, 'Dockerfile'), 'FROM node:24\n');
  mkdirSync(join(other, 'tests', 'container'), { recursive: true });
  symlinkSync(join('..', '..', 'Dockerfile'), join(other, 'tests', 'container', 'Dockerfile'));
  fails(other, /tests\/container\/Dockerfile is a symbolic link where the image build folder is held/);
});

test('the build folder spelled in another case, or with no Dockerfile in it, fails, because a folding checkout finds it and Linux CI does not', t => {
  // Linux CI reads Tests/Container as an unrelated name, so the exact-name
  // guards never see it, while a checkout that folds case resolves the pinned
  // path through it. The long s upper-cases to S and lower-cases to itself, so
  // only the upper-case half of the fold sees te\u{17F}ts as tests.
  const longS = String.fromCodePoint(0x17f);
  const pinned = JSON.stringify(athanorOnly);
  const folder = tree();
  writeFileSync(join(folder, 'athanor.json'), pinned);
  modFile(folder, 'Tests/Container/Dockerfile', `FROM node:24\nRUN true ${String.fromCodePoint(0x200b)}\n`);
  const r = fails(folder, /Tests\/Container\/Dockerfile is spelled like tests\/container\/ and differs from it only in case/);
  // The scans read it under that spelling too.
  assert.match(r, /Tests\/Container\/Dockerfile:2 holds U\+200B/);
  const folded = tree();
  writeFileSync(join(folded, 'athanor.json'), pinned);
  modFile(folded, `te${longS}ts/container/Dockerfile`, 'FROM node:24\n');
  fails(folded, /e.ts\/container\/Dockerfile is spelled like tests\/container\/ and differs from it only in case/);
  const missing = tree();
  writeFileSync(join(missing, 'athanor.json'), pinned);
  fails(missing, /tests\/container\/Dockerfile is missing or is not a plain file/);
  const link = tree();
  writeFileSync(join(link, 'athanor.json'), pinned);
  writeFileSync(join(link, 'Dockerfile'), 'FROM node:24\n');
  mkdirSync(join(link, 'tests'));
  try {
    symlinkSync('..', join(link, 'tests', 'Container'), 'dir');
  } catch {
    t.skip('this file system or account cannot make symbolic links');
    return;
  }
  fails(link, /tests\/Container is spelled like tests\/container\/ and differs from it only in case/);
});

test('a package.json in a folder and a lockfile beside the root athanor.json still fail', () => {
  const dir = tree();
  writeFileSync(join(dir, 'athanor.json'), JSON.stringify(athanorOnly));
  writeFileSync(join(dir, 'package-lock.json'), '{}\n');
  modFile(dir, 'skills/eagle-eye/package.json', '{}\n');
  const r = fails(dir, /- package-lock\.json: a dependency manifest or lockfile/);
  assert.match(r, /skills\/eagle-eye\/package\.json: a dependency manifest or lockfile/);
  // The root configuration is not itself named as a failure.
  assert.doesNotMatch(r, /- athanor\.json:/);
});

test('binding.gyp at the root fails, in any case and with or without a manifest, because npm builds it with no scripts key', () => {
  // The dotless i upper-cases to I and lower-cases to itself: a folding checkout
  // reads this name as binding.gyp, and only the upper-case half of the match sees it.
  const dotless = String.fromCodePoint(0x131);
  const dir = tree();
  for (const [name, withManifest] of [['binding.gyp', false], ['Binding.GYP', true], [`b${dotless}nd${dotless}ng.gyp`, true]] satisfies [string, boolean][]) {
    try {
      if (withManifest) writeFileSync(join(dir, 'athanor.json'), JSON.stringify(athanorOnly));
      writeFileSync(join(dir, name), '{}\n');
      fails(dir, new RegExp(`${name.replace('.', '\\.')}: .*native build`));
    } finally {
      rmSync(join(dir, name), { force: true });
      rmSync(join(dir, 'athanor.json'), { force: true });
    }
  }
});

test('a hidden direction-changing character in the container folder fails rule 2c', () => {
  // The Dockerfile and the root config are what CONTRIBUTING tells a reader to
  // read before running a branch they did not write.
  const dir = tree();
  modFile(dir, 'tests/container/Dockerfile', `FROM node:24\nRUN true ${String.fromCodePoint(0x202e)}\n`);
  fails(dir, /tests\/container\/Dockerfile:2 holds U\+202E/);
});

test('a home path in the root athanor.json or the container folder fails rule 2, masked', () => {
  // Both files ship to every installer, and "commands" is where a pasted local
  // path would land.
  const dir = tree();
  const m = structuredClone(athanorOnly);
  m.commands.check = 'node /home/zq-acct/work/scripts/check.mjs';
  writeFileSync(join(dir, 'athanor.json'), JSON.stringify(m, null, 2));
  modFile(dir, 'tests/container/Dockerfile', 'FROM node:24\nCOPY . C:\\Users\\zq-acct\\work\n');
  const r = fails(dir, /athanor\.json:\d+ holds a fixed path/);
  assert.match(r, /tests\/container\/Dockerfile:2 holds a fixed path/);
  assert.doesNotMatch(r, /zq-acct/);
});

test('a lockfile fails on its own, with no manifest beside it', () => {
  const dir = tree();
  writeFileSync(join(dir, 'skills', 'eagle-eye', 'pnpm-lock.yaml'), 'lockfileVersion: 9\n');
  fails(dir, /pnpm-lock\.yaml: a dependency manifest or lockfile/);
});

// .gitignore lists both settings files, so the walk skips a contributor's own
// copy. A branch that wants one read must drop those lines, which this does.
const dropSettingsIgnores = (dir: string) => {
  const p = join(dir, '.gitignore');
  const kept = readFileSync(p, 'utf8').split('\n').filter(l => !['.npmrc', '.yarnrc.yml'].includes(l.trim()));
  writeFileSync(p, kept.join('\n'));
};

test('a package-manager settings file fails at the root and in a folder, with its own message (#366)', () => {
  // CI's npm pack reads a .npmrc in the folder it runs from, so a branch's
  // file could redirect the registry; .yarnrc.yml is refused on the issue's ask.
  const dir = tree();
  dropSettingsIgnores(dir);
  writeFileSync(join(dir, '.npmrc'), 'registry=https://example.invalid/\n');
  // Token only, no registry line: the rule refuses by name, not by content.
  writeFileSync(join(dir, 'skills', 'eagle-eye', '.yarnrc.yml'), 'npmAuthToken: placeholder\n');
  const r = fails(dir, /- \.npmrc: a package-manager settings file — remove it, or keep it outside the checkout/);
  assert.match(r, /skills\/eagle-eye\/\.yarnrc\.yml: a package-manager settings file/);
  assert.doesNotMatch(r, /\.npmrc: a dependency manifest or lockfile/);
});

test('a contributor\'s own untracked settings files are ignored, so the check never reads them (#366)', () => {
  const dir = tree();
  writeFileSync(join(dir, '.npmrc'), '//registry.example.invalid/:_authToken=placeholder\n');
  writeFileSync(join(dir, 'skills', 'eagle-eye', '.yarnrc.yml'), 'npmAuthToken: placeholder\n');
  passes(dir);
});

const HASH = `sha512-${'A'.repeat(86)}==`;

// A locked package.json in a folder, and the imports it declares.
const lockedIn = (dir: string, folder: string, manifest: object, packages = {}) => {
  modFile(dir, `${folder}/package.json`, JSON.stringify(manifest));
  modFile(dir, `${folder}/package-lock.json`, JSON.stringify({ lockfileVersion: 3, packages: { '': {}, ...packages } }));
};

test('a package.json with its lock beside it passes, and so does a bare import, or import type, of what it declares', () => {
  const dir = tree();
  lockedIn(dir, 'tools/x', { dependencies: { 'left-pad': '1.3.0', '@scope/types': '2.0.0' } });
  const q = "'";
  modFile(dir, 'scripts/uses.mjs', `import pad from ${q}left-pad${q};\n`);
  modFile(dir, 'scripts/types.ts', `import type { T } from ${q}@scope/types/sub${q};\n`);
  passes(dir);
});

test('a locked package.json fails with an install or lifecycle script, or a locked package that has one', () => {
  const dir = tree();
  lockedIn(dir, 'tools/a', { scripts: { postinstall: 'node x.js', test: 'node --test' } });
  lockedIn(dir, 'tools/b', { dependencies: { native: '1.0.0' } }, { 'node_modules/native': { version: '1.0.0', hasInstallScript: true } });
  const r = fails(dir, /tools\/a\/package\.json: a package\.json that has an install or lifecycle script \("postinstall"\)/);
  assert.match(r, /tools\/b\/package\.json: a package\.json that locks a package with an install script \(node_modules\/native\)/);
});

test('a locked deps-package.json fails when its lock holds a package with an install script, and passes without one (GRIM-554)', () => {
  const dir = tree();
  modFile(dir, 'tools/c/deps-package.json', JSON.stringify({ devDependencies: { native: '1.0.0' } }));
  const lock = (installs: boolean) => JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/native': { version: '1.0.0', integrity: HASH, ...(installs && { hasInstallScript: true }) } } });
  modFile(dir, 'tools/c/deps-package-lock.json', lock(true));
  fails(dir, /tools\/c\/deps-package\.json: a deps-package\.json that locks a package with an install script \(node_modules\/native\)/);
  modFile(dir, 'tools/c/deps-package-lock.json', lock(false));
  passes(dir);
});

test('GRIM-753: a lockfile of any name fails when it locks a package with no sha512, names each one with a next step, and passes with a link or a bundled package', () => {
  const dir = tree();
  const write = (packages?: object) => modFile(dir, 'tools/d/adapter-package-lock.json', JSON.stringify({ lockfileVersion: 3, packages }));
  const held = { '': {}, 'node_modules/held': { integrity: `sha1-x= ${HASH}` } };
  write({ ...held, 'node_modules/none': { version: '1.0.0' }, 'node_modules/held/node_modules/weak': { integrity: 'sha1-x=' }, 'node_modules/short': { integrity: 'sha512-AAAA==' }, 'packages/own/node_modules/deep': {} });
  fails(dir, /tools\/d\/adapter-package-lock\.json: locks a package with no sha512 \(node_modules\/none, node_modules\/held\/node_modules\/weak, node_modules\/short, packages\/own\/node_modules\/deep\)\.\s+NEXT: \S/);
  write();
  fails(dir, /adapter-package-lock\.json: a lockfile with no "packages" list[^\n]*\s+NEXT: \S/);
  write({ ...held, 'packages/own': {}, 'node_modules/own': { link: true }, 'node_modules/held/node_modules/inside': { inBundle: true } });
  passes(dir);
  modFile(dir, 'tools/e/package.json', '{}');
  modFile(dir, 'tools/e/package-lock.json', JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/none': {} } }));
  fails(dir, /tools\/e\/package-lock\.json: locks a package with no sha512 \(node_modules\/none\)/);
});

test('a locked package.json at a plugin root fails when it declares a dependency, because the engine installs it into every session', () => {
  const dir = tree();
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'grimoire', devDependencies: { 'left-pad': '1.3.0' } }));
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { '': {} } }));
  fails(dir, /- package\.json: a package\.json that declares a dependency at a plugin root/);
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'grimoire' }));
  passes(dir);
});

test('a bare import fails, naming the file and the specifier', () => {
  // A dependency needs no manifest to be a dependency.
  //
  // The specifier is assembled rather than written whole, for the reason the
  // single-pass test above gives: written whole, this line would carry the
  // shape it tests, and the suite would fail its own check.
  const dir = tree();
  const q = "'";
  appendFileSync(join(dir, 'skills', 'eagle-eye', 'lib', 'eagle-eye.js'), `\nimport chalk from ${q}chalk${q};\n`);
  fails(dir, /eagle-eye\.js:\d+ imports "chalk"/);
});

test('a bare dynamic import fails, anywhere on a line', () => {
  const dir = tree();
  const q = "'";
  modFile(dir, 'scripts/late.mjs', `const a = await import(${q}chalk${q});\n`);
  fails(dir, /scripts\/late\.mjs:1 imports "chalk"/);
});

test('prose in a comment is not read as an import', () => {
  // The first version of this rule scanned every line for a quoted string
  // after the word "from", and flagged three prose sentences out of three
  // tried. This repository writes long prose comments, so that was a
  // CI-breaking false positive rather than a theoretical one.
  const dir = tree();
  const q = "'";
  appendFileSync(
    join(dir, 'scripts', 'build-pages.mjs'),
    `\n// The tokens were copied from ${q}the rendered page${q}, not shared.\n` +
      `// A refusal is different from "a warning".\n` +
      `// Read import ${q}x${q} to mean a side-effect import.\n`,
  );
  passes(dir);
});

test('a quoted string on an export line is not read as an import', () => {
  // `export const renderer = join(root, 'skills', ...)` is not a re-export.
  // Anchoring the rule to the start of the line without also requiring the
  // word "from" failed tests/helpers.mts three times over.
  const dir = tree();
  appendFileSync(join(dir, 'scripts', 'build-pages.mjs'), "\nexport const where = join(root, 'skills', 'eagle-eye');\n");
  passes(dir);
});

test('a bare import wrapped across lines is still caught', () => {
  // `import {` ... `} from 'chalk';` is what a formatter produces for a long
  // import list. Read one line at a time, none of the single-line patterns see
  // it, so the most ordinary shape of a new dependency walked through.
  const dir = tree();
  const q = "'";
  appendFileSync(
    join(dir, 'skills', 'eagle-eye', 'lib', 'eagle-eye.js'),
    `\nimport {\n  red,\n  blue,\n} from ${q}chalk${q};\n`,
  );
  fails(dir, /eagle-eye\.js:\d+ imports "chalk"/);
});

test('a node: builtin and a relative path are not dependencies', () => {
  const dir = tree();
  appendFileSync(join(dir, 'scripts', 'build-pages.mjs'), "\nimport { sep as s2 } from 'node:path';\nimport './lib/tree.mts';\n");
  passes(dir);
});

// ---- a mod's hooks module ----
// The engine loads a mod's module and supplies `claude-code` itself, so inside
// the mod that one name is no dependency. Everywhere else it is a package name
// like any other.

test('a .tsx file in the mod importing claude-code or claude-code/testing passes', () => {
  const dir = tree();
  modFile(
    dir,
    'brigade/hooks/register.tsx',
    importLine('{ atom, read }', 'claude-code') +
      importLine('type { Register }', 'claude-code') +
      importLine('{ harness }', 'claude-code/testing') +
      importLine('type { Card }', '../types') +
      'export const register: Register = (on) => {};\n',
  );
  passes(dir);
});

test('the engine name read whole: claude-code-x in a .tsx file fails, naming the file', () => {
  // A prefix match would let any package whose name starts with the engine's
  // walk through as a builtin.
  const dir = tree();
  modFile(dir, 'brigade/hooks/register.tsx', importLine('{ x }', 'claude-code-x'));
  fails(dir, /brigade\/hooks\/register\.tsx:\d+ imports "claude-code-x"/);
});

test('any other bare specifier in a .ts file of the mod fails, naming the file', () => {
  const dir = tree();
  modFile(dir, 'brigade/hooks/roster.ts', importLine('chalk', 'chalk'));
  fails(dir, /brigade\/hooks\/roster\.ts:\d+ imports "chalk"/);
});

test('a bare require in any suffix the engine loads fails, not only .ts and .tsx', () => {
  // The engine loads .ts, .tsx, .jsx, .js, .mjs, .cjs, .mts and .cts. A
  // suffix the rule did not read would be a way round it.
  const dir = tree();
  const q = "'";
  modFile(dir, 'brigade/hooks/old.cts', `const c = require(${q}chalk${q});\n`);
  modFile(dir, 'brigade/hooks/view.mts', importLine('chalk', 'chalk'));
  modFile(dir, 'brigade/hooks/card.jsx', importLine('chalk', 'chalk'));
  modFile(dir, 'brigade/hooks/legacy.cjs', `const c = require(${q}chalk${q});\n`);
  const r = fails(dir, /brigade\/hooks\/old\.cts:\d+ imports "chalk"/);
  for (const name of ['view\\.mts', 'card\\.jsx', 'legacy\\.cjs']) {
    assert.match(r, new RegExp(`brigade/hooks/${name}:\\d+ imports "chalk"`));
  }
});

test('the hooks folder at the plugin root is the mod too: claude-code passes there, a package fails', () => {
  const dir = tree();
  modFile(dir, 'hooks/register.tsx', importLine('type { Register }', 'claude-code'));
  passes(dir);
  modFile(dir, 'hooks/roster.ts', importLine('chalk', 'chalk'));
  fails(dir, /hooks\/roster\.ts:\d+ imports "chalk"/);
});

test('a dot segment under claude-code fails, because it steps out of the engine name', () => {
  // `claude-code/../chalk` resolves, under Node's rules, to the package chalk.
  const dir = tree();
  modFile(dir, 'brigade/hooks/register.tsx', importLine('chalk', 'claude-code/../chalk'));
  fails(dir, /brigade\/hooks\/register\.tsx:\d+ imports "claude-code\/\.\.\/chalk"/);
});

test('a protocol-relative specifier is a package, not an absolute path', () => {
  // Resolved against a file URL, `//host/x` names a host: a download.
  const dir = tree();
  modFile(dir, 'brigade/hooks/register.tsx', importLine('chalk', '//esm.sh/chalk'));
  fails(dir, /brigade\/hooks\/register\.tsx:\d+ imports "\/\/esm\.sh\/chalk"/);
});

test('claude-code outside the mod is a dependency like any other', () => {
  // Outside the engine the name resolves from node_modules, so a repository
  // script or a skill importing it has taken a package.
  const dir = tree();
  appendFileSync(join(dir, 'scripts', 'build-pages.mjs'), `\n${importLine('{ atom }', 'claude-code')}`);
  modFile(dir, 'skills/unsealed-fixture/lib/x.ts', importLine('{ atom }', 'claude-code'));
  const r = fails(dir, /scripts\/build-pages\.mjs:\d+ imports "claude-code"/);
  assert.match(r, /skills\/unsealed-fixture\/lib\/x\.ts:\d+ imports "claude-code"/);
});
