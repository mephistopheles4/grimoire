// The plugin's own install of an ACP adapter, as a start meets it (brigade-service C16): when it installs, who waits for it, what
// a failed one leaves, and what a member on the installed adapter may do; what the plugin's own lockfiles may hold; and the oldest
// Codex an adapter takes (C163). npm and the members are stand-ins here, so nothing starts a program. ./acp.test.mts has the real
// npm, on a registry of its own.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { acpHarnesses } from './acp.ts';
import { DEFAULTS } from './names.ts';
import { MEMBER_CODE_TOOLS } from '../start.ts';
import { REFUSALS, VOICE_ROOM_SAYS } from './words.ts';
import { connect, request, voiceListener } from './stand-in.mts';
import { fakeNpm } from './fake-npm.mts';
import { ADAPTER_INFO, ADAPTER_PACKAGE, adapterShip, AGENT, asksVoice, at, becomes, claudeModes, claudeReady, claudeSetup, claudeTrust, codeToolMeta, CODEX_MODES, CODEX_PACKAGE, codexSetup, codexTrust, entry, folder, home, installed, INSTALLED_FIRST, installedVersion, LIMIT, machine, OPTIONS, plan, prompts, readUntil, recordOf, records, refusedAs, run, runClaude, seat, seen, serve, setUp, voiceCall, waitFor } from './acp-kit.mts';
import type { TestContext } from 'node:test';
import type { FakeRan, Runs } from './acp-kit.mts';

setUp();

/** An adapter's two files and the stand-in for `npm ci` that installs from them (./fake-npm.mts). */
function adapterNpm(harness?: string, adapterPackage?: string) {
  const npm = fakeNpm();
  return Object.assign(npm, adapterShip(npm, harness, adapterPackage));
}

/** A lead of a service whose Claude Code members run on an install from `npm`, and how many starts have come as far as the install. */
async function countsInstalls(t: TestContext, npm: ReturnType<typeof adapterNpm>, settings = DEFAULTS) {
  const setup = claudeSetup(t);
  claudeTrust([folder]);
  plan({ agentInfo: ADAPTER_INFO, modes: claudeModes() });
  const harnesses = setup.harnesses(null, { adapters: npm.shipped, ci: npm.ci });
  const claude = harnesses.get('claude-code')!;
  const { prepare } = claude;
  let starts = 0;
  claude.prepare = input => (starts++, prepare!(input));
  await serve(harnesses, settings);
  return { lead: await connect(at, { folder }), atInstall: () => starts };
}

test('a new install goes in beside the old one and takes its place once whole; a failed one leaves the old one to its members', LIMIT, async t => {
  const npm = adapterNpm();
  npm.ship(npm.publish('0.117.1'));
  const { lead } = await claudeReady(t, {}, { adapters: npm.shipped, ci: npm.ci }, null);
  assert.match(await runClaude(lead), /^Started worker/);
  await becomes('idle');

  npm.ship({ ...npm.publish('0.117.2'), integrity: `sha512-${Buffer.alloc(64).toString('base64')}` });
  assert.equal(await runClaude(lead, { name: 'second' }), `Refused: ${REFUSALS.claudeInstall}.`);
  assert.deepEqual([installedVersion(), existsSync(`${installed()}.new`), existsSync(`${installed()}.old`)], ['0.117.1', false, false]);
  await lead.call('send', { member: 'worker', message: 'say still here' });
  await readUntil(lead, 'still here');

  // While the next one installs, the old one stays where it is.
  npm.ship(npm.publish('0.117.3'));
  let release!: (value?: unknown) => void;
  npm.held = new Promise(resolve => (release = resolve));
  const third = runClaude(lead, { name: 'third' });
  await waitFor('npm asks for the new package', () => npm.asked.some(path => path.endsWith('0.117.3.tgz')));
  assert.equal(installedVersion(), '0.117.1');
  release();
  assert.ok((await third).includes(INSTALLED_FIRST));
  assert.deepEqual([installedVersion(), existsSync(`${installed()}.new`), existsSync(`${installed()}.old`)], ['0.117.3', false, false]);
});

