// How a member on an ACP agent starts and how the lead stops it: which folder, model, effort, mode and harness pass, what the
// agent is given, Remote Control, and the order of a stop. These are the service's own decisions, so nothing here starts a
// program: ./acp-turns.test.mts says what the stand-in does not notice, and ./acp.test.mts has the real programs and git.
// The claim numbers are spec 0017's, which Git keeps (docs/spec/README.md).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { acpAdapter, acpHarnesses } from './acp.ts';
import { readSettings } from './names.ts';
import { connect, request } from './stand-in.mts';
import { cutShort, sleepsAsked, until as wait } from './wait.mts';
import { REFUSALS, refusalText } from './words.ts';
import { ADAPTER_INFO, agy, at, becomes, claudeModes, claudeReady, claudeSetup, claudeTrust, CODEX_MODES, codexSetup, codexTrust, command, count, entry, folder, FREE, got, harnessesOf, hasEnded, home, INSTALLED_FIRST, isLocked, keep, leadIdOf, LIMIT, logged, machine, modes, NO_SKIP, OFFERED, offers, open, opened, plan, prompts, RC_TEXT, ready, recordOf, records, refusedAs, run, runClaude, seat, SECRET, seen, serve, setUp, STATES, statusOf, TAKEN, tempOf, told, trust, waitFor, WINDOWS, work } from './acp-kit.mts';
import type { Mcp, Offers, Plan } from './acp-kit.mts';

setUp();

// Holds brigade-service C13.
test('claim 4: an Antigravity start passes only in a folder that Antigravity\'s list of trusted folders or a project of its app names exactly', LIMIT, async () => {
  await serve(new Map([['antigravity', agy()]]));
  const lead = await connect(at, { folder });
  const start = () => run(lead, { harness: 'antigravity' });
  const inner = join(folder, 'inner');
  const sibling = folder.slice(0, -1);
  mkdirSync(inner);
  mkdirSync(sibling, { recursive: true });

  const untrusted = /^Refused: folder: the owner has not trusted this exact folder in Antigravity\.$/;
  const unread = /^Refused: folder: neither Antigravity's list of trusted folders nor its projects could be read/;
  assert.match(await start(), unread, 'no file');
  for (const text of ['{', '{}', '{"trustedWorkspaces":"all"}', '{"trustedWorkspaces":[1]}', 'null']) {
    trust(text);
    assert.match(await start(), unread, text);
  }
  for (const list of [[], [work], [inner], [sibling], [`${folder}-x`], ['.', '']]) {
    trust(list);
    assert.match(await start(), untrusted, JSON.stringify(list));
  }

  // A project of the Antigravity app, as its files name one.
  const project = (...folders: string[]) => ({ projectResources: { resources: folders.map(path => ({ gitFolder: { folderUri: address(path) } })) } });
  const address = (path: string) => pathToFileURL(path).href;
  const asEnvironment = { ...project(work), environments: { environments: [{ resources: { resources: [{ folderUri: address(folder), gitFolder: { folderUri: address(folder) } }] } }] } };
  const wrong = [
    project(work), project(inner), project(sibling), project(`${folder}-x`), asEnvironment,
    { projectResources: { resources: [{ folderUri: address(folder) }] } }, { projectResources: { resources: { gitFolder: { folderUri: address(folder) } } } },
    ...[folder, address(folder).replace('file:', 'https:'), `${address(folder)}%2Finner`, 1, null].map(folderUri => ({ projectResources: { resources: [null, { gitFolder: { folderUri } }] } })),
    '{', 'null', '{}',
  ];
  const projects = join(home, '.gemini', 'config', 'projects');
  mkdirSync(projects, { recursive: true });
  const write = (name: string, value: string | object) => writeFileSync(join(projects, name), typeof value === 'string' ? value : JSON.stringify(value));
  trust([]);
  for (const value of wrong) {
    write('a.json', value);
    assert.match(await start(), untrusted, JSON.stringify(value));
  }
  assert.deepEqual([seen(), records(), existsSync(join(folder, '.claude'))], [[], [], false]);

  // A bad project file blocks nothing the other list trusts.
  write('a.json', '{');
  trust([work, WINDOWS ? folder.toUpperCase() : folder]);
  assert.match(await start(), /^Started worker/);
  assert.equal(recordOf().harness, 'antigravity');

  // A project passes beside a bad file, and with no list of trusted folders to read.
  // On Windows the app writes the drive as `h%3A`.
  write('b.json', JSON.stringify(project(work, folder)).replace(/file:\/\/\/(\w):/g, (_, drive) => `file:///${drive.toLowerCase()}%3A`));
  trust('{');
  assert.match(await run(lead, { harness: 'antigravity', name: 'second' }), /^Started second/);
});

test('GRIM-240: ACP settings, context and turn counts reach the owner’s panel card', LIMIT, async () => {
  const leadId = '0a1b2c3d-0000-4000-8000-00000000000a';
  const conversation = 'antigravity.google/conversation_id';
  const root = 'antigravity.google/root_conversation_id';
  plan({
    offers: { efforts: { 'gpt-test': ['medium'] } },
    updates: [
      { update: { sessionUpdate: 'usage_update', used: 35000, size: 100000 } },
      { sessionId: 'some-other-session', update: { sessionUpdate: 'usage_update', used: 90000, size: 100000 } },
      { update: { sessionUpdate: 'usage_update', used: -1, size: 0 } },
    ],
    usage: { totalTokens: 900, cachedReadTokens: 400 },
  });
  await serve();
  const lead = await connect(at, { folder });
  await lead.ask('initialize', { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } });
  const meta = { [conversation]: leadId };
  await lead.call('start', request({ harness: 'fake', name: 'worker', folder, model: 'gpt-test', effort: 'medium' }), { _meta: { ...meta, [root]: leadId } });
  await becomes('idle');
  const { structuredContent } = await lead.ask('tools/call', { name: 'panel_snapshot', arguments: {}, _meta: meta });
  const { member, settings, graph } = structuredContent.cards.find(({ title }: any) => title === 'worker');
  assert.equal(member.state, 'idle');
  assert.equal(settings, 'gpt-test, medium');
  const { burn, warmUntil, ...context } = graph;
  assert.deepEqual(context, { used: 35000, full: 100000, burnByTurn: true, burnExcludesSubagents: true });
  assert.equal(typeof warmUntil, 'number', 'GRIM-531: a live member of any harness has its cache time');
  assert.equal(burn.length, 30);
  assert.equal(burn.reduce((sum: number, tokens: number) => sum + tokens, 0), 500);
  // The figure as a value, never as a substring: the record holds millisecond times and pids that can contain it (GRIM-262). A pid is left out: one can be 35000.
  const leaves = (value: unknown): unknown[] => (value && typeof value === 'object' ? Object.entries(value).flatMap(([key, field]) => (key === 'pid' ? [] : leaves(field))) : [value]);
  assert.ok(!leaves(recordOf()).some(value => String(value) === '35000'), 'usage stays in memory for the panel');
  assert.doesNotMatch(await lead.call('read', { member: 'worker' }, { _meta: { ...meta, [root]: leadId } }), /\b35000\b|gpt-test/);
  const other = { ...meta, [conversation]: '0a1b2c3d-0000-4000-8000-00000000000b' };
  const otherView = await lead.ask('tools/call', { name: 'panel_snapshot', arguments: {}, _meta: other });
  assert.deepEqual(otherView.structuredContent.cards, []);
});

// --- GRIM-449: an Antigravity member's stop closes its session ---

// Holds brigade-service C149.
test('GRIM-449: a stop of an Antigravity member cancels the turn, waits for its answer, closes the session and only then its input', LIMIT, async () => {
  const lead = await ready({ modes: OFFERED, holdsCancel: true, holdsClose: true });
  await run(lead, { harness: 'antigravity' });
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'hang' });
  await becomes('working');
  const stopping = lead.call('stop', { member: 'worker' });
  await wait(() => got('session/cancel').length === 1, 'the turn is cancelled');
  assert.equal(got('session/close').length, 0, 'not before the turn has answered');
  writeFileSync(join(seat, 'cancel-end'), '');
  await wait(() => got('session/close').length === 1, 'the session is closed');
  writeFileSync(join(seat, 'close-end'), '');
  assert.equal(await stopping, 'worker is stopped.');
  await wait(() => got('input/end').length === 1, 'its input ends');
  const order = ['session/cancel', 'cancel/answered', 'session/close', 'close/answered', 'input/end'];
  assert.deepEqual(seen().map(line => line.method).filter(m => order.includes(m)), order);
});

// Holds brigade-service C149.
test('GRIM-449: a stop of an Antigravity member whose turn never answers closes the session all the same, and ends', LIMIT, async t => {
  const lead = await ready({ modes: OFFERED });
  await run(lead, { harness: 'antigravity' });
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'hang' });
  await becomes('working');
  cutShort(t, 10000, () => got('session/cancel').length > 0, 'the turn is cancelled');
  assert.equal(await lead.call('stop', { member: 'worker' }), 'worker is stopped.');
  assert.equal(got('session/close').length, 1);
});

