// scripts/check.mjs is the whole contract, so it is the thing most worth
// testing. A gate that silently does nothing reads as a gate that passed.
//
// The tests of a rule that is a module of its own call that module (`calls` below). All others start the script.
//
// Each of those copies the parts of the tree the check reads into a temporary
// directory, breaks exactly one thing, and asserts the check says so. Or it
// breaks one kind of thing many ways, every place of one list or every key
// off one allow-list, and asserts the check names each one: a single break
// taken off the rule still drops its own line from the output. The copy
// is not decoration: check.mjs finds the repository root from its own file
// location, so it cannot be pointed at a fixture any other way. That is also
// why every mutation test runs the copy's own scripts/check.mjs — running this
// repository's would quietly check this repository and pass every time.
//
// The copy has no .git, which puts the version-bump rule on its "cannot
// resolve" path. That path is asserted here too, because a skipped check that
// says nothing is the failure this repository already wrote a commit about.

// The shared fixture for the tests of scripts/check.mjs. The tests are split
// across tests/check-*.test.mts by topic so that node --test runs them in
// parallel; one file ran them one after another and set the length of the
// whole gate. Nothing here is a test.

import { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, cpSync, readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root, run } from './helpers.mts';
import type { Env } from './helpers.mts';
import { HANG_MS } from '../brigade/service/wait.mts';
import { baselineProblems } from '../scripts/lib/baselines.mts';
import { ARTIFACTS } from '../scripts/lib/registry.mts';
import { walk } from '../scripts/lib/tree.mts';

/** A rule of the check that only reads the tree: its problems, one text each. */
type Rule = (dir: string, files: ReturnType<typeof walk>['files']) => string[];
/** Runs git in a copy, as `repo` gives it. */
export type Git = (...args: string[]) => Buffer;

// The engine writes its own type declarations into .claude-plugin/types/ at
// every load of the mod from a checkout. They are ignored, not this tree's, and
// left out of every copy: a test that removes .gitignore would otherwise walk
// them and fail on the engine's imports, in any checkout the mod has loaded
// from.
export const notEngineTypes = (src: string) => !/[\\/]\.claude-plugin[\\/]types(?:[\\/]|$)/.test(src);

export const work = mkdtempSync(join(tmpdir(), 'grimoire-check-'));

after(() => rmSync(work, { recursive: true, force: true }));

export let n = 0;

export const baselineName = '.skillspector-baseline.yaml';

export const allowancesName = '.skillspector-allowances.json';

// The check starts a renderer for every artifact it finds, which was most of
// what a case cost. It fails a registry row that matches no artifact, so the
// copy carries one for each row: of the flightpath examples, only this one.
// And unless a test asks for the real renderers, each is a stand-in that
// passes whatever it is given, so a run starts Node once per artifact for almost
// nothing. A test whose result turns on a renderer's verdict, pass or fail, asks
// for the real ones: today the untouched copy and the invalid box.
const FLIGHTPATH = 'greet.flightpath.json';
const copied = (src: string) => notEngineTypes(src) && !(src.endsWith('.flightpath.json') && !src.endsWith(FLIGHTPATH));

// A copy of everything check.mjs reads: the script, the renderers (or their
// stand-ins) and modules, one artifact of each kind to validate, the manifests, the repository's
// SkillSpector baseline — the skill's own copy travels inside skills/ — the
// SkillSpector allowance, and .gitignore, which the walk reads to decide what
// it does not enter.
export function tree({ renderers = false } = {}) {
  const dir = join(work, `case-${n++}`);
  mkdirSync(dir);
  for (const part of ['scripts', 'skills', '.claude-plugin', '.antigravity-plugin', '.codex-plugin', 'mcp_config.json', 'hooks.json', 'README.md']) {
    cpSync(join(root, part), join(dir, part), { recursive: true, filter: copied });
  }
  if (!renderers) for (const { renderer } of ARTIFACTS) writeFileSync(join(dir, renderer), '// A stand-in for the renderer: it passes whatever it is given.\n');
  // The mod's folders travel too, when the tree has them: plugin.json names
  // the mod's contract and hooks/hooks.json names its module, and the check
  // fails a pointer to a file that is not there.
  for (const part of ['brigade', 'hooks', 'plugins']) {
    if (existsSync(join(root, part))) cpSync(join(root, part), join(dir, part), { recursive: true });
  }
  // The settings file that registers the agent guard. Only that file: the
  // folder also holds .claude/worktrees/, which the walk skips and a copy
  // should not carry.
  if (existsSync(join(root, '.claude', 'settings.json'))) {
    mkdirSync(join(dir, '.claude'));
    cpSync(join(root, '.claude', 'settings.json'), join(dir, '.claude', 'settings.json'));
  }
  // The hooks files that register the guard with Codex and Antigravity (GRIM-410).
  for (const part of ['.codex', '.agents']) {
    if (existsSync(join(root, part, 'hooks.json'))) {
      mkdirSync(join(dir, part));
      cpSync(join(root, part, 'hooks.json'), join(dir, part, 'hooks.json'));
    }
  }
  cpSync(join(root, '.gitignore'), join(dir, '.gitignore'));
  cpSync(join(root, baselineName), join(dir, baselineName));
  // The SkillSpector allowance, whose entries name files under skills/.
  cpSync(join(root, allowancesName), join(dir, allowancesName));
  // A test that edits a skill and expects a pass edits this fixture, so it
  // never touches a skill that ships. It carries a
  // copy of eagle-eye's baseline, so the two-baseline agreement rules see it too.
  const fixture = fixtureSkill(dir, 'unsealed-fixture');
  cpSync(join(root, 'skills', 'eagle-eye', baselineName), join(fixture, baselineName));
  return dir;
}

