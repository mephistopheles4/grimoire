// The command that writes a person's allow rules for Brigade's tools (brigade/allow-rules.ts, brigade/allow.mts), each
// time in a made-up home. Which tools the service offers is held to the list in brigade/service/claude-panel.test.mts.

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { askCodex } from '../brigade/allow-codex.ts';
import { CODEX_ASKS, runAllow } from '../brigade/allow-rules.ts';

const KEY = 'sk-made-up-0123456789';
const OWN = { env: { TOKEN: KEY }, permissions: { deny: ['Bash(rm *)'], allow: ['Bash(ls)', `Bash(curl -H ${KEY})`], ask: [] }, model: 'opus' };
const SEND = 'mcp__plugin_grimoire_brigade__send';
const OF_MEMBER = 'mcp__brigade__send';

const homes: string[] = [];
afterEach(() => homes.splice(0).forEach(home => rmSync(home, { recursive: true, force: true })));

function person(settings?: string) {
  const home = mkdtempSync(join(tmpdir(), 'allow-'));
  homes.push(home);
  const config = join(home, '.claude');
  const file = join(config, 'settings.json');
  mkdirSync(config);
  if (settings !== undefined) writeFileSync(file, settings);
  const run = async (words: string[], answer?: string | (() => string)) => {
    const said: string[] = [];
    const ask = answer === undefined ? undefined : async () => (typeof answer === 'string' ? answer : answer());
    const fake = fileURLToPath(new URL('../brigade/fake-codex-settings.mts', import.meta.url));
    const codex = (method: string, params: object) => askCodex(home, method, params, [process.execPath, '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', fake]);
    const code = await runAllow(words, { home, config, codexHome: join(home, '.codex'), print: line => said.push(line), ask, codex });
    return { code, said: said.join('\n') };
  };
  return { home, config, file, run, text: () => readFileSync(file, 'utf8'), allowed: (): string[] => JSON.parse(readFileSync(file, 'utf8')).permissions.allow };
}

const written = JSON.stringify(OWN, null, 2) + '\n';

// Holds brigade-service C196.
test('GRIM-818: with no word the command shows each rule and what it ends, and changes no file', async () => {
  const { file, run, text, config } = person(written);
  const { code, said } = await run([]);
  assert.equal(code, 0);
  assert.match(said, new RegExp(`${SEND}\\b.*: \\S`));
  assert.equal(text(), written);
  assert.deepEqual(readdirSync(config), ['settings.json']);
  assert.ok(existsSync(file));
});

// Holds brigade-service C196.
test('GRIM-818: add writes each rule once on a typed yes, keeps all else, and remove takes them out again', async () => {
  const { run, text, allowed, config } = person(written);
  assert.equal((await run(['add'], 'yes')).code, 0);
  const rules = allowed().slice(2);
  assert.ok(rules.includes(SEND));
  assert.equal(new Set(rules).size, rules.length);
  for (const rule of rules) assert.match(rule, /^mcp__(plugin_grimoire_)?brigade__[a-z_]+$/);
  const { permissions, ...rest } = JSON.parse(text());
  assert.deepEqual({ ...rest, permissions: { ...permissions, allow: OWN.permissions.allow } }, OWN);
  const once = text();
  assert.equal((await run(['add'], 'yes')).code, 0);
  assert.equal(text(), once);
  assert.equal((await run(['remove'], 'yes')).code, 0);
  assert.equal(text(), written);
  assert.deepEqual(readdirSync(config), ['settings.json']);
});

// Holds brigade-service C196.
test("GRIM-818: the list covers a member's tools by the service's own names, says so first, and holds none that a member is not offered", async () => {
  const { run, allowed } = person('{}');
  const { said } = await run(['add'], 'yes');
  assert.match(said.slice(0, said.indexOf(SEND)), /start and message\s+sessions without your Allow/);
  assert.ok(allowed().includes(OF_MEMBER));
  assert.ok(!allowed().includes('mcp__brigade__restart'));
  await run(['remove'], 'yes');
  assert.deepEqual(allowed(), []);
});

// Holds brigade-service C197.
test('GRIM-818: any answer but yes, and no terminal, write nothing', async () => {
  const { run, text } = person(written);
  for (const word of ['add', 'remove']) {
    if (word === 'remove') await run(['add'], 'yes');
    const before = text();
    for (const answer of ['', 'y', 'no', 'yes please']) await run([word], answer);
    const { code, said } = await run([word]);
    assert.equal(code, 1);
    assert.match(said, /\nNEXT: .*terminal/);
    assert.equal(text(), before);
  }
});