test('a start refused for its name, for a worktree that is there or for its depth runs no npm, and one that waited on an install is still refused for its name', LIMIT, async t => {
  const npm = adapterNpm();
  npm.ship(npm.publish('0.117.1'));
  const { lead, atInstall } = await countsInstalls(t, npm, { ...DEFAULTS, maxDepth: 1 });
  assert.match(await runClaude(lead), /^Started worker/);
  // A start that passed every check would install this one.
  npm.ship(npm.publish('0.117.2'));
  assert.match(await runClaude(lead), /^Refused: name: /);
  mkdirSync(join(folder, '.claude', 'worktrees', 'there'), { recursive: true });
  assert.match(await runClaude(lead, { name: 'there' }), /^Refused: name: /);
  // The harness's own checks pass this one, and the service refuses it.
  const member = await connect(at, { folder, member: recordOf().id });
  assert.equal(await runClaude(member, { name: 'deeper' }), refusedAs(REFUSALS.depth));
  assert.equal(npm.runs.length, 1);
  // This one passed every check, and installed the lockfile shipped since.
  assert.match(await runClaude(lead, { name: 'second' }), /^Started second/);
  assert.equal(npm.runs.length, 2);

  // Two starts under one name wait on one install: the name is checked again once it is done.
  npm.ship(npm.publish('0.117.3'));
  let release!: (value?: unknown) => void;
  npm.held = new Promise(resolve => (release = resolve));
  const both = [runClaude(lead, { name: 'third' }), runClaude(lead, { name: 'THIRD' })];
  await waitFor('npm asks for the package', () => npm.asked.some(path => path.endsWith('0.117.3.tgz')));
  await waitFor('both wait on the install', () => atInstall() === 4);
  release();
  const said = await Promise.all(both);
  assert.deepEqual(said.map(text => (text.startsWith('Started ') ? 'started' : text)).sort(), [`Refused: ${REFUSALS.name}.`, 'started'].sort(), said.join(' | '));
  assert.equal(npm.runs.length, 3);
});

test("brigade-service C31: under the plugin's own install of the adapter, a Claude Code member's request for a member code tool of its own brigade server is allowed once at once, and a look-alike is held", LIMIT, async t => {
  const call = { kind: 'other', title: 'Run it', rawInput: { file: 'a.ts' } };
  const asked = (request: ReturnType<typeof codeToolMeta> | { name: string }) => ({ call, options: OPTIONS, request });
  const allowed = MEMBER_CODE_TOOLS.map(tool => asked(codeToolMeta(`mcp__brigade__${tool}`)));
  const held = [
    // Another server's tool of the same name, and the same name from a server a repository or the owner configured.
    asked(codeToolMeta('mcp__other__code_rename', { name: 'other', source: 'dynamic' })),
    asked(codeToolMeta('mcp__brigade__code_rename', { name: 'brigade', source: 'project' })),
    asked(codeToolMeta('mcp__brigade__code_rename', { name: 'brigade', source: 'user' })),
    // The name with no server named, and a server whose name is not the tool name's.
    asked(codeToolMeta('mcp__brigade__code_rename', null)),
    asked(codeToolMeta('mcp__brigade__code_rename', { name: 'other', source: 'dynamic' })),
    // A brigade tool that is not a code tool, and a longer name.
    asked(codeToolMeta('mcp__brigade__start')),
    asked(codeToolMeta('mcp__brigade__code_rename_extra')),
    // The name only where the member's own text shapes it: the title, the input, or Antigravity's field.
    { call: { ...call, title: 'mcp__brigade__code_rename' }, options: OPTIONS },
    { call: { ...call, rawInput: { tool: 'mcp__brigade__code_rename' } }, options: OPTIONS },
    asked({ name: 'mcp_brigade_code_rename' }),
    // With no allow once to pick.
    { call, options: OPTIONS.filter(option => option.kind !== 'allow_once'), request: codeToolMeta('mcp__brigade__code_rename') },
  ];
  const npm = adapterNpm();
  npm.ship(npm.publish('0.117.1'));
  const { lead } = await claudeReady(t, { asks: [...allowed, ...held] }, { adapters: npm.shipped, ci: npm.ci }, null);
  const answers = () => seen().filter(message => message.id === 'p1' && message.result).map(message => message.result.outcome.optionId);
  const ask = async (n: number) => {
    await becomes('idle');
    await lead.call('send', { member: 'worker', message: `ask ${n}` });
  };

  assert.match(await runClaude(lead), /^Started worker/);
  for (const n of allowed.keys()) {
    await ask(n);
    // Nobody answers here, so a request that is held never gets its answer.
    await waitFor(`ask ${n} is answered`, () => answers().length === n + 1);
    assert.equal(answers().at(-1), 'yes');
    assert.deepEqual([recordOf().request, recordOf().answered ?? []], [undefined, []]);
  }
  for (const n of held.keys()) {
    const denied = prompts().filter(text => text.endsWith('Not now.')).length;
    await ask(allowed.length + n);
    await becomes('waiting');
    assert.match(await lead.call('answer', { request: recordOf().request.id, decision: 'deny', reason: 'Not now.' }), /^Denied request/);
    await waitFor(`held ${n} has its reason`, () => prompts().filter(text => text.endsWith('Not now.')).length === denied + 1);
  }
  assert.ok(!answers().slice(allowed.length).includes('yes'));
});

