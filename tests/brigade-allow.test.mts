// The command that writes a person's allow rules for Brigade's tools (brigade/allow-rules.ts, brigade/allow.mts), each
// time in a made-up home. Which tools the service offers is held to the list in brigade/service/claude-panel.test.mts.

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAllow } from '../brigade/allow-rules.ts';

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
    const code = await runAllow(words, { home, config, print: line => said.push(line), ask });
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
  assert.match(said.slice(0, said.indexOf(SEND)), /start and message sessions\s+without your Allow/);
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
  const { status, stdout } = spawnSync(process.execPath, [program, 'add'], { input: 'yes\n', encoding: 'utf8', timeout: 90_000, env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: config } });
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
