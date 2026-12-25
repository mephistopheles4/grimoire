// Tests of scripts/check.mjs: the rules widened to every plugin under
// plugins/<name>/ (docs/spec/incantation/03-modules.md). One case per
// widened rule. The fixture they share, and why every case copies the tree, is
// in check-fixture.mts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tree, readJson, writeJson, assertPasses, assertFails, fixturePlugin, repo, baselineName, calls } from './check-fixture.mts';
import { manifestProblems } from '../scripts/lib/manifests.mts';
import { loadSurfaceProblems } from '../scripts/lib/load-surface.mts';
import { modCodeProblems } from '../scripts/lib/mod-code.mts';
import { fixedPathProblems } from '../scripts/lib/fixed-paths.mts';
import { skillFileProblems } from '../scripts/lib/skill-files.mts';
import { textShapeProblems } from '../scripts/lib/text-shapes.mts';
import { dependencyProblems } from '../scripts/lib/dependencies.mts';
import { baselineProblems } from '../scripts/lib/baselines.mts';

// The rules that the cases here break, called on the copy with no start of the script.
const { passes, fails } = calls(manifestProblems, loadSurfaceProblems, modCodeProblems, fixedPathProblems, skillFileProblems, textShapeProblems, dependencyProblems, baselineProblems);

const market = (dir: string) => join(dir, '.claude-plugin', 'marketplace.json');
const pluginManifest = (base: string) => join(base, '.claude-plugin', 'plugin.json');
const skillFile = (base: string) => join(base, 'skills', 'fixture-plugin', 'SKILL.md');

// Rule 4, the marketplace entries (claim 7).

test('a second marketplace entry at plugins/<name> with its own manifest passes', () => {
  const dir = tree();
  fixturePlugin(dir);
  assertPasses(dir);
});

test('a second entry whose source is outside ./plugins/<name> fails', () => {
  const dir = tree();
  fixturePlugin(dir);
  const m = readJson(market(dir));
  m.plugins.find((p: { name: string }) => p.name === 'fixture-plugin').source = './skills';
  writeJson(market(dir), m);
  fails(dir, /"fixture-plugin": source is ".\/skills"; a plugin other than the root one must be at "\.\/plugins\/fixture-plugin"/);
});

test('a second entry whose source climbs out of plugins/ fails', () => {
  const dir = tree();
  fixturePlugin(dir);
  const m = readJson(market(dir));
  m.plugins.find((p: { name: string }) => p.name === 'fixture-plugin').source = './plugins/../skills';
  writeJson(market(dir), m);
  fails(dir, /a plugin other than the root one must be at/);
});

test('a second entry whose folder has no manifest fails', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  writeFileSync(pluginManifest(base), 'not json');
  fails(dir, /plugins\/fixture-plugin\/\.claude-plugin\/plugin\.json is missing or is not JSON/);
});

test('a second entry whose folder is missing altogether fails', () => {
  const dir = tree();
  fixturePlugin(dir);
  rmSync(join(dir, 'plugins', 'fixture-plugin'), { recursive: true });
  fails(dir, /marketplace\.json "fixture-plugin" points at a folder with no manifest/);
});

test('a second entry whose name is not a plugin folder name fails', () => {
  const dir = tree();
  fixturePlugin(dir);
  const m = readJson(market(dir));
  m.plugins.find((p: { name: string }) => p.name === 'fixture-plugin').name = 'Bad_Name';
  writeJson(market(dir), m);
  fails(dir, /a plugin's name holds lowercase letters, digits and hyphens only/);
});

test('a second entry that names a different plugin than its manifest fails', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  writeJson(pluginManifest(base), { ...readJson(pluginManifest(base)), name: 'someone-else' });
  fails(dir, /"fixture-plugin" points at plugins\/fixture-plugin, whose manifest calls the plugin "someone-else"/);
});

test('a second entry that carries a version fails', () => {
  const dir = tree();
  fixturePlugin(dir);
  const m = readJson(market(dir));
  m.plugins.find((p: { name: string }) => p.name === 'fixture-plugin').version = '9.9.9';
  writeJson(market(dir), m);
  fails(dir, /"fixture-plugin": drop "version"/);
});

test('the entry named like the root plugin names the release, not a folder under plugins/', () => {
  const dir = tree();
  fixturePlugin(dir);
  const m = readJson(market(dir));
  m.plugins[0].source = './plugins/grimoire';
  writeJson(market(dir), m);
  fails(dir, /"grimoire": source is \.\/plugins\/grimoire, and installs follow the latest release/);
});

test('a plugins/<name> folder with no manifest fails, listed or not', () => {
  const dir = tree();
  mkdirSync(join(dir, 'plugins', 'orphan', 'skills'), { recursive: true });
  fails(dir, /plugins\/orphan\/\.claude-plugin\/plugin\.json is missing or is not JSON/);
});

// Rules 6b and 6c, the load roots and the manifest keys.

