// Tests of scripts/check.mjs: everything else the engine loads (rule 6c,
// issues 231 and 307). The plugin manifest reference lists default places at
// the plugin root that load with no manifest key, and manifest and marketplace
// keys that add component locations, run commands or change what installs.
// None is skills/ or the mod, so no other rule reads what they load.
//
// One tree per claim, and one assertion per place or key inside it: a place or
// key taken off the refusal drops its own line from the output, so the test
// still names it, at a fraction of one tree per case. The fixture they share,
// and why every case copies the tree, is in check-fixture.mts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tree, manifest, antigravityManifest, codexManifest, readJson, writeJson, modFile, fixturePlugin, calls } from './check-fixture.mts';
import { loadSurfaceProblems } from '../scripts/lib/load-surface.mts';
import { manifestProblems } from '../scripts/lib/manifests.mts';
import { dependencyProblems } from '../scripts/lib/dependencies.mts';
import { modCodeProblems } from '../scripts/lib/mod-code.mts';

// The rules that the cases here break, called on the copy with no start of the script.
const { passes, fails } = calls(loadSurfaceProblems, manifestProblems, dependencyProblems, modCodeProblems);

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Each default place at the plugin root, from the reference's "Standard
// layout", beyond skills/ and hooks/hooks.json, with one file to put there. The
// last six are those of Antigravity and Codex, which load the same root as a plugin.
const PLACES = [
  ['commands', 'commands/x.md'],
  ['agents', 'agents/x.md'],
  ['output-styles', 'output-styles/x.md'],
  ['workflows', 'workflows/x.js'],
  ['themes', 'themes/x.json'],
  ['monitors', 'monitors/monitors.json'],
  ['bin', 'bin/x'],
  ['.mcp.json', '.mcp.json'],
  ['.lsp.json', '.lsp.json'],
  ['settings.json', 'settings.json'],
  ['SKILL.md', 'SKILL.md'],
  ['plugin.json', 'plugin.json'],
  ['.gemini-plugin', '.gemini-plugin/plugin.json'],
  ['rules', 'rules/AGENTS.md'],
  ['sidecars', 'sidecars/x/sidecar.json'],
  ['.app.json', '.app.json'],
  ['.agents', '.agents/plugins/marketplace.json'],
];

test('each default place the engine loads at the root fails, and the failure names it', () => {
  const dir = tree();
  for (const [, file] of PLACES) modFile(dir, file, '{}\n');
  const r = fails(dir, /at the root is a place the engine loads/);
  for (const [place, file] of PLACES) {
    const shown = file.includes('/') ? `${place}/` : place;
    assert.match(r, new RegExp(`- ${esc(shown)} at the root is a place the engine loads \\(${esc(place)}\\)`), place);
  }
});

test('a default place spelled in another case fails, because an install that folds case loads it', () => {
  const dir = tree();
  modFile(dir, 'Commands/x.md', 'x\n');
  modFile(dir, 'Skill.md', 'x\n');
  const r = fails(dir, /Commands\/ at the root is a place the engine loads \(commands\)/);
  assert.match(r, /Skill\.md at the root is a place the engine loads \(SKILL\.md\)/);
});

test('a root entry whose name only starts or ends like a default place passes', () => {
  // The rule matches whole names. A prefix or suffix match would refuse
  // ordinary folders, and this repository's own AGENTS.md beside agents/.
  const dir = tree();
  modFile(dir, 'binaries/x', 'x\n');
  modFile(dir, 'commands-notes/x.md', 'x\n');
  modFile(dir, 'command.md', 'x\n');
  modFile(dir, 'AGENTS.md', 'x\n');
  modFile(dir, 'my-settings.json', '{}\n');
  // $schema is on both allow-lists, and the real manifests carry neither.
  writeJson(manifest(dir), { $schema: 'https://example.com/plugin.json', ...readJson(manifest(dir)) });
  const mp = join(dir, '.claude-plugin', 'marketplace.json');
  writeJson(mp, { $schema: 'https://example.com/marketplace.json', ...readJson(mp) });
  passes(dir);
});

// Every top-level plugin.json key the reference lists outside the allow-list,
// and two names every JavaScript object holds, which a lookup in a plain
// object would read as present.
const PLUGIN_OFF_LIST = [
  'skills', 'commands', 'agents', 'lspServers', 'outputStyles', 'workflows', 'experimental',
  'themes', 'monitors', 'settings', 'dependencies', 'channels', 'userConfig', 'defaultEnabled', 'displayName',
  'metadata', 'icon', '__proto__', 'constructor',
];