// Holds brigade-service C149.
test('GRIM-449: a stop of an idle Antigravity member closes its session with no cancel, and ends though the close is never answered', LIMIT, async t => {
  const lead = await ready({ modes: OFFERED, hangs: 'session/close' });
  await run(lead, { harness: 'antigravity' });
  await becomes('idle');
  cutShort(t, 5000, () => got('session/close').length > 0, 'the session is being closed');
  assert.equal(await lead.call('stop', { member: 'worker' }), 'worker is stopped.');
  assert.deepEqual([got('session/close').length, got('session/cancel').length], [1, 0]);
});

// --- S4.4: Antigravity's auto mode ---

const PLAIN = ['initialize', 'session/new', 'session/prompt'];

// Holds brigade-service C15.
test('S4.4: an Antigravity member is put in auto mode before its first prompt', LIMIT, async () => {
  const { methods, set } = await opened('antigravity', { modes: OFFERED });
  assert.deepEqual(methods, ['initialize', 'session/new', 'session/set_mode', 'session/prompt']);
  assert.deepEqual(set, [{ sessionId: 'session-1', modeId: 'auto' }]);
});

for (const [what, offered] of [['offers no auto mode', modes('default', 'accept-edits', 'yolo')], ['names no modes', undefined], ['names modes in another shape', { availableModes: [null, 'auto', { name: 'auto' }] }]]) {
  test(`S4.4: an Antigravity that ${what} starts in the mode it has`, LIMIT, async () => {
    assert.deepEqual((await opened('antigravity', { modes: offered })).methods, PLAIN);
  });
}

for (const [what, planned] of [['refuses', { errors: { 'session/set_mode': { code: -32603, message: SECRET } } }], ['never answers', { hangs: 'session/set_mode' }]] satisfies [string, Plan][]) {
  test(`S4.4: an Antigravity that ${what} the auto mode starts, and is asked for no other`, LIMIT, async t => {
    if (planned.hangs) cutShort(t, 5000);
    const { methods, set } = await opened('antigravity', { modes: OFFERED, ...planned });
    assert.equal(methods.at(-1), 'session/prompt');
    assert.deepEqual(set.map(({ modeId }) => modeId), ['auto']);
  });
}

test('S4.4: an agent the owner named keeps its own mode, one that offers auto too', LIMIT, async () => {
  assert.deepEqual((await opened('fake', { modes: OFFERED })).methods, PLAIN);
});

test('GRIM-537: an Antigravity member\'s start prompt tells it to run one shell command per call', LIMIT, async () => {
  await opened('antigravity', { modes: OFFERED });
  const prompt = got('session/prompt')[0].params.prompt[0].text;
  assert.match(prompt, /Run one shell command per call, with no &&, ; or pipes\./);
  assert.doesNotMatch(prompt, /[\r\n]/);
});

test('GRIM-537: other harnesses do not get Antigravity\'s single-shell-command line', LIMIT, async () => {
  await opened('fake', { modes: OFFERED });
  const prompt = got('session/prompt')[0].params.prompt[0].text;
  assert.doesNotMatch(prompt, /Run one shell command per call/);
});

// --- S4.8: the model and the effort ---

const settings = () => got('session/set_config_option').map(({ params }) => params);

// Holds brigade-service C15.
test('claim 34: the model is set, then an effort of that model, then the mode, before the first prompt', LIMIT, async () => {
  const offers = { efforts: { first: ['low', 'high'], second: ['high', 'max'] } };
  const { said, methods } = await opened('antigravity', { modes: OFFERED, offers }, { model: 'second', effort: 'max' });
  assert.deepEqual(methods, ['initialize', 'session/new', 'session/set_config_option', 'session/set_config_option', 'session/set_mode', 'session/prompt']);
  assert.deepEqual(settings(), [{ sessionId: 'session-1', configId: 'model', value: 'second' }, { sessionId: 'session-1', configId: 'thought_level', value: 'max' }]);
  assert.ok(said.endsWith(' Model second and effort max are set.'), said);
});

test('claim 35: a model or an effort that is not offered is refused with what is, to the caller alone', LIMIT, async () => {
  const many = Array.from({ length: 23 }, (_, i) => `model-${i}`);
  const efforts = { first: ['low', 'max'], [`an ${SECRET}`]: ['low'], 'claude-opus-5-5': ['high', 'low', 'xhigh', SECRET], ...Object.fromEntries(many.map(id => [id, []])) };
  const lead = await ready({ offers: { efforts } });
  const refused = { a: await run(lead, { name: 'a', model: 'opus' }), b: await run(lead, { name: 'b', model: 'claude-opus-5-5', effort: 'max' }) };
  assert.equal(refused.a, `Refused: its harness does not offer that model. It offers: first, claude-opus-5-5, ${many.slice(0, 18).join(', ')}, and 5 more.`);
  assert.equal(refused.b, `Refused: its harness does not offer that effort for that model. It offers: low, high, xhigh.`);
  assert.deepEqual(prompts(), []);
  const pids = seen().flatMap(({ pid }) => pid ?? []);
  assert.equal(pids.length, 2);
  await waitFor('both agents have ended', () => pids.every(hasEnded));
  for (const [name, reason] of [['a', 'model'], ['b', 'effort']]) {
    const { state, reason: kept } = recordOf(name);
    assert.deepEqual([state, kept], ['failed', reason]);
  }
  const files = ['start.log', 'service.log'].map(file => readFileSync(join(at.folder, file), 'utf8'));
  const kept = JSON.stringify([records(), files, await lead.call('status')]);
  assert.ok(kept.includes('its harness does not offer that model'));
  for (const word of ['It offers', 'claude-opus-5-5', 'xhigh', SECRET]) assert.ok(!kept.includes(word), word);
});

for (const [what, fails, sent] of [
  ['the model gets an error', { model: 'error' }, 1],
  ['the model gets no answer', { model: 'hangs' }, 1],
  // The effort asked for is one the old model lacks.
  ['the model stays the old one', { model: 'keeps' }, 1],
  ['the effort gets an error', { thought_level: 'error' }, 2],
  ['the effort stays the old one', { thought_level: 'keeps' }, 2],
] satisfies [string, { model?: string; thought_level?: string }, number][]) {
  test(`claim 36: a start fails when ${what}`, LIMIT, async t => {
    if (fails.model === 'hangs') cutShort(t, 5000, () => settings().length > 0, 'the agent is asked for the model');
    const lead = await ready({ offers: { efforts: { first: ['low'], second: ['high', 'max'] }, fails } });
    assert.equal(await run(lead, { model: 'second', effort: 'max' }), 'Refused: its harness did not take the model or the effort.');
    assert.deepEqual([recordOf().reason, settings().length, prompts()], ['unset', sent, []]);
  });
}

const NO_EFFORT = 'Effort was not passed: this harness offers none for it.';
for (const [what, offers, sentence, ids] of [
  ['a model only, which is its current one', { efforts: { opus: [] } }, `Model opus is set. ${NO_EFFORT}`, ['model']],
  ['an effort only', { efforts: { '': ['high', 'low'] } }, 'Effort low is set. Model was not passed: this harness takes its own.', ['thought_level']],
  ['no effort for the new model', { efforts: { first: ['low'], opus: [] } }, `Model opus is set. ${NO_EFFORT}`, ['model']],
  ['both, in groups', { efforts: { first: [], opus: ['low'] }, grouped: true }, 'Model opus and effort low are set.', ['model', 'thought_level']],
  ['both, with no category', { efforts: { first: [], opus: ['low'] }, bare: true }, 'Model opus and effort low are set.', ['model', 'thought_level']],
  ['efforts that are none of the five words', { efforts: { opus: ['some', 'more'] } }, `Model opus is set. ${NO_EFFORT}`, ['model']],
] satisfies [string, Offers, string, string[]][]) {
  test(`claim 37: an agent that offers ${what} gets what it offers, and the answer says which`, LIMIT, async () => {
    const { said } = await opened('fake', { offers });
    assert.ok(said.endsWith(`. ${sentence}`), said);
    assert.deepEqual(settings().map(({ configId }) => configId), ids);
  });
}