// The baselines alone: the root's, each skill's and the fixture skill's. It is all that rule 7 reads, so a test of that rule
// calls the rule on this copy, with no start of the script. One test in check-baselines.test.mts starts it on broken
// baselines, and holds that the script runs the rule.
export function baselineTree() {
  const dir = join(work, `case-${n++}`);
  for (const skill of ['', ...readdirSync(join(root, 'skills')).map(name => join('skills', name))]) {
    if (!existsSync(join(root, skill, baselineName))) continue;
    mkdirSync(join(dir, skill), { recursive: true });
    cpSync(join(root, skill, baselineName), join(dir, skill, baselineName));
  }
  cpSync(join(root, 'skills', 'eagle-eye', baselineName), join(fixtureSkill(dir, 'unsealed-fixture'), baselineName));
  return dir;
}

// The two assertions of a test that calls rules of the check, with no start of the script: the rules find nothing in the
// copy, or they find a problem that matches. `fails` returns every problem as one text, a dash before each as the script prints them, for a test that checks more than
// one thing of it. That the script runs each of these rules is held by one test in check-tree.test.mts.
export function calls(...rules: Rule[]) {
  const said = (dir: string) => {
    const { files } = walk(dir);
    return rules.flatMap(rule => rule(dir, files));
  };
  return {
    passes: (dir: string) => assert.deepEqual(said(dir), []),
    fails(dir: string, pattern: RegExp) {
      const text = said(dir).map(p => `- ${p}`).join('\n');
      assert.match(text, pattern);
      return text;
    },
  };
}

export const { passes: baselinesPass, fails: baselinesFail } = calls(baselineProblems);

export const checkIn = (dir: string) => join(dir, 'scripts', 'check.mjs');

export const rootBaselineIn = (dir: string) => join(dir, baselineName);

export const skillBaselineIn = (dir: string) => join(dir, 'skills', 'eagle-eye', baselineName);

export const readJson = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

export const writeJson = (p: string, v: unknown) => writeFileSync(p, JSON.stringify(v, null, 2));

export const skillMd = (dir: string) => join(dir, 'skills', 'eagle-eye', 'SKILL.md');

export const fixtureMd = (dir: string) => join(dir, 'skills', 'unsealed-fixture', 'SKILL.md');

export const fixtureBaselineIn = (dir: string) => join(dir, 'skills', 'unsealed-fixture', baselineName);

export const manifest = (dir: string) => join(dir, '.claude-plugin', 'plugin.json');

export const antigravityManifest = (dir: string) => join(dir, '.antigravity-plugin', 'plugin.json');

export const codexManifest = (dir: string) => join(dir, '.codex-plugin', 'plugin.json');

export const listing = (dir: string) => join(dir, '.claude-plugin', 'marketplace.json');

export const readme = (dir: string) => join(dir, 'README.md');

// A release moves all three manifests, which the check holds to one version,
// and the release's tag in the listing and in the README's Antigravity command.
export const setVersion = (dir: string, v: string) => {
  for (const file of [manifest(dir), antigravityManifest(dir), codexManifest(dir)]) writeJson(file, { ...readJson(file), version: v });
  const m = readJson(listing(dir));
  m.plugins[0].source.ref = `v${v}`;
  writeJson(listing(dir), m);
  writeFileSync(readme(dir), readFileSync(readme(dir), 'utf8').replace(/(grimoire\/tree\/v)\d+\.\d+\.\d+/, `$1${v}`));
};