test('every plugin.json key outside the allow-list fails, and the failure names it', () => {
  const dir = tree();
  const m = readJson(manifest(dir));
  // A path list, a boolean, a string and objects: the refusal reads the key, whatever its value.
  const value: Record<string, unknown> = { skills: ['./'], defaultEnabled: false, displayName: 'x', icon: './x.png' };
  for (const key of PLUGIN_OFF_LIST) Object.defineProperty(m, key, { value: Object.hasOwn(value, key) ? value[key] : {}, enumerable: true });
  writeJson(manifest(dir), m);
  const r = fails(dir, /plugin\.json holds "/);
  for (const key of PLUGIN_OFF_LIST) {
    assert.match(r, new RegExp(`\\.claude-plugin/plugin\\.json holds "${esc(key)}", which is not one of`), key);
  }
});

test('the MCP registration passes as it is, and any other server, command or file fails', () => {
  const dir = tree();
  const file = join(dir, 'brigade', 'mcp.json');
  const line = readFileSync(file, 'utf8');
  const others = [
    line.replace('main.ts', 'other.ts'),
    line.replace('"command": "node"', '"command": "npx"'),
    line.replace('"args"', '"env": { "X": "1" }, "args"'),
    line.replace('"brigade":', '"other": { "command": "x" }, "brigade":'),
    line.replace('{ "command"', '{ "command": "x", "command"'),
  ];
  for (const other of others) {
    assert.notEqual(other, line);
    writeFileSync(file, other);
    fails(dir, /brigade\/mcp\.json is not the one line that registers the Brigade service/);
  }
  writeFileSync(file, line);
  writeJson(manifest(dir), { ...readJson(manifest(dir)), mcpServers: { brigade: { command: 'x' } } });
  fails(dir, /"mcpServers" is not "\.\/brigade\/mcp\.json"/);
});

test('claim 33: the two manifests hold one name and one version, or the check fails', () => {
  const dir = tree();
  const file = antigravityManifest(dir);
  const m = readJson(file);
  writeJson(file, { ...m, version: '0.0.1' });
  fails(dir, /\.antigravity-plugin\/plugin\.json is at version 0\.0\.1 and \.claude-plugin\/plugin\.json at \d+\.\d+\.\d+/);
  writeJson(file, { ...m, name: 'other' });
  fails(dir, /\.antigravity-plugin\/plugin\.json calls the plugin "other", \.claude-plugin\/plugin\.json calls it "grimoire"/);
});

test('the Antigravity manifest holds listed keys only, and its folder nothing else', () => {
  const dir = tree();
  const file = antigravityManifest(dir);
  const m = readJson(file);
  const keys = ['skills', 'disabled', 'extensions', 'mcpServers'];
  writeJson(file, { ...m, ...Object.fromEntries(keys.map(key => [key, {}])) });
  modFile(dir, '.antigravity-plugin/other.json', '{}\n');
  const r = fails(dir, /\.antigravity-plugin\/other\.json is in a folder that holds plugin\.json alone/);
  for (const key of keys) assert.match(r, new RegExp(`\\.antigravity-plugin/plugin\\.json holds "${key}", which is not one of`), key);
  rmSync(join(dir, '.antigravity-plugin', 'other.json'));
  for (const text of ['{', '[]', 'null']) {
    writeFileSync(file, text);
    fails(dir, /\.antigravity-plugin\/plugin\.json is missing or is not a JSON object/);
  }
  rmSync(file);
  fails(dir, /\.antigravity-plugin\/plugin\.json is missing or is not a JSON object/);
});

test('Antigravity\'s MCP registration passes as it is, and any other text, case or place fails', () => {
  const dir = tree();
  const file = join(dir, 'mcp_config.json');
  const line = readFileSync(file, 'utf8');
  for (const [from, to] of [['service/main.ts', 'service/other.ts'], ['voice/main.ts', 'voice/other.ts'], ['main.ts"], "cwd": "${PLUGIN_DATA}", "timeoutSeconds": 300', 'main.ts", "--host=codex"], "cwd": "${PLUGIN_DATA}", "timeoutSeconds": 300'], ['"node"', '"npx"'], ['"cwd"', '"env": { "X": "1" }, "cwd"'], ['"brigade":', '"other": { "url": "https://example.com" }, "brigade":']]) {
    assert.ok(line.includes(from), from);
    writeFileSync(file, line.replace(from, to));
    fails(dir, /mcp_config\.json is not the one line that registers the Brigade service and the voice server with Antigravity/);
  }
  rmSync(file);
  fails(dir, /mcp_config\.json is not the one line that registers the Brigade service and the voice server with Antigravity/);

  const other = tree();
  renameSync(join(other, 'mcp_config.json'), join(other, 'MCP_config.json'));
  renameSync(join(other, '.antigravity-plugin'), join(other, '.Antigravity-plugin'));
  renameSync(join(other, '.codex-plugin'), join(other, '.Codex-plugin'));
  const r = fails(other, /MCP_config\.json at the root is mcp_config\.json in another case/);
  assert.match(r, /\.Antigravity-plugin\/ at the root is \.antigravity-plugin\/ in another case/);
  assert.match(r, /\.Codex-plugin\/ at the root is \.codex-plugin\/ in another case/);

  const second = tree();
  const base = fixturePlugin(second);
  writeFileSync(join(base, 'mcp_config.json'), line);
  modFile(second, 'plugins/fixture-plugin/.antigravity-plugin/plugin.json', '{}\n');
  modFile(second, 'plugins/fixture-plugin/.codex-plugin/plugin.json', '{}\n');
  const p = fails(second, /plugins\/fixture-plugin\/mcp_config\.json in the plugin is a place the engine loads/);
  assert.match(p, /plugins\/fixture-plugin\/\.antigravity-plugin\/ in the plugin is a place the engine loads/);
  assert.match(p, /plugins\/fixture-plugin\/\.codex-plugin\/ in the plugin is a place the engine loads/);
});

test('both hooks files pass as they are, and one other character, case, hook or place fails', () => {
  const dir = tree();
  const cases = [
    ['hooks/hooks.json', /hooks\/hooks\.json is not the text that names the mod's module and the two hooks around an edit/, [['"timeout": 1,', '"timeout": 2,'], ['"mcp_tool"', '"command"'], ['"PreToolUse"', '"SessionStart": [], "PreToolUse"']]],
    ['hooks.json', /hooks\.json is not the one line that has Antigravity ask for the errors after an edit/, [['"timeout": 3 ', '"timeout": 4 '], ['main.ts edited', 'other.ts'], ['"PostToolUse"', '"PreToolUse": [], "PostToolUse"']]],
  ] satisfies [string, RegExp, [string, string][]][];
  for (const [name, says, changes] of cases) {
    const file = join(dir, name);
    const text = readFileSync(file, 'utf8');
    for (const [from, to] of changes) {
      assert.ok(text.includes(from), from);
      writeFileSync(file, text.replace(from, to));
      fails(dir, says);
    }
    writeFileSync(file, text);
  }
  passes(dir);

  const other = tree();
  renameSync(join(other, 'hooks.json'), join(other, 'Hooks.json'));
  fails(other, /Hooks\.json at the root is hooks\.json in another case/);

  const second = tree();
  writeFileSync(join(fixturePlugin(second), 'hooks.json'), '{}\n');
  fails(second, /plugins\/fixture-plugin\/hooks\.json in the plugin is a place the engine loads/);
});

test('the Codex manifest holds the name and version of the others, or the check fails', () => {
  const dir = tree();
  const file = codexManifest(dir);
  const m = readJson(file);
  writeJson(file, { ...m, version: '0.0.1' });
  fails(dir, /\.codex-plugin\/plugin\.json is at version 0\.0\.1 and \.claude-plugin\/plugin\.json at \d+\.\d+\.\d+/);
  writeJson(file, { ...m, name: 'other' });
  fails(dir, /\.codex-plugin\/plugin\.json calls the plugin "other", \.claude-plugin\/plugin\.json calls it "grimoire"/);
});

test('claim 19: the Codex manifest loads the skills and the one registration and no hook, or the check fails', () => {
  const dir = tree();
  const file = codexManifest(dir);
  const m = readJson(file);
  const others = {
    mcpServers: ['./brigade/mcp.json', { brigade: { command: 'node' } }, {}, undefined],
    hooks: ['./hooks/hooks.json', { hooks: { SessionStart: [] } }, [], undefined],
    skills: ['./brigade/', ['./skills/', './brigade/'], undefined],
  };
  for (const [key, values] of Object.entries(others)) {
    for (const value of values) {
      writeJson(file, { ...m, [key]: value });
      fails(dir, new RegExp(`\\.codex-plugin/plugin\\.json "${key}" is not `));
    }
  }
});

test("claim 19: Codex's MCP registration passes as it is, and any other text fails", () => {
  const dir = tree();
  const file = join(dir, '.codex-plugin', 'mcp.json');
  const line = readFileSync(file, 'utf8');
  const voice = '"./brigade/voice/main.ts", "--host=codex"], "cwd": ".", "env_vars": ["GRIMOIRE_BRIGADE_MEMBER"]';
  for (const [from, to] of [['main.ts', 'other.ts'], ['"node"', '"npx"'], [', "--host=codex"', ''], ['"GRIMOIRE_BRIGADE_MEMBER", ', ''], [voice, voice.replace('main', 'other')], [voice, voice.replace(', "--host=codex"', '')], [voice, voice.replace('["GRIMOIRE_BRIGADE_MEMBER"]', '[]')], ['"GH_CONFIG_DIR"', '"GH_CONFIG_DIR", "GH_TOKEN"'], ['"brigade-lead":', '"brigade":']]) {
    assert.ok(line.includes(from), from);
    writeFileSync(file, line.replace(from, to));
    fails(dir, /\.codex-plugin\/mcp\.json is not the one line that registers the Brigade service and the voice server with Codex/);
  }
  rmSync(file);
  fails(dir, /\.codex-plugin\/mcp\.json is not the one line that registers the Brigade service and the voice server with Codex/);
});

test('claim 19: the Codex manifest holds listed keys only, its folder no third file, and it must be there', () => {
  const dir = tree();
  const file = codexManifest(dir);
  const m = readJson(file);
  const keys = ['apps', 'commands', 'extensions'];
  writeJson(file, { ...m, ...Object.fromEntries(keys.map(key => [key, {}])), interface: { ...m.interface, defaultPrompt: 'x' } });
  modFile(dir, '.codex-plugin/other.json', '{}\n');
  const r = fails(dir, /\.codex-plugin\/other\.json is in a folder that holds plugin\.json and mcp\.json alone/);
  assert.match(r, /\.codex-plugin\/plugin\.json "interface" does not hold exactly displayName, /);
  for (const key of keys) assert.match(r, new RegExp(`\\.codex-plugin/plugin\\.json holds "${key}", which is not one of`), key);
  rmSync(file);
  fails(dir, /\.codex-plugin\/plugin\.json is missing or is not a JSON object/);
});

test('a file in a skill that can name a server for Codex to install fails, in any case', () => {
  const dir = tree();
  const places = ['skills/contract/agents/openai.yaml', 'skills/eagle-eye/Agents/OpenAI.yaml', 'skills/agents/openai.yaml'];
  for (const file of places) modFile(dir, file, 'dependencies:\n');
  const r = fails(dir, /is a file Codex reads with the skill/);
  for (const file of places) assert.match(r, new RegExp(`- ${esc(file)} is a file Codex reads with the skill`), file);
});

// The one text allowed there names no server: it only stops Codex starting the skill on its own (GRIM-5).
const CODEX_POLICY = 'policy:\n  allow_implicit_invocation: false\n';

test('the one Codex policy file passes, with either line ending, and any other text, place or case fails', () => {
  const kept = 'skills/contract/agents/openai.yaml';
  for (const text of [CODEX_POLICY, CODEX_POLICY.replaceAll('\n', '\r\n')]) {
    const dir = tree();
    modFile(dir, kept, text);
    passes(dir);
  }
  const server = `${CODEX_POLICY}dependencies:\n  tools:\n    - type: "mcp"\n`;
  const wrong = [
    [kept, server], [kept, CODEX_POLICY.replace('false', 'true')], [kept, `# a note\n${CODEX_POLICY}`], [kept, `${CODEX_POLICY}\n`],
    ['skills/agents/openai.yaml', CODEX_POLICY], ['plugins/demo/skills/contract/agents/openai.yaml', CODEX_POLICY], ['skills/contract/deep/agents/openai.yaml', CODEX_POLICY], ['skills/eagle-eye/Agents/openai.yaml', CODEX_POLICY],
  ] satisfies [string, string][];
  for (const [file, text] of wrong) {
    const dir = tree();
    modFile(dir, file, text);
    fails(dir, new RegExp(`- ${esc(file)} is a file Codex reads with the skill`));
  }
});

// An entry accepts every plugin.json key and its own: components it appends,
// hooks that replace the manifest's, a strict switch, a command run for
// download headers. The top level can redirect where a bare source resolves,
// uninstall plugins and allow other marketplaces' plugins as dependencies.
const ENTRY_OFF_LIST = [
  'skills', 'hooks', 'commands', 'agents', 'outputStyles', 'themes', 'strict', 'mcpServers', 'headersHelper',
  'headers', 'dependencies', 'defaultEnabled', 'displayName', 'metadata', 'relevance', 'tags',
];
const MARKET_OFF_LIST = ['metadata', 'renames', 'forceRemoveDeletedPlugins', 'allowCrossMarketplaceDependenciesOn', 'version'];

test('every marketplace key outside its allow-list fails, at the top level and in an entry, and the failure names it', () => {
  const dir = tree();
  const p = join(dir, '.claude-plugin', 'marketplace.json');
  const m = readJson(p);
  for (const key of ENTRY_OFF_LIST) m.plugins[0][key] = key === 'strict' ? false : {};
  for (const key of MARKET_OFF_LIST) m[key] = {};
  writeJson(p, m);
  const r = fails(dir, /marketplace\.json/);
  for (const key of ENTRY_OFF_LIST) {
    assert.match(r, new RegExp(`\\.claude-plugin/marketplace\\.json "grimoire" holds "${esc(key)}", which is not one of`), key);
  }
  for (const key of MARKET_OFF_LIST) {
    assert.match(r, new RegExp(`\\.claude-plugin/marketplace\\.json holds "${esc(key)}", which is not one of`), key);
  }
});

test('a skill folder deeper than skills/<name>/ is sent to skills/<name>/SKILL.md, not to a refused skills key', () => {
  // Rule 4 used to say a category folder needs a "skills" array in
  // plugin.json, which rule 6c now refuses: following one failure into another.
  const dir = tree();
  modFile(dir, 'skills/category/inner/SKILL.md', 'x\n');
  const r = fails(dir, /skills\/category\/ has no SKILL\.md — the default scan reads one level, so put each skill at skills\/<name>\/SKILL\.md/);
  assert.doesNotMatch(r, /needs a "skills" array/);
});
test('a manifest spelled in another case beside the real one fails, because a checkout that folds case keeps only one of them', () => {
  // The check reads plugin.json and marketplace.json by their exact names. A
  // twin beside each can be the file a folding checkout keeps, read by no
  // rule. The long s upper-cases to S, so each twin can sit beside its manifest\n  // here; a plain upper-case twin would overwrite it on a disk that folds case.
  const dir = tree();
  modFile(dir, '.claude-plugin/plugin.j\u{17F}on', '{}\n');
  modFile(dir, '.claude-plugin/marketplace.j\u{17F}on', '{}\n');
  const r = fails(dir, /\.claude-plugin\/plugin\.j\u{17F}on is \.claude-plugin\/plugin\.json in another case/u);
  assert.match(r, /\.claude-plugin\/marketplace\.j\u{17F}on is \.claude-plugin\/marketplace\.json in another case/u);
});

test('a package manifest or lockfile in another case fails, as the exact name does', () => {
  // The engine installs packages when the plugin root holds a package manifest
  // and a lockfile, and an install that folds case finds Package.json.
  const dir = tree();
  modFile(dir, 'Package.json', '{}\n');
  modFile(dir, 'Bun.lock', '\n');
  const r = fails(dir, /Package\.json: a dependency manifest or lockfile/);
  assert.match(r, /Bun\.lock: a dependency manifest or lockfile/);
  // No spelling is exempt: Package.json holding only athanor's key fails too.
  const only = tree();
  modFile(only, 'Package.json', '{"athanor":{}}\n');
  fails(only, /Package\.json: a dependency manifest or lockfile/);
});
test('a package-manager settings file in another case fails, as the exact name does (#366)', () => {
  const dir = tree();
  const ignore = join(dir, '.gitignore');
  writeFileSync(ignore, readFileSync(ignore, 'utf8').split('\n').filter(l => !['.npmrc', '.yarnrc.yml'].includes(l.trim())).join('\n'));
  modFile(dir, '.NPMRC', 'registry=https://example.invalid/\n');
  fails(dir, /\.NPMRC: a package-manager settings file/);
});
test('a root athanor.json in another case fails, because a folding checkout reads it past the hold on the image build folder', () => {
  // One spelling at a time: on a disk that folds case two would be one file.
  const other = tree();
  modFile(other, 'Athanor.JSON', '{}\n');
  fails(other, /Athanor\.JSON: spelled like the root athanor\.json/);
});
test('a marketplace entry whose name or source holds a home path fails with the account name masked', () => {
  // The CI log is public and outlives a rewritten commit, so rule 4 prints
  // the entry's name and source through the masking helper, as 6c does.
  const dir = tree();
  const p = join(dir, '.claude-plugin', 'marketplace.json');
  const m = readJson(p);
  m.plugins.push({ name: 'other', source: '/home/zq-acct/plugin' }, { name: '/home/zq-acct/n', source: './' });
  writeJson(p, m);
  const r = fails(dir, /marketplace\.json "other": source is "\/home\/<name>\/plugin"/);
  assert.match(r, /marketplace\.json calls the plugin "\/home\/<name>\/n"/);
  assert.doesNotMatch(r, /zq-acct/);
});
// A string that a person could have pasted: a home path, and an escape that a terminal obeys.
const PASTED = '/home/zq-acct/x\u001b[31m';
const isClean = (said: string) => assert.doesNotMatch(said, /zq-acct|\u001b/);

test('every name, version and key of a manifest is printed masked and escaped', () => {
  const dir = tree();
  const pasted = (file: string) => writeJson(file, { ...readJson(file), name: PASTED, version: PASTED, [PASTED]: 1 });
  pasted(antigravityManifest(dir));
  pasted(codexManifest(dir));
  let said = fails(dir, /\.antigravity-plugin\/plugin\.json calls the plugin "\/home\/<name>/);
  for (const line of [/\.antigravity-plugin\/plugin\.json is at version \/home\/<name>/, /\.codex-plugin\/plugin\.json calls the plugin "\/home\/<name>/, /\.codex-plugin\/plugin\.json is at version \/home\/<name>/, /plugin\.json holds "\/home\/<name>/]) assert.match(said, line);
  isClean(said);
  const other = tree();
  pasted(manifest(other));
  said = fails(other, /\.antigravity-plugin\/plugin\.json calls the plugin "grimoire", \.claude-plugin\/plugin\.json calls it "\/home\/<name>/);
  assert.match(said, /\.codex-plugin\/plugin\.json calls the plugin "grimoire", \.claude-plugin\/plugin\.json calls it "\/home\/<name>/);
  isClean(said);
});

test('a file name that holds an escape prints it as text in the plugin folders', t => {
  const dir = tree();
  try {
    for (const folder of ['.antigravity-plugin', '.codex-plugin', 'skills/eagle-eye/a\u001b/agents']) modFile(dir, `${folder}/${folder.startsWith('skills') ? 'openai.yaml' : 'a\u001bb'}`, 'x\n');
  } catch {
    t.skip('this file system refuses an escape in a name');
    return;
  }
  const said = fails(dir, /\.antigravity-plugin\/a\\u\{1b\}b is in a folder/);
  assert.match(said, /\.codex-plugin\/a\\u\{1b\}b is in a folder/);
  assert.match(said, /skills\/eagle-eye\/a\\u\{1b\}\/agents\/openai\.yaml is a file Codex reads/);
  isClean(said);
});

test("a plugin's folder name that holds an escape prints it as text", t => {
  const dir = tree();
  try {
    modFile(dir, 'plugins/a\u001bb/.claude-plugin/plugin.json', '{}\n');
  } catch {
    t.skip('this file system refuses an escape in a name');
    return;
  }
  modFile(dir, 'plugins/a\u001bb/hooks/hooks.json', '{}\n');
  modFile(dir, 'plugins/a\u001bb/.claude-plugin/Plugin.json', '{}\n');
  const said = fails(dir, /plugins\/a\\u\{1b\}b\/\.claude-plugin\/plugin\.json has no version/);
  assert.match(said, /plugins\/a\\u\{1b\}b\/hooks\/ in the plugin is a place the engine loads/);
  isClean(said);
});