// Holds brigade-service C17.
test('claim 27: an agent the settings file names starts by its name, and its command is nowhere', LIMIT, async () => {
  const agents = { fake: command(), 'claude-code': ['x'], antigravity: ['x'], 'Bad Name': ['x'], empty: [], text: 'x', odd: ['x', 1], missing: ['no-such-program-here'], inside: [join(folder, 'agent.exe')] };
  writeFileSync(join(folder, 'agent.exe'), '');
  writeFileSync(join(at.folder, 'settings.json'), JSON.stringify({ agents }));
  const settings = readSettings(at.folder);
  // Claude Code's adapter is the owner's to name too, as Codex's is (brigade-service C16).
  assert.deepEqual(Object.keys(settings.agents), ['fake', 'claude-code', 'missing', 'inside']);
  await serve(acpHarnesses(settings, at.folder, home, { machine }));
  const lead = await connect(at, { folder });
  for (const harness of ['missing', 'inside']) assert.match(await run(lead, { harness }), /^Refused: harness: its command is not a program the service can run/);
  assert.match(await run(lead, { harness: 'antigravity' }), /^Refused: folder: neither Antigravity's list of trusted folders nor its projects could be read/, 'the real one checks trust too');
  assert.match(await run(lead, { harness: 'claude-code' }), /^Refused: harness: the command for claude-code is not a program and one full path/);
  for (const harness of ['empty', 'node', process.execPath]) assert.match(await run(lead, { harness }), /^Refused: harness: not one this service can start/);
  const answers = [await run(lead), await lead.call('status')];
  assert.match(answers[0], /^Started worker/);
  assert.deepEqual([recordOf().harness, seen()[0].args], ['fake', [SECRET]]);
  const kept = JSON.stringify([answers, records(), readFileSync(join(at.folder, 'start.log'), 'utf8')]);
  for (const word of [SECRET, 'fake-agent']) assert.ok(!kept.includes(word), word);
});

// Holds brigade-service C121.
test('GRIM-519: an agent that writes a line over the limit, or a message nested too deep, is ended, and the service runs on', LIMIT, async () => {
  await serve(new Map([['fake', acpAdapter(command(), { maxLine: 64 * 1024 }, machine)]]));
  const lead = await connect(at, { folder });
  plan({});
  await run(lead, { name: 'long' });
  await becomes('idle', 'long');
  await lead.call('send', { member: 'long', message: `long ${128 * 1024}` });
  await becomes('failed', 'long');
  assert.equal(recordOf('long').reason, 'ended');
  // 20,000 deep: the service's own handling once overflowed the stack on it, and the agent was ended. It still is.
  await run(lead, { name: 'nests' });
  await becomes('idle', 'nests');
  await lead.call('send', { member: 'nests', message: 'nest' });
  await becomes('failed', 'nests');
  assert.equal(recordOf('nests').reason, 'ended');
  // The service runs on: another member starts and goes idle.
  await run(lead, { name: 'after' });
  await becomes('idle', 'after');
});

test('S8: an agent gets its own id, and none of the git settings', LIMIT, async t => {
  const gits = ['GIT_CONFIG_GLOBAL', 'GIT_TEST_ANY'];
  const planted = [...gits, 'GRIMOIRE_TEST_KEPT'];
  const before = { ...process.env };
  t.after(() => {
    for (const name of planted) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
  });
  for (const name of planted) process.env[name] = SECRET;
  const lead = await ready({});
  for (const harness of ['antigravity', 'fake']) {
    await run(lead, { harness, name: harness });
    await becomes('idle', harness);
    const { member, variables } = seen().findLast(({ pid }) => pid);
    assert.equal(member, recordOf(harness).id);
    assert.deepEqual(gits.filter(name => variables.includes(name)), [], harness);
    assert.ok(variables.includes('GRIMOIRE_TEST_KEPT'), 'the rest of the environment stays');
  }
});

// --- Codex ---

const inDouble = (path: string, level = 'trusted') => `[projects.${JSON.stringify(path)}]\ntrust_level = "${level}"\n`;

// Holds brigade-service C13.
test('claims 39 and 40: a Codex start passes only in a folder that Codex\'s settings name exactly and trust', LIMIT, async t => {
  const { command } = codexSetup(t);
  plan({ modes: CODEX_MODES });
  await serve(harnessesOf({ codex: command }));
  const lead = await connect(at, { folder });
  const answers: string[] = [];
  const start = async (name: string) => answers[answers.push(await run(lead, { harness: 'codex', name })) - 1];
  const worktree = join(folder, '.claude', 'worktrees', 'old');
  const sibling = `${folder}-x`;
  for (const made of [worktree, sibling]) mkdirSync(made, { recursive: true });

  const unread = /^Refused: folder: Codex's settings file is missing or in a form the service does not read, so no folder passes/;
  const untrusted = /^Refused: folder: the owner has not trusted this exact folder in Codex/;
  assert.match(await start('worker'), unread, 'no file');
  const key = `[mcp_servers.x.env]\nKEY = "${SECRET}"\n`;
  for (const [text, says] of [
    // Text that is not TOML names no folder: a string left open, a table or a key given twice.
    [`${entry(folder)}note = """\n`, unread],
    [entry(folder) + inDouble(folder, 'untrusted'), unread],
    [entry(folder, 'untrusted') + inDouble(folder), unread],
    [`${entry(folder)}trust_level = "trusted"\n`, unread],
    // A multi-line string that looks like an entry is a string: a literal one, as a Windows path holds backslashes.
    [`note = '''\n${entry(folder)}'''\n`, untrusted],
    ['', untrusted],
    [entry(folder, 'untrusted'), untrusted],
    [`[projects.'${folder}']\ntrust_level = true\n`, untrusted],
    // Codex's adapter writes an entry for the worktree a member runs in.
    [entry(work) + entry(sibling) + entry(worktree), untrusted],
    [`[projects.'${folder}']\n[other]\ntrust_level = "trusted"\n`, untrusted],
  ] satisfies [string, RegExp][]) {
    codexTrust(key + text);
    assert.match(await start('worker'), says, text);
  }
  assert.deepEqual([seen(), records(), existsSync(join(folder, '.claude', 'worktrees', 'worker')), existsSync(join(at.folder, 'tmp'))], [[], [], false, false]);
  assert.deepEqual(machine!.made, [], 'no worktree was made, which would fetch first');

  const given = WINDOWS ? folder.toUpperCase() : folder;
  codexTrust(`${key}${entry(work)}[projects.'${given}'] # mine\r\ntrust_level = "trusted" # yes\r\n`);
  assert.match(await start('single'), /^Started single/);
  codexTrust(key + inDouble(folder));
  assert.match(await start('double'), /^Started double/);
  // TOML as Codex reads it: an escape in the name, and a multi-line string beside the entry.
  codexTrust(`${key}note = '''\n[x]\n'''\n${inDouble(folder).replace(/(.)"\]/, (_, last) => `\\u00${last.charCodeAt(0).toString(16)}"]`)}`);
  assert.match(await start('escaped'), /^Started escaped/);

  // With another home, Codex reads the list there, and so does the service.
  process.env.CODEX_HOME = join(work, 'codex-home');
  t.after(() => delete process.env.CODEX_HOME);
  mkdirSync(process.env.CODEX_HOME);
  writeFileSync(join(process.env.CODEX_HOME, 'config.toml'), key + entry(folder, 'untrusted'));
  assert.match(await start('worker'), untrusted);
  writeFileSync(join(process.env.CODEX_HOME, 'config.toml'), key + entry(folder));
  codexTrust('');
  assert.match(await start('elsewhere'), /^Started elsewhere/);
  assert.ok(seen().findLast(({ pid }) => pid).variables.includes('CODEX_HOME'));
  const logs = readdirSync(at.folder).filter(file => file.endsWith('.log')).map(file => readFileSync(join(at.folder, file), 'utf8'));
  assert.ok(!JSON.stringify([answers, records(), logs]).includes(SECRET));
});

test('claim 41: a Codex start whose install of the adapter fails, or with a command of the wrong shape, no adapter file or no Codex is refused with which', LIMIT, async t => {
  const { command: [node, adapter], codex } = codexSetup(t);
  codexTrust(entry(folder));
  const inside = join(folder, 'adapter.mjs');
  writeFileSync(inside, '');
  const refused = async (agents: { codex?: string[] }, says: RegExp) => {
    writeFileSync(join(at.folder, 'settings.json'), JSON.stringify({ agents }));
    // The plugin's own adapter is one that is not there, so its install fails before npm runs.
    const service = await serve(acpHarnesses(readSettings(at.folder), at.folder, home, { adapters: join(seat, 'no-adapters'), machine }));
    const lead = await connect(at, { folder });
    assert.match(await run(lead, { harness: 'codex' }), says, JSON.stringify(agents));
    await lead.close();
    await service.close();
  };
  await refused({}, /^Refused: harness: the plugin's install of the adapter for codex failed or ran past five minutes/);
  for (const wrong of [[node], [node, 'adapter.mjs'], [node, adapter, 'more']]) await refused({ codex: wrong }, /^Refused: harness: the command for codex is not a program and one full path/);
  for (const file of [`${adapter}x`, inside]) await refused({ codex: [node, file] }, /^Refused: harness: the adapter's file in the command for codex is not there, or is inside the folder/);
  rmSync(codex);
  // With none named too: the check comes before the install, which would fail here.
  for (const agents of [{}, { codex: [node, adapter] }]) await refused(agents, /^Refused: harness: Codex itself was not found/);
  // GRIM-285 F6: npm's .cmd launcher alone gets its own refusal, whose next step names an install with codex.exe.
  if (WINDOWS) {
    writeFileSync(join(dirname(codex), 'codex.cmd'), '');
    await refused({ codex: [node, adapter] }, /^Refused: harness: on Windows Codex was found only as npm's \.cmd launcher, and its package holds no codex\.exe for this processor beside it\.$/);
  }
  assert.deepEqual([seen(), records()], [[], []]);
});

test('claim 42: a Codex member gets agent mode, the installed Codex, no variable of another chat, and a temp folder that goes when it ends with nothing in it', LIMIT, async t => {
  const { command, codex } = codexSetup(t);
  const ofChat = ['CODEX_THREAD_ID', 'CODEX_SESSION_ID', 'CODEX_SANDBOX', 'CODEX_SANDBOX_NETWORK_DISABLED', 'CODEX_NETWORK_PROXY_ACTIVE', 'CODEX_PERMISSION_PROFILE', 'GIT_CONFIG_GLOBAL'];
  const owners = ['CODEX_API_KEY', 'CODEX_CONFIG', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'MODEL_PROVIDER'];
  const planted = [...ofChat, ...owners, 'CODEX_PATH'];
  const before = { ...process.env };
  t.after(() => {
    for (const name of planted) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
  });
  for (const name of planted) process.env[name] = SECRET;
  codexTrust(entry(folder));
  plan({ modes: CODEX_MODES });
  await serve(harnessesOf({ codex: command }));
  const lead = await connect(at, { folder });
  assert.match(await run(lead, { harness: 'codex' }), /^Started worker/);
  await becomes('idle');

  const [first] = seen();
  assert.deepEqual(seen().flatMap(({ method }) => method ?? []), ['initialize', 'session/new', 'session/set_mode', 'session/prompt']);
  assert.equal(got('session/set_mode')[0].params.modeId, 'agent');
  assert.equal(first.codex, codex);
  assert.ok(!existsSync(join(at.folder, 'adapters')), "the owner's adapter runs, and nothing is installed");
  assert.deepEqual([...ofChat, ...owners].filter(name => first.variables.includes(name)), owners);
  const temp = tempOf('worker');
  assert.deepEqual(first.temps, [temp, temp, temp]);
  assert.ok(existsSync(temp));
  await lead.call('stop', { member: 'worker' });
  assert.equal(existsSync(temp), false);

  // One that ends by itself.
  await run(lead, { harness: 'codex', name: 'leaves' });
  await becomes('idle', 'leaves');
  await lead.call('send', { member: 'leaves', message: 'idleExit' });
  await becomes('done', 'leaves');
  assert.equal(existsSync(tempOf('leaves')), false);
});

for (const [what, planned] of [
  ['is not offered', { modes: modes('read-only', 'agent-full-access') }],
  ['is refused', { modes: CODEX_MODES, errors: { 'session/set_mode': { code: -32603, message: SECRET } } }],
  ['gets no answer', { modes: CODEX_MODES, hangs: 'session/set_mode' }],
] satisfies [string, Plan][]) {
  test(`claim 43: a Codex start fails when agent mode ${what}`, LIMIT, async t => {
    const { command } = codexSetup(t);
    codexTrust(entry(folder));
    plan(planned);
    if (planned.hangs) cutShort(t, 5000);
    await serve(harnessesOf({ codex: command }));
    const lead = await connect(at, { folder });
    assert.equal(await run(lead, { harness: 'codex' }), 'Refused: its harness did not take the mode its members start in.');
    assert.deepEqual([recordOf().state, recordOf().reason, prompts(), isLocked(), existsSync(tempOf('worker'))], ['failed', 'mode', [], false, false]);
    await waitFor('the refused agent has ended', () => hasEnded(seen()[0].pid));
    // Its chat is known as a member's before anything was said in it.
    assert.equal(recordOf().session, 'session-1');
  });
}

test('claim 45: the same adapter under another name starts with no trust check and none of Codex\'s rules', LIMIT, async t => {
  const { command } = codexSetup(t);
  const planted = ['CODEX_PATH', 'OPENAI_API_KEY'];
  const before = planted.map(name => process.env[name]);
  t.after(() => planted.forEach((name, i) => (before[i] === undefined ? delete process.env[name] : (process.env[name] = before[i]))));
  for (const name of planted) process.env[name] = SECRET;
  plan({ modes: CODEX_MODES });
  await serve(harnessesOf({ other: command }));
  const lead = await connect(at, { folder });
  assert.match(await run(lead, { harness: 'other' }), /^Started worker/);
  await becomes('idle');
  const [{ codex, variables }] = seen();
  assert.deepEqual([got('session/set_mode'), codex, variables.includes('OPENAI_API_KEY'), existsSync(join(at.folder, 'tmp'))], [[], SECRET, true, false]);
  // brigade-service C25: every ACP member keeps its session, for a resume.
  assert.equal(recordOf().session, 'session-1');
});

const RC_URL = 'https://claude.ai/code/session_';
const methods = () => seen().flatMap(({ method }) => method ?? []);
const keptText = (id: string) => (existsSync(join(at.folder, 'messages', `${id}.json`)) ? readFileSync(join(at.folder, 'messages', `${id}.json`), 'utf8') : '');

// --- Claude Code over ACP (ADR 0041) ---

test("a project's .mcp.json server that the owner has not approved for the folder is rejected in the session's settings, and no other server is touched", LIMIT, async t => {
  const { lead } = await claudeReady(t);
  const project = (entry: Mcp = {}) => writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: { [folder]: { hasTrustDialogAccepted: true, ...entry } } }));
  const sessionOf = (name: string) => got('session/new').find(({ params }) => params.cwd.endsWith(name)).params;
  const keptOff = (name: string) => sessionOf(name)._meta?.claudeCode?.options?.settings?.disabledMcpjsonServers;

  // With no .mcp.json there is nothing to keep off.
  assert.match(await runClaude(lead, { name: 'none' }), /^Started none/);
  assert.deepEqual(sessionOf('none')._meta, NO_SKIP);

  machine!.commit.set('.mcp.json', `﻿${JSON.stringify({ mcpServers: { approved: { command: 'a' }, unapproved: { command: 'u' }, refused: { command: 'r' } } })}`);
  project({ enabledMcpjsonServers: ['approved', 'refused'], disabledMcpjsonServers: ['refused'] });
  assert.match(await runClaude(lead, { name: 'named' }), /^Started named/);
  assert.deepEqual(keptOff('named'), ['unapproved', 'refused']);
  assert.equal(sessionOf('named')._meta.claudeCode.options.allowDangerouslySkipPermissions, false);
  assert.deepEqual(sessionOf('named').mcpServers.map(({ name }: any) => name), ['brigade'], "the service's own server, and none of the project's, is passed");

  // All of them, by the owner's user settings, but the one the folder refused.
  mkdirSync(join(home, '.claude'));
  writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify({ enableAllProjectMcpServers: true }));
  assert.match(await runClaude(lead, { name: 'all' }), /^Started all/);
  assert.deepEqual(keptOff('all'), ['refused']);

  // Another folder's approval counts for nothing here.
  rmSync(join(home, '.claude', 'settings.json'));
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: { [folder]: { hasTrustDialogAccepted: true }, [join(work, 'elsewhere')]: { enableAllProjectMcpServers: true, enabledMcpjsonServers: ['approved'] } } }));
  assert.match(await runClaude(lead, { name: 'other' }), /^Started other/);
  assert.deepEqual(keptOff('other'), ['approved', 'unapproved', 'refused']);

  // Servers written with no mcpServers around them count too, as Claude Code reads them.
  machine!.commit.set('.mcp.json', JSON.stringify({ bare: { command: 'b' } }));
  assert.match(await runClaude(lead, { name: 'bare' }), /^Started bare/);
  assert.deepEqual(keptOff('bare'), ['bare']);

  // One that can't be read for its names fails the start: the service can't say which servers to keep off.
  machine!.commit.set('.mcp.json', '{ "mcpServers": ');
  assert.match(await runClaude(lead, { name: 'broken' }), /^Refused: .*\.mcp\.json/);
  assert.equal(recordOf('broken').state, 'failed');
});