// Holds brigade-service C168, brigade-service C169.
test("GRIM-623 claim 17: a Claude Code member in the voice room speaks with no permission request, and any other such call is denied and never held", LIMIT, async t => {
  const asked = (request: ReturnType<typeof codeToolMeta>) => ({ call: voiceCall, options: OPTIONS, request });
  const asks = {
    sure: [asked(codeToolMeta('mcp__brigade__voice_room'))],
    others: [asked(codeToolMeta('mcp__other__voice_room', { name: 'other', source: 'dynamic' })), asked(codeToolMeta('mcp__brigade__voice_room', { name: 'brigade', source: 'project' })), { call: { ...voiceCall, title: 'mcp__brigade__voice_room' }, options: OPTIONS }],
  };
  const npm = adapterNpm();
  npm.ship(npm.publish('0.117.1'));
  const { lead } = await claudeReady(t, { asks: [...asks.sure, ...asks.others] }, { adapters: npm.shipped, ci: npm.ci }, null);
  await asksVoice(t, lead, 'claude-code', asks, true);
});

test("brigade-service C16: with no agents.codex, the first start installs the plugin's lockfile, runs it on the installed Codex and says so; a later start installs nothing", LIMIT, async t => {
  const { codex } = codexSetup(t);
  codexTrust(entry(folder));
  plan({ modes: CODEX_MODES });
  const npm = adapterNpm('codex', CODEX_PACKAGE);
  npm.ship(npm.publish('2.17.0'));
  await serve(acpHarnesses(DEFAULTS, at.folder, home, { adapters: npm.shipped, ci: npm.ci, machine }));
  const lead = await connect(at, { folder });

  const said = await run(lead, { harness: 'codex' });
  assert.ok(said.startsWith('Started worker: ') && said.includes(` ${INSTALLED_FIRST} `), said);
  assert.deepEqual(npm.runs, [`${installed('codex')}.new`]);
  assert.deepEqual([seen()[0].member, seen()[0].codex], [recordOf().id, codex], "the installed adapter's file ran, with the owner's Codex");
  await becomes('idle');

  const again = await run(lead, { harness: 'codex', name: 'second' });
  assert.ok(again.startsWith('Started second: ') && !again.includes(INSTALLED_FIRST), again);
  assert.equal(npm.runs.length, 1);

  // A Codex member on the plugin's own adapter can be in the voice room (C169).
  const listener = await voiceListener(home);
  t.after(() => (rmSync(join(home, '.grimoire', 'incantation'), { recursive: true, force: true }), listener.close()));
  assert.equal(await lead.call('voice_room', { do: 'invite', chat: 'worker', name: 'Chef' }), VOICE_ROOM_SAYS.in('Chef'));
});