// Holds brigade-service C197.
test('GRIM-818: the program itself asks nobody without a terminal, and writes nothing', () => {
  const { home, config, text } = person(written);
  const program = fileURLToPath(new URL('../brigade/allow.mts', import.meta.url));
  const { status, stdout } = spawnSync(process.execPath, [program, 'add'], { input: 'yes\n', encoding: 'utf8', timeout: 90_000, env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: config, CODEX_HOME: join(home, '.codex') } });
  assert.equal(status, 1);
  assert.match(stdout, /\nNEXT: .*terminal/);
  assert.equal(text(), written);
});

// Holds brigade-service C197.
test('GRIM-818: a file of another shape is left as it is, and nothing of it is printed', async () => {
  for (const broken of [`{ "env": "${KEY}" `, `["${KEY}"]`, `{ "permissions": "${KEY}" }`, `{ "permissions": { "allow": "${KEY}" } }`]) {
    const { run, text } = person(broken);
    for (const word of ['add', 'remove']) {
      const { code, said } = await run([word], 'yes');
      assert.equal(code, 1, broken);
      assert.match(said, /\nNEXT: /);
      assert.ok(!said.includes(KEY.slice(3)), broken);
      assert.equal(text(), broken);
    }
  }
  const { said } = await person(written).run([]);
  assert.ok(!said.includes(KEY));
});

// Holds brigade-service C197.
test('GRIM-818: a file that changed after it was shown is not written', async () => {
  const { run, file, text } = person(written);
  const { code, said } = await run(['add'], () => (writeFileSync(file, '{"model":"sonnet"}'), 'yes'));
  assert.equal(code, 1);
  assert.match(said, /changed.*\nNEXT: /);
  assert.equal(text(), '{"model":"sonnet"}');
});

test('GRIM-818: a person with no settings file gets one, and one without Claude Code gets nothing', async () => {
  const fresh = person();
  assert.equal((await fresh.run(['add'], 'yes')).code, 0);
  assert.ok(fresh.allowed().includes(SEND));
  const without = person();
  rmSync(without.config, { recursive: true });
  assert.equal((await without.run(['add'], 'yes')).code, 1);
  assert.ok(!existsSync(without.config));
});

test('GRIM-818: a link is followed to its file, which keeps its rights', { skip: process.platform === 'win32' && 'links and rights are POSIX here' }, async () => {
  const { home, file, run, allowed } = person();
  const real = join(home, 'dotfiles.json');
  writeFileSync(real, written);
  chmodSync(real, 0o640);
  symlinkSync(real, file);
  await run(['add'], 'yes');
  assert.ok(lstatSync(file).isSymbolicLink());
  assert.ok(allowed().includes(SEND));
  assert.equal(statSync(real).mode & 0o777, 0o640);
});

test("GRIM-818: a wider rule of the person's own stays, and the command says that it is there", async () => {
  const wide = 'mcp__plugin_grimoire_brigade__*';
  const { run, allowed } = person(JSON.stringify({ permissions: { allow: [wide] } }));
  await run(['add'], 'yes');
  const { said } = await run(['remove'], 'yes');
  assert.match(said, /rule of your own/);
  assert.deepEqual(allowed(), [wide]);
});

test('GRIM-818: a word it does not know is refused with the usage', async () => {
  for (const words of [['ad'], ['add', '--members'], ['add', 'remove']]) {
    const { code, said } = await person(written).run(words, 'yes');
    assert.equal(code, 1);
    assert.match(said, /\nNEXT: /);
  }
});

// --- Antigravity ---------------------------------------------------------------------------------------------------

const AGY = 'mcp(grimoire_brigade/send)';
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));