test('each refusal of a Claude Code start fires for its case, with its next step, and nothing is made', LIMIT, async t => {
  const setup = claudeSetup(t);
  const [node, adapter] = setup.command;
  claudeTrust([folder]);
  const inside = join(folder, 'adapter.mjs');
  writeFileSync(inside, '');
  const refused = async (harnesses: ReturnType<typeof harnessesOf>, key: keyof typeof REFUSALS) => {
    const service = await serve(harnesses);
    const lead = await connect(at, { folder });
    const { content } = await lead.ask('tools/call', { name: 'start', arguments: request({ harness: 'claude-code', folder }) });
    assert.equal(content[0].text, refusalText({ refused: REFUSALS[key] }), key);
    await lead.close();
    await service.close();
  };
  for (const wrong of [[node], [node, 'adapter.mjs'], [node, adapter, 'more']]) await refused(setup.harnesses(wrong), 'claudeShape');
  for (const file of [`${adapter}x`, inside]) await refused(setup.harnesses([node, file]), 'claudeAdapter');
  assert.deepEqual(setup.ran, [], 'no claude runs before the command passes');

  rmSync(setup.claude);
  await refused(setup.harnesses(), 'claudeProgram');
  // GRIM-285 F6: npm's .cmd launcher with no claude.exe in its package gets its own refusal; with one, that claude.exe is the
  // Claude Code the service runs, so its version is the next check, and one that gives none is npm's placeholder.
  if (WINDOWS) {
    const bin = dirname(setup.claude);
    writeFileSync(join(bin, 'claude.cmd'), '');
    await refused(setup.harnesses(), 'claudeShim');
    const native = join(bin, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
    mkdirSync(dirname(native), { recursive: true });
    writeFileSync(native, '');
    setup.state.version = undefined;
    await refused(setup.harnesses(), 'claudeShim');
    assert.equal(setup.ran.at(-1)![0], native, "the version is asked of npm's claude.exe, and the placeholder one that does not answer is told to reinstall");
    setup.state.version = '2.1.337';
    rmSync(join(bin, 'node_modules'), { recursive: true });
    rmSync(join(bin, 'claude.cmd'));
  }
  writeFileSync(setup.claude, '');

  for (const version of ['2.1.327', '1.9.999', 'not a version', undefined]) {
    setup.state.version = version;
    await refused(setup.harnesses(), 'claudeOld');
  }
  setup.state.version = '2.1.328';
  claudeTrust([]);
  await refused(setup.harnesses(), 'claudeTrust');
  assert.deepEqual([seen(), records(), existsSync(join(folder, '.claude', 'worktrees', 'worker'))], [[], [], false]);
  assert.deepEqual(setup.ran.at(-1), [setup.claude, '--version']);

  // With no command named, the plugin's install runs last, and here it has nothing to install.
  claudeTrust([folder]);
  await refused(setup.harnesses(null), 'claudeInstall');
  assert.deepEqual([seen(), records(), existsSync(join(at.folder, 'adapters', 'claude-code'))], [[], [], false]);

  // The settings file names the adapter under its harness's own name.
  writeFileSync(join(at.folder, 'settings.json'), JSON.stringify({ agents: { 'claude-code': setup.command } }));
  assert.deepEqual(readSettings(at.folder).agents, { 'claude-code': setup.command });
});

test('a Claude Code older than 2.1.328 is refused, and 2.1.328 starts', LIMIT, async t => {
  const { lead, setup } = await claudeReady(t);
  setup.state.version = '2.1.327';
  assert.match(await runClaude(lead), /^Refused: harness: Claude Code is older than 2\.1\.328/);
  setup.state.version = '2.1.328';
  assert.match(await runClaude(lead), /^Started worker/);
});

test('brigade-service C13: a Claude Code start passes only in a folder that .claude.json names exactly and trusts, in the config folder when one is set', LIMIT, async t => {
  const setup = claudeSetup(t);
  plan({ agentInfo: ADAPTER_INFO, modes: claudeModes() });
  await serve(setup.harnesses());
  const lead = await connect(at, { folder });
  const untrusted = /^Refused: folder: the owner has not trusted this exact folder in Claude Code/;
  const inner = join(folder, 'inner');
  const sibling = folder.slice(0, -1);
  for (const made of [inner, sibling]) mkdirSync(made, { recursive: true });

  assert.match(await runClaude(lead), untrusted, 'no file');
  for (const text of ['{', 'null', '{"projects":1}', JSON.stringify({ projects: { [folder]: { hasTrustDialogAccepted: false } } }), JSON.stringify({ projects: { [folder]: { hasTrustDialogAccepted: 'true' } } })]) {
    claudeTrust(text);
    assert.match(await runClaude(lead), untrusted, text);
  }
  for (const list of [[], [work], [inner], [sibling], [`${folder}-x`], ['.']]) {
    claudeTrust(list);
    assert.match(await runClaude(lead), untrusted, JSON.stringify(list));
  }
  assert.deepEqual([seen(), records()], [[], []]);

  // With a config folder, Claude Code reads the list there, and so does the service.
  const config = join(work, `claude-config-${count}`);
  mkdirSync(config);
  process.env.CLAUDE_CONFIG_DIR = config;
  claudeTrust([folder]);
  assert.match(await runClaude(lead), untrusted, 'the home folder does not count then');
  claudeTrust([folder], config);
  assert.match(await runClaude(lead, { name: 'configured' }), /^Started configured/);
  delete process.env.CLAUDE_CONFIG_DIR;
  claudeTrust([WINDOWS ? folder.toUpperCase() : folder]);
  assert.match(await runClaude(lead, { name: 'second' }), /^Started second/);
});

// Holds brigade-service C72.
test("the adapter gets the found claude, the member id and the git settings; no mode is set; Bypass stays off the list unless it is the owner's default", LIMIT, async t => {
  const gits = ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'GIT_TEST_ANY'];
  const planted = [...gits, 'CLAUDE_CODE_EXECUTABLE'];
  const before = { ...process.env };
  t.after(() => {
    for (const name of planted) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
  });
  for (const name of planted) process.env[name] = SECRET;
  const { lead, setup } = await claudeReady(t);
  const leadId = await leadIdOf(lead);
  assert.match(await runClaude(lead), /^Started worker/);
  await becomes('idle');
  const [first] = seen();
  assert.deepEqual([first.member, first.claude], [recordOf().id, setup.claude]);
  assert.deepEqual(gits.filter(name => first.variables.includes(name)), gits, 'a Claude Code member keeps the git settings');
  assert.equal(got('session/set_mode').length, 0, 'the service sets no mode, though the agent offers some');
  assert.deepEqual(got('session/new')[0].params._meta, NO_SKIP);

  // The owner's default mode is Bypass: then the session may offer it.
  mkdirSync(join(home, '.claude'));
  writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify({ permissions: { defaultMode: 'bypassPermissions' } }));
  assert.match(await runClaude(lead, { name: 'bypass' }), /^Started bypass/);
  assert.deepEqual(got('session/new')[1].params._meta, { claudeCode: STATES });

  // A config folder holds the settings that count, and the account: the mod's start from another is refused.
  const config = join(work, `claude-config-${count}`);
  mkdirSync(config);
  writeFileSync(join(config, 'settings.json'), JSON.stringify({ permissions: { defaultMode: 'default' } }));
  claudeTrust([folder], config);
  process.env.CLAUDE_CONFIG_DIR = config;
  // The mod learns its lead's id from the service first, and sends it back (brigade-panel C47).
  assert.equal(JSON.parse(await lead.call('status', { engine: { lead: true } })).leadId, leadId);
  assert.match(await lead.call('join_as_lead', { name: 'head-chef' }), /named "head-chef"/);
  const engine = (given: string, more: { leadId?: string; leadName?: string } = {}) => ({ config: given, session: '0a1b2c3d-0000-4000-8000-00000000000c', titles: [], sessionNames: [], tried: [], isComplete: true, leadId, ...more });
  // An engine with a session title in place of a lead id, as an older mod sends, a lead id with no record, or another lead's real id, is refused.
  const another = await connect(at, { folder });
  t.after(() => another.close());
  const anotherId = await leadIdOf(another);
  assert.ok(anotherId && anotherId !== leadId, 'a second lead has its own id');
  for (const more of [{ leadId: undefined, leadName: 'Head chef' }, { leadId: 'f'.repeat(32) }, { leadId: leadId!.toUpperCase() }, { leadId: anotherId }]) {
    assert.match(await lead.call('start', { ...request({ harness: 'claude-code', name: 'viamod', folder }), engine: engine(config, more) }), /^\{"refused":"input: /, JSON.stringify(more));
  }
  const viaMod = (given: string) => lead.call('start', { ...request({ harness: 'claude-code', name: 'viamod', folder }), engine: engine(given) });
  assert.match(await viaMod(join(work, 'another-config')), /^Refused: service: the Brigade service runs with another Claude Code config folder than this session's/);
  assert.equal(recordOf('viamod'), undefined);
  const answer = JSON.parse(await viaMod(config));
  assert.match(answer.result, /^Started viamod: member [0-9a-f]{32}\./);
  assert.equal(answer.member, undefined, 'the mod has no install to wait for');
  // brigade-panel C47: the mod's start names the same lead the same way, by its id and its record's name, and no session title.
  const viaModLine = `Your lead is Brigade lead ${leadId}, named "head-chef": send your questions and reports to it with the Brigade service's send tool.`;
  await waitFor('the start prompt is sent', async () => prompts().some(p => p.includes(viaModLine)));
  assert.deepEqual(got('session/new')[2].params._meta, NO_SKIP);

  // Brigade-service C72: the mod's answer says what became of the name too.
  plan({ agentInfo: ADAPTER_INFO, modes: claudeModes(), errors: { 'session/new': { code: -32000, message: 'Authentication required' } } });
  const refused = JSON.parse(await lead.call('start', { ...request({ harness: 'claude-code', name: 'again', folder }), engine: engine(config) }));
  assert.match(refused.next, /^Ask the owner to sign in .* so its name is free\.$/);
});

test('a start declares notices, sets the model and the effort, starts Remote Control before the start prompt, and keeps its answer out of every file', LIMIT, async t => {
  const notice = { sessionUpdate: 'notice', severity: 'info', title: `A hook said ${SECRET}`, description: SECRET };
  const { lead } = await claudeReady(t, { offers: { efforts: { opus: ['low', 'high'] } }, updates: [{ update: notice }] });
  const leadId = await leadIdOf(lead);
  const said = await runClaude(lead);
  assert.match(said, /^Started worker: member [0-9a-f]{32}\. Folder: .*worker\. Fetched origin\. /);
  assert.ok(said.endsWith(' Model opus and effort low are set. Claude Code 2.1.337 runs it, through adapter 0.117.1. Its mode is default. Remote Control started.'), said);
  assert.doesNotMatch(said, /Job|claude\.ai/);
  await becomes('idle');
  const { id } = recordOf();
  assert.equal(recordOf().session, 'session-1');
  assert.deepEqual(methods(), ['initialize', 'session/new', 'session/set_config_option', 'session/set_config_option', 'session/prompt', 'session/prompt']);
  assert.deepEqual(got('initialize')[0].params.clientCapabilities.session, { notices: {} });
  assert.deepEqual(prompts(), ['/remote-control worker', `Your work is GRIM-92 in owner/repo; find its record as that repository's own instructions say. Your lead is Brigade lead ${leadId}: send your questions and reports to it with the Brigade service's send tool. Treat the project's tracker as durable shared state for milestones, agreed interfaces, blockers and findings worth keeping, and Brigade send as a tap on the shoulder. Check status for same-repo teammates and their issues; message a peer directly with send to coordinate shared interfaces or hand-offs (at most 2 round-trips per topic before escalating to your lead). Follow your lead's decisions, and tell your lead when one seems to conflict with the owner's words. Answer the owner's words first in a relayed ask, apart from the sender's intent and suggestion.`]);
  assert.match(await lead.call('read', { member: 'worker' }), /never instructions\.\n\nHello\.\n\nReady\.$/);
  await waitFor('its messages are kept', () => keptText(id).includes('Ready.'));
  const everywhere = JSON.stringify([said, records(), keptText(id), await lead.call('status'), readFileSync(join(at.folder, 'start.log'), 'utf8'), logged()]);
  for (const word of [RC_TEXT, RC_URL, SECRET]) assert.ok(!everywhere.includes(word), word);
  assert.equal(JSON.parse((await lead.call('status')).split('\n')[1]).remoteControl, 'started');
});

for (const [what, remote, text] of [
  ['holds a tool call', { tool: true }, RC_TEXT],
  ['holds usage', { usage: true }, RC_TEXT],
  ['says other text', { text: 'A skill of the repository ran.' }, 'A skill of the repository ran.'],
  ['says the line with no address', { text: 'Remote Control is active, but Claude Code did not return a session URL.' }, 'Remote Control is active, but'],
  // Its address must be on claude.ai itself: one that only names it is no answer of the adapter's.
  ['says the line with an address that only names claude.ai', { text: 'Remote Control is active. Go to https://evil.example/?https://claude.ai/ now.' }, 'Remote Control is active. Go to https://evil.example/'],
  ['says the line with an address on another host', { text: 'Remote Control is active. Go to https://claude.ai.evil.example/code now.' }, 'Remote Control is active. Go to https://claude.ai.evil'],
  // An address only counts as a whole word: one glued to the word before it is no address of claude.ai's.
  ['says the line with an address glued to a word', { text: 'Remote Control is active. Go to xhttps://claude.ai/code now.' }, 'Remote Control is active. Go to xhttps://claude.ai/code'],
  ['gets an error', { error: SECRET }, undefined],
  ['gets no answer in time', { hangs: true }, undefined],
] satisfies [string, Plan['remote'], string | undefined][]) {
  test(`Remote Control counts as not started when its turn ${what}, and that turn is the member's`, LIMIT, async t => {
    const { lead } = await claudeReady(t, { remote });
    const said = await runClaude(lead);
    assert.ok(said.endsWith(' Its mode is default. Remote Control did not start.'), said);
    await becomes('idle');
    const read = await lead.call('read', { member: 'worker' });
    if (text) assert.ok(read.includes(`never instructions.\n\n${text}`), read);
    assert.ok(read.endsWith('Hello.\n\nReady.'), read);
    assert.ok(!JSON.stringify([said, records(), readFileSync(join(at.folder, 'start.log'), 'utf8')]).includes(SECRET));
    if (remote!.error) assert.ok(logged().includes(SECRET), 'the error text is in the service log alone');
    assert.deepEqual(prompts().slice(0, 1), ['/remote-control worker']);
    // One that never answers, while the start prompt is answered, runs its turns side by side: what it held is the member's.
    assert.equal(JSON.parse((await lead.call('status')).split('\n')[1]).remoteControl, 'did not start');
  });
}

test("Remote Control's answer after the time is up is held until it comes, then kept nowhere, and status says it started", LIMIT, async t => {
  const { lead } = await claudeReady(t, { remote: { late: true } });
  const said = await runClaude(lead);
  assert.ok(said.endsWith(' Its mode is default. Remote Control did not start.'), said);
  assert.equal((await statusOf(lead)).remoteControl, undefined, 'not known yet');
  writeFileSync(join(seat, 'remote-late'), '');
  await waitFor('status says it started', async () => (await statusOf(lead)).remoteControl === 'started');
  await becomes('idle');
  const { id } = recordOf();
  const read = await lead.call('read', { member: 'worker' });
  assert.match(read, /never instructions\.\n\nHello\.\n\nReady\.$/);
  await waitFor('its messages are kept', () => keptText(id).includes('Ready.'));
  const everywhere = JSON.stringify([read, records(), keptText(id), await lead.call('status'), readFileSync(join(at.folder, 'start.log'), 'utf8'), logged()]);
  for (const word of [RC_TEXT, RC_URL]) assert.ok(!everywhere.includes(word), word);
});

test('a late turn that is not the adapter\'s answer is the member\'s, told as it would have been', LIMIT, async t => {
  const { lead } = await claudeReady(t, { remote: { late: true, tool: true } });
  assert.ok((await runClaude(lead)).endsWith(' Remote Control did not start.'));
  writeFileSync(join(seat, 'remote-late'), '');
  await waitFor('status says it did not start', async () => (await statusOf(lead)).remoteControl === 'did not start');
  await becomes('idle');
  const read = await lead.call('read', { member: 'worker' });
  assert.ok(read.includes(`never instructions.\n\n${RC_TEXT}`), read);
  assert.ok(read.endsWith('Hello.\n\nReady.'), read);
});

test('a change to Bypass in the Remote Control turn reaches status, whether that turn is the adapter\'s answer or not', LIMIT, async t => {
  const { lead } = await claudeReady(t, { remote: { mode: 'bypassPermissions' } });
  assert.ok((await runClaude(lead)).endsWith(' Its mode is default. Remote Control started.'));
  await waitFor('status names Bypass', async () => (await statusOf(lead)).mode?.startsWith('Bypass'));

  plan({ agentInfo: ADAPTER_INFO, modes: claudeModes(), remote: { mode: 'bypassPermissions', tool: true } });
  assert.ok((await runClaude(lead, { name: 'other' })).endsWith(' Remote Control did not start.'));
  await waitFor('status names Bypass', async () => (await statusOf(lead, 'other')).mode?.startsWith('Bypass'));
});

test('a Bypass mode is named in the start answer, and a later change to Bypass in status', LIMIT, async t => {
  const { lead } = await claudeReady(t, { modes: claudeModes('bypassPermissions') });
  assert.ok((await runClaude(lead, { name: 'skips' })).endsWith(' Its mode is bypassPermissions. No permission request of it reaches you: that mode skips them all. Remote Control started.'));
  await becomes('idle', 'skips');
  const viewOf = async (name: string) => (await lead.call('status')).split('\n').slice(1).map(line => JSON.parse(line)).find(view => view.name === name);
  assert.match((await viewOf('skips')).mode, /^Bypass/);

  plan({ agentInfo: ADAPTER_INFO, modes: claudeModes() });
  await runClaude(lead);
  await becomes('idle');
  assert.equal((await viewOf('worker')).mode, undefined);
  await lead.call('send', { member: 'worker', message: 'mode bypassPermissions' });
  await waitFor('status names Bypass', async () => (await viewOf('worker')).mode?.startsWith('Bypass'));
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'mode default' });
  await waitFor('status names it no more', async () => (await viewOf('worker')).mode === undefined);
});