test('a commands folder in a plugin fails, as it does at the root', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  mkdirSync(join(base, 'commands'));
  fails(dir, /plugins\/fixture-plugin\/commands\/ in the plugin is a place the engine loads \(commands\)/);
});

test('a hooks folder in a plugin fails, since the engine loads hooks/hooks.json there', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  mkdirSync(join(base, 'hooks'));
  fails(dir, /plugins\/fixture-plugin\/hooks\/ in the plugin is a place the engine loads \(hooks\)/);
});

test('a load root in a plugin fails in another case too', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  writeFileSync(join(base, '.MCP.json'), '{}');
  // On a disk that folds case this is the same file as .mcp.json, and the
  // message still names the root it matched.
  fails(dir, /plugins\/fixture-plugin\/\.MCP\.json in the plugin is a place the engine loads/);
});

test('a manifest key outside the allow-list fails in a plugin, hooks and types included', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  writeJson(pluginManifest(base), { ...readJson(pluginManifest(base)), hooks: './hooks.json', commands: './c', types: './t.d.ts' });
  const r = fails(dir, /plugins\/fixture-plugin\/\.claude-plugin\/plugin\.json holds "hooks"/);
  assert.match(r, /plugin\.json holds "commands"/);
  assert.match(r, /plugin\.json holds "types"/);
});

test('a plugin manifest with no version fails', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  const { version, ...rest } = readJson(pluginManifest(base));
  writeJson(pluginManifest(base), rest);
  fails(dir, /plugins\/fixture-plugin\/\.claude-plugin\/plugin\.json has no version/);
});

test('a plugin folder spelled like skills/ in another case fails', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  // Taken out first, so a disk that folds case holds one folder and the case
  // rule is the only thing that fires.
  rmSync(join(base, 'skills'), { recursive: true });
  mkdirSync(join(base, 'Skills'));
  fails(dir, /plugins\/fixture-plugin\/Skills\/ in the plugin is skills\/ in another case/);
});

test('a plugin manifest spelled in another case fails', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  // Renamed through a temporary name, so a disk that folds case takes the new
  // spelling and holds one file.
  const manifest = pluginManifest(base);
  const temp = join(base, '.claude-plugin', 'manifest.tmp');
  copyFileSync(manifest, temp);
  rmSync(manifest);
  copyFileSync(temp, join(base, '.claude-plugin', 'Plugin.json'));
  rmSync(temp);
  fails(dir, /plugins\/fixture-plugin\/\.claude-plugin\/Plugin\.json is \.claude-plugin\/plugin\.json in another case/);
});

test('a plugin manifest spelled in another case beside the real one fails, in a second, unlisted plugin too', () => {
  const dir = tree();
  fixturePlugin(dir);
  // Sorted after the first and taken off the marketplace: every plugin folder
  // on disk is read, listed or not.
  const base = fixturePlugin(dir, 'unlisted-plugin');
  const m = readJson(market(dir));
  m.plugins = m.plugins.filter((p: { name: string }) => p.name !== 'unlisted-plugin');
  writeJson(market(dir), m);
  // The long s upper-cases to S, so the twin sits beside plugin.json on a disk
  // that folds case too.
  writeFileSync(join(base, '.claude-plugin', 'plugin.j\u{17F}on'), '{}\n');
  fails(dir, /plugins\/unlisted-plugin\/\.claude-plugin\/plugin\.j\u{17F}on is \.claude-plugin\/plugin\.json in another case/u);
});

test('plugins/ at the root spelled in another case fails', () => {
  const dir = tree();
  rmSync(join(dir, 'plugins'), { recursive: true, force: true });
  mkdirSync(join(dir, 'Plugins'));
  fails(dir, /Plugins\/ at the root is plugins\/ in another case/);
});

test('a skill directory in a plugin with no SKILL.md fails', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  mkdirSync(join(base, 'skills', 'empty'));
  fails(dir, /plugins\/fixture-plugin\/skills\/empty\/ has no SKILL\.md/);
});

// Rules 2 and 2c, fixed paths and hidden characters.

test('a fixed home path in a plugin skill fails', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  appendFileSync(skillFile(base), '\nSee ~/.claude/skills/ for the file.\n');
  fails(dir, /plugins\/fixture-plugin\/skills\/fixture-plugin\/SKILL\.md:\d+ holds a fixed path/);
});

test('a fixed home path in a plugin script and its README fails', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  mkdirSync(join(base, 'skills', 'fixture-plugin', 'scripts'));
  writeFileSync(join(base, 'skills', 'fixture-plugin', 'scripts', 'a.mjs'), "export const p = '/home/someone/x';\n");
  writeFileSync(join(base, 'README.md'), 'Run it from /home/someone/x.\n');
  const r = fails(dir, /plugins\/fixture-plugin\/skills\/fixture-plugin\/scripts\/a\.mjs:1 holds a fixed path/);
  assert.match(r, /plugins\/fixture-plugin\/README\.md:1 holds a fixed path/);
});