// Holds brigade-service C196.
test("GRIM-818: Antigravity's two lists get the rules, the app's in the form that it writes, and lose them again", async () => {
  const { home, run } = person(written);
  const cli = join(home, '.gemini', 'antigravity-cli', 'settings.json');
  const app = join(home, '.gemini', 'config', 'config.json');
  mkdirSync(join(home, '.gemini', 'antigravity-cli'), { recursive: true });
  mkdirSync(join(home, '.gemini', 'config'));
  writeFileSync(cli, JSON.stringify({ trustedWorkspaces: ['/a'], permissions: { deny: ['x'] } }));
  const before = { userSettings: { theme: 'a & b', globalPermissionGrants: { allow: ['command(ls)'], deny: [] } }, other: 1 };
  writeFileSync(app, JSON.stringify(before));
  assert.equal((await run(['add', '--app=antigravity'], 'yes')).code, 0);
  assert.deepEqual(read(cli).trustedWorkspaces, ['/a']);
  for (const list of [read(cli).permissions.allow, read(app).userSettings.globalPermissionGrants.allow]) {
    assert.ok(list.includes(AGY) && list.includes('mcp(brigade/send)'));
    assert.ok(list.every((rule: string) => rule === 'command(ls)' || /^mcp\((grimoire_)?brigade\/[a-z_]+\)$/.test(rule)));
    assert.equal(new Set(list).size, list.length);
  }
  assert.match(readFileSync(app, 'utf8'), /a \\u0026 b/);
  await run(['remove', '--app=antigravity'], 'yes');
  assert.deepEqual(read(app), before);
  assert.deepEqual(read(cli).permissions, { deny: ['x'], allow: [] });
});

test("GRIM-818: a file of Antigravity's app that is not there is not made, and a broken one keeps no other app from its rules", async () => {
  const { home, run, allowed } = person(written);
  mkdirSync(join(home, '.gemini', 'antigravity-cli'), { recursive: true });
  mkdirSync(join(home, '.gemini', 'config'));
  writeFileSync(join(home, '.gemini', 'antigravity-cli', 'settings.json'), `{"${KEY}`);
  const { code, said } = await run(['add'], 'yes');
  assert.equal(code, 1);
  assert.ok(!said.includes(KEY.slice(3)));
  assert.deepEqual(readdirSync(join(home, '.gemini', 'config')), []);
  assert.ok(allowed().includes(SEND));
});

// --- Codex ---------------------------------------------------------------------------------------------------------

/** A person with Codex, whose stand-in keeps its settings as JSON in `state.json` (brigade/fake-codex-settings.mts). */
function withCodex(state: object) {
  const one = person(written);
  mkdirSync(join(one.home, '.codex'));
  const path = join(one.home, '.codex', 'state.json');
  writeFileSync(path, JSON.stringify({ version: 'v1', config: {}, ...state }));
  const tools = () => read(path).config.plugins['grimoire@mephistopheles4'].mcp_servers['brigade-lead'].tools;
  return { ...one, path, tools };
}
const inPlugin = (tools: object) => ({ config: { model: KEY, plugins: { 'grimoire@mephistopheles4': { mcp_servers: { 'brigade-lead': { tools } } } } } });

// Holds brigade-service C196.
test('GRIM-818: Codex writes the rules that it would ask about, keeps what the person set, and takes them out', async () => {
  const mine = { stop: { approval_mode: 'prompt' }, send: { enabled: true } };
  const { run, tools } = withCodex(inPlugin(mine));
  const { code, said } = await run(['add', '--app=codex'], 'yes');
  assert.equal(code, 0);
  assert.match(said, /another way/);
  assert.ok(!said.includes(KEY));
  assert.deepEqual(tools().stop, { approval_mode: 'prompt' });
  assert.deepEqual(tools().send, { enabled: true, approval_mode: 'approve' });
  assert.deepEqual(Object.keys(tools()).sort(), [...CODEX_ASKS].sort());
  await run(['remove', '--app=codex'], 'yes');
  assert.deepEqual(tools(), mine);
});

// Holds brigade-service C197.
test("GRIM-818: looking starts no Codex, and Codex's refusal or a change since the look is told in fixed words", async () => {
  const { home, run, path } = withCodex({ fails: 'read' });
  assert.equal((await run([])).code, 0);
  assert.ok(!existsSync(join(home, '.codex', 'started')));
  const refused = await run(['add', '--app=codex'], 'yes');
  assert.equal(refused.code, 1);
  assert.match(refused.said, /\nNEXT: /);
  assert.ok(!refused.said.includes('secret'));
  writeFileSync(path, JSON.stringify({ version: 'v1', config: {} }));
  const late = await run(['add', '--app=codex'], () => (writeFileSync(path, JSON.stringify({ version: 'v2', config: {} })), 'yes'));
  assert.equal(late.code, 1);
  assert.match(late.said, /did not confirm.*\nNEXT: /);
  assert.deepEqual(read(path), { version: 'v2', config: {} });
});