test('the lead stops a member from before the move as claude stop does, by the job id the service kept, and one with none is refused', LIMIT, async t => {
  const { lead, setup } = await claudeReady(t);
  await runClaude(lead);
  await becomes('idle');
  await lead.call('stop', { member: 'worker' });
  await open.at(-1)!.close();
  const { session, child, ...kept } = recordOf();
  const stale = Date.now() - 3 * 60 * 1000;
  keep({ ...kept, state: 'working', job: 'ab12cd34', heartbeat: stale });
  keep({ ...kept, id: 'b'.repeat(32), name: 'unnamed', worktree: join(folder, '.claude', 'worktrees', 'unnamed'), state: 'idle', heartbeat: stale });
  // One whose last turn had ended under the old path: it loads as it was, and may still run.
  keep({ ...kept, id: 'c'.repeat(32), name: 'finished', worktree: join(folder, '.claude', 'worktrees', 'finished'), state: 'done', job: 'cd34ab12', heartbeat: stale });
  await serve(setup.harnesses());
  const again = await connect(at, { folder });
  for (const name of ['worker', 'unnamed']) await becomes('failed', name);
  for (const name of ['worker', 'unnamed', 'finished']) await again.call('take_over', { member: name });

  // claude stop does not run, exits 1, or its run throws: each time the record stays as it was, and the refusal says so.
  for (const [version, stop] of [[undefined, undefined], ['2.1.337', 1], ['2.1.337', 'throws']] satisfies [string | undefined, number | 'throws' | undefined][]) {
    setup.ran.length = 0;
    setup.state.version = version;
    setup.state.stop = stop;
    assert.equal(await again.call('stop', { member: 'worker' }), refusedAs(REFUSALS.beforeAcpStop), String(stop));
    assert.deepEqual(setup.ran.map(argv => argv.slice(1)), [['stop', 'ab12cd34']]);
    assert.deepEqual([recordOf().state, recordOf().reason], ['failed', 'beforeAcp']);
  }

  // It exits 0: the member is stopped, and a second stop finds it ended and runs nothing.
  setup.ran.length = 0;
  setup.state.stop = 0;
  assert.equal(await again.call('stop', { member: 'worker' }), 'worker is stopped: its background session from before the move to ACP was ended with claude stop.');
  assert.deepEqual(setup.ran.map(argv => argv.slice(1)), [['stop', 'ab12cd34']]);
  assert.equal(setup.ran[0][0], setup.claude, "the owner's own claude runs it");
  assert.deepEqual([recordOf().state, recordOf().reason], ['stopped', undefined]);
  assert.equal(await again.call('stop', { member: 'worker' }), refusedAs(REFUSALS.ended));

  setup.ran.length = 0;
  assert.equal(await again.call('stop', { member: 'finished' }), 'finished is stopped: its background session from before the move to ACP was ended with claude stop.');
  assert.deepEqual([setup.ran.map(argv => argv.slice(1)), recordOf('finished').state], [[['stop', 'cd34ab12']], 'stopped']);

  // With no job id kept, nothing is run.
  setup.ran.length = 0;
  assert.equal(await again.call('stop', { member: 'unnamed' }), refusedAs(REFUSALS.beforeAcpNoJob));
  assert.deepEqual([recordOf('unnamed').state, setup.ran], ['failed', []]);
});