test('a hidden character in a plugin file fails, scripts and README included', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  mkdirSync(join(base, 'skills', 'fixture-plugin', 'scripts'));
  writeFileSync(join(base, 'skills', 'fixture-plugin', 'scripts', 'a.mjs'), 'export const a = 1;​\n');
  writeFileSync(join(base, 'README.md'), 'Read me‮.\n');
  const r = fails(dir, /plugins\/fixture-plugin\/skills\/fixture-plugin\/scripts\/a\.mjs:1 holds U\+200B/);
  assert.match(r, /plugins\/fixture-plugin\/README\.md:1 holds U\+202E/);
});

test('a frontmatter key off the allow-list fails in a plugin skill', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  writeFileSync(skillFile(base), '---\nname: fixture-plugin\ndescription: x\nhooks: y\n---\n\n# Fixture\n');
  fails(dir, /plugins\/fixture-plugin\/skills\/fixture-plugin\/SKILL\.md:4 has the frontmatter key "hooks"/);
});

test('a bare fence in a plugin README fails', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  writeFileSync(join(base, 'README.md'), '# Fixture\n\n```\nbare\n```\n');
  fails(dir, /plugins\/fixture-plugin\/README\.md:3 opens a code fence with no language/);
});

test('a dependency import in a plugin script fails', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  mkdirSync(join(base, 'skills', 'fixture-plugin', 'scripts'));
  writeFileSync(join(base, 'skills', 'fixture-plugin', 'scripts', 'a.mjs'), `import x from ${"'"}left-pad${"'"};\n`);
  fails(dir, /plugins\/fixture-plugin\/skills\/fixture-plugin\/scripts\/a\.mjs:1 imports "left-pad"/);
});

// Rule 5, a branch leaves the plugin's own version alone (checks-and-release C12).

test('a change to a plugin that leaves its version alone passes', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  const git = repo(dir);
  appendFileSync(skillFile(base), '\nOne more sentence, released after the merge.\n');
  git('commit', '-aqm', 'change the plugin');
  assertPasses(dir);
});

test('moving a plugin version in a branch fails and names its manifest', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  const git = repo(dir);
  appendFileSync(skillFile(base), '\nOne more sentence, and a bump the old rule asked for.\n');
  writeJson(pluginManifest(base), { ...readJson(pluginManifest(base)), version: '0.2.0' });
  git('commit', '-aqm', 'change the plugin and bump it');
  const r = assertFails(dir, /plugins\/fixture-plugin\/\.claude-plugin\/plugin\.json: version moved from 0\.1\.0 to 0\.2\.0 since origin\/main/);
  assert.doesNotMatch(r.stderr, /^\.claude-plugin\/plugin\.json: version moved/m);
});

test('a plugin added in this branch has no version to compare and the check says it skipped', () => {
  const dir = tree();
  const git = repo(dir);
  fixturePlugin(dir);
  git('add', '-A');
  git('commit', '-qm', 'add the plugin');
  const r = assertPasses(dir);
  assert.match(r.stdout, /note: no plugins\/fixture-plugin\/\.claude-plugin\/plugin\.json at the base commit — version check skipped for it/);
});

// Rules 7 and 7a, the SkillSpector baselines under a plugin's skills.

test('a plugin skill baseline that suppresses a rule the root does not fails', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  writeFileSync(join(base, 'skills', 'fixture-plugin', baselineName), 'version: 2\nfingerprints: []\n\nrules:\n  - rule_id: "NOT-AT-ROOT"\n    reason: "x"\n');
  fails(dir, /plugins\/fixture-plugin\/skills\/fixture-plugin\/\.skillspector-baseline\.yaml:\d+: NOT-AT-ROOT is suppressed here and not at the repository root/);
});

test('a plugin skill baseline that agrees with the root passes, and one with another reason fails', () => {
  const dir = tree();
  const base = fixturePlugin(dir);
  const mine = join(base, 'skills', 'fixture-plugin', baselineName);
  copyFileSync(join(dir, 'skills', 'eagle-eye', baselineName), mine);
  // Control: the copy of a real skill baseline agrees with the root's, so the
  // failure below comes from the changed reason and from nothing else.
  passes(dir);
  const text = readFileSync(mine, 'utf8');
  writeFileSync(mine, text.replace(/(reason: ")/, '$1A different reason. '));
  fails(dir, /plugins\/fixture-plugin\/skills\/fixture-plugin\/\.skillspector-baseline\.yaml:\d+: \S+ gives a different reason here than/);
});

test('two paths under a plugin skill that differ only in case fail', t => {
  const dir = tree();
  const base = fixturePlugin(dir);
  const refs = join(base, 'skills', 'fixture-plugin', 'References');
  mkdirSync(refs);
  writeFileSync(join(refs, 'A.txt'), 'a twin\n');
  writeFileSync(join(refs, 'a.txt'), 'another twin\n');
  if (readdirSync(refs).length < 2) {
    t.diagnostic('case folds: the twin cannot be written, caseTwinPaths is asserted in tests/case.test.mts');
    return;
  }
  assertFails(dir, /differ only in case/);
});
