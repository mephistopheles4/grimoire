// Tests of scripts/check.mjs: fixed paths, frontmatter names and missing
// SKILL.md files. The fixture they share, and why every case copies the tree,
// is in check-fixture.mts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, appendFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tree, skillMd, fixtureMd, assertPasses, assertFails, modFile, importLine, calls } from './check-fixture.mts';
import { fixedPathProblems } from '../scripts/lib/fixed-paths.mts';
import { skillFileProblems } from '../scripts/lib/skill-files.mts';
import { dependencyProblems } from '../scripts/lib/dependencies.mts';
import { manifestProblems } from '../scripts/lib/manifests.mts';

// The rules that the cases here break, called on the copy with no start of the script.
const { passes, fails } = calls(fixedPathProblems, skillFileProblems, dependencyProblems, manifestProblems);

test('a fixed home path in a SKILL.md fails', () => {
  const dir = tree();
  appendFileSync(skillMd(dir), '\nPut the file in ~/.claude/skills/eagle-eye/ and run it.\n');
  fails(dir, /holds a fixed path/);
});

test('a fixed Windows path in a SKILL.md fails', () => {
  const dir = tree();
  appendFileSync(skillMd(dir), '\nOpen C:\\Users\\someone\\box.json first.\n');
  fails(dir, /holds a fixed path/);
});

test('a fixed path in any file a skill ships fails, not only in its prose', () => {
  // Filtered to SKILL.md, the three patterns never ran against lib/,
  // reference/, the renderer or the schema. A hardcoded home directory
  // anywhere but the skill's own prose passed the gate that exists to catch it.
  const dir = tree();
  appendFileSync(join(dir, 'skills', 'eagle-eye', 'lib', 'eagle-eye.js'), '\n// installed at /home/someone/.claude/skills\n');
  fails(dir, /lib\/eagle-eye\.js:\d+ holds a fixed path/);
});

test('a mod file with an upper-case suffix is read for its imports', () => {
  // CODE was case-sensitive, so x.TS was read by the fixed-path rule and by
  // neither import rule.
  const dir = tree();
  modFile(dir, 'brigade/x.TS', importLine('{ x }', 'some-package'));
  fails(dir, /brigade\/x\.TS:1 imports "some-package"/);
});

test('a fixed path outside skills/ does not fail, because nothing ships it', () => {
  // The rule is about what lands on somebody else's computer under an install
  // route nobody here chooses. A repository script is not that, and this
  // file's own tests carry every one of rule 2's patterns on purpose.
  const dir = tree();
  appendFileSync(join(dir, 'scripts', 'build-pages.mjs'), '\n// a note naming ~/.claude/skills/, shipped to nobody\n');
  passes(dir);
});

test('a fixed path in a file of the mod fails', () => {
  // A mod ships in the plugin and its module runs on somebody else's computer
  // under an install route nobody here chooses, the same as a skill.
  const dir = tree();
  modFile(dir, 'brigade/hooks/roster.ts', 'export const where = "~/.claude/brigade/roster.json";\n');
  fails(dir, /brigade\/hooks\/roster\.ts:1 holds a fixed path/);
});

test('a fixed path in the hooks folder the engine reads at the plugin root fails', () => {
  // The engine finds a plugin's hooks module through hooks/hooks.json at the
  // plugin's root, and this repository's root is the plugin's.
  const dir = tree();
  // The fixed path sits in a code file there and not in hooks.json, so the
  // pointer rule, which would also fail a module that is not there, stays out
  // of it and this fails for the one reason.
  modFile(dir, 'hooks/shared.ts', 'export const where = "~/.claude/plugins/brigade/register.tsx";\n');
  fails(dir, /hooks\/shared\.ts:1 holds a fixed path/);
});

test('a fixed path in a data file of the mod fails, not only in its code', () => {
  // A JSON file beside the module, which the engine never reads as a hooks
  // file, so the fixed-path rule is the one reason this fails.
  const dir = tree();
  modFile(dir, 'hooks/roster-example.json', '{ "where": "~/.claude/brigade/roster.json" }\n');
  fails(dir, /hooks\/roster-example\.json:1 holds a fixed path/);
});

test('the engine-generated type files are not walked, because .gitignore excludes them', () => {
  // The engine lays its own declarations into .claude-plugin/types/ at every
  // load from a folder the person owns. They are its files, not this
  // repository's, and they may name packages and the machine's own paths.
  // The import is what makes the pass mean something: the dependency rule
  // reads the whole tree, so it would fail here without the .gitignore line.
  // The fixed path could not, since that rule reads only what ships. The same
  // content in the mod is the control: it fails there, on both rules.
  const dir = tree();
  const text = `${importLine('{ x }', 'some-package')}// generated under ~/.claude/plugins\n`;
  modFile(dir, '.claude-plugin/types/claude-code/index.d.ts', text);
  passes(dir);
  modFile(dir, 'brigade/types/index.d.ts', text);
  const r = fails(dir, /brigade\/types\/index\.d\.ts:1 imports "some-package"/);
  assert.match(r, /brigade\/types\/index\.d\.ts:2 holds a fixed path/);
});

test('a fixed path inside a block quote does not fail, because it is an example', () => {
  const dir = tree();
  appendFileSync(fixtureMd(dir), '\n> Never write ~/.claude/skills/ into a skill.\n');
  passes(dir);
});

test('a SKILL.md with no frontmatter name fails', () => {
  const dir = tree();
  const p = skillMd(dir);
  writeFileSync(p, readFileSync(p, 'utf8').replace(/^name:.*$/m, 'nombre: eagle-eye'));
  fails(dir, /no frontmatter name/);
});

test('a skill directory with no SKILL.md fails', () => {
  const dir = tree();
  mkdirSync(join(dir, 'skills', 'newcomer'));
  writeFileSync(join(dir, 'skills', 'newcomer', 'README.md'), 'nothing here yet\n');
  fails(dir, /skills\/newcomer\/ has no SKILL\.md/);
});

// C10. Two paths under skills/ equal once case-folded. The scanner folds case
// when it matches a baseline's file, so a twin of a named file would keep the
// old suppression, and a checkout that folds case lets one overwrite the other.
// Where case folds the twin cannot be written, so the comparison is asserted in
// tests/case.test.mts instead and this test says so.
test('two tracked paths under skills/ that differ only in case fail, masked', t => {
  const dir = tree();
  assertPasses(dir);
  // A home folder in the twins' path shows whether the failure line masks it.
  const home = join(dir, 'skills', 'eagle-eye', 'Users', 'someone');
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, 'A.txt'), 'a twin\n');
  writeFileSync(join(home, 'a.txt'), 'another twin\n');
  if (readdirSync(home).length < 2) {
    t.diagnostic('case folds: asserted caseTwinPaths only');
    return;
  }
  t.diagnostic('case-sensitive: ran the check');
  const r = assertFails(dir, /skills\/eagle-eye\/Users\/<name>\/(?:A|a)\.txt and skills\/eagle-eye\/Users\/<name>\/(?:A|a)\.txt differ only in case/);
  assert.doesNotMatch(r.stdout + r.stderr, /someone/);
});