type CodexState = { said?: string; exitCode?: number; asked?: string[] };
/** A runner that answers `codex --version` with `state.said`, or fails with none. */
const codexSays = (state: CodexState) => async (argv: string[]): Promise<FakeRan> => {
  state.asked = argv;
  if (state.said === undefined) throw new Error('spawn failed');
  return { exitCode: state.exitCode ?? 0, stdout: state.said, isStdoutTruncated: false };
};
const TOO_OLD = 'Refused: harness: Codex is 0.165.9, and its adapter needs 0.166.0 or newer.';

// Holds brigade-service C163.
test('GRIM-616: a Codex older than the minimum in the package.json of the adapter the owner named is refused before anything is made, and any other starts', LIMIT, async t => {
  const { codex } = codexSetup(t);
  codexTrust(entry(folder));
  plan({ modes: CODEX_MODES });
  const adapter = join(seat, 'own', 'dist', 'index.js');
  mkdirSync(dirname(adapter), { recursive: true });
  writeFileSync(adapter, `process.argv.splice(2, 0, ${JSON.stringify(seat)});\nawait import(${JSON.stringify(pathToFileURL(AGENT).href)});\n`);
  const needs = (minimumCodexVersion: unknown) => writeFileSync(join(seat, 'own', 'package.json'), JSON.stringify({ type: 'module', minimumCodexVersion }));
  const state: CodexState = {};
  await serve(acpHarnesses({ ...DEFAULTS, agents: { codex: [process.execPath, adapter] } }, at.folder, home, { runs: codexSays(state) as unknown as Runs, machine }));
  const lead = await connect(at, { folder });

  needs('0.166.0');
  state.said = 'codex-cli 0.165.9\n';
  const { content } = await lead.ask('tools/call', { name: 'start', arguments: request({ harness: 'codex', name: 'old', folder }) });
  assert.equal(content[0].text, `${TOO_OLD}\nNEXT: Ask the owner to update Codex to 0.166.0 or newer, then start it again.`);
  assert.deepEqual(state.asked, [codex, '--version']);
  assert.deepEqual([seen(), records(), existsSync(join(folder, '.claude', 'worktrees', 'old'))], [[], [], false]);

  let count = 0;
  const starts = async (why: string) => {
    const name = `ok-${++count}`;
    assert.ok((await run(lead, { harness: 'codex', name })).startsWith(`Started ${name}: `), why);
    await lead.call('stop', { member: name });
  };
  for (const said of ['codex-cli 0.166.0\n', 'codex-cli 0.1000.0\n', 'codex-cli 1.0.0\n']) await starts((state.said = said));
  // Its version is not known: what it says is in another form, is a source build's, or did not come.
  for (const said of ['codex next\n', 'codex-cli 0.0.0\n', undefined]) await starts(`unknown: ${(state.said = said)}`);
  state.said = 'codex-cli 0.165.9\n';
  state.exitCode = 1;
  await starts('it failed');
  state.exitCode = 0;
  for (const minimum of [undefined, 'latest', 166]) {
    needs(minimum);
    await starts(`minimum: ${minimum}`);
  }
});