// A file of the mod, or any other file a test puts in the copy, written at run
// time. The tests of the rules
// that cover the mod write the files they break here, the way the
// format-check tests write their fixture skills, so a test holds whatever the
// committed mod looks like. `rel` is a forward-slash
// path from the copy's root, such as 'brigade/hooks/register.tsx'.
export function modFile(dir: string, rel: string, text: string | Uint8Array) {
  const p = join(dir, ...rel.split('/'));
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, text);
  return p;
}

// An import line, assembled rather than written whole. Written whole, a line
// in this file would carry the shape the dependency rule reads, and the suite
// would fail its own check.
export const importLine = (names: string, spec: string) => `import ${names} from ${"'"}${spec}${"'"};\n`;

// The CI event the check reads is cleared, so a run in CI tests what a local
// run does; a case that needs one passes it in `env`.
export function assertPasses(dir: string, env: Env = {}) {
  const r = run(checkIn(dir), [], { cwd: dir, env: { GITHUB_BASE_REF: null, GITHUB_EVENT_NAME: null, ...env } });
  assert.equal(r.code, 0, `expected a pass, got:\n${r.stdout}${r.stderr}`);
  return r;
}

// Fails with this message, rather than merely fails. A check that goes red for
// the wrong reason is a check nobody can act on.
export function assertFails(dir: string, pattern: RegExp, env: Env = {}) {
  const r = run(checkIn(dir), [], { cwd: dir, env: { GITHUB_BASE_REF: null, GITHUB_EVENT_NAME: null, ...env } });
  assert.equal(r.code, 1, `expected a failure, got:\n${r.stdout}${r.stderr}`);
  assert.match(r.stderr, pattern);
  return r;
}

// The fixture skill the tests edit is written into the copy at run time and
// never committed: a SKILL.md anywhere in the tree is a skill to the check, and
// a broken one would fail it.

export function fixtureSkill(dir: string, name: string, { body = '# Fixture\n\nBody text.\n' } = {}) {
  const skill = join(dir, 'skills', name);
  mkdirSync(skill);
  writeFileSync(join(skill, 'SKILL.md'), `---\nname: ${name}\ndescription: A fixture skill that exists only inside this test.\n---\n\n${body}`);
  return skill;
}

// A second plugin under plugins/<name>/, with its manifest, one skill and its
// marketplace entry, written at run time and never committed, as the fixture
// skill is. A test of a widened rule breaks one thing in it and expects the
// check to say so. Returns the plugin's folder.
export function fixturePlugin(dir: string, name = 'fixture-plugin') {
  const base = join(dir, 'plugins', name);
  mkdirSync(join(base, '.claude-plugin'), { recursive: true });
  writeJson(join(base, '.claude-plugin', 'plugin.json'), { name, version: '0.1.0', description: 'A fixture plugin that exists only inside this test.' });
  const skill = join(base, 'skills', name);
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, 'SKILL.md'), `---\nname: ${name}\ndescription: A fixture skill that exists only inside this test.\n---\n\n# Fixture\n\nBody text.\n`);
  const p = join(dir, '.claude-plugin', 'marketplace.json');
  const m = readJson(p);
  m.plugins.push({ name, source: `./plugins/${name}`, description: 'A fixture plugin that exists only inside this test.' });
  writeJson(p, m);
  return base;
}

// The version-bump rule needs a merge base, so the tests in
// check-version.test.mts build one. Every other test of scripts/check.mjs runs
// against a copy with no .git at all, which puts the rule on its "cannot
// resolve" path and proves only that it says so.
export function repo(dir: string) {
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], {
      timeout: HANG_MS,
      cwd: dir,
      stdio: 'pipe',
    });
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-qm', 'base');
  // The rule compares against origin/main. A local ref standing in for the
  // remote one is what makes this testable with no network and no clone.
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  return git;
}

// Four tests in check-version.test.mts move origin/main ahead of the branch,
// which is the shape the rule could not see while it read the version at the
// merge base only. `reset --soft` is what builds it: it rewinds the branch to
// the fork point and leaves the newer commit's tree in the working directory,
// so the branch carries the same edit the base just took. A checkout would
// rewrite the working tree, and the check reads plugin.json from there.
export function baseMovesAhead(git: Git, edit: () => void) {
  edit();
  git('commit', '-aqm', 'the sibling branch that landed first');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('reset', '-q', '--soft', 'HEAD~1');
}

export const baselineBody = (rules: { id: string; reason: string }[]) =>
  `version: 2\nfingerprints: []\n\nrules:\n${rules.map(r => `  - rule_id: "${r.id}"\n    reason: "${r.reason}"\n`).join('')}`;