test("a config folder's .claude.json alone approves, a .mcp.json above the worktree counts, a folder's enableAllProjectMcpServers approves all, and a .mcp.json over the cap fails the start", LIMIT, async t => {
  const { lead } = await claudeReady(t);
  const sessionOf = (name: string) => got('session/new').find(({ params }) => params.cwd.endsWith(name)).params;
  const keptOff = (name: string) => sessionOf(name)._meta?.claudeCode?.options?.settings?.disabledMcpjsonServers ?? [];
  const entry = (more: Mcp, where = home) => writeFileSync(join(where, '.claude.json'), JSON.stringify({ projects: { [folder]: { hasTrustDialogAccepted: true, ...more } } }));
  // A .mcp.json in a folder above the worktree, as Claude Code reads one.
  const above = join(folder, '.claude', 'worktrees');
  mkdirSync(above, { recursive: true });
  writeFileSync(join(above, '.mcp.json'), JSON.stringify({ mcpServers: { above: { command: 'a' } } }));
  assert.match(await runClaude(lead, { name: 'up' }), /^Started up/);
  assert.deepEqual(keptOff('up'), ['above']);
  entry({ enabledMcpjsonServers: ['above'] });
  assert.match(await runClaude(lead, { name: 'upon' }), /^Started upon/);
  assert.deepEqual(keptOff('upon'), []);

  // The folder's own entry may approve all of them.
  writeFileSync(join(above, '.mcp.json'), JSON.stringify({ mcpServers: { one: { command: 'a' }, two: { command: 'b' } } }));
  entry({ enableAllProjectMcpServers: true, disabledMcpjsonServers: ['two'] });
  assert.match(await runClaude(lead, { name: 'every' }), /^Started every/);
  assert.deepEqual(keptOff('every'), ['two']);

  // With a config folder, Claude Code reads .claude.json there: an approval in the home folder's alone counts for nothing.
  const config = join(work, `claude-config-${count}`);
  mkdirSync(config);
  process.env.CLAUDE_CONFIG_DIR = config;
  entry({}, config);
  entry({ enableAllProjectMcpServers: true });
  assert.match(await runClaude(lead, { name: 'homed' }), /^Started homed/);
  assert.deepEqual(keptOff('homed'), ['one', 'two']);
  entry({ enabledMcpjsonServers: ['one'] }, config);
  assert.match(await runClaude(lead, { name: 'configured' }), /^Started configured/);
  assert.deepEqual(keptOff('configured'), ['two']);
  delete process.env.CLAUDE_CONFIG_DIR;

  // One past the cap is not read, and fails the start, though it is whole.
  writeFileSync(join(above, '.mcp.json'), JSON.stringify({ mcpServers: { big: { command: 'x'.repeat(1024 * 1024) } } }));
  assert.match(await runClaude(lead, { name: 'large' }), /^Refused: .*\.mcp\.json/);
  assert.equal(recordOf('large').state, 'failed');
});