// Holds brigade-service C163.
test("GRIM-616: the plugin's own adapter gives its minimum once it is installed, and an older Codex is refused with nothing started", LIMIT, async t => {
  codexSetup(t);
  codexTrust(entry(folder));
  plan({ modes: CODEX_MODES });
  const npm = adapterNpm('codex', CODEX_PACKAGE);
  npm.ship(npm.publish('2.17.0', { minimumCodexVersion: '0.166.0' }));
  const state = { said: 'codex-cli 0.165.9\n' };
  await serve(acpHarnesses(DEFAULTS, at.folder, home, { adapters: npm.shipped, ci: npm.ci, runs: codexSays(state) as unknown as Runs, machine }));
  const lead = await connect(at, { folder });

  assert.equal(await run(lead, { harness: 'codex' }), TOO_OLD);
  assert.deepEqual([npm.runs.length, seen(), records()], [1, [], []]);
  state.said = 'codex-cli 0.166.0\n';
  assert.match(await run(lead, { harness: 'codex' }), /^Started worker: /);
  assert.equal(npm.runs.length, 1);
});

// The attacker is a later change to a lockfile, which crosses the install boundary of "Code that runs".
for (const [harness, adapterPackage, version] of [['claude-code', ADAPTER_PACKAGE, '0.117.1'], ['codex', CODEX_PACKAGE, '2.17.0']]) test(`brigade-service C16: the plugin's ${harness} lockfile pins every package to the registry by its sha512, with no link, git or file source and no install script`, () => {
  const shipped = join(import.meta.dirname, '..', 'adapters', harness);
  const manifest = JSON.parse(readFileSync(join(shipped, 'adapter-package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(join(shipped, 'adapter-package-lock.json'), 'utf8'));
  assert.deepEqual(manifest.dependencies, { [adapterPackage]: version });
  assert.deepEqual(lock.packages[''].dependencies, manifest.dependencies);
  const entries = Object.entries<{ integrity?: string; resolved?: string; link?: boolean; hasInstallScript?: boolean; version?: string }>(lock.packages).filter(([path]) => path !== '');
  assert.ok(entries.length > 0 && entries.every(([path]) => path.startsWith('node_modules/')));
  for (const [path, entry] of entries) {
    assert.match(entry.integrity ?? '', /^sha512-[A-Za-z0-9+/]{86}==$/, path);
    assert.ok(typeof entry.resolved === 'string' && entry.resolved.startsWith('https://registry.npmjs.org/'), path);
    assert.ok(!entry.link && !entry.hasInstallScript, path);
    assert.ok(!/^(git|file|link)[+:]/.test(entry.version ?? ''), path);
  }
  assert.equal(lock.packages[`node_modules/${adapterPackage}`].version, version);
  assert.ok(Object.values(lock.packages[`node_modules/${adapterPackage}`].bin).includes('dist/index.js'), 'the file the service runs');
  if (harness !== 'codex') return;
  // The install leaves out what is optional: so the programs that Codex's own package brings, one a system, must be.
  const programs = Object.keys(lock.packages['node_modules/@openai/codex'].optionalDependencies);
  assert.ok(programs.length > 0);
  for (const name of programs) assert.equal(lock.packages[`node_modules/${name}`].optional, true, name);
});

test('two starts at once run one install, and both wait for it', LIMIT, async t => {
  const npm = adapterNpm();
  npm.ship(npm.publish('0.117.1'));
  let release!: (value?: unknown) => void;
  npm.held = new Promise(resolve => (release = resolve));
  const { lead, atInstall } = await countsInstalls(t, npm);
  const both = Promise.all([runClaude(lead), runClaude(lead, { name: 'second' })]);
  // Each has passed every check, and npm has asked for the package.
  await waitFor('both starts are at the install', () => atInstall() === 2 && npm.asked.some(path => path.endsWith('.tgz')));
  release();
  const [first, second] = await both;
  assert.ok(first.startsWith('Started worker: ') && second.startsWith('Started second: '), `${first}\n${second}`);
  // Both waited for the one install, and each says so.
  assert.ok(first.includes(` ${INSTALLED_FIRST} `) && second.includes(` ${INSTALLED_FIRST} `), `${first}\n${second}`);
  assert.equal(npm.runs.length, 1);
});