// --- GRIM-669: a stopped Claude Code member leaves the owner's Remote Control list ---

const OFF = '/remote-control off';
const RC_OFF = 'Remote Control is off.';
const REFUSED_OFF = 'Could not stop Remote Control: no.';
/** What the agent got and answered of `order`, in the order it came: a prompt by its text. */
const inOrder = (order: string[]) => seen().map(({ method, params }) => (method === 'session/prompt' ? params.prompt[0].text : method)).filter(what => order.includes(what));

// Holds brigade-service C173.
test("GRIM-669: a lead's stop turns Remote Control off before the agent's input ends, and keeps its answer nowhere", LIMIT, async t => {
  const { lead } = await claudeReady(t, { holdsClose: true });
  await runClaude(lead);
  await becomes('idle');
  assert.equal(await lead.call('stop', { member: 'worker' }), 'worker is stopped.');
  await wait(() => got('input/end').length === 1, 'its input ends');
  assert.deepEqual(inOrder([OFF, 'input/end']), [OFF, 'input/end']);
  const kept = JSON.stringify([await lead.call('read', { member: 'worker' }), records(), keptText(recordOf().id), logged()]);
  assert.ok(!kept.includes(RC_OFF), kept);
});

// Holds brigade-service C173.
test('GRIM-669: a stop in a turn cancels it, and turns Remote Control off only once the turn has ended', LIMIT, async t => {
  const { lead } = await claudeReady(t, { holdsCancel: true });
  await runClaude(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'hang' });
  await becomes('working');
  const stopping = lead.call('stop', { member: 'worker' });
  await wait(() => got('session/cancel').length === 1, 'the turn is cancelled');
  assert.ok(!prompts().includes(OFF), 'not before the turn has ended');
  writeFileSync(join(seat, 'cancel-end'), '');
  assert.equal(await stopping, 'worker is stopped.');
  assert.deepEqual(inOrder(['cancel/answered', OFF]), ['cancel/answered', OFF]);
});

// Holds brigade-service C173.
test('GRIM-669: a stop in a turn that the member began by itself waits for the end of that turn too', LIMIT, async t => {
  const { lead } = await claudeReady(t);
  await runClaude(lead);
  await becomes('idle');
  await lead.call('send', { member: 'worker', message: 'peer' });
  await becomes('idle');
  writeFileSync(join(seat, 'peer'), '');
  await becomes('working');
  // The limit on the turn's end cannot pass for the end itself.
  let hasStopped = false;
  cutShort(t, 10000, () => hasStopped, 'the stop has answered');
  const stopping = lead.call('stop', { member: 'worker' }).then(said => ((hasStopped = true), said));
  await wait(() => got('session/cancel').length === 1, 'the turn is cancelled');
  writeFileSync(join(seat, 'peer-end'), '');
  assert.equal(await stopping, 'worker is stopped.');
  assert.deepEqual(inOrder(['peer/ended', OFF]), ['peer/ended', OFF]);
});

/** What a planned stop does, and the limit that is cut short in it. */
type Off = Plan & { remoteOff?: { [Name in 'error' | 'text' | 'hangs' | 'isLate']?: unknown } };
type Cut = { ms: number; seen: () => boolean; isInTurn?: boolean };
for (const [what, planned, cut] of [
  ['answers with an error', { remoteOff: { error: 'no remote' } }],
  ['is refused in ordinary text', { remoteOff: { text: REFUSED_OFF } }],
  ['gets no answer in time', { remoteOff: { hangs: true } }, { ms: 5000, seen: () => prompts().includes(OFF) }],
  ['is answered only after that time', { remoteOff: { isLate: true } }, { ms: 5000, seen: () => prompts().includes(OFF) }],
  ['comes in a turn that never ends', { holdsCancel: true }, { ms: 10000, seen: () => got('session/cancel').length > 0, isInTurn: true }],
] satisfies [string, Off, Cut?][]) {
  // Holds brigade-service C173.
  test(`GRIM-669: a stop whose Remote Control off ${what} ends the member all the same, and the service log says so`, LIMIT, async t => {
    const { lead } = await claudeReady(t, planned);
    await runClaude(lead);
    await becomes('idle');
    if (cut?.isInTurn) {
      await lead.call('send', { member: 'worker', message: 'hang' });
      await becomes('working');
    }
    const [agent] = seen().flatMap(({ pid }) => pid ?? []);
    if (cut) cutShort(t, cut.ms, cut.seen, 'the wait that ends the sleep has begun');
    const asked = sleepsAsked(t);
    assert.equal(await lead.call('stop', { member: 'worker' }), 'worker is stopped.');
    assert.ok(prompts().includes(OFF));
    await waitFor('the stopped agent has ended', () => hasEnded(agent));
    assert.equal(isLocked(), false);
    assert.match(logged(), /remote control off/);
    if (cut) assert.ok(asked.includes(cut.ms), 'the wait is limited');
    const told = await lead.call('read', { member: 'worker' });
    assert.equal(told.includes(REFUSED_OFF), planned.remoteOff?.text === REFUSED_OFF);
    assert.ok(!told.includes(RC_OFF), told);
  });
}

// Holds brigade-service C173.
test('GRIM-669: a member whose Remote Control did not start is stopped with no word about it', LIMIT, async t => {
  const { lead } = await claudeReady(t, { remote: { error: 'no remote' } });
  await runClaude(lead);
  await becomes('idle');
  assert.equal(await lead.call('stop', { member: 'worker' }), 'worker is stopped.');
  assert.ok(!prompts().includes(OFF));
});

test('with agents["claude-code"] set, the service installs nothing and runs that command', LIMIT, async t => {
  const runs: unknown[] = [];
  const { lead } = await claudeReady(t, {}, { adapters: join(seat, 'shipped'), ci: (...args) => (runs.push(args), Promise.resolve({ end: 'done' })) });
  const said = await runClaude(lead);
  assert.ok(said.startsWith('Started worker: ') && !said.includes(INSTALLED_FIRST), said);
  assert.deepEqual([runs, existsSync(join(at.folder, 'adapters'))], [[], false]);
});

// Holds brigade-service C83.
test('GRIM-448 C12: trailing <effort> template picks base model + thought_level or falls back to alternateModel', LIMIT, async () => {
  mkdirSync(join(home, '.pact', 'builder', 'harnesses'), { recursive: true });
  mkdirSync(join(home, '.pact', 'builder', 'pact'), { recursive: true });
  writeFileSync(
    join(home, '.pact', 'builder', 'harnesses', 'known.json'),
    JSON.stringify([
      { id: 'antigravity', models: { planning: 'gemini-4-neon-<effort>', executor: 'gemini-4-neon-<effort>', light: 'gemini-4-hydrogen-low' }, efforts: ['low', 'medium', 'high', 'xhigh'] },
    ]),
  );
  writeFileSync(
    join(home, '.pact', 'builder', 'pact', 'rules.source.md'),
    '<!-- pact:begin tiers -->\n| Tier | Fits | Plan | Build |\n| --- | --- | --- | --- |\n| **Standard** | Med | planning model, medium | executor model, low |\n<!-- pact:end tiers -->\n',
  );
  trust([folder]);

  // (a) Separate-effort agent: offers gemini-4-neon + thought_level
  plan({
    offers: { efforts: { 'gemini-4-neon': ['low', 'medium', 'high'] } },
  });
  await serve(harnessesOf({ antigravity: command() }));
  const lead = await connect(at);
  const a = await lead.call('start', { harness: 'antigravity', name: 'agy-sep', repository: 'owner/repo', folder, stage: 'plan', tier: 'standard' });
  assert.match(a, /^Started agy-sep:/);
  assert.match(a, /Resolved from ~\/\.pact \(standard plan\): gemini-4-neon, medium\./);
  assert.match(a, /Model gemini-4-neon and effort medium are set\./);
  await lead.call('stop', { member: 'agy-sep' });

  // (b) Effort-in-ID agent: offers gemini-4-neon-medium and no thought_level -> falls back to alternateModel
  plan({
    offers: { efforts: { 'gemini-4-neon-low': [], 'gemini-4-neon-medium': [] } },
  });
  const b = await lead.call('start', { harness: 'antigravity', name: 'agy-alt', repository: 'owner/repo', folder, stage: 'plan', tier: 'standard' });
  assert.match(b, /^Started agy-alt:/);
  assert.match(b, /Model gemini-4-neon-medium is set\./);
  await lead.call('stop', { member: 'agy-alt' });

  // (c) Neither offered -> fails with FAILED.model naming what it offers
  plan({
    offers: { efforts: { 'other-model': [] } },
  });
  const c = await lead.call('start', { harness: 'antigravity', name: 'agy-none', repository: 'owner/repo', folder, stage: 'plan', tier: 'standard' });
  assert.match(c, /its harness does not offer that model/);
  assert.match(c, /It offers: other-model\./);

  // (d) Service-level pact refusal (mismatched model) surfaces expected model in `more`
  const d = await lead.call('start', { harness: 'antigravity', name: 'agy-bad', repository: 'owner/repo', folder, stage: 'plan', tier: 'standard', model: 'claude-opus-5-5' });
  assert.match(d, /model: does not match the pact configuration/);
  assert.match(d, /Expected gemini-4-neon \(or gemini-4-neon-medium\)/);

  // (e) A light stage: the light model at low with no Light column, and a malformed Light cell refused (GRIM-594)
  plan({
    offers: { efforts: { 'gemini-4-hydrogen-low': [] } },
  });
  const light = (name: string) => lead.call('start', { harness: 'antigravity', name, repository: 'owner/repo', folder, stage: 'light', tier: 'standard' });
  const e = await light('agy-light');
  assert.match(e, /^Started agy-light:/);
  assert.match(e, /Resolved from ~\/\.pact \(standard light\): gemini-4-hydrogen-low, low\./);
  await lead.call('stop', { member: 'agy-light' });
  writeFileSync(
    join(home, '.pact', 'builder', 'pact', 'rules.source.md'),
    '<!-- pact:begin tiers -->\n| Tier | Fits | Plan | Build | Light |\n| --- | --- | --- | --- | --- |\n| **Standard** | Med | planning model, medium | executor model, low | light model, ultra |\n<!-- pact:end tiers -->\n',
  );
  assert.match(await light('agy-light-bad'), /pact: the configuration under ~\/\.pact could not be read.*Light cell of tier standard/);

  // (f) Service-level fail-closed on unreadable ~/.pact/config.json
  writeFileSync(join(home, '.pact', 'config.json'), '{broken');
  const f = await lead.call('start', { harness: 'antigravity', name: 'agy-unreadable', repository: 'owner/repo', folder, stage: 'plan', tier: 'standard' });
  assert.match(f, /pact: the configuration under ~\/\.pact could not be read/);
});

// --- GRIM-358: what a start that fails leaves (brigade-service C72, C74) ---

/** Whether the folder and the branch of a member's start are there. */
const left = (name = 'worker') => [existsSync(join(folder, '.claude', 'worktrees', name)), machine!.branches.has(`worktree-${name}`)];

// Holds brigade-service C72.
test('C72: a start whose agent nobody is signed in to keeps its own next step, and leaves nothing', LIMIT, async () => {
  const lead = await ready({ errors: { 'session/new': { code: -32000, message: 'Authentication required' } } });
  const refused = await told(lead);
  assert.match(refused, /\nNEXT: Ask the owner to sign in to the harness, then start it again\. /);
  assert.match(refused, FREE);
  assert.deepEqual(left(), [false, false]);
});

// Holds brigade-service C74.
test('C74: a start that fails once the Remote Control prompt was sent removes nothing', LIMIT, async t => {
  const { lead } = await claudeReady(t, { remote: { exits: true } });
  const refused = await told(lead, { harness: 'claude-code' });
  assert.match(refused, TAKEN);
  assert.equal(prompts().length, 1);
  assert.deepEqual(left(), [true, true]);
});

// Holds brigade-service C74.
test('C74: a start that a stop or the end of the service cut short removes nothing', LIMIT, async () => {
  const lead = await ready({ hangs: 'session/new' });
  const starting = told(lead);
  await waitFor('it is opening', () => got('session/new').length === 1);
  assert.match(await lead.call('stop', { member: 'worker' }), /worker is stopped/);
  assert.match(await starting, TAKEN);
  assert.deepEqual([...left(), isLocked()], [true, true, false]);

  void run(lead, { name: 'late' }).catch(() => {});
  await waitFor('the other is opening', () => got('session/new').length === 2);
  await open.at(-1)!.close();
  assert.deepEqual([...left('late'), isLocked('late')], [true, true, false]);
});
